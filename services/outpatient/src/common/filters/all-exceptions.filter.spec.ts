import {
  ArgumentsHost,
  BadRequestException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { businessRule, conflict } from '../errors/app.exception';
import { AllExceptionsFilter } from './all-exceptions.filter';

function run(exception: unknown) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ id: 'req-1' }),
      getResponse: () => ({ status }),
    }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return {
    status: status.mock.calls[0][0] as number,
    body: json.mock.calls[0][0],
  };
}

describe('AllExceptionsFilter', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('maps a business rule error with its reason', () => {
    const { status, body } = run(
      businessRule('INSUFFICIENT_STOCK', 'Not enough stock', { lineId: 'l1' }),
    );
    expect(status).toBe(422);
    expect(body).toMatchObject({
      code: 'BUSINESS_RULE',
      reason: 'INSUFFICIENT_STOCK',
      correlationId: 'req-1',
      details: { lineId: 'l1' },
    });
  });

  it('maps a conflict error', () => {
    const { status, body } = run(conflict('VERSION_STALE', 'Stale version'));
    expect(status).toBe(409);
    expect(body.code).toBe('CONFLICT');
  });

  it('maps validation errors from the ValidationPipe to VALIDATION_FAILED with details', () => {
    const { status, body } = run(
      new BadRequestException(['text must be a string']),
    );
    expect(status).toBe(400);
    expect(body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: ['text must be a string'],
    });
  });

  it('maps unknown routes to NOT_FOUND', () => {
    expect(run(new NotFoundException()).body.code).toBe('NOT_FOUND');
  });

  it('maps a 503 to INTERNAL with reason SERVICE_UNAVAILABLE', () => {
    const { body } = run(new ServiceUnavailableException());
    expect(body).toMatchObject({
      code: 'INTERNAL',
      reason: 'SERVICE_UNAVAILABLE',
    });
  });

  it('maps a Prisma unique violation (P2002) to 409 DUPLICATE', () => {
    const err = Object.assign(new Error('unique'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    const { status, body } = run(err);
    expect(status).toBe(409);
    expect(body).toMatchObject({ code: 'CONFLICT', reason: 'DUPLICATE' });
  });

  it('hides details of unexpected errors', () => {
    const { status, body } = run(new Error('secret database detail'));
    expect(status).toBe(500);
    expect(body.code).toBe('INTERNAL');
    expect(JSON.stringify(body)).not.toContain('secret');
  });
});
