import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { PHONE_REGEX, ToBoolean, Trim } from '../../../common/utils/transform';
import { StaffType } from '../../../generated/prisma/client';

export class CreateStaffDto {
  @ApiProperty({ example: 'د. سارة محمود', maxLength: 200 })
  @Trim()
  @IsString()
  @Length(2, 200)
  fullNameAr!: string;

  @ApiPropertyOptional({ example: 'Dr. Sara Mahmoud', maxLength: 200 })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 200)
  fullNameEn?: string;

  @ApiProperty({ enum: StaffType, example: StaffType.DOCTOR })
  @IsEnum(StaffType)
  staffType!: StaffType;

  @ApiPropertyOptional({
    example: 'EMS-12345',
    description: 'Professional licence number',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 50)
  licenseNo?: string;

  @ApiPropertyOptional({
    example: '+201000000001',
    description: 'Digits with optional leading +',
  })
  @Trim()
  @IsOptional()
  @Matches(PHONE_REGEX, {
    message: 'phone must be 7 to 15 digits with an optional leading +',
  })
  phone?: string;
}

export class UpdateStaffDto {
  @ApiPropertyOptional({ example: 'د. سارة محمود علي' })
  @Trim()
  @ValidateIf((o: UpdateStaffDto) => o.fullNameAr !== undefined)
  @IsString()
  @Length(2, 200)
  fullNameAr?: string;

  @ApiPropertyOptional({
    example: 'Dr. Sara Mahmoud Ali',
    nullable: true,
    description: 'Send null to clear',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 200)
  fullNameEn?: string | null;

  @ApiPropertyOptional({ enum: StaffType })
  @ValidateIf((o: UpdateStaffDto) => o.staffType !== undefined)
  @IsEnum(StaffType)
  staffType?: StaffType;

  @ApiPropertyOptional({
    example: 'EMS-12345',
    nullable: true,
    description: 'Send null to clear',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 50)
  licenseNo?: string | null;

  @ApiPropertyOptional({
    example: '+201000000002',
    nullable: true,
    description: 'Send null to clear',
  })
  @Trim()
  @IsOptional()
  @Matches(PHONE_REGEX, {
    message: 'phone must be 7 to 15 digits with an optional leading +',
  })
  phone?: string | null;

  @ApiProperty({
    example: 1,
    description:
      'Current version of the record (409 VERSION_STALE if it changed)',
  })
  @IsInt()
  @Min(1)
  version!: number;
}

export class VersionDto {
  @ApiProperty({
    example: 1,
    description:
      'Current version of the record (409 VERSION_STALE if it changed)',
  })
  @IsInt()
  @Min(1)
  version!: number;
}

export class StaffQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Search in Arabic name, English name, licence number and phone',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  q?: string;

  @ApiPropertyOptional({ enum: StaffType })
  @IsOptional()
  @IsEnum(StaffType)
  staffType?: StaffType;

  @ApiPropertyOptional({ type: Boolean })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class StaffResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() fullNameAr!: string;
  @ApiProperty({ nullable: true, type: String }) fullNameEn!: string | null;
  @ApiProperty({ enum: StaffType }) staffType!: StaffType;
  @ApiProperty({ nullable: true, type: String }) licenseNo!: string | null;
  @ApiProperty({ nullable: true, type: String }) phone!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({
    description: 'True when a login account exists for this staff member',
  })
  hasUserAccount!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty({ description: 'Send this back as "version" when updating' })
  version!: number;
}

export class StaffPageDto {
  @ApiProperty({ type: [StaffResponseDto] }) items!: StaffResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
