import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { Trim } from '../../../common/utils/transform';

export class AuditQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'appointment' })
  @IsOptional()
  @Matches(/^[a-z][a-z0-9_]{1,59}$/)
  resourceType?: string;

  @ApiPropertyOptional({ example: '2050c0f5-8222-4471-abd5-55d1db35f01b' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  resourceId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorUserId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Everything done on one patient (who looked at what)',
  })
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ example: 'APPOINTMENT_BOOKED' })
  @IsOptional()
  @Matches(/^[A-Z][A-Z0-9_]{1,59}$/)
  action?: string;

  @ApiPropertyOptional({ enum: ['SUCCESS', 'DENIED', 'FAILED'] })
  @IsOptional()
  @IsIn(['SUCCESS', 'DENIED', 'FAILED'])
  outcome?: string;

  @ApiPropertyOptional({ example: '2026-12-01T00:00:00.000Z' })
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.999Z' })
  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;
}

export class AuditEventResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() at!: string;
  @ApiProperty({ nullable: true, type: String }) actorUserId!: string | null;
  @ApiProperty({ nullable: true, type: String }) actorRole!: string | null;
  @ApiProperty() action!: string;
  @ApiProperty() resourceType!: string;
  @ApiProperty({ nullable: true, type: String }) resourceId!: string | null;
  @ApiProperty({ nullable: true, type: String }) patientId!: string | null;
  @ApiProperty({ nullable: true, type: String }) ip!: string | null;
  @ApiProperty() outcome!: string;
  @ApiProperty({ nullable: true, type: String }) detailHash!: string | null;
  @ApiProperty({ nullable: true, type: String }) prevHash!: string | null;
  @ApiProperty() hash!: string;
}

export class AuditPageDto {
  @ApiProperty({ type: [AuditEventResponseDto] })
  items!: AuditEventResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class ChainBreakDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() at!: string;
  @ApiProperty({ enum: ['HASH_MISMATCH', 'PREV_HASH_MISMATCH'] })
  problem!: string;
}

export class AuditVerifyResponseDto {
  @ApiProperty({
    description:
      'True when every row matches its hash and links to the row before it',
  })
  valid!: boolean;
  @ApiProperty() checked!: number;
  @ApiProperty({
    type: [ChainBreakDto],
    description: 'First problems found (at most 20)',
  })
  breaks!: ChainBreakDto[];
  @ApiProperty() verifiedAt!: string;
}
