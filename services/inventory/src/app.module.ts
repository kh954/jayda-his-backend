import 'dotenv/config'; // load .env BEFORE the line below reads NODE_ENV
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from './common/common.module';
import { validateEnv } from './config/env.validation';
import { DevModule } from './dev/dev.module';
import { HealthModule } from './health/health.module';
import { DispenseVouchersModule } from './modules/dispense-vouchers/dispense-vouchers.module';
import { GoodsReceiptsModule } from './modules/goods-receipts/goods-receipts.module';
import { ItemsModule } from './modules/items/items.module';
import { StockAdjustmentsModule } from './modules/stock-adjustments/stock-adjustments.module';
import { StockModule } from './modules/stock/stock.module';
import { StoresModule } from './modules/stores/stores.module';
import { PrismaModule } from './prisma/prisma.module';

// The development token route exists ONLY when NODE_ENV=development.
const devOnly = process.env.NODE_ENV === 'development' ? [DevModule] : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    CommonModule,
    HealthModule,
    ...devOnly,
    ItemsModule,
    StoresModule,
    StockModule,
    GoodsReceiptsModule,
    StockAdjustmentsModule,
    DispenseVouchersModule,
  ],
})
export class AppModule {}
