import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DEV_JWT_SECRET } from '../src/config/env.validation';
import { PrismaService } from '../src/prisma/prisma.service';

// Set the environment BEFORE the app modules are loaded
Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT: '3999',
  SERVICE_NAME: 'e2e-service',
  API_PREFIX: 'api/v1/e2e',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/none',
  JWT_SECRET: DEV_JWT_SECRET,
  CORS_ORIGIN: 'http://localhost:5173',
});

describe('platform-service (end to end, no database)', () => {
  let app: INestApplication;
  const base = '/api/v1/e2e';

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/setup-app.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        $queryRaw: async () => [{ ok: 1 }],
        $disconnect: async () => undefined,
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function token(permissions: string[]): Promise<string> {
    const res = await request(app.getHttpServer())
      .post(`${base}/dev/token`)
      .send({ permissions })
      .expect(201);
    return res.body.accessToken as string;
  }

  it('GET /health is public and returns ok', async () => {
    const res = await request(app.getHttpServer())
      .get(`${base}/health`)
      .expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      database: 'up',
      service: 'e2e-service',
    });
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('a protected route answers 401 in the standard error body without a token', async () => {
    const res = await request(app.getHttpServer())
      .get(`${base}/auth/me`)
      .set('X-Request-Id', 'abc-123')
      .expect(401);
    expect(res.body).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHENTICATED',
      correlationId: 'abc-123',
    });
  });

  it('answers 403 when the permission is missing', async () => {
    const res = await request(app.getHttpServer())
      .get(`${base}/staff`)
      .set('Authorization', `Bearer ${await token(['platform.user.read'])}`)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(res.body.details.missing).toEqual(['platform.staff.read']);
  });

  it('answers 400 VALIDATION_FAILED for a bad body, before any database work', async () => {
    const res = await request(app.getHttpServer())
      .post(`${base}/staff`)
      .set('Authorization', `Bearer ${await token(['platform.staff.write'])}`)
      .set('Idempotency-Key', 'k1')
      .send({ fullNameAr: '', staffType: 'SURGEON', extra: 1 })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  it('answers 400 for a path id that is not a UUID', async () => {
    const res = await request(app.getHttpServer())
      .get(`${base}/staff/123`)
      .set('Authorization', `Bearer ${await token(['platform.staff.read'])}`)
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('login validates its body and is public', async () => {
    const res = await request(app.getHttpServer())
      .post(`${base}/auth/login`)
      .send({ username: 'admin' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('serves Swagger JSON at /docs-json', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    expect(res.body.paths[`${base}/health`]).toBeDefined();
    expect(res.body.paths[`${base}/auth/login`]).toBeDefined();
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(50);
  });
});
