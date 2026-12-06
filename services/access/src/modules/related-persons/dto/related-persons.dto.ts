import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Min, ValidateIf } from 'class-validator';
import { PHONE_REGEX, Trim } from '../../../common/utils/transform';
import { RelatedPersonRelation } from '../../../generated/prisma/client';

export class CreateRelatedPersonDto {
  @ApiProperty({ enum: RelatedPersonRelation })
  @IsEnum(RelatedPersonRelation)
  relation!: RelatedPersonRelation;

  @ApiProperty({ example: 'أحمد محمود' })
  @Trim()
  @IsString()
  @Length(1, 200)
  fullName!: string;

  @ApiPropertyOptional({ example: '28501010100123' })
  @IsOptional()
  @Trim()
  @Matches(/^\d{14}$/, { message: 'nationalId must be exactly 14 digits' })
  nationalId?: string;

  @ApiPropertyOptional({ example: '01000000009' })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'phone must be 7 to 15 digits with an optional leading +' })
  phone?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isGuarantor?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isConsentSignatory?: boolean;

  @ApiPropertyOptional({ description: 'Set when this person is also a patient of the hospital' })
  @IsOptional()
  @IsUUID()
  linkedPatientId?: string;
}

/** Send `version` plus only the fields to change. `null` clears an optional field. */
export class UpdateRelatedPersonDto {
  @ApiPropertyOptional({ enum: RelatedPersonRelation })
  @IsOptional()
  @ValidateIf((o: UpdateRelatedPersonDto) => o.relation !== undefined)
  @IsEnum(RelatedPersonRelation)
  relation?: RelatedPersonRelation;

  @ApiPropertyOptional()
  @Trim()
  @ValidateIf((o: UpdateRelatedPersonDto) => o.fullName !== undefined)
  @IsString()
  @Length(1, 200)
  fullName?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @Matches(/^\d{14}$/, { message: 'nationalId must be exactly 14 digits' })
  nationalId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'phone must be 7 to 15 digits with an optional leading +' })
  phone?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((o: UpdateRelatedPersonDto) => o.isGuarantor !== undefined)
  @IsBoolean()
  isGuarantor?: boolean;

  @ApiPropertyOptional()
  @ValidateIf((o: UpdateRelatedPersonDto) => o.isConsentSignatory !== undefined)
  @IsBoolean()
  isConsentSignatory?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  linkedPatientId?: string | null;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class RelatedPersonResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() patientId!: string;
  @ApiProperty({ enum: RelatedPersonRelation }) relation!: RelatedPersonRelation;
  @ApiProperty() fullName!: string;
  @ApiProperty({ type: String, nullable: true }) nationalId!: string | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty() isGuarantor!: boolean;
  @ApiProperty() isConsentSignatory!: boolean;
  @ApiProperty({ type: String, nullable: true }) linkedPatientId!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}
