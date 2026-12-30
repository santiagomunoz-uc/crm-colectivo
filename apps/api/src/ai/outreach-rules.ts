// Reglas por país antes de escribir en frío (CONTRACT.md → "Prospección").
// Copia en servidor de apps/web/src/lib/outreach-rules.ts: si una cambia, cambia la otra.
// Guía comercial, no asesoría legal.

export const OUTREACH_DISCLAIMER = 'Guía comercial, no asesoría legal';

export type OutreachRuleId = 'colombia' | 'latam' | 'alemania' | 'espana' | 'europa_correo' | 'eeuu';

export interface OutreachRule {
  id: OutreachRuleId;
  /** Países a los que aplica, como se muestran en la tabla. */
  countries: string;
  /** Cómo escribir. */
  how: string;
  /** Qué cuidar. */
  care: string | null;
}

export const OUTREACH_RULES: OutreachRule[] = [
  { id: 'colombia', countries: 'Colombia', how: 'Teléfono, WhatsApp o correo de la empresa, uno por uno', care: null },
  { id: 'latam', countries: 'Resto de Latinoamérica', how: 'Correo de ventas o formulario', care: 'Identificarse y ofrecer la baja' },
  { id: 'alemania', countries: 'Alemania', how: 'Formulario o carta', care: 'Correo sin permiso previo restringido' },
  { id: 'espana', countries: 'España', how: 'Teléfono o formulario', care: 'El correo suele exigir permiso' },
  {
    id: 'europa_correo',
    countries: 'Irlanda, Países Bajos, Portugal, Reino Unido',
    how: 'Correo general uno por uno',
    care: 'Identificarse y ofrecer la baja',
  },
  { id: 'eeuu', countries: 'Estados Unidos', how: 'Teléfono y correo', care: 'Identificarse, dirección postal y baja' },
];

/** minúsculas, sin tildes, sin puntuación, espacios colapsados */
export function normalizeCountry(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const ALIASES: Record<OutreachRuleId, string[]> = {
  colombia: ['colombia', 'co', 'col', 'republica de colombia'],
  latam: [
    'mexico', 'mx', 'estados unidos mexicanos', 'chile', 'cl', 'argentina', 'ar', 'peru', 'pe', 'ecuador', 'ec',
    'venezuela', 've', 'bolivia', 'bo', 'paraguay', 'py', 'uruguay', 'uy', 'panama', 'pa', 'costa rica', 'cr',
    'guatemala', 'gt', 'honduras', 'hn', 'el salvador', 'salvador', 'sv', 'nicaragua', 'ni', 'cuba',
    'republica dominicana', 'dominican republic', 'do', 'puerto rico', 'pr', 'brasil', 'brazil', 'br',
    'latinoamerica', 'latam', 'america latina', 'latin america',
  ],
  alemania: ['alemania', 'germany', 'deutschland', 'de'],
  espana: ['espana', 'spain', 'es'],
  europa_correo: [
    'irlanda', 'ireland', 'eire', 'ie',
    'paises bajos', 'holanda', 'netherlands', 'the netherlands', 'nederland', 'nl',
    'portugal', 'pt',
    'reino unido', 'united kingdom', 'uk', 'gb', 'gran bretana', 'great britain', 'inglaterra', 'england',
    'escocia', 'scotland', 'gales', 'wales', 'irlanda del norte', 'northern ireland',
  ],
  eeuu: [
    'estados unidos', 'estados unidos de america', 'eeuu', 'ee uu', 'eua', 'usa', 'us', 'u s a', 'u s',
    'united states', 'united states of america',
  ],
};

const BY_ALIAS = new Map<string, OutreachRule>();
for (const rule of OUTREACH_RULES) for (const alias of ALIASES[rule.id]) BY_ALIAS.set(alias, rule);

/** Regla para un país escrito en español o inglés (o su código ISO). Desconocido o vacío → null. */
export function ruleForCountry(country: string | null | undefined): OutreachRule | null {
  if (!country) return null;
  const key = normalizeCountry(country);
  if (!key) return null;
  return BY_ALIAS.get(key) ?? null;
}

/** Regla por país y, si no se reconoce, por región de la cuenta (`Colombia` / `Latinoamérica`). */
export function ruleForAccount(country: string | null | undefined, region: string | null | undefined): OutreachRule | null {
  const byCountry = ruleForCountry(country);
  if (byCountry) return byCountry;
  const r = region ? normalizeCountry(region) : '';
  if (r === 'colombia') return OUTREACH_RULES[0];
  if (r === 'latinoamerica') return OUTREACH_RULES[1];
  return null;
}
