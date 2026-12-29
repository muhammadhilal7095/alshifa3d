import 'reflect-metadata';
import { gzip } from 'node:zlib';
import type { RequestHandler } from 'express';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { config } from './common/config';

/** Sends longer answers compressed, so lists arrive sooner on a slow line. */
const smaller: RequestHandler = (req, res, next) => {
  const plain = res.json.bind(res);
  res.json = (body) => {
    const text = req.acceptsEncodings('gzip') ? JSON.stringify(body) : undefined;
    if (!text || text.length < 1400) return plain(body);
    gzip(text, { level: 5 }, (e, zipped) => {
      if (res.headersSent || res.destroyed) return;
      if (e) { plain(body); return; }
      res.vary('Accept-Encoding'); res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Content-Length': String(zipped.length) }); res.end(zipped);
    });
    return res;
  };
  next();
};

export async function createApp(logger: false | ('log' | 'error' | 'warn')[] = ['log', 'error', 'warn'], screens?: RequestHandler) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger });
  app.setGlobalPrefix('api/v1');
  app.set('trust proxy', config.trustProxy);
  // Before helmet: its rules are meant for the API, and the screens set their own headers.
  if (screens) app.use(((req, res, next) => (/^\/api(\/|$)/.test(req.path) ? next() : screens(req, res, next))) as RequestHandler);
  app.use(helmet());
  app.use(smaller);
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.enableShutdownHooks();
  return app;
}
