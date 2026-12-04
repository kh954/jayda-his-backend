import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppException, ErrorCode } from '../errors/app.exception';

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'BUSINESS_RULE',
};

/** Turns every error into the single error body defined in docs/error-codes.md. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const correlationId = req.id ?? 'unknown';

    let statusCode = 500;
    let code: ErrorCode = 'INTERNAL';
    let reason: string | undefined;
    let message = 'Unexpected error';
    let details: unknown;

    if (exception instanceof AppException) {
      statusCode = exception.getStatus();
      code = exception.code;
      reason = exception.reason;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      code = CODE_BY_STATUS[statusCode] ?? 'INTERNAL';
      const body = exception.getResponse();
      if (statusCode === 503) reason = 'SERVICE_UNAVAILABLE';
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const b = body as {
          message?: string | string[];
          details?: unknown;
          reason?: string;
        };
        if (Array.isArray(b.message)) {
          message = 'Validation failed';
          details = b.message;
        } else if (b.message) {
          message = b.message;
        }
        if (b.details !== undefined) details = b.details;
        if (b.reason) reason = b.reason;
      }
    } else if (isPrismaError(exception, 'P2002')) {
      statusCode = 409;
      code = 'CONFLICT';
      reason = 'DUPLICATE';
      message = 'A record with the same unique value already exists';
    } else if (isPrismaError(exception, 'P2025')) {
      statusCode = 404;
      code = 'NOT_FOUND';
      message = 'The record was not found';
    } else {
      this.logger.error(
        `Unhandled error (requestId=${correlationId})`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    res
      .status(statusCode)
      .json({ statusCode, code, reason, message, details, correlationId });
  }
}

function isPrismaError(e: unknown, code: string): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { name?: string }).name === 'PrismaClientKnownRequestError' &&
    (e as { code?: string }).code === code
  );
}
