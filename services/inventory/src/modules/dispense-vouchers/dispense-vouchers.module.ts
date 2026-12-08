import { Module } from '@nestjs/common';
import { StockModule } from '../stock/stock.module';
import { DispenseVouchersController } from './dispense-vouchers.controller';
import { DispenseVouchersService } from './dispense-vouchers.service';

@Module({
  imports: [StockModule],
  controllers: [DispenseVouchersController],
  providers: [DispenseVouchersService],
})
export class DispenseVouchersModule {}
