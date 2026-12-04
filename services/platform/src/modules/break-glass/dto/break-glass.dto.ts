import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ToBoolean, Trim } from '../../../common/utils/transform';

export class CreateBreakGlassDto {
  @ApiProperty({
    format: 'uuid',
    example: '647134ff-e67a-47cc-b7f6-68283137ed80',
    description: 'access.patient id (not checked in this phase)',
  })
  @IsUUID()
  patientId!: string;

  @ApiProperty({
    example:
      'Emergency C-section at night, the attending doctor is not reachable',
    description: 'At least 20 characters. Reviewed afterwards',
  })
  @Trim()
  @IsString()
  @Length(20, 1000)
  reason!: string;

  @ApiProperty({
    example: 60,
    minimum: 5,
    description: 'Minutes. Maximum is BREAK_GLASS_MAX_MINUTES (default 240)',
  })
  @IsInt()
  @Min(5)
  @Max(1440)
  durationMinutes!: number;
}

export class ReviewBreakGlassDto {
  @ApiProperty({ example: 'Justified: emergency confirmed with the OR log' })
  @Trim()
  @IsString()
  @Length(3, 1000)
  note!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class BreakGlassQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ type: Boolean, description: 'true = not yet expired' })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'false = waiting for review',
  })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  reviewed?: boolean;
}

export class BreakGlassCheckQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  patientId!: string;
}

export class BreakGlassResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() username!: string;
  @ApiProperty({ format: 'uuid' }) patientId!: string;
  @ApiProperty() reason!: string;
  @ApiProperty() grantedAt!: string;
  @ApiProperty() expiresAt!: string;
  @ApiProperty({ description: 'True while the grant has not expired' })
  active!: boolean;
  @ApiProperty({ nullable: true, type: String }) reviewedBy!: string | null;
  @ApiProperty({ nullable: true, type: String }) reviewedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) reviewNote!: string | null;
  @ApiProperty() version!: number;
}

export class BreakGlassPageDto {
  @ApiProperty({ type: [BreakGlassResponseDto] })
  items!: BreakGlassResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class BreakGlassCheckResponseDto {
  @ApiProperty() granted!: boolean;
  @ApiProperty({ nullable: true, type: String }) grantId!: string | null;
  @ApiProperty({ nullable: true, type: String }) expiresAt!: string | null;
}

export class EndBreakGlassDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}
