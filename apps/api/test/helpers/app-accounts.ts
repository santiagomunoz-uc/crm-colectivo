import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.factory';
import { SUPABASE_CLIENT } from '../../src/supabase/supabase.constants';
import { FakeSupabase } from './fake-supabase-accounts';

export const INVITE_SECRET_TEST = 'test-invite-secret-'.padEnd(48, 'x');

/**
 * App Nest completa (AppModule + configureApp real: prefijo /api, ValidationPipe global, guard global)
 * con el cliente de Supabase reemplazado por el fake.
 */
export async function buildApp(fake: FakeSupabase): Promise<INestApplication> {
  process.env.INVITE_SECRET = INVITE_SECRET_TEST;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SUPABASE_CLIENT)
    .useValue(fake)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}
