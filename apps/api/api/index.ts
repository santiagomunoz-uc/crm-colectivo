/**
 * Función serverless de Vercel: envuelve la app Nest (Express).
 * La app se crea una sola vez por instancia y se reutiliza entre invocaciones.
 * `vercel.json` reescribe todas las rutas a esta función conservando la URL original,
 * así Nest ve `/api/...`.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import express, { Express } from 'express';
import { createApp } from '../src/app.factory';

let server: Promise<Express> | undefined;

async function bootstrap(): Promise<Express> {
  const instance = express();
  const app = await createApp(instance);
  await app.init();
  return instance;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!server) {
    server = bootstrap().catch((err) => {
      server = undefined; // reintentar en la próxima invocación
      throw err;
    });
  }
  const app = await server;
  app(req as never, res as never);
}
