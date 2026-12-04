import { Controller, Get, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/auth.decorators';
import { EnvVars } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Service health',
    description:
      'Public. Returns 200 when the service and its database answer, 503 otherwise.',
  })
  @ApiOkResponse({
    schema: {
      example: {
        status: 'ok',
        service: 'inventory-service',
        database: 'up',
        time: '2026-12-02T10:00:00.000Z',
      },
    },
  })
  async check() {
    const service = this.config.get('SERVICE_NAME', { infer: true });
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new HttpException(
        {
          message: 'Database is not reachable',
          details: { service, database: 'down' },
        },
        503,
      );
    }
    return {
      status: 'ok',
      service,
      database: 'up',
      time: new Date().toISOString(),
    };
  }
}
