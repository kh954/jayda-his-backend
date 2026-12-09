import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { Trim } from '../../../common/utils/transform';
import { BedStatus, RoomUnit } from '../../../generated/prisma/client';

const version = () => ApiProperty({ example: 1, description: 'The version you last read (409 VERSION_STALE if it changed)' });

// ----- room types -----
export class CreateRoomTypeDto {
  @ApiProperty({ example: 'Ward' })
  @Trim()
  @IsString()
  @Length(1, 100)
  name!: string;

  @ApiPropertyOptional({ example: 'REGULAR', description: 'Free text for now: the PDF lists `level` without a type' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(50)
  level?: string;

  @ApiPropertyOptional({ description: 'Billing price tier (soft reference, not checked in this phase)' })
  @IsOptional()
  @IsUUID()
  priceTierId?: string;
}

export class UpdateRoomTypeDto {
  @ApiPropertyOptional()
  @Trim()
  @ValidateIf((o: UpdateRoomTypeDto) => o.name !== undefined)
  @IsString()
  @Length(1, 100)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(50)
  level?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  priceTierId?: string | null;

  @version()
  @IsInt()
  @Min(1)
  version!: number;
}

export class RoomTypeResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) level!: string | null;
  @ApiProperty({ type: String, nullable: true }) priceTierId!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

// ----- rooms -----
export class CreateRoomDto {
  @ApiProperty({ example: '101', description: 'Unique room code' })
  @Trim()
  @IsString()
  @Length(1, 30)
  code!: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(-5)
  @Max(100)
  floor?: number;

  @ApiProperty()
  @IsUUID()
  roomTypeId!: string;

  @ApiProperty({ enum: RoomUnit })
  @IsEnum(RoomUnit)
  unit!: RoomUnit;
}

export class UpdateRoomDto {
  @ApiPropertyOptional()
  @Trim()
  @ValidateIf((o: UpdateRoomDto) => o.code !== undefined)
  @IsString()
  @Length(1, 30)
  code?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(-5)
  @Max(100)
  floor?: number | null;

  @ApiPropertyOptional()
  @ValidateIf((o: UpdateRoomDto) => o.roomTypeId !== undefined)
  @IsUUID()
  roomTypeId?: string;

  @ApiPropertyOptional({ enum: RoomUnit })
  @ValidateIf((o: UpdateRoomDto) => o.unit !== undefined)
  @IsEnum(RoomUnit)
  unit?: RoomUnit;

  @version()
  @IsInt()
  @Min(1)
  version!: number;
}

export class RoomQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Part of the room code' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(30)
  q?: string;

  @ApiPropertyOptional({ enum: RoomUnit })
  @IsOptional()
  @IsEnum(RoomUnit)
  unit?: RoomUnit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  roomTypeId?: string;
}

// ----- beds -----
export class CreateBedDto {
  @ApiProperty({ example: 'A', description: 'Unique inside its room' })
  @Trim()
  @IsString()
  @Length(1, 30)
  code!: string;
}

export class UpdateBedDto {
  @ApiProperty({ example: 'B' })
  @Trim()
  @IsString()
  @Length(1, 30)
  code!: string;

  @version()
  @IsInt()
  @Min(1)
  version!: number;
}

export class BedResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() roomId!: string;
  @ApiProperty() code!: string;
  @ApiProperty({ enum: BedStatus }) status!: BedStatus;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class RoomResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty({ type: Number, nullable: true }) floor!: number | null;
  @ApiProperty({ enum: RoomUnit }) unit!: RoomUnit;
  @ApiProperty() roomTypeId!: string;
  @ApiProperty({ description: 'Name of the room type' }) roomTypeName!: string;
  @ApiProperty({ type: [BedResponseDto] }) beds!: BedResponseDto[];
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class RoomPageDto {
  @ApiProperty({ type: [RoomResponseDto] }) items!: RoomResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
