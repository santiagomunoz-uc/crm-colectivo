/** `npm run check`: prueba cada motor (el fijo y su respaldo, o todos los detectados en automático) con un prompt trivial. */
import { boot, Boot, fail } from './bootstrap';
import { isHttpPreset, WorkerConfig } from './config';
import { Engine } from './engines';
import { runWith, sanitize } from './job';
import { chooseModel } from './opencode';

const SYSTEM = 'Eres una prueba de conexión. No uses herramientas.';
const USER = 'Responde exactamente con este JSON y nada más: {"ok":true}';

const loginHint = (cli: string) =>
  cli === 'claude'
    ? '¿Iniciaste sesión? Corre: npm run login:claude'
    : cli === 'gemini'
      ? '¿Tienes GEMINI_API_KEY o una cuenta de Google Cloud? La cuenta personal ya no sirve: usa antigravity.'
      : cli === 'antigravity'
        ? '¿Está abierta la app de Antigravity con tu cuenta iniciada?'
        : '¿Tiene el CLI un proveedor configurado?';

/** Prueba un motor con el mismo código que usa el worker. Lanza un error en español si no responde {"ok":true}. */
async function probe(b: Boot, e: Engine, secrets: string[]) {
  const config: WorkerConfig = e.config;
  if (e.opencode) {
    const client = await e.opencode();
    const model = await chooseModel(client, config.opencodeModel);
    console.log(`[check]   modelo de OpenCode: ${model ? `${model.providerID}/${model.modelID}` : 'el predeterminado'}`);
  }
  const out = await runWith(config, e.resolve, 'mensaje', SYSTEM, USER, { config, sourceEnv: b.sourceEnv, resolve: e.resolve, opencode: e.opencode });
  if (out.status === 'error') throw new Error(`${out.error}${isHttpPreset(e.preset) ? '' : ` — ${loginHint(e.preset)}`}`);
  if (out.result.ok !== true) throw new Error(`Respondió, pero no con el JSON esperado: ${sanitize(JSON.stringify(out.result), secrets)}`);
}

async function main() {
  let b: Boot;
  try {
    b = boot({ requireDb: false });
  } catch (e) {
    fail(e);
  }
  const { config } = b;
  const secrets = [config.supabaseKey, config.supabaseUrl, config.opencodePassword ?? ''];
  const set = b.engineSet({ info: (m) => console.log(`[check] ${m}`), error: (m) => console.error(`[check] ${m}`) });
  if (b.detection) {
    console.log('[check] motor automático');
    for (const s of b.detection.skipped) console.log(`[check]   sin usar: ${s}`);
  } else if (b.backupWarning) {
    console.error(`[check] ${b.backupWarning}`);
  }
  if (set.all.some((e) => e.preset === 'claude')) {
    console.log(`[check] carpeta de sesión de Claude Code: ${config.claudeConfigDir.toLowerCase() === 'sistema' ? 'la sesión normal de Claude Code del PC' : config.claudeConfigDir}`);
  }

  const rows: { engine: string; ok: boolean; secs: number; detail: string }[] = [];
  for (const e of set.all) {
    console.log(`[check] probando ${e.preset} · ${e.target}`);
    const t0 = Date.now();
    try {
      await probe(b, e, secrets);
      rows.push({ engine: e.preset, ok: true, secs: (Date.now() - t0) / 1000, detail: 'respondió {"ok":true}' });
    } catch (err) {
      rows.push({ engine: e.preset, ok: false, secs: (Date.now() - t0) / 1000, detail: sanitize((err as Error).message, secrets, 160) });
    }
  }
  await set.stop();

  if (!rows.length) fail(new Error('No hay ningún motor de IA para probar en este PC.'));
  const w = Math.max(6, ...rows.map((r) => r.engine.length));
  console.log(`\n[check] ${'Motor'.padEnd(w)} | Resultado | Tiempo | Detalle`);
  for (const r of rows) {
    console.log(`[check] ${r.engine.padEnd(w)} | ${(r.ok ? 'OK' : 'FALLÓ').padEnd(9)} | ${`${r.secs.toFixed(1)} s`.padStart(6)} | ${r.detail}`);
  }
  if (b.detection) {
    const working = new Set(rows.filter((r) => r.ok).map((r) => r.engine));
    for (const kind of ['busqueda', 'mensaje'] as const) {
      const order = set.chain(kind).map((e) => `${e.preset}${working.has(e.preset) ? '' : ' (falló)'}`);
      console.log(`[check] orden ${kind === 'busqueda' ? 'búsqueda' : 'mensaje'}: ${order.join(' → ') || 'ninguno'}`);
    }
  }
  const okCount = rows.filter((r) => r.ok).length;
  if (okCount === rows.length) {
    console.log(`[check] OK: ${okCount === 1 ? 'el motor funciona' : `los ${okCount} motores funcionan`}.`);
    return;
  }
  fail(new Error(okCount ? `Funcionan ${okCount} de ${rows.length} motores; el worker usará los que respondan.` : 'Ningún motor respondió.'));
}

void main();
