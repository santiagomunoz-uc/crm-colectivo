import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.factory';
import { SUPABASE_CLIENT } from '../../src/supabase/supabase.constants';
import { FakeSupabase, TEST_TOKEN } from './fake-supabase-projects';

/** App Nest completa (prefijo, ValidationPipe, guard global) con Supabase reemplazado por el fake. */
export async function buildApp(fake: FakeSupabase): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SUPABASE_CLIENT)
    .useValue(fake.client)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}

export const AUTH = { Authorization: `Bearer ${TEST_TOKEN}` };
