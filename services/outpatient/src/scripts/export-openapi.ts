// Writes openapi.json next to package.json. Run with: npm run openapi:export
// Needs no database connection (Prisma connects lazily).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { AppModule } from '../app.module';
import { configureApp } from '../setup-app';
import { EnvVars } from '../config/env.validation';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureApp(app);
  const config = app.get<ConfigService<EnvVars, true>>(ConfigService);
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle(config.get('SERVICE_NAME', { infer: true }))
      .setVersion('1.0')
      .addBearerAuth()
      .build(),
  );
  writeFileSync(
    join(__dirname, '..', '..', 'openapi.json'),
    JSON.stringify(doc, null, 2) + '\n',
  );
  await app.close();
  console.log('openapi.json written');
}
void main();
