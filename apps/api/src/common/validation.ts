import { Transform } from 'class-transformer';

/** Query string `'true'` / `'1'` → true; cualquier otro valor → false. */
export const QueryBoolean = () =>
  Transform(({ value }) => (typeof value === 'boolean' ? value : value === 'true' || value === '1'));

/** Recorta espacios; cadena vacía → undefined (no filtra). */
export const TrimOptional = () =>
  Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const t = value.trim();
    return t === '' ? undefined : t;
  });
