# Contrato común · CRM Colectivo de Ingeniería Aplicada

Fuente de verdad que comparten BD, API y web. Si algo aquí cambia, cambia en los tres.

## Contexto de negocio
Colectivo de 4 integrantes (Bogotá) que vende ingeniería a pymes: 5 líneas de servicio + 1 abierta.
El CRM sirve para: (1) trabajar 72 clientes potenciales **en frío** con un embudo y seguimientos,
(2) convertir los ganados en **proyectos** con tareas, horas y reparto de la plata.

Integrantes (`members.code`): `JP` Juan Pablo Rondón (Proyectos y comercial, #2A7F86),
`SM` Santiago Muñoz (Automatización y software, #E8793A), `SO` Sara Ortegón (Mantenimiento y flotas, #3D5A8A),
`MO` Michel Osorio (SST y ambiental, #4E8A3A).

Líneas (`service_lines.id`): 1 Diseño mecánico y CAD (#2A7F86) · 2 Automatización y software (#E8793A) ·
3 Mantenimiento y flotas (#3D5A8A) · 4 SST y ambiental (#4E8A3A) · 5 Proyectos y documentos (#7A4E8A) · 6 Línea abierta (#6B7A99).

Reglas de negocio:
- **Seguimiento en frío**: al pasar a `contactado` → `next_followup_at = now + 3 días`; a `seguimiento_1` → `now + 4 días` (día 7);
  a `seguimiento_2` → `null` (si no responde, se descarta a mano). Estados `respondio`/`diagnostico`/`cotizacion` → `now + 2 días`.
  `ganado`/`perdido`/`descartado` → `null`. Todo cambio de estado crea una `activity` tipo `cambio_estado` y, si el nuevo estado
  es contactado/seguimiento_1/seguimiento_2, actualiza `last_contact_at = now`.
- **Meta del embudo** (mensual): 50 contactos → 10 diagnósticos → 3 cotizaciones → 1 venta.
- **Cotizador**: `estimated_hours × hourly_rate_cop × 1,2 + direct_costs_cop`. Tarifa mínima 42.000 COP/h. Urgencia +30 %.
- **Reparto** de un proyecto: `neto = amount_cop − platform_fee_cop`; 10 % fondo común; 10 % comercial para `sold_by_id`;
  80 % ejecución repartido proporcional a las horas de `time_entries` de cada integrante.
- **Anticipo** 50 % antes de empezar; `advance_paid` y `final_paid` marcan cobros.
- Paquetes: `flota_al_dia` (líneas 3,4,2), `taller_en_regla` (4,1,2), `llave_en_mano` (1,5,2,4), `a_medida`.

## Esquema
`supabase/migrations/0001_schema.sql` (no modificar sin avisar). Datos iniciales: `supabase/seed.sql`.

## Arquitectura
```
crm-colectivo/
  supabase/            migrations + seed
  apps/api/            NestJS 10+ · TypeScript · @supabase/supabase-js con SERVICE ROLE (solo servidor)
  apps/web/            Next.js 15 App Router · TypeScript · Tailwind · shadcn/ui · @supabase/ssr (solo auth)
```
- La web **nunca** lee tablas: llama a la API con `Authorization: Bearer <access_token de Supabase Auth>`.
- La API valida el token con `supabase.auth.getUser(token)`; si no es válido → 401. `GET /api/health` es público.
- Usuarios: los 4 integrantes se crean en Supabase Auth (registro público desactivado). Además la API solo deja pasar
  a quien coincide con `members.auth_user_id` o `members.email` (se vincula en el primer acceso); otro usuario → 403.
- CORS: la API acepta el origen de `WEB_ORIGIN` (lista separada por comas).

### Variables de entorno
API (`apps/api/.env`): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WEB_ORIGIN`, `PORT=4000`, `CRON_SECRET` (revisión automática de prospectos).
Web (`apps/web/.env.local`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL` (ej. `http://localhost:4000`).

### Despliegue (dos proyectos de Vercel desde el mismo repo)
- `apps/api` → Vercel con `api/index.ts` que envuelve la app Nest (Express) como función serverless, instancia cacheada; `vercel.json` reescribe todo a esa función.
- `apps/web` → Vercel preset Next.js.

## API REST (prefijo global `/api`, JSON en snake_case = columnas de la BD)

| Método | Ruta | Notas |
|---|---|---|
| GET | `/api/health` | `{ ok: true }` sin auth |
| GET | `/api/members` | |
| GET | `/api/service-lines` | |
| GET | `/api/templates` | `message_templates` |
| GET | `/api/dashboard` | ver forma abajo |
| GET | `/api/accounts` | query: `status`, `owner_id`, `kind`, `region`, `q` (busca en name/city/country/sector/offer), `priority_only=true`, `due=true` (next_followup_at ≤ fin de hoy). Orden: priority asc nulls last, luego name. Incluye `owner` (member) embebido |
| GET | `/api/accounts/pipeline` | `[{ status, count }]` para todos los `lead_status` |
| GET | `/api/accounts/:id` | cuenta + `owner` + `contacts[]` + `activities[]` (desc) + `projects[]` |
| POST | `/api/accounts` | crea (status por defecto `frio`) |
| PATCH | `/api/accounts/:id` | edición parcial (no cambia status: para eso el endpoint de abajo) |
| DELETE | `/api/accounts/:id` | |
| POST | `/api/accounts/:id/status` | body `{ status, note?, member_id? }` aplica reglas de seguimiento; devuelve la cuenta |
| POST | `/api/accounts/:id/convert` | body `{ name, package?, billing?, lead_id?, sold_by_id?, amount_cop?, estimated_hours?, service_line_ids? }` → crea proyecto (`status='anticipo_pendiente'`), pone la cuenta en `ganado`, registra actividad; devuelve el proyecto |
| POST | `/api/accounts/:id/contacts` | |
| PATCH / DELETE | `/api/contacts/:id` | |
| GET | `/api/activities` | query `account_id` o `project_id` |
| POST | `/api/activities` | `{ account_id?, project_id?, member_id?, type, channel?, summary, occurred_at? }`; si es de cuenta y type ∈ mensaje/llamada/correo → actualiza `last_contact_at` |
| GET | `/api/projects` | query `status`, `lead_id`, `account_id`. Incluye `account` (id, name) y `lead` embebidos + `progress` (tareas hechas / total) |
| GET | `/api/projects/:id` | proyecto + `account` + `lead` + `sold_by` + `tasks[]` + `time_entries[]` (con member) + `split` + `quote` |
| POST | `/api/projects` | crea proyecto (con o sin cuenta) |
| PATCH | `/api/projects/:id` | |
| DELETE | `/api/projects/:id` | |
| POST | `/api/projects/:id/status` | `{ status, note? }` registra actividad; si `entregado` pone `delivered_at = hoy` |
| POST | `/api/projects/:id/tasks` | |
| PATCH / DELETE | `/api/tasks/:id` | |
| POST | `/api/projects/:id/time-entries` | `{ member_id, hours, worked_on?, note? }` |
| DELETE | `/api/time-entries/:id` | |
| POST | `/api/cron/prospect-health` | pública para el guard de integrantes, pero exige `Authorization: Bearer <CRON_SECRET>` (comparado en tiempo constante); sin `CRON_SECRET` → 503, mal → 401. Ver "Revisión automática de prospectos" |
| GET | `/api/me/ai-engines` | motor de IA preferido del integrante: `{ busqueda, mensaje }`, cada uno `auto` (def.) \| `claude` \| `opencode` \| `gemini` \| `antigravity`. Usuario de Auth inexistente → 404 |
| PUT | `/api/me/ai-engines` | mismo cuerpo, parcial (`{ mensaje: 'claude' }`); otro valor → 400; devuelve la preferencia completa. Fallo de Supabase Auth → 503 |

Formas calculadas:
```ts
// split (en GET /api/projects/:id)
{ net_cop, fund_cop, commercial_cop, commercial_member_id, execution_cop, total_hours,
  by_member: [{ member_id, code, full_name, hours, execution_cop, commercial_cop, total_cop }] }
// quote
{ estimated_hours, hourly_rate_cop, contingency: 1.2, direct_costs_cop, total_cop, urgent_total_cop /* ×1,3 */ }
// GET /api/dashboard
{ pipeline: [{ status, count }],
  funnel_month: { contacted, diagnostics, quotes, won, goals: { contacted: 50, diagnostics: 10, quotes: 3, won: 1 } },
  // "este mes" = actividades cambio_estado del mes con to_status contactado / diagnostico / cotizacion / ganado
  followups_due: Account[]  /* next_followup_at ≤ fin de hoy, máx 20 */,
  top_priority: Account[]   /* priority no nulo, no ganado/perdido/descartado */,
  projects_by_status: [{ status, count }],
  hours_month_by_member: [{ member_id, code, full_name, hours }],
  totals: { accounts, open_projects, revenue_cop /* suma amount_cop de proyectos no cancelados */ } }
```
Registro con enlace personal (públicas): `GET /api/registro?t=` → `{ code, full_name, role, color, used }`;
`POST /api/registro` `{ token, email, password≥10 }` crea el usuario y lo vincula. 404 enlace inválido, 410 vencido, 409 ya usado o correo de otro integrante.
`POST /api/accounts/:id/convert` sobre una cuenta ya `ganado` → 409 (otro proyecto del mismo cliente: `POST /api/projects`).

Errores: excepciones estándar de Nest (`400` validación con class-validator, `404` no existe, `401` sin token).

## Prospección · fase de obtención de leads fríos (migración `0003_prospeccion.sql`)

Del plan interno: semana 4 (25–29 ene 2027) = **lista de 50 prospectos listos, 12–13 por persona**; rutina semanal =
**3 contactos nuevos por persona**; si **25 contactos dejan menos de 3 conversaciones → cambiar el mensaje o el tipo de cliente**.
Fuentes: SECOP II, TED, USAspending, Contracts Finder (contratos ganados), Workana y Freelancer.com (proyectos abiertos),
directorios y sitio propio, y red directa (talleres, flotas, metalmecánicas que ya conocemos).

Columnas nuevas en `accounts`: `added_by` (member), `import_batch_id`, `source_url`, `conflict` (bool), `conflict_note`, `verified_at`.
Tabla nueva `import_batches(id, source, file_name, created_by, row_count, created_at)`.

**Calificación** (calculada en la API, nunca guardada). Seis chequeos, `score` = cuántos se cumplen (0–6):
| key | etiqueta | se cumple si |
|---|---|---|
| `senal` | Señal de compra | `kind='proyecto_abierto'` o `recent_award` no vacío |
| `linea` | Encaja con una línea | `service_line_id` no nulo |
| `canal` | Sabemos cómo contactarlo | `channel` no nulo **y** alguno de `email`/`phone`/`website`/`platform_url` |
| `responsable` | Tiene responsable | `owner_id` no nulo |
| `oferta` | Sabemos qué ofrecerle | `offer` no vacío |
| `decisor` | Sabemos quién decide | algún contacto con `is_decision_maker` |
`ready` (**listo para contactar**) = `canal && responsable && oferta && !conflict`. Con `conflict=true` nunca está listo.
Forma: `qualification: { score, ready, checks: [{ key, label, ok }] }`. Va en `GET /api/accounts/:id` y en cada fila
de `GET /api/accounts` (en la lista `decisor` usa los contactos de la cuenta; si no se cargan, cuenta como `false`).

**Duplicados** (normalización en la API, `src/common/dedupe.ts`):
- nombre: minúsculas, sin tildes, sin puntuación, sin sufijos societarios (`sas, s a s, sa, s a, ltda, limitada, inc, llc, ltd,
  gmbh, sl, s l, srl, sa de cv, spa, bv, plc, co, corp, corporation, company, cia`), espacios colapsados.
- dominio: de `website` (sin `www.`, sin protocolo/ruta) o del `email` si no es correo gratuito
  (`gmail, hotmail, outlook, yahoo, live, icloud, protonmail` …).
- `platform_url` exacto sin `?query`/`#` ni `/` final.
Es duplicado si coincide **cualquiera**: nombre normalizado igual, dominio igual o platform_url igual. `reason`: `nombre` | `dominio` | `enlace`.

**Rutas nuevas** (todas con auth de integrante):
| Método | Ruta | Notas |
|---|---|---|
| POST | `/api/prospecting/check` | body `{ name, website?, email?, platform_url? }` → `{ duplicates: [{ id, name, status, owner_code, reason }] }` (máx 5) |
| POST | `/api/prospecting/import` | body `{ source, file_name?, dry_run, rows: AccountInput[] }` (máx 500 filas; `AccountInput` = mismos campos que `POST /api/accounts`). Respuesta `{ batch_id \| null, created, skipped, rows: [{ index, result: 'nuevo' \| 'duplicado' \| 'invalido', errors: string[], duplicate?: { id, name, reason } }] }`. Duplicado también **dentro del mismo archivo**. Con `dry_run=false` crea solo las `nuevo` (status `frio`, `source` = el del lote si la fila no trae, `added_by` = quien importa, `import_batch_id`) y el lote. Si no hay ninguna nueva no crea lote. |
| GET | `/api/prospecting/batches` | últimos 20 lotes `{ id, source, file_name, row_count, created_at, created_by: { code, full_name } \| null, remaining }` (`remaining` = cuentas del lote que aún existen) |
| DELETE | `/api/prospecting/batches/:id` | deshace: borra las cuentas del lote que siguen en `frio` y sin actividades; devuelve `{ deleted, kept }`; borra el lote si `kept = 0` |
| POST | `/api/accounts/:id/verify` | `verified_at = now`; registra actividad `nota` "Proyecto verificado: sigue abierto"; devuelve la cuenta |
| GET | `/api/prospecting/summary` | ver forma abajo |

`POST /api/accounts` también: `added_by` = integrante autenticado si no viene; acepta `source_url`, `conflict`, `conflict_note`.
`PATCH /api/accounts/:id` acepta `source_url`, `conflict`, `conflict_note`, `verified_at`.

```ts
// GET /api/prospecting/summary   (semana = lunes 00:00 a domingo, hora de Bogotá)
{ deadline: '2027-01-29', goals: { ready_per_member: 13, ready_total: 50, weekly_new_contacts: 3 },
  members: [{ member_id, code, full_name, color,
              owned_cold,          // cuentas suyas en 'frio'
              ready,               // de esas, listas para contactar
              added_week,          // cuentas con added_by = él creadas esta semana
              contacted_week }],   // actividades cambio_estado a 'contactado' suyas (member_id) esta semana
  totals: { cold, ready, unassigned_cold, conflicts },
  message_check: { window: 25, contacted, conversations, min_conversations: 3, alert },
     // últimas 25 cuentas que pasaron a 'contactado' (por fecha de esa actividad); conversations = cuántas están hoy en
     // respondio/diagnostico/cotizacion/ganado; alert = contacted >= 25 && conversations < 3
  stale_open_projects: Account[],   // kind='proyecto_abierto', status 'frio', verified_at null o > 3 días (máx 20)
  missing: [{ key, count }] }       // por chequeo de calificación: cuántas cuentas en 'frio' sin conflicto NO lo cumplen
```

**Reglas por país antes de escribir** (datos estáticos en la web, `src/lib/outreach-rules.ts`): Colombia → teléfono, WhatsApp o
correo de la empresa, uno por uno · Resto de Latinoamérica → correo de ventas o formulario; identificarse y ofrecer la baja ·
Alemania → formulario o carta; correo sin permiso previo restringido · España → teléfono o formulario; el correo suele exigir
permiso · Irlanda, Países Bajos, Portugal, Reino Unido → correo general uno por uno; identificarse y ofrecer la baja ·
Estados Unidos → teléfono y correo; identificarse, dirección postal y baja. Aviso: "Guía comercial, no asesoría legal".

### Revisión automática de prospectos (cada 30 min, sin tablas nuevas)

GitHub Actions (`.github/workflows/revisar-prospectos.yml`, `*/30 * * * *` + manual, sin permisos de token) llama a
`POST /api/cron/prospect-health`. Solo toca cuentas con `status='frio'`; con señal **definitiva** las pasa a `descartado` por el mismo
camino que el cambio de estado manual (`AccountsService.changeStatus`: actividad `cambio_estado` con `member_id` null y nota
`Revisión automática: <motivo>`), y antes confirma que la cuenta sigue en frío. Las activas o dudosas no se escriben.
- `proyecto_abierto` en Freelancer.com: API pública `/api/projects/0.1/projects/<id>/` (id numérico de `platform_url`; sin id → sin dato);
  `result.status` closed / frozen / deleted o 404 → inactivo.
- `proyecto_abierto` en Workana: GET de `platform_url`; 404/410, redirección final al listado `/jobs` o texto "ya no está disponible"
  (es/pt/en) → inactivo. 403 de Cloudflare es lo normal desde servidores: sin dato.
- Otras plataformas: solo 404/410.
- `empresa` con `website`: NXDOMAIN (`ENOTFOUND`) o 404/410 en la portada → se repite ~20 s después en la misma corrida y solo se
  descarta si falla igual. Empresas sin sitio: se omiten.
- Siempre **sin dato** (nunca descarta): 403, 429, 5xx, tiempo agotado (8 s por petición), errores de red, páginas de desafío.
- Concurrencia 6, User-Agent `CRM-Colectivo-revision/1.0`, todo en < 90 s (la función de Vercel tiene 120 s); si no queda tiempo para
  la segunda prueba, la empresa queda sin dato.
- Respuesta: `{ revisados, descartados: [{ id, name, motivo }], sin_dato, duracion_ms }` (`revisados` no cuenta las omitidas).

## Plantillas editables y generador de mensajes con IA

**Plantillas** (`message_templates`, sin cambio de esquema): `language` ∈ `es|en|de`; `audience` ∈ `proyecto_abierto|taller|software|general`.
| Método | Ruta | Notas |
|---|---|---|
| POST | `/api/templates` | `{ name (1–120), language, audience, body (1–4000) }` → plantilla creada |
| PATCH | `/api/templates/:id` | parcial; 404 si no existe |
| DELETE | `/api/templates/:id` | 404 si no existe; devuelve `{ ok: true }` |

**Generador IA** (Claude API desde la API Nest; la clave `ANTHROPIC_API_KEY` vive solo en el servidor):
`POST /api/ai/message` body
`{ account_id, step: 'primer_contacto'|'seguimiento_1'|'seguimiento_2', channel?: contact_channel, template_id?, language?: 'es'|'en'|'de', instructions?: string (≤500) }`
→ `{ subject: string|null, body: string, language, channel, step, missing: string[], model }`.
- Por defecto `channel` = el de la cuenta (o `correo`), `language` = el de la cuenta, remitente = integrante autenticado.
- `subject` solo para `correo` (null en los demás). Largo: WhatsApp/LinkedIn ≤ 90 palabras, correo/formulario/plataforma ≤ 140.
- `missing` = datos que no tenía y dejó como `[corchetes]` (ej. `"[nombre]"`); nunca inventa datos de la empresa, cifras ni casos.
- Contexto enviado al modelo: datos públicos de la cuenta (nombre, tipo, sector, país, ciudad, contrato ganado, oferta, línea,
  proyecto/plataforma y presupuesto si es proyecto abierto), nombre y cargo del contacto decisor (o el primero) sin correo ni teléfono,
  resumen de las 3 últimas actividades, la plantilla elegida como guía de estilo, el remitente (nombre y rol) y la regla del país.
- Reglas del prompt (del plan interno): mensaje personal, corto y con un problema concreto; ofrecer diagnóstico gratis de 30 min
  (o muestra gratis en inglés para talleres); no prometer ingeniería firmada (vendemos apoyo técnico; lo que exija firma lo firma un
  aliado con matrícula/licencia); seguimiento 1 recuerda en 2–3 líneas, seguimiento 2 cierra con cortesía; identificarse y ofrecer
  la baja donde la regla del país lo pide; sin emojis, sin promesas de resultados.
- Errores: 404 cuenta/plantilla; 503 `"El generador con IA no está configurado"` sin `ANTHROPIC_API_KEY`; 502 si el modelo
  rechaza o falla (`"No se pudo generar el mensaje; intenta de nuevo"`). No guarda nada: el integrante revisa, edita y envía.
- Modelo `claude-opus-5-5`, esfuerzo `low`, salida estructurada (JSON schema), fallback del servidor ante rechazos.

## Búsqueda de prospectos en internet con IA (migración `0004_ai_usage.sql`)

Pestaña **Buscar** en Prospección. Claude busca en la web (herramienta de servidor `web_search_20260318`) y devuelve
**empresas u oportunidades**, nunca datos de personas: sin nombres, correos ni teléfonos personales; solo datos de la organización
(nombre, sitio, país, ciudad, sector) y el enlace donde se encontró. Lo que devuelve no se guarda solo: pasa por la misma revisión de
`POST /api/prospecting/import` (source `"Búsqueda IA"`), y el integrante elige qué entra.

`POST /api/prospecting/search` body
`{ query (10–300), region?: 'Colombia'|'Latinoamérica'|'Europa'|'EE. UU. y Canadá', kind?: 'empresa'|'proyecto_abierto',
   service_line_id?: 1–6, max_results?: 5–15 (def. 10) }` →
```ts
{ query, model, searches_used /* búsquedas web que hizo el modelo */, remaining_today,
  candidates: [{ index, name, kind, country, city|null, region|null, sector|null, website|null,
                 email|null /* solo buzón genérico de la empresa: info@, ventas@…; correos con nombre de persona se descartan */,
                 phone|null /* teléfono o PBX de la empresa, 7–21 dígitos */, contact_url|null /* página de contacto o formulario */,
                 source /* 'SECOP II' | 'TED' | 'USAspending' | 'Contracts Finder' | 'Workana' | 'Freelancer.com' | 'Directorio' | 'Otro' */,
                 source_url /* obligatorio: la página donde está la evidencia */,
                 signal /* por qué es prospecto, 1 frase */, recent_award|null, offer /* qué ofrecerle, 1 frase */,
                 service_line_id|null, confidence: 'alta'|'media'|'baja',
                 duplicate: { id, name, reason } | null   /* contra la BD, mismas reglas de dedupe */,
                 conflict_hint: string | null /* p. ej. carrocerías → choca con el empleo de Juan Pablo */ }] }
```
- Al importar un candidato `empresa`: `email`, `phone`, `channel` (correo > teléfono > formulario) y `notes` = "Formulario de contacto: <url>". Un `proyecto_abierto` no lleva contacto (se contacta por su plataforma).
- Candidato sin `source_url` válido (http/https) o sin nombre → se descarta en el servidor. Duplicados dentro de la misma respuesta → se dejan una vez.
- **Límite diario**: 10 búsquedas por integrante por día de Bogotá, contadas en `ai_usage` (kind `busqueda`), que se escribe al terminar
  (también si el modelo falló después de buscar). Si ya usó 10 → 429 `"Llegaste al límite de 10 búsquedas por hoy"`.
  `GET /api/prospecting/search/quota` → `{ limit: 5, used, remaining_today }`.
- El modelo usa `max_uses` 5 de `web_search`, entrega el resultado llamando una herramienta propia `reportar_candidatos`
  (`strict: true`, `tool_choice: auto`) y respeta `pause_turn` (reanudar hasta 3 veces). Errores como el generador: 503 sin clave,
  502 si falla. Modelo `claude-opus-5-5`, esfuerzo `medium`.
- Regla de conflicto en el prompt: no proponer clientes del empleador ni competidores; carrocerías choca con el empleo de Juan Pablo
  (si aparece, `conflict_hint`). Fuentes preferidas: SECOP II, TED, USAspending, Contracts Finder, Workana, Freelancer.com, directorios
  y sitios de empresas.

## Motor de IA por CLI (migración `0005_ai_jobs.sql`)

Las dos funciones de IA (mensaje y búsqueda) pueden correr con **dos motores**:
- `api`: Claude API con `ANTHROPIC_API_KEY` (lo descrito arriba; respuesta inmediata).
- `cli` (**por defecto**): un CLI de IA instalado en el PC de un integrante (Claude Code, opencode o cualquier comando que lea
  el prompt por stdin y escriba texto). La API **encola** y un **worker local** (`apps/worker`) lo ejecuta.
Selección: `AI_ENGINE=cli|api` en la API; sin `AI_ENGINE` → `api` si hay `ANTHROPIC_API_KEY`, si no `cli`.

**Flujo con `cli`**
1. `POST /api/ai/message` y `POST /api/prospecting/search` validan igual (404/400/429 de cuota iguales; la cuota de búsquedas se
   cuenta al encolar), arman `{ system, user }` con los mismos constructores de prompt y crean `ai_jobs` (`pendiente`).
   Responden **202** `{ job_id, status: 'pendiente', engine: 'cli' }`.
2. El worker toma el trabajo con `rpc('claim_ai_job', { p_worker })`, ejecuta el CLI y guarda `result` (JSON crudo) → `listo`,
   o `error` con mensaje corto.
3. `GET /api/ai/jobs/:id` (solo el integrante que lo creó; otro → 404) →
   `{ id, kind, status, created_at, started_at, finished_at, error, result }`. Con `status='listo'`, `result` ya viene
   **posprocesado por la API** con la misma forma que la respuesta síncrona (`mensaje` → forma de `/api/ai/message`;
   `busqueda` → forma de `/api/prospecting/search`, con `duplicate`/`conflict_hint` calculados al leer). Si el JSON crudo no sirve →
   `status='error'`, `error: "La IA devolvió una respuesta que no se pudo leer; intenta de nuevo"`.
   Un trabajo `pendiente` por más de **3 min** o `en_proceso` por más de **8 min** se marca `vencido` al leerlo:
   `error: "El motor de IA no respondió. Revisa que el worker esté encendido."`.
4. `GET /api/ai/engine` → `{ engine: 'api'|'cli', online: boolean, workers: [{ id, engine, host, last_seen_at }] }`;
   `online` = algún worker visto hace < 60 s (con `api` siempre `true` si hay clave). `workers[].engine` = preajuste del worker o,
   con CLI de respaldo activo, `principal+respaldo` (p. ej. `claude+gemini`; la web lo muestra "Claude Code + Gemini CLI").
5. Con motor `api` las rutas siguen respondiendo 200 síncrono como antes (la web maneja ambos casos).
6. **Motor preferido por integrante** (sin tablas nuevas): se guarda en `user_metadata.ai_engines = { busqueda, mensaje }` de su usuario
   de Supabase Auth (la API lo escribe con la service role: lee el metadata actual y lo mezcla, nunca borra otras claves). Al encolar,
   la API lee la preferencia del tipo de trabajo (una llamada) y, si no es `auto`, agrega `input.meta.engine` (p. ej. `"antigravity"`).
   Si no se puede leer, encola sin ella (aviso en el log) y la petición no falla. En la web: tarjeta "Motor de IA" en **Mi cuenta**
   (`/cuenta`) y "Motor preferido: X · Cambiar" junto al estado del motor cuando no es Automático.

**Salida que se le pide al CLI**: el prompt de usuario termina con la instrucción de responder **solo** un objeto JSON con el esquema
del caso (mensaje: `{subject, body, missing}`; búsqueda: `{candidates:[…]}` con los campos de `reportar_candidatos`). El worker
extrae el **último objeto JSON válido** del texto (o del campo `result` si el CLI responde JSON envolvente, como `claude -p --output-format json`).

**Worker** (`apps/worker`, Node + TypeScript, se corre con `npm run worker` en el PC; lee `../api/.env` para `SUPABASE_URL` y
`SUPABASE_SERVICE_ROLE_KEY`, y su propio `.env` para el motor):
- `AI_CLI=auto` (**por defecto**, también si está vacío): detecta sin red los motores del PC (claude; opencode CLI o, si no, la app
  OpenCode Desktop, arrancada al primer uso; gemini solo con `GEMINI_API_KEY`/`GOOGLE_CLOUD_PROJECT`/`GOOGLE_CLOUD_PROJECT_ID`;
  antigravity si está instalada, y se salta en el trabajo si la app está cerrada) y los prueba en el orden de `AI_CLI_ORDEN_BUSQUEDA` /
  `AI_CLI_ORDEN_MENSAJE` (listas por comas; def. `claude,opencode,gemini,antigravity`), pasando al siguiente ante error (mismas clases
  que el respaldo), nunca después de "Worker detenido". Cada motor con sus argumentos por defecto. Varios errores → resumen
  `motor: error · motor: error` (≤ 300 caracteres). Latido `engine` = los motores en uso en orden (p. ej. `claude+opencode-app+antigravity`).
  `AI_CLI_RESPALDO` con `auto` → error al arrancar.
  **Preferencia del usuario**: si `input.meta.engine` es un motor conocido y está entre los detectados en ese PC, se prueba **primero**
  (`opencode` = CLI o, si no, la app) y luego el orden normal del tipo sin repetirlo; si no está en ese PC, se usa el orden normal.
  Log: `preferencia del usuario: X`. Con un `AI_CLI` fijo, `meta.engine` se ignora.
- **Tiempo por trabajo** (todos los modos): total **7 min** búsqueda / **3 min** mensaje sumando intentos; cada intento usa
  min(su tiempo: búsqueda 300 s, mensaje 120 s; lo que queda); Antigravity en búsqueda usa todo lo que queda; con < 5 s no se empieza
  otro. La web espera hasta 12 min (3 pendiente + 8 en proceso + margen).
- `AI_CLI=claude|antigravity|gemini|opencode|opencode-app|opencode-server|custom` (gemini: `AI_GEMINI_MODEL` opcional; solo herramientas web en búsqueda, ninguna en mensajes), `AI_CLI_COMMAND` (solo `custom`; el prompt llega por stdin), `WORKER_ID` (def. nombre del equipo).
- `AI_CLI_RESPALDO=claude|gemini|opencode|antigravity` (opcional, distinto de `AI_CLI`; otro valor → error al arrancar): si el principal falla
  (no encontrado, código ≠ 0, tiempo agotado, salida ilegible o > 2 MB) y no es "Worker detenido", el trabajo se reintenta **una vez**
  con el respaldo y sus argumentos por defecto (sin `AI_CLI_PATH`/`AI_CLI_ARGS_*`). Si fallan los dos, `error` menciona ambos.
  Si el respaldo no se encuentra al arrancar, aviso y sin respaldo. Qué CLI respondió queda solo en el log del worker (no se guarda).
- Preajuste `gemini`: `--skip-trust` (confía solo en la carpeta temporal vacía, en esa sesión; sin interfaz, una carpeta no
  confiable hace salir a Gemini CLI ≥ 0.7x), restricciones por bandera con un archivo de política (`--policy`/`--admin-policy`: deny a
  todas las herramientas y a MCP; en búsqueda allow solo `google_web_search`/`web_fetch`), `--extensions none`, más
  `.gemini/settings.json` para versiones viejas. Gemini CLI ya no acepta cuentas personales de Google: solo `GEMINI_API_KEY` o Google Cloud.
- Preajuste `antigravity` (cuenta personal de Google; requiere la app de escritorio **abierta**): `language_server.exe agentapi
  new-conversation --model=<AI_ANTIGRAVITY_MODEL, def. flash> --title="CRM · mensaje|búsqueda" <prompt>` (prompt > 30 000 caracteres →
  error) con `ANTIGRAVITY_LS_ADDRESS`/`ANTIGRAVITY_CSRF_TOKEN` del `hub_<puerto>.json` vivo (el token nunca se registra). La
  respuesta se lee en solo lectura del SQLite de la conversación (último paso `PLANNER_RESPONSE` terminado, estable en dos sondeos
  cada 1,5 s) y pasa por la misma extracción de JSON. **Riesgo aceptado**: agentapi no permite limitar herramientas
  (`commandExecutionPolicy: eager`); solo se le pide por escrito no ejecutar comandos ni tocar archivos.
- Preajuste `claude`: `claude -p --output-format json` con herramientas **solo** de lectura web para búsqueda
  (`WebSearch`, `WebFetch`) y **ninguna** para mensajes; nunca Bash/Edit/Write ni MCP. Preajuste `opencode`: `opencode run` con
  el prompt por stdin. Ambos se pueden ajustar con `AI_CLI_ARGS_MENSAJE` / `AI_CLI_ARGS_BUSQUEDA`.
- Cada ejecución en una carpeta temporal vacía, sin heredar variables con secretos (no pasa `SUPABASE_*` al CLI), con tiempo máximo
  (por intento mensaje 120 s, búsqueda 300 s; total por trabajo 3 / 7 min), un trabajo a la vez, latido en `ai_workers` cada 20 s, sondeo cada 3 s.
- El CLI usa la cuenta con la que esté iniciado en ese PC: debe ser una cuenta **personal o del colectivo**, nunca una de trabajo.

## Notificaciones (migración `0006_notifications.sql`)

Campana en el encabezado de la web. Cada integrante ve **solo las suyas**. Las crea la API (nunca la web) y
`NotificationsService.notify` nunca lanza: si no se pudo guardar, se registra en el log y la acción que la provocó sigue.

Tabla `notifications(id, member_id → members on delete cascade, kind, title, body, link, account_id → accounts on delete cascade,
read_at, created_at, dedupe_key)`; índice único `(member_id, dedupe_key)` donde `dedupe_key` no es nulo (la misma clave no se repite
para el mismo integrante; una carrera que choca con el índice, 23505, se ignora); índice `(member_id, read_at, created_at desc)`; RLS activado.
`kind` ∈ `asignado | seguimiento | tarea | ia_listo | ia_error | motor_apagado`. `link` es una ruta interna de la web.

| Método | Ruta | Notas |
|---|---|---|
| GET | `/api/notifications` | query `unread=true`, `limit` (1–100, def. 30) → `{ items: Notification[], unread: number }`, más nuevas primero. Antes de leer hace el **barrido** (abajo) |
| POST | `/api/notifications/:id/read` | marca leída la propia (idempotente) y la devuelve; de otro integrante o inexistente → 404; id no UUID → 400 |
| POST | `/api/notifications/read-all` | marca leídas todas las propias → `{ updated, unread: 0 }` |

```ts
Notification = { id, member_id, kind, title, body: string|null, link: string|null, account_id: string|null,
                 read_at: string|null, created_at }   // dedupe_key no se expone
```

**Cuándo se crean**
| kind | Disparador | Texto / enlace | dedupe_key |
|---|---|---|---|
| `asignado` | `POST /api/accounts` con `owner_id` ≠ quien crea; `PATCH /api/accounts/:id` cuando `owner_id` cambia a otro integrante distinto de quien edita | "Te asignaron un prospecto: <nombre>" · "Te lo asignó <nombre>." · `/prospectos/<id>` | — |
| `asignado` | `POST /api/prospecting/import` (no `dry_run`): **una por responsable y lote** (sin contar a quien importa) | "Te asignaron N prospectos (importación)" · nombres · `/prospectos?owner=<member_id>`; con 1 → "Te asignaron un prospecto (importación): <nombre>" · `/prospectos/<id>` | `import:<batch_id>` |
| `ia_listo` / `ia_error` | `GET /api/ai/jobs/:id` al leer un trabajo terminado (`listo`, `error`, `vencido`, también el `error` por JSON ilegible) **y** barrido en `GET /api/notifications` de los trabajos propios terminados en las últimas 24 h (la web pudo dejar de consultar) | búsqueda: "La búsqueda con IA terminó/falló" · `/prospeccion?tab=buscar`; mensaje: "El borrador de mensaje para <cuenta> está listo" / "El mensaje con IA para <cuenta> falló" · `/prospectos/<account_id>`. En error el cuerpo es el `error` del trabajo | `job:<id>` |
| `seguimiento` | barrido en `GET /api/notifications`: cuentas con `owner_id` = el integrante, `next_followup_at` ≤ fin de hoy (Bogotá) y estado no ganado/perdido/descartado | "Tienes N seguimientos para hoy" · nombres · `/prospectos?due=1&owner=<member_id>` (con 1: `/prospectos/<id>`) | `seguimiento:<AAAA-MM-DD>` |
| `tarea` | barrido en `GET /api/notifications`: `project_tasks` con `assignee_id` = el integrante, `status` ≠ `hecho`, `due_date` ≤ hoy (Bogotá) | "Tienes N tareas para hoy o vencidas" · títulos + "Vencidas: k." · `/proyectos/<id>` si son de un solo proyecto, si no `/proyectos` | `tarea:<AAAA-MM-DD>` |
| `motor_apagado` | reservado (aún no se genera) | | |

Los resúmenes diarios se crean una vez por día (la primera consulta del día con algo pendiente); lo que venza más tarde ese
mismo día no crea otro. Cada parte del barrido falla por separado sin romper el GET.

**Web**: campana con contador (número, tope "9+") y `aria-label` "Notificaciones, N sin leer"; consulta cada 60 s con la pestaña
visible y al volver a ella; si el contador sube muestra un aviso (sonner) con el título más nuevo (no en la primera carga; no para `ia_*`
de menos de 10 s si la página está visible, porque esa pantalla ya mostró el resultado). Opcional "Avisarme en el escritorio"
(API Notification del navegador; pide permiso solo al activarlo; se guarda en `localStorage`) para avisar con la pestaña oculta.

## Textos de la interfaz
Todo en español. Etiquetas de estados:
frio "En frío", contactado "Contactado", seguimiento_1 "Seguimiento 1 (día 3)", seguimiento_2 "Seguimiento 2 (día 7)",
respondio "Respondió", diagnostico "Diagnóstico", cotizacion "Cotización", ganado "Ganado", perdido "Perdido", descartado "Descartado".
Proyectos: propuesta "Propuesta", anticipo_pendiente "Anticipo pendiente", en_curso "En curso", revision "Revisión",
entregado "Entregado", soporte "Soporte (15 días)", cerrado "Cerrado", cancelado "Cancelado".
