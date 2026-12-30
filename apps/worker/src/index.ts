/** `npm run worker`: motor de IA por CLI del CRM. */
import { createClient } from '@supabase/supabase-js';
import { boot, Boot, fail } from './bootstrap';
import { Worker } from './worker';

const stamp = () => new Date().toLocaleTimeString();
const log = {
  info: (m: string) => console.log(`[${stamp()}] ${m}`),
  error: (m: string) => console.error(`[${stamp()}] ${m}`),
};

async function main() {
  let b: Boot;
  try {
    b = boot({ requireDb: true });
  } catch (e) {
    fail(e);
  }
  const { config } = b;
  console.log(`[worker] ${config.workerId} · motor ${config.cli} · ${b.cli ? 'ejecutable' : 'servidor'} ${b.target}`);
  if (config.cli === 'claude') console.log(`[worker] Claude Code usa ${config.claudeConfigDir.toLowerCase() === 'sistema' ? 'la sesión normal de Claude Code del PC' : 'la carpeta de sesión ' + config.claudeConfigDir}`);

  if (b.backupCli) console.log(`[worker] respaldo ${config.cliBackup} · ejecutable ${b.backupCli.path} (se usa si el principal falla)`);
  if (b.backupWarning) console.warn(`[worker] ${b.backupWarning}`);

  if (config.cli === 'antigravity' || (config.cliBackup === 'antigravity' && b.backupCli)) {
    console.warn('[worker] Antigravity: deja la app abierta. Sus herramientas no se pueden limitar (puede ejecutar comandos en este PC).');
  }

  const opencode = b.opencode(log);
  if (opencode) {
    try {
      await opencode.client();
    } catch (e) {
      await opencode.stop();
      fail(e);
    }
  }

  const db = createClient(config.supabaseUrl, config.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const worker = new Worker({
    db,
    config,
    sourceEnv: b.sourceEnv,
    resolve: b.resolve,
    resolveBackup: b.resolveBackup,
    opencode: opencode?.client,
    version: b.version,
    log,
  });

  let stopping = false;
  const onSignal = () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log('[worker] Deteniendo…');
    void worker
      .stop()
      .then(() => opencode?.stop())
      .finally(() => process.exit(0));
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  console.log('[worker] En línea. Deja esta ventana abierta durante la jornada (Ctrl+C para salir).');
  void worker.start();
}

void main();
