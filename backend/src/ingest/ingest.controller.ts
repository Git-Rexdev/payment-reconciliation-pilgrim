import { BadRequestException, Controller, Get, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { IngestService, type ImportSummary } from './ingest.service.js';

/** The parts of a multer file this controller uses. */
interface MulterFile {
  originalname: string;
  buffer: Buffer;
}

const MAX_FILES = 20;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

@Controller('imports')
export class IngestController {
  constructor(private readonly ingest: IngestService) {}

  /** multipart/form-data with one or more CSV files in the "files" field. */
  @Post()
  @UseInterceptors(FilesInterceptor('files', MAX_FILES, { limits: { fileSize: MAX_FILE_BYTES } }))
  async upload(@UploadedFiles() files: MulterFile[] | undefined): Promise<ImportSummary> {
    if (!files?.length) {
      throw new BadRequestException('Attach one or more CSV files in the "files" field');
    }
    return this.ingest.importFiles(
      files.map((file) => ({ filename: file.originalname, content: file.buffer })),
      'upload',
    );
  }

  @Get()
  list() {
    return this.ingest.listBatches();
  }

  @Get('summary')
  summary() {
    return this.ingest.dataSummary();
  }
}
