# Worker del motor de IA por CLI

La API del CRM, con `AI_ENGINE=cli` (el valor por defecto si no hay `ANTHROPIC_API_KEY`), **no llama a la IA**: encola trabajos
en `ai_jobs`. Este worker corre en el PC de un integrante, toma los trabajos (`claim_ai_job`), ejecuta un CLI de IA
(Claude Code u opencode) y guarda el resultado. Mientras el worker esté encendido, el CRM muestra **"motor en línea"**.

Se elige el motor con `AI_CLI` en `apps/worker/.env`:

| `AI_CLI` | Qué usa |
|---|---|
| `claude` | Claude Code (CLI), una ejecución por trabajo |
| `opencode-app` | **La app OpenCode Desktop** (sin CLI): el worker arranca el servidor que trae la app, sin ventana |
| `opencode` | El CLI `opencode` (`npm i -g opencode-ai`) |
| `opencode-server` | Un `opencode serve` que ya esté corriendo (URL + contraseña) |
| `custom` | Cualquier otro CLI que lea el prompt por stdin |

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

## 2a-bis. Gemini CLI (`AI_CLI=gemini`) — la opción de Google (Antigravity no sirve)

Antigravity es un editor con ventana y no tiene un modo que reciba un prompt y devuelva texto, así que el worker no puede usarlo.
Gemini CLI sí, y usa la misma cuenta de Google.

1. Instálalo: `npm i -g @google/gemini-cli`
2. Corre `gemini` una vez en una terminal y elige **Iniciar sesión con Google** con tu cuenta **personal** o la del colectivo
   (o define `GEMINI_API_KEY` en tu entorno). Escribe `/quit` al terminar.
3. En `apps/worker/.env`: `AI_CLI=gemini` (opcional: `AI_GEMINI_MODEL=gemini-2.5-flash`).
4. `npm run check`

Qué hace el worker: `gemini --output-format json --approval-mode default` con el prompt por stdin, en una carpeta vacía con
`.gemini/settings.json` que excluye shell, archivos, memoria y servidores MCP. En mensajes no hay herramientas; en búsquedas solo
`google_web_search` y `web_fetch` (`--allowed-tools`). Nunca se usa `--yolo`.

**Sin verificar en este PC** (Gemini CLI no está instalado): los nombres exactos de opciones y herramientas pueden cambiar entre
versiones. Revísalos con `gemini --help`; todo se puede sobrescribir con `AI_CLI_ARGS_MENSAJE` / `AI_CLI_ARGS_BUSQUEDA`.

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

## Cómo trabaja

- Latido en `ai_workers` cada 20 s; sondeo cada 3 s; un trabajo a la vez.
- Cada ejecución: carpeta temporal vacía (se borra al terminar), entorno mínimo (PATH, perfil, temporales…; nunca `SUPABASE_*`),
  sin shell, tiempo máximo 120 s (mensaje) / 300 s (búsqueda) matando el árbol de procesos, salida máxima 2 MB.
- Salida: si el CLI responde el sobre JSON de Claude Code se usa su campo `result`; luego se toma el **último objeto JSON válido**
  del texto (admite bloques ```json). Los errores se guardan como mensaje corto en español (sin secretos).

## Pruebas

`npm test` (usa un CLI falso en `test/fixtures`; nunca ejecuta un CLI real ni habla con Supabase).
