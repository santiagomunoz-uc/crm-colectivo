# Worker del motor de IA por CLI

La API del CRM, con `AI_ENGINE=cli` (el valor por defecto si no hay `ANTHROPIC_API_KEY`), **no llama a la IA**: encola trabajos
en `ai_jobs`. Este worker corre en el PC de un integrante, toma los trabajos (`claim_ai_job`), ejecuta un CLI de IA
(Claude Code u opencode) y guarda el resultado. Mientras el worker esté encendido, el CRM muestra **"motor en línea"**.

Se elige el motor con `AI_CLI` en `apps/worker/.env`:

| `AI_CLI` | Qué usa |
|---|---|
| `auto` (**por defecto**, o vacío) | Detecta los motores del PC y elige por tipo de trabajo (ver abajo) |
| `claude` | Claude Code (CLI), una ejecución por trabajo |
| `antigravity` | **La app Antigravity** abierta (cuenta personal de Google), una conversación por trabajo |
| `gemini` | Gemini CLI con `GEMINI_API_KEY` o una cuenta de Google Cloud / empresa (no con cuenta personal) |
| `opencode-app` | **La app OpenCode Desktop** (sin CLI): el worker arranca el servidor que trae la app, sin ventana |
| `opencode` | El CLI `opencode` (`npm i -g opencode-ai`) |
| `opencode-server` | Un `opencode serve` que ya esté corriendo (URL + contraseña) |
| `custom` | Cualquier otro CLI que lea el prompt por stdin |

## 0. Modo automático (`AI_CLI=auto`)

Al arrancar el worker detecta, **sin usar la red**, qué motores hay en el PC y lo muestra en la consola:

| Motor | Se usa si… |
|---|---|
| `claude` | se encuentra Claude Code (PATH o rutas conocidas) |
| `opencode` / `opencode-app` | el CLI `opencode` está en el PATH; si no, la app OpenCode Desktop está instalada (su servidor se arranca al primer trabajo y se apaga al salir) |
| `gemini` | hay `GEMINI_API_KEY`, `GOOGLE_CLOUD_PROJECT` o `GOOGLE_CLOUD_PROJECT_ID` (la cuenta personal de Google ya no sirve) y está instalado |
| `antigravity` | la app está instalada; si está **cerrada** cuando llega un trabajo, se salta y se pasa al siguiente |

Cada trabajo prueba los motores detectados **en orden** y pasa al siguiente si uno falla (no está, error, tiempo agotado, respuesta
ilegible o > 2 MB); nunca después de detener el worker. Orden por defecto, igual para búsqueda y mensaje:
`claude, opencode, gemini, antigravity` (primero los que se pueden limitar a herramientas web; Antigravity al final porque no se
puede limitar y es lento). Se cambia con `AI_CLI_ORDEN_BUSQUEDA` y `AI_CLI_ORDEN_MENSAJE` (listas por comas; un motor que no esté en
la lista no se usa para ese tipo; `opencode` vale por el CLI o la app, `opencode-app` solo la app).

**Tiempo**: un trabajo tiene en total **7 min** (búsqueda) o **3 min** (mensaje) sumando intentos; cada intento usa lo menor entre su
tiempo propio (búsqueda 300 s, mensaje 120 s) y lo que queda. Antigravity en búsqueda puede usar todo lo que queda (una búsqueda real
tardó ~5 min). La API vence un trabajo en proceso a los 8 min.

En modo automático cada motor corre con **sus argumentos por defecto** (`AI_CLI_PATH` y `AI_CLI_ARGS_*` no se usan). El CRM muestra
los motores detectados (p. ej. "Claude Code + OpenCode + Antigravity") y el log del worker dice cuál respondió cada trabajo.
`npm run check` prueba todos los detectados y muestra una tabla. Con un `AI_CLI` fijo todo funciona como antes (y `AI_CLI_RESPALDO`
es un orden de dos).

**Preferencia de cada integrante**: en el CRM, *Mi cuenta → Motor de IA*, cada uno elige el motor para buscar y para redactar
(por defecto Automático). El trabajo llega con ese motor (`meta.engine`) y el worker lo prueba **primero** si está detectado en este
PC; después sigue el orden normal sin repetirlo. Si ese motor no está aquí, se usa el orden normal. El log lo muestra:
`Trabajo … (busqueda): preferencia del usuario: antigravity`. Con un `AI_CLI` fijo la preferencia se ignora.

## 1. Requisitos

- Node 20 o superior.
- Migración `supabase/migrations/0005_ai_jobs.sql` aplicada.
- `apps/api/.env` con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (el worker los lee de ahí; nunca se pasan al CLI).

```powershell
cd apps\worker
npm install
npm run build
copy .env.example .env
```

## 2a. Claude Code (`AI_CLI=claude`)

> **Cuenta**: el CLI debe usar una cuenta **personal o del colectivo**, **nunca una cuenta de trabajo**.
> El worker siempre ejecuta Claude Code con `CLAUDE_CONFIG_DIR` apuntando a una carpeta propia
> (`%USERPROFILE%\.claude-colectivo`, o `AI_CLAUDE_CONFIG_DIR`), así que **no** usa la sesión que ya tengas abierta en el PC
> (VS Code, app de escritorio). Tampoco le pasa `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` salvo `AI_PASS_ANTHROPIC_ENV=true`.

1. Ejecutable. El worker lo busca en este orden: `AI_CLI_PATH` → `claude` en el PATH → (Windows) el `claude.exe` de versión
   más alta en `%USERPROFILE%\.vscode\extensions\anthropic.claude-code-*\resources\native-binary\` y en
   `%LOCALAPPDATA%\Claude-Data\*\claude-code\<versión>\*\`. Si no hay ninguno: `npm i -g @anthropic-ai/claude-code`
   o pon la ruta en `AI_CLI_PATH`.
2. Inicia sesión **en la carpeta del colectivo**:
   ```powershell
   npm run login:claude
   ```
   Se abre Claude Code en modo interactivo; inicia sesión con la cuenta personal/del colectivo (`/login` si no lo pide) y sal con `/exit`.
3. Prueba: `npm run check` → debe decir `OK: el CLI respondió {"ok":true}`.

**Argumentos que usa el preajuste** (todos reemplazables con `AI_CLI_ARGS_MENSAJE` / `AI_CLI_ARGS_BUSQUEDA`):

| Trabajo | Argumentos |
|---|---|
| mensaje | `-p --output-format json --max-turns 3 --strict-mcp-config --disallowedTools Bash,BashOutput,KillShell,Edit,MultiEdit,Write,NotebookEdit,Read,Glob,Grep,LS,Task,TodoWrite,SlashCommand,Skill,WebSearch,WebFetch --append-system-prompt <sistema>` |
| búsqueda | `-p --output-format json --max-turns 12 --strict-mcp-config --allowedTools WebSearch,WebFetch --disallowedTools Bash,…,Skill --append-system-prompt <sistema>` |

El prompt de usuario llega por stdin. `--strict-mcp-config` sin `--mcp-config` = ningún servidor MCP.

**Verificar los flags con tu versión** (no se pudo probar con el CLI real al escribir esto):
```powershell
& "<ruta a claude.exe>" --help
```
Confirma que aparecen `-p/--print`, `--output-format`, `--max-turns`, `--allowedTools`, `--disallowedTools`,
`--append-system-prompt` y `--strict-mcp-config`. Si alguno cambió de nombre, ajusta `AI_CLI_ARGS_*` (usa `{system}` donde va el
prompt de sistema, p. ej. `AI_CLI_ARGS_MENSAJE=-p --output-format json --append-system-prompt "{system}"`). Si tu versión no tiene
`--append-system-prompt`, pon `AI_CLI_SYSTEM_MODE=stdin` y el sistema irá antepuesto al prompt.

## 2a-bis. Antigravity (`AI_CLI=antigravity`) — cuenta personal de Google

Google ya **no deja iniciar sesión en Gemini CLI con una cuenta personal** ("This client is no longer supported for Gemini Code
Assist for individuals ... migrate to the Antigravity suite"). Con cuenta personal se usa la **app de escritorio Antigravity**.

1. Instala Antigravity (https://antigravity.google), ábrela e inicia sesión con tu cuenta **personal** o la del colectivo.
   **Debe quedar abierta** mientras el worker trabaje.
2. En `apps/worker/.env`: `AI_CLI=antigravity` (o `AI_CLI_RESPALDO=antigravity`); opcional `AI_ANTIGRAVITY_MODEL=flash_lite|flash|pro`
   (por defecto `flash`).
3. `npm run check` → `principal (antigravity) OK`.

Cómo funciona (no es un CLI documentado; puede romperse con una actualización de la app):
- Ejecutable: `%LOCALAPPDATA%\Programs\antigravity\resources\bin\language_server.exe` (o `AI_CLI_PATH`), con la orden
  `agentapi new-conversation --model=<modelo> --title="CRM · mensaje|búsqueda" <prompt>`. El prompt va en la línea de comandos:
  más de 30 000 caracteres → error.
- Conexión con la app: el worker lee `%USERPROFILE%\.gemini\antigravity\daemon\hub_<puerto>.json` (el de proceso vivo) y pasa
  `ANTIGRAVITY_LS_ADDRESS` y `ANTIGRAVITY_CSRF_TOKEN` solo a ese proceso. El token nunca se imprime ni se guarda. Sin la app abierta:
  "Abre Antigravity en este PC".
- La respuesta no se imprime: el worker lee en **solo lectura** `%USERPROFILE%\.gemini\antigravity\conversations\<id>.db`
  (SQLite; necesita Node 22.5+) cada 1,5 s y toma el texto del último paso `PLANNER_RESPONSE` cuando la conversación terminó
  (ningún paso en curso y el mismo resultado en dos lecturas seguidas), hasta 120 s en mensajes y, en búsquedas, todo lo que le
  quede al trabajo de sus 7 min (una búsqueda real con Antigravity tardó ~5 min).
- Cada trabajo queda como una conversación más en la app.

> **Riesgo aceptado**: `agentapi` no permite limitar herramientas. La conversación queda con `commandExecutionPolicy: eager`:
> el agente de Antigravity **puede ejecutar comandos en el PC sin pedir permiso**, y una página web con instrucciones escondidas
> (en una búsqueda) podría intentar que lo haga. El worker solo le pide por escrito que no ejecute comandos, no toque archivos y
> responda solo el JSON. Úsalo en un PC sin información sensible abierta y revisa de vez en cuando las conversaciones "CRM ·".

## 2a-ter. Gemini CLI (`AI_CLI=gemini`) — con clave de API o cuenta de Google Cloud

1. Instálalo: `npm i -g @google/gemini-cli`
2. Define `GEMINI_API_KEY` en tu entorno, o inicia sesión con una cuenta de **Google Cloud / empresa** y define
   `GOOGLE_CLOUD_PROJECT`. Con cuenta **personal** ya no funciona: usa `AI_CLI=antigravity`.
3. En `apps/worker/.env`: `AI_CLI=gemini` (opcional: `AI_GEMINI_MODEL=gemini-2.5-flash`).
4. `npm run check`

Qué hace el worker: `gemini --output-format json --approval-mode default --skip-trust --extensions none --policy <política>
--admin-policy <política>` con el prompt por stdin, en una carpeta temporal vacía. Nunca se usa `--yolo`.

- **Confianza de carpeta** (Gemini CLI 0.7x+ la trae activada): sin interfaz, una carpeta no confiable hace que el CLI salga con
  `FatalUntrustedWorkspaceError` y además no lee su `.gemini/settings.json`. `--skip-trust` confía **solo en esa sesión** y solo
  en la carpeta temporal vacía que creó el worker; no se guarda nada en `~/.gemini/trustedFolders.json`.
- **Restricciones por bandera**, sin depender de esa confianza: el worker escribe `.gemini/crm-politica.toml` (motor de políticas)
  y lo pasa con `--policy` y `--admin-policy` (nivel admin: gana a las políticas del usuario). Niega **todas** las herramientas y
  todas las de MCP; en búsquedas permite solo `google_web_search` y `web_fetch`. `--extensions none` no carga extensiones.
- Para versiones viejas sigue escribiendo `.gemini/settings.json` con `tools.exclude` y `mcpServers: {}`.

Probado con las opciones de Gemini CLI 0.74.1 (`gemini --help` y su documentación), sin llamar al modelo. Si una versión cambia
las opciones, todo se puede sobrescribir con `AI_CLI_ARGS_MENSAJE` / `AI_CLI_ARGS_BUSQUEDA`.

## 2a-quater. CLI de respaldo (`AI_CLI_RESPALDO`)

- `AI_CLI_RESPALDO=claude|gemini|opencode|antigravity` (distinto de `AI_CLI`): si el principal falla (no se encuentra, termina con error,
  se pasa del tiempo, la salida es ilegible o supera 2 MB) el trabajo se reintenta **una vez** con el respaldo, con **sus argumentos
  por defecto** (no usa `AI_CLI_PATH` ni `AI_CLI_ARGS_*`; Gemini conserva su política y su `settings.json`). No se reintenta si el
  worker se está deteniendo. Si fallan los dos, el error menciona ambos. Si al arrancar no se encuentra el respaldo, el worker avisa
  y sigue sin él. El latido informa el motor como `claude+gemini` y el CRM lo muestra como "Claude Code + Gemini CLI"; qué CLI
  respondió cada trabajo queda en el log del worker.
  `npm run check` prueba el principal y luego el respaldo, y dice cuál funciona.

## 2b. OpenCode Desktop (`AI_CLI=opencode-app`) — recomendado si solo tienes la app

1. `AI_CLI=opencode-app` en `.env`. La app se busca en `%LOCALAPPDATA%\Programs\@opencode-aidesktop`
   (`OpenCode.exe` + `resources\app.asar`); otra carpeta → `AI_OPENCODE_APP_DIR`.
2. Al arrancar, el worker lanza `OpenCode.exe` en modo Node (`ELECTRON_RUN_AS_NODE=1`) con `assets/opencode-launch.mjs`, que
   levanta el servidor interno de la app en `127.0.0.1`, puerto libre al azar y contraseña aleatoria (usuario `opencode`).
   Espera hasta 30 s a que responda `/global/health`, lo reinicia si se cae y lo apaga al salir. No abre ninguna ventana y
   puede convivir con la app abierta.
3. Usa **los proveedores y modelos configurados en la app** (misma configuración: `~/.config/opencode`,
   `~/.local/share/opencode`). En este PC el predeterminado es el gratuito `opencode/big-pickle` (OpenCode Zen); para otro,
   `AI_OPENCODE_MODEL=proveedor/modelo`. Sin `AI_OPENCODE_MODEL`, si el servidor tiene un único predeterminado se usa ese.
   La cuenta/proveedor debe ser personal o del colectivo.
4. Cada trabajo: sesión nueva en una carpeta temporal vacía, con permisos `*` = deny (y en búsqueda solo `webfetch` y
   `websearch` = allow), herramientas apagadas en la petición, y cualquier solicitud de permiso se rechaza. Al terminar se
   borra la sesión. Tiempo máximo igual que los CLI (120 s / 300 s; al vencer se aborta la sesión).
5. Prueba: `npm run check` (envía un prompt trivial al modelo y espera `{"ok":true}`).

> El arranque depende de archivos internos de la app (`out/main/sidecar.js` → chunk del servidor). El nombre del chunk se lee
> en cada arranque, pero si una actualización de OpenCode cambia esa estructura, el worker dirá que el servidor no arrancó:
> en ese caso usa `opencode-server` o el CLI.

## 2c. `opencode serve` ya corriendo (`AI_CLI=opencode-server`)

`AI_OPENCODE_URL=http://127.0.0.1:4096`, `AI_OPENCODE_PASSWORD=` (si el servidor la pide; usuario `opencode` o
`AI_OPENCODE_USERNAME`). Mismo flujo por sesiones que `opencode-app`.

## 2d. CLI de opencode (`AI_CLI=opencode`)

- La app **OpenCode Desktop no trae el CLI** `opencode`. Instálalo: `npm i -g opencode-ai` (o el instalador oficial, que deja
  `%USERPROFILE%\.opencode\bin\opencode.exe`). El worker lo busca en `AI_CLI_PATH`, PATH, `%APPDATA%\npm\opencode.cmd`,
  `%USERPROFILE%\.opencode\bin\opencode.exe` y `%USERPROFILE%\.bun\bin\opencode.exe`. El shim `.cmd` de npm se traduce a
  `node <script>` (el worker nunca usa shell).
- El CLI comparte configuración con OpenCode Desktop (`~/.config/opencode`, `~/.local/share/opencode`): usa **los proveedores
  y la sesión que ya configuraste ahí**. Asegúrate de que sean de una cuenta personal/del colectivo.
- Modelo: `AI_OPENCODE_MODEL=proveedor/modelo` → `opencode run -m proveedor/modelo` (vacío = el predeterminado).
- Se ejecuta `opencode run` con el prompt (sistema + usuario) por stdin. En la carpeta temporal se escribe un `opencode.json` que
  niega `bash` y `edit` (y `webfetch` en mensajes). Verifica con `opencode run --help` que tu versión lee el prompt por stdin;
  si no, define `AI_CLI_ARGS_*`.
- Prueba: `npm run check`.

## 2e. Otro CLI (`AI_CLI=custom`)

`AI_CLI_COMMAND="C:\ruta\mi-ia.exe" --json` (se parte en argumentos sin shell). Debe leer el prompt por stdin y escribir texto
con un objeto JSON al final. Sin `{system}` en los argumentos, el prompt de sistema va antepuesto en stdin.

Plantillas (**sin verificar**; revisa `--help` de cada uno y limita sus herramientas por su propia configuración):

| CLI | `AI_CLI_COMMAND` |
|---|---|
| Gemini CLI | `gemini` (con stdin no interactivo lee el prompt; usa la cuenta con la que iniciaste sesión) |
| Codex CLI | `codex exec --skip-git-repo-check -` (`-` = prompt por stdin) |
| Aider | no lee el prompt por stdin (`--message` es un argumento); no se recomienda sin un script envoltorio |

Pon la ruta absoluta si el comando no está en el PATH (por ejemplo `"C:\Users\yo\AppData\Roaming\npm\node_modules\...\cli.js"`
se ejecuta con Node sin shell).

## 3. Correr el worker

```powershell
cd apps\worker
npm run worker
```
Muestra el ejecutable (o el servidor de OpenCode) elegido y queda en línea. **Deja el PC encendido y la ventana abierta durante la jornada**
(Ctrl+C para detenerlo; el trabajo en curso queda en error "Worker detenido"). En el CRM, Prospección/Plantillas muestran
**"motor en línea"** cuando el worker latió hace menos de 60 s (`GET /api/ai/engine`).

## 3-bis. Encenderlo solo al iniciar Windows

Para no tener que abrir una terminal cada día:

```powershell
npm run build
npm run inicio:instalar
```

Crea la tarea programada **CRM Colectivo - Worker IA**: arranca el worker sin ventana cada vez que inicias sesión, lo reinicia a los 30 s si se cae y escribe en `apps/worker/logs/worker.log` (se rota a los 5 MB).

- `npm run inicio:estado`: si la tarea está corriendo y las últimas líneas del registro.
- `npm run inicio:quitar`: la detiene, cierra el worker y la borra.
- Después de actualizar el código: `npm run build` y `npm run inicio:quitar`, luego `npm run inicio:instalar`.
- No abras además `npm run worker` en una terminal: serían dos workers con el mismo nombre.
- Solo funciona mientras el PC esté prendido y con tu sesión iniciada; Antigravity sigue necesitando la app abierta.

## Cómo trabaja

- Latido en `ai_workers` cada 20 s; sondeo cada 3 s; un trabajo a la vez.
- Cada ejecución: carpeta temporal vacía (se borra al terminar), entorno mínimo (PATH, perfil, temporales…; nunca `SUPABASE_*`),
  sin shell, tiempo máximo 120 s (mensaje) / 300 s (búsqueda) matando el árbol de procesos, salida máxima 2 MB.
- Salida: si el CLI responde el sobre JSON de Claude Code se usa su campo `result`; luego se toma el **último objeto JSON válido**
  del texto (admite bloques ```json). Los errores se guardan como mensaje corto en español (sin secretos).

## Pruebas

`npm test` (usa un CLI falso en `test/fixtures`; nunca ejecuta un CLI real ni habla con Supabase).
