import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import {
  DocumentsController,
  DocumentTemplatesController,
  PrintJobsController,
} from './documents.controller';
import { DocumentsService } from './documents.service';

@Module({
  imports: [FilesModule],
  controllers: [
    DocumentTemplatesController,
    DocumentsController,
    PrintJobsController,
  ],
  providers: [DocumentsService],
})
export class DocumentsModule {}
