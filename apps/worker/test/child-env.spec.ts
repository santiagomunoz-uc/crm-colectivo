import { buildChildEnv } from '../src/child-env';
import { loadConfig } from '../src/config';

const source = {
  PATH: 'C:\\bin', Path: 'C:\\bin2', USERPROFILE: 'C:\\Users\\u', APPDATA: 'a', LOCALAPPDATA: 'l', TEMP: 't', TMP: 't', SystemRoot: 'C:\\Windows',
  SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secreto', supabase_otro: 'x',
  ANTHROPIC_API_KEY: 'sk-ant-xxx', ANTHROPIC_AUTH_TOKEN: 'tok', CLAUDE_CONFIG_DIR: 'C:\\Users\\u\\.claude',
  OPENCODE_CONFIG: 'oc', GITHUB_TOKEN: 'gh', DATABASE_URL: 'pg', MI_VAR: 'm',
};
const cfg = (env: Record<string, string> = {}) =>
  loadConfig({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', USERPROFILE: 'C:\\Users\\u', AI_CLI: 'claude', ...env });

describe('entorno del CLI', () => {
  it('claude: lista permitida, sin SUPABASE_*, sin ANTHROPIC_* y CLAUDE_CONFIG_DIR propio siempre', () => {
    const env = buildChildEnv(source, cfg());
    expect(Object.keys(env).filter((k) => /supabase/i.test(k))).toEqual([]);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(env.CLAUDE_CONFIG_DIR).toMatch(/\.claude-colectivo$/);
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.OPENCODE_CONFIG).toBeUndefined();
    expect(env).toMatchObject({ PATH: 'C:\\bin', Path: 'C:\\bin2', USERPROFILE: 'C:\\Users\\u', APPDATA: 'a', TEMP: 't', SystemRoot: 'C:\\Windows' });
  });

  it('AI_PASS_ANTHROPIC_ENV=true pasa ANTHROPIC_*, pero CLAUDE_CONFIG_DIR sigue siendo el del colectivo', () => {
    const env = buildChildEnv(source, cfg({ AI_PASS_ANTHROPIC_ENV: 'true', AI_CLAUDE_CONFIG_DIR: 'D:\\cc' }));
    expect(env.ANTHROPIC_API_KEY).toBe('sk-ant-xxx');
    expect(env.CLAUDE_CONFIG_DIR).toBe('D:\\cc');
  });

  it('opencode: pasa OPENCODE_*, no fija CLAUDE_CONFIG_DIR', () => {
    const env = buildChildEnv(source, cfg({ AI_CLI: 'opencode' }));
    expect(env.OPENCODE_CONFIG).toBe('oc');
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(env.SUPABASE_URL).toBeUndefined();
  });

  it('opencode-app: pasa OPENCODE_* y nunca ANTHROPIC_* sin permiso', () => {
    const env = buildChildEnv(source, cfg({ AI_CLI: 'opencode-app' }));
    expect(env.OPENCODE_CONFIG).toBe('oc');
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
  });

  it('AI_CLI_ENV_PASS agrega variables, pero nunca SUPABASE_*', () => {
    const env = buildChildEnv(source, cfg({ AI_CLI_ENV_PASS: 'MI_VAR, SUPABASE_SERVICE_ROLE_KEY' }));
    expect(env.MI_VAR).toBe('m');
    expect(env.SUPABASE_SERVICE_ROLE_KEY).toBeUndefined();
  });
});
