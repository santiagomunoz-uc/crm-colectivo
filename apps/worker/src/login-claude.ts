/**
 * `npm run login:claude`: abre Claude Code en modo interactivo con la carpeta de sesión del colectivo
 * (CLAUDE_CONFIG_DIR), para iniciar sesión con una cuenta PERSONAL o del colectivo, nunca la de trabajo.
 */
import { spawn } from 'node:child_process';
import { boot, fail } from './bootstrap';
import { buildChildEnv } from './child-env';

function main() {
  let b;
  try {
    process.env.AI_CLI = 'claude';
    b = boot({ requireDb: false });
  } catch (e) {
    fail(e);
  }
  const { config } = b;
  const cli = b.cli!;
  console.log(`[login] ejecutable ${cli.path}`);
  console.log(`[login] carpeta de sesión ${config.claudeConfigDir}`);
  console.log('[login] Inicia sesión con tu cuenta PERSONAL o la del colectivo (nunca la del trabajo). Escribe /login si no te lo pide, y /exit al terminar.\n');
  const env = { ...buildChildEnv(b.sourceEnv, config), TERM: b.sourceEnv.TERM ?? 'xterm-256color' };
  const child = spawn(cli.file, cli.prefixArgs, { stdio: 'inherit', env, shell: false });
  child.on('error', () => fail(new Error('No se pudo abrir Claude Code.')));
  child.on('exit', (code) => process.exit(code ?? 0));
}

main();
