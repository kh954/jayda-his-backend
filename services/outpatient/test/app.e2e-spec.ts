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
  HOSPITAL_TIMEZONE: 'Africa/Cairo',
  API_PREFIX: 'api/v1/e2e',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/none',
  JWT_SECRET: DEV_JWT_SECRET,
  CORS_ORIGIN: 'http://localhost:5173',
});

describe('Outpatient app (end to end, no database)', () => {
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
      .get(`${base}/clinics`)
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
      .post(`${base}/clinics`)
      .set('Authorization', `Bearer ${await token(['outpatient.clinic.read'])}`)
      .set('Idempotency-Key', 'e2e-1')
      .send({
        specialtyId: '068fd282-5e8a-4ac2-ade8-1b8eaf92255e',
        nameAr: 'عيادة',
        defaultSlotMinutes: 15,
      })
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('answers 400 VALIDATION_FAILED for a bad body (unknown fields are refused)', async () => {
    const res = await request(app.getHttpServer())
      .post(`${base}/appointments`)
      .set(
        'Authorization',
        `Bearer ${await token(['outpatient.appointment.write'])}`,
      )
      .set('Idempotency-Key', 'e2e-2')
      .send({ slotId: 'not-a-uuid', extra: 1 })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  it('answers 400 for a bad UUID in the path', async () => {
    const res = await request(app.getHttpServer())
      .get(`${base}/appointments/123`)
      .set(
        'Authorization',
        `Bearer ${await token(['outpatient.appointment.read'])}`,
      )
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('answers 422 BUSINESS_RULE with a reason', async () => {
    const res = await request(app.getHttpServer())
      .post(`${base}/slots/generate`)
      .set('Authorization', `Bearer ${await token(['outpatient.slot.write'])}`)
      .send({ from: '2020-01-01', to: '2020-01-05' })
      .expect(422);
    expect(res.body).toMatchObject({
      code: 'BUSINESS_RULE',
      reason: 'DATE_IN_PAST',
    });
  });

  it('serves Swagger JSON at /docs-json', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    expect(res.body.paths[`${base}/health`]).toBeDefined();
    expect(res.body.paths[`${base}/appointments`]).toBeDefined();
    expect(res.body.paths[`${base}/queue/display`]).toBeDefined();
  });
});
