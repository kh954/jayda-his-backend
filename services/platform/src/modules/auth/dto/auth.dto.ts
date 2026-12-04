import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';
import { StaffType, UserStatus } from '../../../generated/prisma/client';

export class LoginDto {
  @ApiProperty({ example: 'admin' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @Length(1, 50)
  username!: string;

  @ApiProperty({ example: 'Platform@2026' })
  @IsString()
  @Length(1, 128)
  password!: string;
}

export class RefreshDto {
  @ApiProperty({
    description:
      'The refreshToken returned by login or by the previous refresh',
  })
  @IsString()
  @Length(20, 200)
  refreshToken!: string;
}

export class LogoutDto {
  @ApiPropertyOptional({
    description:
      'Refresh token of this device. Optional when allDevices is true',
  })
  @IsOptional()
  @IsString()
  @Length(20, 200)
  refreshToken?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Revoke every refresh token of the current user',
  })
  @IsOptional()
  @IsBoolean()
  allDevices?: boolean;
}

export class ChangePasswordDto {
  @ApiProperty({ example: 'Platform@2026' })
  @IsString()
  @Length(1, 128)
  currentPassword!: string;

  @ApiProperty({
    example: 'Platform@2027',
    description:
      '8 to 128 characters, a letter and a digit, not the username, different from the current one',
  })
  @IsString()
  @Length(8, 128)
  newPassword!: string;
}

export class SessionUserDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() username!: string;
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty() staffNameAr!: string;
  @ApiProperty({ nullable: true, type: String }) staffNameEn!: string | null;
  @ApiProperty({ enum: StaffType }) staffType!: StaffType;
  @ApiProperty({ enum: UserStatus }) status!: UserStatus;
  @ApiProperty({ type: [String] }) roles!: string[];
  @ApiProperty({ type: [String] }) permissions!: string[];
  @ApiProperty({ nullable: true, type: String }) lastLoginAt!: string | null;
}

export class TokenResponseDto {
  @ApiProperty({
    description:
      'JWT (HS256) with claims sub, staffId, roles, permissions, exp. Accepted by every service',
  })
  accessToken!: string;
  @ApiProperty({ example: 'Bearer' }) tokenType!: string;
  @ApiProperty({
    example: 3600,
    description: 'Seconds until the access token expires',
  })
  expiresIn!: number;
  @ApiProperty({
    description:
      'Opaque token. Store it safely; each refresh returns a new one and the old one stops working',
  })
  refreshToken!: string;
  @ApiProperty() refreshExpiresAt!: string;
  @ApiProperty({ type: SessionUserDto }) user!: SessionUserDto;
}
