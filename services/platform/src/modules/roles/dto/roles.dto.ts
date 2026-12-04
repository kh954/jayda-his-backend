import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ToBoolean, Trim } from '../../../common/utils/transform';

/** service.resource.action, lower case, resource may use kebab-case. Example: clinical.note.write */
export const PERMISSION_CODE_REGEX = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*){2,3}$/;
export const ROLE_CODE_REGEX = /^[A-Z][A-Z0-9_]{1,49}$/;

export class CreatePermissionDto {
  @ApiProperty({
    example: 'clinical.note.write',
    description: 'service.resource.action in lower case',
  })
  @Matches(PERMISSION_CODE_REGEX, {
    message: 'code must look like service.resource.action (lower case)',
  })
  code!: string;

  @ApiPropertyOptional({ example: 'Write clinical notes' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 200)
  description?: string;
}

export class PermissionQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Search in code and description, e.g. "inventory."',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  q?: string;
}

export class PermissionResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
  @ApiProperty() createdAt!: string;
}

export class PermissionPageDto {
  @ApiProperty({ type: [PermissionResponseDto] })
  items!: PermissionResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class CreateRoleDto {
  @ApiProperty({ example: 'WARD_NURSE', description: 'UPPER_SNAKE, unique' })
  @Matches(ROLE_CODE_REGEX, {
    message: 'code must be UPPER_SNAKE (2 to 50 characters)',
  })
  code!: string;

  @ApiProperty({ example: 'Ward nurse' })
  @Trim()
  @IsString()
  @Length(2, 100)
  name!: string;

  @ApiPropertyOptional({ example: 'Nurses working on the in-patient wards' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  description?: string;

  @ApiPropertyOptional({
    example: ['platform.staff.read'],
    description: 'Existing permission codes',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @Matches(PERMISSION_CODE_REGEX, {
    each: true,
    message: 'each permission code must look like service.resource.action',
  })
  permissionCodes?: string[];
}

export class UpdateRoleDto {
  @ApiPropertyOptional({ example: 'Ward nurse (in-patient)' })
  @Trim()
  @ValidateIf((o: UpdateRoleDto) => o.name !== undefined)
  @IsString()
  @Length(2, 100)
  name?: string;

  @ApiPropertyOptional({
    example: 'Updated description',
    nullable: true,
    description: 'Send null to clear',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  description?: string | null;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class SetRolePermissionsDto {
  @ApiProperty({
    example: ['platform.staff.read', 'platform.user.read'],
    description:
      'The COMPLETE new list. Codes not listed are removed from the role',
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @Matches(PERMISSION_CODE_REGEX, {
    each: true,
    message: 'each permission code must look like service.resource.action',
  })
  permissionCodes!: string[];

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class RoleQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search in code and name' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  q?: string;

  @ApiPropertyOptional({ type: Boolean })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class RoleResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
  @ApiProperty({ description: 'System roles cannot be deactivated' })
  system!: boolean;
  @ApiProperty() active!: boolean;
  @ApiProperty({ type: [String] }) permissions!: string[];
  @ApiProperty({ description: 'Number of user accounts holding this role' })
  userCount!: number;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class RolePageDto {
  @ApiProperty({ type: [RoleResponseDto] }) items!: RoleResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
