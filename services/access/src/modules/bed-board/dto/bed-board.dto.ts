import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { BedStatus, RoomUnit } from '../../../generated/prisma/client';

export class BedBoardQueryDto {
  @ApiPropertyOptional({ enum: RoomUnit })
  @IsOptional()
  @IsEnum(RoomUnit)
  unit?: RoomUnit;

  @ApiPropertyOptional({ enum: BedStatus, description: 'Only beds in this status (rooms without such a bed are left out)' })
  @IsOptional()
  @IsEnum(BedStatus)
  status?: BedStatus;

  @ApiPropertyOptional({ description: 'Only this room' })
  @IsOptional()
  @IsUUID()
  roomId?: string;
}

export class ChangeBedStatusDto {
  @ApiProperty({ enum: BedStatus, example: 'CLEANING' })
  @IsEnum(BedStatus)
  status!: BedStatus;

  @ApiProperty({ example: 1, description: 'The bed version you last read' })
  @IsInt()
  @Min(1)
  version!: number;
}

export class OccupantDto {
  @ApiProperty() stayId!: string;
  @ApiProperty() visitId!: string;
  @ApiProperty() patientId!: string;
  @ApiProperty() mrn!: string;
  @ApiProperty() fullNameAr!: string;
  @ApiProperty({ description: 'When the patient took this bed' }) since!: string;
}

export class BoardBedDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty({ enum: BedStatus }) status!: BedStatus;
  @ApiProperty() version!: number;
  @ApiProperty({ type: OccupantDto, nullable: true }) occupant!: OccupantDto | null;
}

export class BoardRoomDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty({ type: Number, nullable: true }) floor!: number | null;
  @ApiProperty({ enum: RoomUnit }) unit!: RoomUnit;
  @ApiProperty() roomTypeName!: string;
  @ApiProperty({ type: [BoardBedDto] }) beds!: BoardBedDto[];
}

export class BedBoardResponseDto {
  @ApiProperty({ description: 'ISO 8601 UTC time this picture was taken' }) generatedAt!: string;
  @ApiProperty({ example: { VACANT: 3, OCCUPIED: 1, AWAITING_EXIT: 0, CLEANING: 0, BLOCKED: 0, total: 4 }, description: 'Bed counts by status (of the beds shown)' })
  summary!: Record<string, number>;
  @ApiProperty({ type: [BoardRoomDto] }) rooms!: BoardRoomDto[];
}

export class BedHistoryItemDto {
  @ApiProperty({ enum: BedStatus }) status!: BedStatus;
  @ApiProperty() at!: string;
  @ApiProperty({ type: String, nullable: true }) byUserId!: string | null;
}
