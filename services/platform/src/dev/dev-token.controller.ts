import { Body, Controller, NotFoundException, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Public } from '../common/decorators/auth.decorators';
import { SEED_IDS } from '../common/seed-ids';
import { EnvVars } from '../config/env.validation';

export class DevTokenDto {
  @ApiProperty({
    example: ['example.read'],
    description: 'Permission codes to put in the token',
  })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissions!: string[];

  @ApiPropertyOptional({ example: ['ADMIN'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roles?: string[];

  @ApiPropertyOptional({
    description: 'Optional. Defaults to the seed admin user',
    example: SEED_IDS.userAdmin001,
  })
  @IsOptional()
  @IsUUID()
  sub?: string;

  @ApiPropertyOptional({
    description: 'Optional. Defaults to the seed admin staff',
    example: SEED_IDS.staffAdmin001,
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}

/** DEVELOPMENT ONLY. Registered only when NODE_ENV=development (see app.module.ts) and double-checked here. */
@ApiTags('Development')
@Controller('dev')
export class DevTokenController {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  @Public()
  @Post('token')
  @ApiOperation({
    summary: 'DEV ONLY: get a test token with the permissions you ask for',
  })
  async issue(@Body() dto: DevTokenDto) {
    if (this.config.get('NODE_ENV', { infer: true }) !== 'development')
      throw new NotFoundException();
    const accessToken = await this.jwt.signAsync({
      sub: dto.sub ?? SEED_IDS.userAdmin001,
      staffId: dto.staffId ?? SEED_IDS.staffAdmin001,
      roles: dto.roles ?? ['DEV'],
      permissions: dto.permissions,
    });
    return { accessToken, tokenType: 'Bearer', expiresIn: '8h' };
  }
}
