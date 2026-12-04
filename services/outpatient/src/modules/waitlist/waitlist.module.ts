import { Module } from '@nestjs/common';
import { RemindersService } from './reminders.service';
import { RemindersController, WaitlistController } from './waitlist.controller';
import { WaitlistService } from './waitlist.service';

@Module({
  controllers: [WaitlistController, RemindersController],
  providers: [WaitlistService, RemindersService],
})
export class WaitlistModule {}
