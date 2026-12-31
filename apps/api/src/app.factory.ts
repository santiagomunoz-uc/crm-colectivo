import 'reflect-metadata';
import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, NestExpressApplication } from '@nestjs/platform-express';
import type { Express } from 'express';
import { AppModule } from './app.module';

/** Cuerpo JSON máximo (la importación de prospectos manda hasta 500 filas). */
export const JSON_BODY_LIMIT = '2mb';

/** Orígenes de `WEB_ORIGIN` (separados por coma). */
export function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/** Aplica prefijo, validación y CORS a una app Nest. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api');
  // Importación de hasta 500 filas: el límite por defecto de Express (100 kb) se queda corto.
  (app as NestExpressApplication).useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );
  const origins = parseOrigins(process.env.WEB_ORIGIN);
  app.enableCors({
    origin: origins.length ? origins : false,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  });
  if (!origins.length) new Logger('Bootstrap').warn('WEB_ORIGIN vacío: CORS deshabilitado para navegadores');
  return app;
}

/**
 * Crea la app Nest ya configurada. Si se pasa una instancia de Express
 * (serverless en Vercel), Nest se monta sobre ella.
 */
export async function createApp(expressInstance?: Express): Promise<INestApplication> {
  const app = expressInstance
    ? await NestFactory.create(AppModule, new ExpressAdapter(expressInstance), { bufferLogs: false })
    : await NestFactory.create(AppModule);
  return configureApp(app);
}
