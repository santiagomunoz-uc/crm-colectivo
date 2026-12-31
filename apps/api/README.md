# API · CRM Colectivo de Ingeniería Aplicada

NestJS 11 + TypeScript + `@supabase/supabase-js` (service role, solo servidor).
Contrato de endpoints y reglas de negocio: `../../CONTRACT.md`.

## Correr en local

```bash
cd apps/api
npm install
cp .env.example .env      # completar SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
npm run build
npm run start             # http://localhost:4000/api/health → {"ok":true}
npm test                  # pruebas de src/common/calc.ts (seguimientos, reparto, cotizador, fechas)
```

Durante el desarrollo: `npm run start:dev` (compila en modo watch) y, en otra terminal, `npm run start`.

Todas las rutas (salvo `/api/health`) exigen `Authorization: Bearer <access_token de Supabase Auth>`.

## Variables de entorno

| Variable | Ejemplo | Uso |
|---|---|---|
| `SUPABASE_URL` | `https://xxxx.supabase.co` | Proyecto de Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJ...` | Clave service role. **Solo servidor**, nunca en la web ni en git |
| `WEB_ORIGIN` | `http://localhost:3000,https://crm.vercel.app` | Orígenes permitidos por CORS (separados por coma) |
| `PORT` | `4000` | Puerto local (en Vercel no se usa) |
| `CRON_SECRET` | (texto aleatorio largo) | Secreto de `POST /api/cron/prospect-health`; vacío → la ruta responde 503 |

## Desplegar en Vercel

1. En Vercel: **Add New → Project**, importar el repositorio.
2. **Root Directory**: `apps/api`. Framework preset: **Other** (el `vercel.json` ya fija build e instalación).
3. En **Environment Variables** agregar `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `WEB_ORIGIN`
   (la URL del proyecto web en Vercel, sin `/` final).
4. Deploy. Probar `https://<api>.vercel.app/api/health`.
5. En el proyecto web, poner `NEXT_PUBLIC_API_URL=https://<api>.vercel.app`.

## Revisión automática de prospectos (cada 30 min)

GitHub Actions (`.github/workflows/revisar-prospectos.yml`) llama cada 30 min a `POST /api/cron/prospect-health` con
`Authorization: Bearer <CRON_SECRET>`. La API revisa las cuentas en **frío** y pasa a `descartado` solo las que de seguro ya no
están activas (reglas en `CONTRACT.md`). Para activarla:

1. Genera un secreto largo, por ejemplo con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. En Vercel, proyecto de la API → **Settings → Environment Variables**: `CRON_SECRET` = ese valor (Production) y vuelve a desplegar.
3. En GitHub, repositorio → **Settings → Secrets and variables → Actions → New repository secret**: `CRON_SECRET` = el mismo valor.
4. Pruébalo en **Actions → Revisar prospectos → Run workflow**; la respuesta trae `{ revisados, descartados, sin_dato, duracion_ms }`.

GitHub ejecuta los horarios con retraso (a veces 5–15 min) y **desactiva los workflows programados tras 60 días sin actividad en el
repositorio**: si deja de correr, actívalo de nuevo en la pestaña Actions (o haz cualquier commit).

Cómo funciona: `api/index.ts` crea la app Nest una sola vez sobre Express (`src/app.factory.ts`) y la reutiliza;
`vercel.json` reescribe todas las rutas a esa función conservando la URL original (`/api/...`).
