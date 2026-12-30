import { buildChildEnv } from '../src/child-env';
import { loadConfig } from '../src/config';

const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', USERPROFILE: 'C:\\Users\\u', AI_CLI: 'claude' };

describe('perfil de Claude Code', () => {
  it('por defecto usa la carpeta propia del colectivo', () => {
    const env = buildChildEnv({ PATH: 'p', CLAUDE_CONFIG_DIR: 'otra' }, loadConfig(base));
    expect(env.CLAUDE_CONFIG_DIR).toMatch(/\.claude-colectivo$/);
  });
  it('con "sistema" no define CLAUDE_CONFIG_DIR (sesión normal del PC)', () => {
    const env = buildChildEnv({ PATH: 'p', CLAUDE_CONFIG_DIR: 'otra' }, loadConfig({ ...base, AI_CLAUDE_CONFIG_DIR: 'sistema' }));
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(env.PATH).toBe('p');
  });
});
