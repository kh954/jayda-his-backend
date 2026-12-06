import { Module } from '@nestjs/common';
import { BedStatusService } from './bed-status.service';

/** Shared domain helpers used by more than one feature module. */
@Module({ providers: [BedStatusService], exports: [BedStatusService] })
export class CoreModule {}
