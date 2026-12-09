import { Module } from '@nestjs/common';
import { PatientMergeController } from './patient-merge.controller';
import { PatientMergeService } from './patient-merge.service';

@Module({ controllers: [PatientMergeController], providers: [PatientMergeService] })
export class PatientMergeModule {}
