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
  const set = b.engineSet(log);
  if (b.detection) {
    console.log(`[worker] ${config.workerId} · motor automático`);
    for (const e of set.all) console.log(`[worker]   detectado ${e.preset} · ${e.target}`);
    for (const s of b.detection.skipped) console.log(`[worker]   sin usar: ${s}`);
    console.log(`[worker] orden búsqueda: ${set.chain('busqueda').map((e) => e.preset).join(' → ') || 'ninguno'}`);
    console.log(`[worker] orden mensaje: ${set.chain('mensaje').map((e) => e.preset).join(' → ') || 'ninguno'}`);
    if (!set.all.length) console.warn('[worker] Aviso: no se detectó ningún motor de IA; los trabajos quedarán en error. Revisa el README.');
  } else {
    console.log(`[worker] ${config.workerId} · motor ${config.cli} · ${b.cli ? 'ejecutable' : 'servidor'} ${b.target}`);
    if (b.backupCli) console.log(`[worker] respaldo ${config.cliBackup} · ejecutable ${b.backupCli.path} (se usa si el principal falla)`);
    if (b.backupWarning) console.warn(`[worker] ${b.backupWarning}`);
  }
  if (set.all.some((e) => e.preset === 'claude')) {
    console.log(`[worker] Claude Code usa ${config.claudeConfigDir.toLowerCase() === 'sistema' ? 'la sesión normal de Claude Code del PC' : 'la carpeta de sesión ' + config.claudeConfigDir}`);
  }
  if (set.all.some((e) => e.preset === 'antigravity')) {
    console.warn('[worker] Antigravity: deja la app abierta. Sus herramientas no se pueden limitar (puede ejecutar comandos en este PC).');
  }

  // Con AI_CLI fijo de OpenCode por HTTP se comprueba al arrancar; en automático la app se arranca al primer trabajo.
  if (set.primaryHttp) {
    try {
      await set.primaryHttp.client();
    } catch (e) {
      await set.stop();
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
    opencode: set.primaryHttp?.client,
    chain: set.chain,
    detected: set.all,
    engineLabel: set.label,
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
      .then(() => set.stop())
      .finally(() => process.exit(0));
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  console.log(`[worker] En línea (motor ${set.label}). Deja esta ventana abierta durante la jornada (Ctrl+C para salir).`);
  void worker.start();
}

void main();
