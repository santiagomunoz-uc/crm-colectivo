/** Arranque común de los scripts: entorno, configuración y motor (CLI resuelto o servidor de OpenCode). */
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildChildEnv } from './child-env';
import { loadConfig, WorkerConfig, usesSystemClaudeProfile } from './config';
import { loadEnvFiles } from './env-file';
import { detectOpencodeApp, OpencodeApp, OpencodeAppServer, OpencodeClient } from './opencode';
import { resolveCli, ResolvedCommand } from './resolve';

export const WORKER_ROOT = resolve(__dirname, '..');
export const OPENCODE_LAUNCH_SCRIPT = join(WORKER_ROOT, 'assets', 'opencode-launch.mjs');

export interface OpencodeEngine {
  client: () => Promise<OpencodeClient>;
  stop: () => Promise<void>;
}

export interface Boot {
  config: WorkerConfig;
  /** Entorno del proceso ANTES de leer los .env: lo único que puede heredar el CLI. */
  sourceEnv: NodeJS.ProcessEnv;
  /** CLI por trabajo (claude, opencode, custom); null en los preajustes HTTP. */
  cli: ResolvedCommand | null;
  opencodeApp: OpencodeApp | null;
  /** Qué se va a usar, para el log (ruta o URL; nunca credenciales). */
  target: string;
  version: string;
  resolve: (command: string) => ResolvedCommand;
  /** CLI de respaldo resuelto (`AI_CLI_RESPALDO`); null si no hay o no se encontró. */
  backupCli: ResolvedCommand | null;
  /** Aviso en español si el respaldo está configurado pero no se encontró. */
  backupWarning: string | null;
  /** Resolver del respaldo para executeJob; null = sin respaldo activo. */
  resolveBackup: ((command: string) => ResolvedCommand) | null;
  /** Motor HTTP de OpenCode (arranca la app o se conecta al servidor); null si no aplica. */
  opencode: (log?: { info(m: string): void; error(m: string): void }) => OpencodeEngine | null;
}

export function boot(opts: { requireDb: boolean }): Boot {
  const sourceEnv: NodeJS.ProcessEnv = { ...process.env };
  loadEnvFiles([join(WORKER_ROOT, '..', 'api', '.env'), join(WORKER_ROOT, '.env')]);
  const config = loadConfig(process.env, opts);
  let version = '0.0.0';
  try {
    version = JSON.parse(readFileSync(join(WORKER_ROOT, 'package.json'), 'utf8')).version ?? version;
  } catch {
    /* sin versión */
  }

  let cli: ResolvedCommand | null = null;
  let opencodeApp: OpencodeApp | null = null;
  let target: string;
  if (config.cli === 'opencode-app') {
    opencodeApp = detectOpencodeApp(sourceEnv, config.opencodeAppDir);
    target = opencodeApp.exe;
  } else if (config.cli === 'opencode-server') {
    target = config.opencodeUrl!;
  } else {
    const name =
      config.cli === 'custom' ? (config.command ?? '').trim().split(/\s+/)[0].replace(/^["']|["']$/g, '') : config.cli;
    cli = resolveCli(config.cli, name, config.cli === 'custom' ? null : config.cliPath, { env: sourceEnv });
    target = cli.path;
  }
  let backupCli: ResolvedCommand | null = null;
  let backupWarning: string | null = null;
  if (config.cliBackup) {
    try {
      backupCli = resolveCli(config.cliBackup, config.cliBackup, null, { env: sourceEnv });
    } catch (e) {
      const why = e instanceof Error ? e.message : 'no se encontró';
      backupWarning = `Aviso: no se encontró el CLI de respaldo ${config.cliBackup} (${why}); el worker sigue sin respaldo.`;
    }
  }
  const usesClaude = config.cli === 'claude' || (config.cliBackup === 'claude' && !!backupCli);
  if (usesClaude && !usesSystemClaudeProfile(config.claudeConfigDir)) mkdirSync(config.claudeConfigDir, { recursive: true });

  const resolver = () => {
    if (!cli) throw new Error('Este preajuste no ejecuta un CLI');
    return cli;
  };

  const opencode = (log?: { info(m: string): void; error(m: string): void }): OpencodeEngine | null => {
    if (config.cli === 'opencode-server') {
      const client = new OpencodeClient({ baseUrl: config.opencodeUrl!, username: config.opencodeUsername, password: config.opencodePassword });
      return {
        client: async () => {
          if (!(await client.healthy())) throw new Error(`El servidor de OpenCode no responde en ${config.opencodeUrl}`);
          return client;
        },
        stop: async () => undefined,
      };
    }
    if (config.cli === 'opencode-app' && opencodeApp) {
      const server = new OpencodeAppServer({
        exe: opencodeApp.exe,
        asar: opencodeApp.asar,
        launchScript: OPENCODE_LAUNCH_SCRIPT,
        env: buildChildEnv(sourceEnv, config),
        log,
      });
      return { client: () => server.client(), stop: () => server.stop() };
    }
    return null;
  };

  const resolveBackup = backupCli ? () => backupCli! : null;
  return { config, sourceEnv, cli, opencodeApp, target, version, resolve: resolver, backupCli, backupWarning, resolveBackup, opencode };
}

/** Sale con un mensaje en español (sin trazas ni valores de variables). */
export function fail(e: unknown): never {
  const msg = e instanceof Error ? e.message : 'Error desconocido';
  console.error(`\n[worker] ${msg}\n`);
  process.exit(1);
}
