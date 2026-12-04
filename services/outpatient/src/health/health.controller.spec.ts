import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HealthController } from './health.controller';

const config = { get: () => 'test-service' } as unknown as ConfigService<
  any,
  true
>;

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const prisma: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    const result = await new HealthController(prisma, config).check();
    expect(result).toMatchObject({
      status: 'ok',
      database: 'up',
      service: 'test-service',
    });
  });

  it('answers 503 when the database is down', async () => {
    const prisma: any = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('down')),
    };
    await expect(
      new HealthController(prisma, config).check(),
    ).rejects.toBeInstanceOf(HttpException);
  });
});
