# CRM Colectivo · Web

Frontend del CRM del Colectivo de Ingeniería Aplicada: Next.js 15 (App Router) + TypeScript + Tailwind + shadcn/ui.
Supabase se usa **solo para iniciar sesión**; todos los datos vienen de la API NestJS (`apps/api`) con
`Authorization: Bearer <access_token>`. El contrato está en `../../CONTRACT.md`.

## Correr en local

```bash
cd apps/web
npm install
cp .env.example .env.local   # completa las tres variables
npm run dev                  # http://localhost:3000
```

Variables (`.env.local`):

| Variable | Ejemplo |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xxxx.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key del proyecto |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` (sin `/api`) |

La API debe estar corriendo y aceptar el origen de la web en `WEB_ORIGIN`. Los usuarios se crean en
Supabase Auth (no hay registro público); para que la web reconozca a quién inició sesión, llena
`members.auth_user_id` con el id del usuario.

Otros comandos: `npm run build`, `npm run start`, `npm run lint`.

## Desplegar en Vercel

1. Nuevo proyecto en Vercel desde el repo, **Root Directory = `apps/web`**, preset Next.js.
2. Agrega las tres variables de entorno (con `NEXT_PUBLIC_API_URL` apuntando a la API desplegada).
3. En la API, agrega el dominio de Vercel a `WEB_ORIGIN`.
4. En Supabase → Authentication → URL Configuration, agrega el dominio como Site URL / Redirect URL.

## Estructura

- `src/middleware.ts` refresca la sesión y manda a `/login` si no hay usuario.
- `src/lib/api.ts` cliente tipado de la API; `src/lib/types.ts` tipos del esquema; `src/lib/labels.ts` etiquetas y colores.
- `src/app/(app)/…` páginas: Tablero, Prospectos (+ ficha), Proyectos (+ detalle), Equipo, Plantillas.
