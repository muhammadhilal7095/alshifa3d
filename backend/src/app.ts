import 'reflect-metadata';
import type { RequestHandler } from 'express';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { config } from './common/config';

export async function createApp(logger: false | ('log' | 'error' | 'warn')[] = ['log', 'error', 'warn'], screens?: RequestHandler) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger });
  app.setGlobalPrefix('api/v1');
  app.set('trust proxy', config.trustProxy);
  // Before helmet: its rules are meant for the API, and the screens set their own headers.
  if (screens) app.use(((req, res, next) => (/^\/api(\/|$)/.test(req.path) ? next() : screens(req, res, next))) as RequestHandler);
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.enableShutdownHooks();
  return app;
}
