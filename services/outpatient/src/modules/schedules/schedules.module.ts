import { Module } from '@nestjs/common';
import { SchedulesController, SlotsController } from './schedules.controller';
import { SchedulesService } from './schedules.service';
import { SlotsService } from './slots.service';

@Module({
  controllers: [SchedulesController, SlotsController],
  providers: [SchedulesService, SlotsService],
})
export class SchedulesModule {}
