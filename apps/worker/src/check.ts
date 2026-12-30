/** `npm run check`: prueba el motor configurado (y el de respaldo, si hay) con un prompt trivial, con el mismo preajuste y entorno del worker. */
import { boot, Boot, fail } from './bootstrap';
import { backupConfig, isHttpPreset, WorkerConfig } from './config';
import { runWith, sanitize } from './job';
import { chooseModel, OpencodeClient } from './opencode';
import { ResolvedCommand } from './resolve';

const SYSTEM = 'Eres una prueba de conexión. No uses herramientas.';
const USER = 'Responde exactamente con este JSON y nada más: {"ok":true}';

const loginHint = (cli: string) =>
  cli === 'claude'
    ? '¿Iniciaste sesión? Corre: npm run login:claude'
    : cli === 'gemini'
      ? '¿Iniciaste sesión? Corre "gemini" una vez y elige iniciar sesión con Google.'
      : cli === 'antigravity'
        ? '¿Está abierta la app de Antigravity con tu cuenta iniciada?'
        : '¿Tiene el CLI un proveedor configurado?';

/** Prueba un preajuste con el mismo código que usa el worker. Lanza un error en español si no responde {"ok":true}. */
async function probe(b: Boot, config: WorkerConfig, resolve: (c: string) => ResolvedCommand, secrets: string[], opencode?: () => Promise<OpencodeClient>) {
  const out = await runWith(config, resolve, 'mensaje', SYSTEM, USER, { config, sourceEnv: b.sourceEnv, resolve, opencode });
  if (out.status === 'error') {
    const hint = isHttpPreset(config.cli) ? '' : `\n${loginHint(config.cli)}`;
    throw new Error(`${out.error}${hint}`);
  }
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
  const usesClaude = config.cli === 'claude' || (config.cliBackup === 'claude' && !!b.backupCli);
  if (usesClaude) console.log(`[check] carpeta de sesión de Claude Code: ${config.claudeConfigDir.toLowerCase() === 'sistema' ? 'la sesión normal de Claude Code del PC' : config.claudeConfigDir}`);

  // 1. Principal
  console.log(`[check] principal: motor ${config.cli} · ${b.cli ? 'ejecutable' : 'servidor'} ${b.target}`);
  let primaryOk = false;
  const opencode = b.opencode({ info: (m) => console.log(`[check] ${m}`), error: (m) => console.error(`[check] ${m}`) });
  try {
    if (opencode) {
      try {
        const client = await opencode.client();
        const model = await chooseModel(client, config.opencodeModel);
        console.log(`[check] modelo: ${model ? `${model.providerID}/${model.modelID}` : 'el predeterminado de OpenCode'}`);
        await probe(b, config, b.resolve, secrets, async () => client);
      } finally {
        await opencode.stop();
      }
    } else {
      await probe(b, config, b.resolve, secrets);
    }
    primaryOk = true;
    console.log(`[check] principal (${config.cli}) OK: respondió {"ok":true}.`);
  } catch (e) {
    console.error(`[check] principal (${config.cli}) FALLÓ: ${sanitize((e as Error).message, secrets, 600)}`);
  }

  // 2. Respaldo
  let backupOk = true;
  const backup = backupConfig(config);
  if (backup) {
    if (!b.backupCli) {
      backupOk = false;
      console.error(`[check] respaldo (${backup.cli}) FALLÓ: ${b.backupWarning ?? 'no se encontró el ejecutable'}`);
    } else {
      console.log(`[check] respaldo: motor ${backup.cli} · ejecutable ${b.backupCli.path}`);
      try {
        await probe(b, backup, b.resolveBackup!, secrets);
        console.log(`[check] respaldo (${backup.cli}) OK: respondió {"ok":true}.`);
      } catch (e) {
        backupOk = false;
        console.error(`[check] respaldo (${backup.cli}) FALLÓ: ${sanitize((e as Error).message, secrets, 600)}`);
      }
    }
  }

  if (primaryOk && backupOk) {
    console.log(backup ? '[check] OK: el worker puede usar el motor principal y el de respaldo.' : '[check] OK: el worker puede usar este motor.');
    return;
  }
  if (primaryOk) fail(new Error('El principal funciona, pero el respaldo no: el worker correrá sin respaldo útil.'));
  if (backup && backupOk) fail(new Error('El principal no funciona; los trabajos se harán con el respaldo. Revisa el principal.'));
  fail(new Error(backup ? 'Ni el principal ni el respaldo respondieron.' : 'El motor no respondió.'));
}

void main();
