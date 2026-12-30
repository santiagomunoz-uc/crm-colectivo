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

## Desplegar en Vercel

1. En Vercel: **Add New → Project**, importar el repositorio.
2. **Root Directory**: `apps/api`. Framework preset: **Other** (el `vercel.json` ya fija build e instalación).
3. En **Environment Variables** agregar `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `WEB_ORIGIN`
   (la URL del proyecto web en Vercel, sin `/` final).
4. Deploy. Probar `https://<api>.vercel.app/api/health`.
5. En el proyecto web, poner `NEXT_PUBLIC_API_URL=https://<api>.vercel.app`.

Cómo funciona: `api/index.ts` crea la app Nest una sola vez sobre Express (`src/app.factory.ts`) y la reutiliza;
`vercel.json` reescribe todas las rutas a esa función conservando la URL original (`/api/...`).
