import { Module } from '@nestjs/common';
import {
  AppointmentTypesController,
  ClinicsController,
  SpecialtiesController,
} from './clinic-setup.controller';
import { ClinicSetupService } from './clinic-setup.service';

@Module({
  controllers: [
    SpecialtiesController,
    ClinicsController,
    AppointmentTypesController,
  ],
  providers: [ClinicSetupService],
})
export class ClinicSetupModule {}
