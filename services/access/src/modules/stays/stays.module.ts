import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module';
import { StaysController } from './stays.controller';
import { StaysService } from './stays.service';

@Module({ imports: [CoreModule], controllers: [StaysController], providers: [StaysService] })
export class StaysModule {}
