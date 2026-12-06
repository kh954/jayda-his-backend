import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module';
import { BedBoardController } from './bed-board.controller';
import { BedBoardService } from './bed-board.service';

@Module({ imports: [CoreModule], controllers: [BedBoardController], providers: [BedBoardService] })
export class BedBoardModule {}
