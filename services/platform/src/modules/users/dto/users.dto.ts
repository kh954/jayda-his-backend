import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { Trim } from '../../../common/utils/transform';
import { StaffType, UserStatus } from '../../../generated/prisma/client';
import { ROLE_CODE_REGEX } from '../../roles/dto/roles.dto';

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,49}$/;
const lower = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );

export class CreateUserDto {
  @ApiProperty({
    format: 'uuid',
    example: '2050c0f5-8222-4471-abd5-55d1db35f01b',
    description: 'Existing active staff member without a login yet',
  })
  @IsUUID()
  staffId!: string;

  @ApiProperty({
    example: 'dr.sara',
    description:
      '3 to 50 characters: letters, digits, dot, dash, underscore. Stored in lower case',
  })
  @lower()
  @Matches(USERNAME_REGEX, {
    message:
      'username must be 3 to 50 characters: a-z, 0-9, dot, dash, underscore, starting with a letter or digit',
  })
  username!: string;

  @ApiProperty({
    example: 'Welcome2026',
    description:
      '8 to 128 characters with at least one letter and one digit, must not contain the username',
  })
  @IsString()
  @Length(8, 128)
  password!: string;

  @ApiPropertyOptional({
    example: ['DOCTOR'],
    description: 'Active role codes',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @Matches(ROLE_CODE_REGEX, {
    each: true,
    message: 'each role code must be UPPER_SNAKE',
  })
  roleCodes?: string[];
}

export class SetUserStatusDto {
  @ApiProperty({
    enum: UserStatus,
    example: UserStatus.ACTIVE,
    description:
      'ACTIVE unlocks or re-enables. LOCKED / DISABLED end all sessions',
  })
  @IsEnum(UserStatus)
  status!: UserStatus;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'NewStart2026' })
  @IsString()
  @Length(8, 128)
  newPassword!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class SetUserRolesDto {
  @ApiProperty({
    example: ['DOCTOR', 'CLERK'],
    description: 'The COMPLETE new list of role codes',
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @Matches(ROLE_CODE_REGEX, {
    each: true,
    message: 'each role code must be UPPER_SNAKE',
  })
  roleCodes!: string[];

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class UserQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search in username and staff name' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  q?: string;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ example: 'DOCTOR' })
  @IsOptional()
  @Matches(ROLE_CODE_REGEX)
  roleCode?: string;
}

export class UserResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty() staffNameAr!: string;
  @ApiProperty({ enum: StaffType }) staffType!: StaffType;
  @ApiProperty() staffActive!: boolean;
  @ApiProperty() username!: string;
  @ApiProperty({ enum: UserStatus }) status!: UserStatus;
  @ApiProperty() mfaEnabled!: boolean;
  @ApiProperty({ type: [String] }) roles!: string[];
  @ApiProperty({ nullable: true, type: String }) lastLoginAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class UserPageDto {
  @ApiProperty({ type: [UserResponseDto] }) items!: UserResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
