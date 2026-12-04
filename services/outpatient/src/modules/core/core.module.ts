import { Global, Module } from '@nestjs/common';
import { BookingService } from './booking.service';
import { HospitalClock } from './hospital-clock.service';
import { SlotEngine } from './slot-engine.service';

/** Shared by every feature module: hospital time and the slot engine. */
@Global()
@Module({
  providers: [HospitalClock, SlotEngine, BookingService],
  exports: [HospitalClock, SlotEngine, BookingService],
})
export class CoreModule {}
