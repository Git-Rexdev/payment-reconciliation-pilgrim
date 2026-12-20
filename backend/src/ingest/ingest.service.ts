import { Injectable, Logger } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FILE_KIND_LABELS } from './file-kinds.js';
import { parseFile, type ParsedData, type ParsedFile } from './parse-file.js';
import type { RowIssue } from './parsers/row-parser.js';

export interface UploadedCsv {
  filename: string;
  content: Buffer;
}

export interface ImportedFileSummary {
  importFileId: number;
  filename: string;
  kind: string | null;
  label: string | null;
  /** imported: every row in; partial: some rows rejected; rejected: nothing imported. */
  status: 'imported' | 'partial' | 'rejected';
  rowsImported: number;
  rowsRejected: number;
  errors: RowIssue[];
  warnings: RowIssue[];
}

export interface ImportSummary {
  batchId: number;
  createdAt: Date;
  files: ImportedFileSummary[];
}

const CHUNK = 500; // rows per statement, well under Postgres' 65,535 parameter limit
const ISSUES_STORED = 200; // per file, so one broken export can't bloat the table
const ISSUES_RETURNED = 25;
const IMPORT_LOCK = 20261101; // advisory lock id: one import writes at a time

function chunk<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  return groups;
}

@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * Imports a set of files. Each file is parsed, then written in its own
   * transaction: a file that can't be read is reported without blocking the
   * others. Re-importing a file is safe; its rows replace the earlier copies.
   */
  async importFiles(files: UploadedCsv[], source: 'upload' | 'seed'): Promise<ImportSummary> {
    // Alerts hold off until the whole set is in, then look for new exceptions.
    this.alerts.importStarted();
    try {
      const batch = await this.prisma.importBatch.create({ data: { source } });
      const summaries: ImportedFileSummary[] = [];
      for (const file of files) {
        summaries.push(await this.importOne(batch.id, parseFile(file.filename, file.content)));
      }
      return { batchId: batch.id, createdAt: batch.createdAt, files: summaries };
    } finally {
      this.alerts.importFinished();
    }
  }

  private async importOne(batchId: number, parsed: ParsedFile): Promise<ImportedFileSummary> {
    const rowsImported = parsed.data?.rows.length ?? 0;
    const rowsRejected = parsed.data ? parsed.errors.length : 0;

    const importFile = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${IMPORT_LOCK})`;
        const record = await tx.importFile.create({
          data: {
            batchId,
            filename: parsed.filename,
            kind: parsed.kind,
            sha256: parsed.sha256,
            rowsImported,
            rowsRejected,
            issues: {
              errorCount: parsed.errors.length,
              warningCount: parsed.warnings.length,
              errors: parsed.errors.slice(0, ISSUES_STORED),
              warnings: parsed.warnings.slice(0, ISSUES_STORED),
            } as unknown as Prisma.InputJsonValue,
          },
        });
        if (parsed.data && rowsImported > 0) await this.writeRows(tx, parsed.data, record.id);
        return record;
      },
      { maxWait: 30_000, timeout: 120_000 },
    );

    this.logger.log(`${parsed.filename}: ${parsed.kind ?? 'unrecognised'}, ${rowsImported} rows, ${parsed.errors.length} errors`);
    return {
      importFileId: importFile.id,
      filename: parsed.filename,
      kind: parsed.kind,
      label: parsed.kind ? FILE_KIND_LABELS[parsed.kind] : null,
      status: rowsImported === 0 ? 'rejected' : parsed.errors.length > 0 ? 'partial' : 'imported',
      rowsImported,
      rowsRejected,
      errors: parsed.errors.slice(0, ISSUES_RETURNED),
      warnings: parsed.warnings.slice(0, ISSUES_RETURNED),
    };
  }

  /**
   * Replace-by-key: delete any existing rows with the incoming keys, then
   * insert. Settlement batches are replaced whole, because a gateway re-sends a
   * batch as a unit and a line missing from the new copy should disappear.
   */
  private async writeRows(tx: Prisma.TransactionClient, data: ParsedData, importFileId: number): Promise<void> {
    switch (data.table) {
      case 'order':
        for (const part of chunk(data.rows)) {
          await tx.order.deleteMany({ where: { orderId: { in: part.map((r) => r.orderId) } } });
          await tx.order.createMany({ data: part.map((r) => ({ ...r, importFileId })) });
        }
        return;
      case 'payment':
        for (const [gateway, rows] of groupBy(data.rows, (r) => r.gateway)) {
          for (const part of chunk(rows)) {
            await tx.payment.deleteMany({ where: { gateway, paymentId: { in: part.map((r) => r.paymentId) } } });
            await tx.payment.createMany({ data: part.map((r) => ({ ...r, importFileId })) });
          }
        }
        return;
      case 'refund':
        for (const part of chunk(data.rows)) {
          await tx.refund.deleteMany({ where: { refundId: { in: part.map((r) => r.refundId) } } });
          await tx.refund.createMany({ data: part.map((r) => ({ ...r, importFileId })) });
        }
        return;
      case 'dispute':
        for (const part of chunk(data.rows)) {
          await tx.dispute.deleteMany({ where: { disputeId: { in: part.map((r) => r.disputeId) } } });
          await tx.dispute.createMany({ data: part.map((r) => ({ ...r, importFileId })) });
        }
        return;
      case 'settlementLine':
        for (const [gateway, rows] of groupBy(data.rows, (r) => r.gateway)) {
          const batchIds = [...new Set(rows.map((r) => r.settlementId))];
          for (const part of chunk(batchIds)) {
            await tx.settlementLine.deleteMany({ where: { gateway, settlementId: { in: part } } });
          }
          for (const part of chunk(rows)) {
            await tx.settlementLine.createMany({ data: part.map((r) => ({ ...r, importFileId })) });
          }
        }
        return;
      case 'codRemittance':
        for (const part of chunk(data.rows)) {
          await tx.codRemittance.deleteMany({ where: { awb: { in: part.map((r) => r.awb) } } });
          await tx.codRemittance.createMany({ data: part.map((r) => ({ ...r, importFileId })) });
        }
        return;
      case 'bankTransaction':
        for (const part of chunk(data.rows)) {
          await tx.bankTransaction.deleteMany({ where: { fingerprint: { in: part.map((r) => r.fingerprint) } } });
          await tx.bankTransaction.createMany({ data: part.map((r) => ({ ...r, importFileId })) });
        }
        return;
    }
  }

  /** Recent import batches, newest first. */
  async listBatches(limit = 20) {
    return this.prisma.importBatch.findMany({
      orderBy: { id: 'desc' },
      take: limit,
      include: {
        files: {
          orderBy: { id: 'asc' },
          select: { id: true, filename: true, kind: true, rowsImported: true, rowsRejected: true, createdAt: true },
        },
      },
    });
  }

  /** What's loaded: row counts and date ranges per source. */
  async dataSummary() {
    const p = this.prisma;
    const [orders, payments, refunds, disputes, settlements, settlementBatches, cod, bank] = await Promise.all([
      p.order.aggregate({ _count: { _all: true }, _min: { placedAt: true }, _max: { placedAt: true } }),
      p.payment.groupBy({ by: ['gateway', 'status'], _count: { _all: true }, orderBy: [{ gateway: 'asc' }, { status: 'asc' }] }),
      p.refund.groupBy({ by: ['status'], _count: { _all: true }, orderBy: { status: 'asc' } }),
      p.dispute.groupBy({ by: ['status'], _count: { _all: true }, orderBy: { status: 'asc' } }),
      p.settlementLine.aggregate({ _count: { _all: true }, _min: { settledOn: true }, _max: { settledOn: true } }),
      p.settlementLine.groupBy({ by: ['gateway', 'settlementId'] }),
      p.codRemittance.aggregate({ _count: { _all: true }, _min: { remittedOn: true }, _max: { remittedOn: true } }),
      p.bankTransaction.aggregate({ _count: { _all: true }, _min: { postedOn: true }, _max: { postedOn: true } }),
    ]);
    return {
      orders: { count: orders._count._all, from: orders._min.placedAt, to: orders._max.placedAt },
      payments: payments.map((g) => ({ gateway: g.gateway, status: g.status, count: g._count._all })),
      refunds: refunds.map((g) => ({ status: g.status, count: g._count._all })),
      disputes: disputes.map((g) => ({ status: g.status, count: g._count._all })),
      settlementLines: {
        count: settlements._count._all,
        batches: settlementBatches.length,
        from: settlements._min.settledOn,
        to: settlements._max.settledOn,
      },
      codRemittances: { count: cod._count._all, from: cod._min.remittedOn, to: cod._max.remittedOn },
      bankTransactions: { count: bank._count._all, from: bank._min.postedOn, to: bank._max.postedOn },
    };
  }
}
