/** `npm run check`: prueba el motor configurado con un prompt trivial, con el mismo preajuste y entorno del worker. */
import { boot, Boot, fail } from './bootstrap';
import { buildChildEnv } from './child-env';
import { parseCliOutput } from './extract';
import { sanitize } from './job';
import { chooseModel, runOpencode } from './opencode';
import { buildInvocation } from './presets';
import { runCli } from './runner';

const SYSTEM = 'Eres una prueba de conexión. No uses herramientas.';
const USER = 'Responde exactamente con este JSON y nada más: {"ok":true}';

async function main() {
  let b: Boot;
  try {
    b = boot({ requireDb: false });
  } catch (e) {
    fail(e);
  }
  const { config } = b;
  const secrets = [config.supabaseKey, config.supabaseUrl, config.opencodePassword ?? ''];
  console.log(`[check] motor ${config.cli} · ${b.cli ? 'ejecutable' : 'servidor'} ${b.target}`);
  if (config.cli === 'claude') console.log(`[check] carpeta de sesión de Claude Code: ${config.claudeConfigDir.toLowerCase() === 'sistema' ? 'la sesión normal de Claude Code del PC' : config.claudeConfigDir}`);

  let text: string;
  const opencode = b.opencode({ info: (m) => console.log(`[check] ${m}`), error: (m) => console.error(`[check] ${m}`) });
  if (opencode) {
    try {
      const client = await opencode.client();
      const model = await chooseModel(client, config.opencodeModel);
      console.log(`[check] modelo: ${model ? `${model.providerID}/${model.modelID}` : 'el predeterminado de OpenCode'}`);
      const out = await runOpencode({ client, kind: 'mensaje', system: SYSTEM, user: USER, timeoutMs: config.timeouts.mensaje, model: config.opencodeModel });
      if (!out.ok) throw new Error(out.error);
      text = out.text;
    } catch (e) {
      await opencode.stop();
      return fail(new Error(sanitize((e as Error).message, secrets)));
    }
    await opencode.stop();
  } else {
    const cli = b.cli!;
    const inv = buildInvocation(config, 'mensaje', SYSTEM, USER);
    const res = await runCli({
      file: cli.file,
      args: [...cli.prefixArgs, ...inv.args],
      stdin: inv.stdin,
      env: buildChildEnv(b.sourceEnv, config),
      timeoutMs: config.timeouts.mensaje,
      files: inv.files,
    });
    if (res.spawnError) return fail(new Error(`No se pudo iniciar el CLI (${res.spawnError}).`));
    if (res.timedOut) return fail(new Error('El CLI no respondió en 120 s.'));
    if (res.code !== 0) {
      return fail(
        new Error(
          `El CLI terminó con código ${res.code}: ${sanitize(res.stderr || res.stdout, secrets)}\n` +
            (config.cli === 'claude'
              ? '¿Iniciaste sesión? Corre: npm run login:claude'
              : config.cli === 'gemini'
                ? '¿Iniciaste sesión? Corre "gemini" una vez y elige iniciar sesión con Google.'
                : '¿Tiene el CLI un proveedor configurado?'),
        ),
      );
    }
    text = res.stdout;
  }
  const parsed = parseCliOutput(text);
  if (parsed.ok && parsed.value.ok === true) {
    console.log('[check] OK: respondió {"ok":true}. El worker puede usar este motor.');
    return;
  }
  fail(new Error(`Respondió, pero no con el JSON esperado: ${sanitize(parsed.ok ? JSON.stringify(parsed.value) : text, secrets)}`));
}

void main();
