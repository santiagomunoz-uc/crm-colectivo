// Emite un enlace de registro personal por integrante.
// Uso (desde apps/api, después de `npm run build`):
//   node --env-file=.env scripts/invite-links.mjs [URL_DE_LA_WEB] [días]
// Por defecto usa WEB_URL de .env o http://localhost:3000, y 14 días de vigencia.
// Escribe los enlaces en scripts/invite-links.local.txt (ignorado por git) y no los imprime en consola.
// Un enlace deja de servir cuando su integrante ya creó el usuario.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const { createInviteToken } = require(join(here, '..', 'dist', 'src', 'common', 'invite.js'));

const secret = process.env.INVITE_SECRET;
if (!secret) {
  console.error('✗ Falta INVITE_SECRET en .env');
  process.exit(1);
}
const web = (process.argv[2] ?? process.env.WEB_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const days = Number(process.argv[3] ?? 14);

const members = [
  ['JP', 'Juan Pablo Rondón'],
  ['SM', 'Santiago Muñoz'],
  ['SO', 'Sara Ortegón'],
  ['MO', 'Michel Osorio'],
];

const expires = new Date(Date.now() + days * 86_400_000).toLocaleDateString('es-CO', { timeZone: 'America/Bogota' });
const lines = [
  `Enlaces de registro · CRM Colectivo de Ingeniería Aplicada`,
  `Vencen el ${expires}. Cada uno es personal: enviarlo solo a su dueño.`,
  '',
];
for (const [code, name] of members) {
  lines.push(`${name} (${code})`, `${web}/registro?t=${createInviteToken(code, secret, days)}`, '');
}
const out = join(here, 'invite-links.local.txt');
writeFileSync(out, lines.join('\n'), 'utf8');
console.log(`✓ 4 enlaces para ${web} guardados en ${out}`);
