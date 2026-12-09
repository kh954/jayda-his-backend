import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, IsUUID, Matches, Max, Min, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { Trim } from '../../../common/utils/transform';
import { CoupleStatus } from '../../../generated/prisma/client';

export class CreateCoupleDto {
  @ApiProperty({ description: 'The wife. Must be a FEMALE patient.' })
  @IsUUID()
  femalePatientId!: string;

  @ApiProperty({ description: 'The husband. Must be a MALE patient.' })
  @IsUUID()
  malePatientId!: string;

  @ApiPropertyOptional({ example: '2018-06-01', description: 'YYYY-MM-DD, not in the future' })
  @IsOptional()
  @Trim()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'marriageDate must look like YYYY-MM-DD' })
  marriageDate?: string;

  @ApiPropertyOptional({ example: 3, description: 'Years of infertility (whole years)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  infertilityYears?: number;
}

/** Only these can change. To change a partner, end this couple (INACTIVE) and create a new one. */
export class UpdateCoupleDto {
  @ApiPropertyOptional({ nullable: true, example: '2018-06-01' })
  @IsOptional()
  @Trim()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'marriageDate must look like YYYY-MM-DD' })
  marriageDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  infertilityYears?: number | null;

  @ApiPropertyOptional({ enum: CoupleStatus })
  @ValidateIf((o: UpdateCoupleDto) => o.status !== undefined)
  @IsEnum(CoupleStatus)
  status?: CoupleStatus;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class CoupleQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Couples where this patient is the wife or the husband' })
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ enum: CoupleStatus })
  @IsOptional()
  @IsEnum(CoupleStatus)
  status?: CoupleStatus;
}

export class CoupleResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() femalePatientId!: string;
  @ApiProperty() malePatientId!: string;
  @ApiProperty({ type: String, nullable: true, example: '2018-06-01' }) marriageDate!: string | null;
  @ApiProperty({ type: Number, nullable: true }) infertilityYears!: number | null;
  @ApiProperty({ enum: CoupleStatus }) status!: CoupleStatus;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class CouplePageDto {
  @ApiProperty({ type: [CoupleResponseDto] }) items!: CoupleResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
