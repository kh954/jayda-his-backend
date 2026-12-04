import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { EnvVars } from './config/env.validation';
import { configureApp } from './setup-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  const config = app.get<ConfigService<EnvVars, true>>(ConfigService);
  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  const logger = new Logger('Bootstrap');
  logger.log(
    `${config.get('SERVICE_NAME', { infer: true })} listening on http://localhost:${port}/${config.get('API_PREFIX', { infer: true })}`,
  );
  logger.log(`Swagger: http://localhost:${port}/docs`);
}
void bootstrap();
