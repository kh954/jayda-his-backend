import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { EnvVars } from './config/env.validation';

/** Shared by main.ts, the end-to-end tests and the OpenAPI export script, so they all behave the same. */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<EnvVars, true>>(ConfigService);

  app.use(requestIdMiddleware);
  app.setGlobalPrefix(config.get('API_PREFIX', { infer: true }));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.enableCors({
    origin: config
      .get('CORS_ORIGIN', { infer: true })
      .split(',')
      .map((o) => o.trim()),
    exposedHeaders: ['X-Request-Id'],
  });

  const doc = new DocumentBuilder()
    .setTitle(config.get('SERVICE_NAME', { infer: true }))
    .setDescription(
      'Jayda HIS backend service. Bearer token required except where marked public.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  // /docs and /docs-json are NOT under the API prefix
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, doc), {
    jsonDocumentUrl: 'docs-json',
  });
}
