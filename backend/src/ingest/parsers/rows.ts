import type { Prisma } from '../../generated/prisma/client.js';

// What each parser produces: the database row minus the bookkeeping columns
// the import service fills in. Typing against Prisma's inputs means a schema
// change that a parser doesn't follow fails to compile.
type SourceRow<T> = Omit<T, 'id' | 'importFileId' | 'sourceLine'>;

export type OrderRow = SourceRow<Prisma.OrderCreateManyInput>;
export type PaymentRow = SourceRow<Prisma.PaymentCreateManyInput>;
export type RefundRow = SourceRow<Prisma.RefundCreateManyInput>;
export type DisputeRow = SourceRow<Prisma.DisputeCreateManyInput>;
export type SettlementLineRow = SourceRow<Prisma.SettlementLineCreateManyInput>;
export type CodRemittanceRow = SourceRow<Prisma.CodRemittanceCreateManyInput>;
export type BankTransactionRow = SourceRow<Prisma.BankTransactionCreateManyInput>;
