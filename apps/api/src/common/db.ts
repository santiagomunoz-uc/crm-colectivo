import {
  BadRequestException,
  HttpException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';

interface DbError {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

interface DbResult<T> {
  data: T | null;
  error: DbError | null;
}

const logger = new Logger('Supabase');

/** Traduce un error de PostgREST/Postgres a una excepción HTTP de Nest. */
export function toHttpError(error: DbError, what = 'Registro'): HttpException {
  const code = error.code ?? '';
  // .single() sin filas
  if (code === 'PGRST116') return new NotFoundException(`${what} no encontrado`);
  // 23xxx = violación de restricción (FK, not null, check…); 22xxx = dato inválido (uuid, enum, número)
  if (code.startsWith('23') || code.startsWith('22')) {
    return new BadRequestException(error.message);
  }
  // PGRST1xx/PGRST2xx = petición mal formada (columna o relación inexistente)
  if (code.startsWith('PGRST')) return new BadRequestException(error.message);
  logger.error(`${code} ${error.message}`);
  return new InternalServerErrorException('Error de base de datos');
}

/** Devuelve `data` o lanza la excepción HTTP adecuada. */
export function unwrap<T>(res: DbResult<T>, what?: string): T {
  if (res.error) throw toHttpError(res.error, what);
  return res.data as T;
}

/** Como `unwrap`, pero 404 si no hay fila (útil con `.maybeSingle()`). */
export function unwrapOne<T>(res: DbResult<T>, what = 'Registro'): T {
  const data = unwrap(res, what);
  if (data == null) throw new NotFoundException(`${what} no encontrado`);
  return data;
}

/** Para `delete().select('id')`: 404 si no borró nada. */
export function unwrapDeleted(res: DbResult<{ id: string }[]>, what = 'Registro'): { ok: true; id: string } {
  const rows = unwrap(res, what);
  if (!rows || rows.length === 0) throw new NotFoundException(`${what} no encontrado`);
  return { ok: true, id: rows[0].id };
}

/** Quita claves `undefined` (no enviadas) para no pisar columnas en un PATCH. */
export function compact<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Escapa los comodines de LIKE/ILIKE (`\`, `%`, `_`) para comparar un valor literal. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Tamaño de página por defecto de PostgREST (`max-rows`). */
export const PAGE_SIZE = 1000;

/**
 * Lee todas las filas de una consulta paginando con `.range()` (PostgREST corta en 1000 por defecto).
 * `build(from, to)` debe devolver la consulta ya filtrada y con un orden estable.
 */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<DbResult<T[]>>,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = unwrap(await build(from, from + pageSize - 1)) ?? [];
    out.push(...page);
    if (page.length < pageSize) return out;
  }
}

/** Parte una lista en trozos (para filtros `in.(...)` sin URLs gigantes). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
