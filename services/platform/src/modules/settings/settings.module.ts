import { Module } from '@nestjs/common';
import {
  ReferenceCodesController,
  SettingsController,
} from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  controllers: [SettingsController, ReferenceCodesController],
  providers: [SettingsService],
})
export class SettingsModule {}
