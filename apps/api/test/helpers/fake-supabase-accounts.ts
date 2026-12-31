/**
 * Fake en memoria del cliente supabase-js para las pruebas de auth / accounts / activities / registro.
 * Simula lo suficiente de PostgREST (filtros, orden, embebidos por FK, single/maybeSingle) y además
 * registra cada consulta para poder afirmar sobre ella. NUNCA habla con la red.
 */
import { randomUUID } from 'node:crypto';

export type Row = Record<string, any>;
export interface DbError {
  code?: string;
  message: string;
}
export interface Result {
  data: any;
  error: DbError | null;
}

type Op = 'select' | 'insert' | 'update' | 'delete';
type Filter = { kind: string; col: string; value: any; arg?: any };

export interface QueryLog {
  table: string;
  op: Op;
  select?: string;
  payload?: any;
  filters: Filter[];
  orders: { col: string; ascending: boolean; nullsFirst?: boolean; referencedTable?: string }[];
  limit?: number;
  offset?: number;
  single?: 'single' | 'maybeSingle';
}

export interface FailRule {
  table: string;
  op?: Op;
  error: DbError;
  /** Cuántas veces fallar (por defecto 1). */
  times?: number;
}

const DEFAULTS: Record<string, () => Row> = {
  accounts: () => ({
    kind: 'empresa',
    status: 'frio',
    priority: null,
    owner_id: null,
    service_line_id: null,
    last_contact_at: null,
    next_followup_at: null,
    region: null,
    // 0003_prospeccion.sql
    added_by: null,
    import_batch_id: null,
    source_url: null,
    conflict: false,
    conflict_note: null,
    verified_at: null,
  }),
  import_batches: () => ({ file_name: null, created_by: null, row_count: 0 }),
  projects: () => ({ status: 'propuesta', service_line_ids: [] }),
  contacts: () => ({ is_decision_maker: false }),
  activities: () => ({ occurred_at: new Date().toISOString(), project_id: null, account_id: null }),
  members: () => ({ email: null, auth_user_id: null }),
  // 0006_notifications.sql
  notifications: () => ({ body: null, link: null, account_id: null, read_at: null, dedupe_key: null }),
};

/** LIKE de Postgres (con escape `\`), sin distinguir mayúsculas. */
export function likeToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    } else if (ch === '%') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'is');
}

function cmp(a: any, b: any): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Divide por comas al nivel 0 de paréntesis/comillas. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = false;
  let cur = '';
  for (const ch of s) {
    if (ch === '"') quote = !quote;
    if (!quote && ch === '(') depth++;
    if (!quote && ch === ')') depth--;
    if (!quote && depth === 0 && ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const singular = (t: string) => (t.endsWith('s') ? t.slice(0, -1) : t);

export class FakeSupabase {
  tables: Record<string, Row[]> = {};
  log: QueryLog[] = [];
  failures: FailRule[] = [];

  /** token → usuario de Auth (o null = token inválido). */
  authUsers = new Map<string, { id: string; email?: string } | null>();
  getUserCalls: string[] = [];
  /** Si se define, getUser lanza este error (fallo de red). */
  getUserThrows: Error | null = null;
  createUserCalls: any[] = [];
  deleteUserCalls: string[] = [];
  createUserResult: ((args: any) => Result) | null = null;
  /** user_metadata por id de usuario de Auth (admin.getUserById / updateUserById). */
  userMetadata = new Map<string, Record<string, unknown>>();
  updateUserCalls: { id: string; attrs: any }[] = [];
  /** Si se definen, getUserById / updateUserById devuelven este error (o lanzan si es Error). */
  getUserByIdError: { message: string; status?: number } | Error | null = null;
  updateUserError: { message: string; status?: number } | null = null;

  auth = {
    getUser: async (token: string) => {
      this.getUserCalls.push(token);
      if (this.getUserThrows) throw this.getUserThrows;
      const u = this.authUsers.get(token);
      if (!u) return { data: { user: null }, error: { message: 'invalid JWT', status: 401 } };
      return { data: { user: u }, error: null };
    },
    admin: {
      createUser: async (args: any) => {
        this.createUserCalls.push(args);
        if (this.createUserResult) return this.createUserResult(args);
        return { data: { user: { id: `auth-${randomUUID()}`, email: args.email } }, error: null };
      },
      getUserById: async (id: string) => {
        if (this.getUserByIdError instanceof Error) throw this.getUserByIdError;
        if (this.getUserByIdError) return { data: { user: null }, error: this.getUserByIdError };
        const known = [...this.authUsers.values()].find((u) => u?.id === id);
        if (!known && !this.userMetadata.has(id)) return { data: { user: null }, error: { message: 'User not found', status: 404 } };
        return { data: { user: { id, email: known?.email, user_metadata: structuredClone(this.userMetadata.get(id) ?? {}) } }, error: null };
      },
      updateUserById: async (id: string, attrs: any) => {
        this.updateUserCalls.push({ id, attrs: structuredClone(attrs) });
        if (this.updateUserError) return { data: { user: null }, error: this.updateUserError };
        if (attrs.user_metadata) this.userMetadata.set(id, structuredClone(attrs.user_metadata));
        return { data: { user: { id, user_metadata: this.userMetadata.get(id) ?? {} } }, error: null };
      },
      deleteUser: async (id: string) => {
        this.deleteUserCalls.push(id);
        return { data: {}, error: null };
      },
    },
  };

  constructor(seed: Record<string, Row[]> = {}) {
    for (const [t, rows] of Object.entries(seed)) this.tables[t] = rows.map((r) => ({ ...r }));
  }

  table(name: string): Row[] {
    return (this.tables[name] ??= []);
  }

  from(table: string) {
    return new FakeQuery(this, table);
  }

  fail(rule: FailRule) {
    this.failures.push({ times: 1, ...rule });
  }

  /** Consultas registradas, filtradas por tabla/op. */
  calls(table?: string, op?: Op): QueryLog[] {
    return this.log.filter((l) => (!table || l.table === table) && (!op || l.op === op));
  }

  takeFailure(table: string, op: Op): DbError | null {
    const i = this.failures.findIndex((f) => f.table === table && (!f.op || f.op === op));
    if (i < 0) return null;
    const f = this.failures[i];
    f.times = (f.times ?? 1) - 1;
    if (f.times <= 0) this.failures.splice(i, 1);
    return f.error;
  }

  /** Resuelve embebidos `alias:tabla!fk(cols)` / `tabla(cols)` sobre una fila. */
  project(table: string, row: Row, select: string, orders: QueryLog['orders']): Row {
    const out: Row = {};
    for (const tok of splitTop(select.replace(/\s+/g, ' '))) {
      const m = tok.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?\s*\((.*)\)$/s);
      if (!m) {
        if (tok === '*') Object.assign(out, row);
        else out[tok] = row[tok];
        continue;
      }
      const [, alias, target, fk, inner] = m;
      const key = alias ?? target;
      let col: string;
      let manyToOne: boolean;
      if (fk && fk.startsWith(`${table}_`)) {
        manyToOne = true;
        col = fk.slice(table.length + 1).replace(/_fkey$/, '');
      } else if (fk && fk.startsWith(`${target}_`)) {
        manyToOne = false;
        col = fk.slice(target.length + 1).replace(/_fkey$/, '');
      } else {
        manyToOne = false;
        col = `${singular(table)}_id`;
      }
      if (manyToOne) {
        const ref = this.table(target).find((r) => r.id === row[col]);
        out[key] = ref ? this.project(target, ref, inner, []) : null;
      } else {
        let kids = this.table(target).filter((r) => r[col] === row.id);
        for (const o of orders.filter((o) => o.referencedTable === target).reverse()) {
          kids = [...kids].sort((a, b) => cmp(a[o.col], b[o.col]) * (o.ascending ? 1 : -1));
        }
        out[key] = kids.map((k) => this.project(target, k, inner, []));
      }
    }
    return out;
  }
}

export class FakeQuery implements PromiseLike<Result> {
  private entry: QueryLog;
  private returning: string | null = null;

  constructor(
    private readonly db: FakeSupabase,
    table: string,
  ) {
    this.entry = { table, op: 'select', filters: [], orders: [] };
  }

  select(cols = '*') {
    if (this.entry.op === 'select') this.entry.select = cols;
    else this.returning = cols;
    return this;
  }
  insert(payload: any) {
    this.entry.op = 'insert';
    this.entry.payload = payload;
    return this;
  }
  update(payload: any) {
    this.entry.op = 'update';
    this.entry.payload = payload;
    return this;
  }
  delete() {
    this.entry.op = 'delete';
    return this;
  }
  private f(kind: string, col: string, value: any, arg?: any) {
    this.entry.filters.push({ kind, col, value, arg });
    return this;
  }
  eq(c: string, v: any) {
    return this.f('eq', c, v);
  }
  neq(c: string, v: any) {
    return this.f('neq', c, v);
  }
  is(c: string, v: any) {
    return this.f('is', c, v);
  }
  in(c: string, v: any[]) {
    return this.f('in', c, v);
  }
  not(c: string, op: string, v: any) {
    return this.f('not', c, v, op);
  }
  or(expr: string) {
    return this.f('or', '', expr);
  }
  ilike(c: string, v: string) {
    return this.f('ilike', c, v);
  }
  lte(c: string, v: any) {
    return this.f('lte', c, v);
  }
  gte(c: string, v: any) {
    return this.f('gte', c, v);
  }
  lt(c: string, v: any) {
    return this.f('lt', c, v);
  }
  gt(c: string, v: any) {
    return this.f('gt', c, v);
  }
  order(col: string, opts: { ascending?: boolean; nullsFirst?: boolean; referencedTable?: string } = {}) {
    this.entry.orders.push({ col, ascending: opts.ascending ?? true, ...opts });
    return this;
  }
  limit(n: number) {
    this.entry.limit = n;
    return this;
  }
  range(from: number, to: number) {
    this.entry.offset = from;
    this.entry.limit = to - from + 1;
    return this;
  }
  returns() {
    return this;
  }
  single() {
    this.entry.single = 'single';
    return this;
  }
  maybeSingle() {
    this.entry.single = 'maybeSingle';
    return this;
  }

  then<A = Result, B = never>(
    ok?: ((v: Result) => A | PromiseLike<A>) | null,
    ko?: ((e: any) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(ok, ko);
  }

  private matches(row: Row, f: Filter): boolean {
    const v = row[f.col];
    switch (f.kind) {
      case 'eq':
        return v === f.value;
      case 'neq':
        return v !== f.value;
      case 'is':
        return f.value === null ? v == null : v === f.value;
      case 'in':
        return (f.value as any[]).includes(v);
      case 'not':
        if (f.arg === 'is') return f.value === null ? v != null : v !== f.value;
        if (f.arg === 'in') {
          const list = String(f.value).replace(/^\(|\)$/g, '').split(',').map((x) => x.trim().replace(/^"|"$/g, ''));
          return v != null && !list.includes(String(v));
        }
        throw new Error(`not.${f.arg} no soportado en el fake`);
      case 'ilike':
        return typeof v === 'string' && likeToRegExp(f.value).test(v);
      case 'lte':
        return v != null && v <= f.value;
      case 'gte':
        return v != null && v >= f.value;
      case 'lt':
        return v != null && v < f.value;
      case 'gt':
        return v != null && v > f.value;
      case 'or':
        return splitTop(f.value).some((cond) => {
          const m = cond.match(/^(\w+)\.(ilike|eq)\.(.*)$/s);
          if (!m) throw new Error(`or() no soportado: ${cond}`);
          let val = m[3];
          if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
          const cell = row[m[1]];
          return m[2] === 'eq' ? String(cell) === val : typeof cell === 'string' && likeToRegExp(val).test(cell);
        });
      default:
        throw new Error(`filtro ${f.kind} no soportado`);
    }
  }

  private run(): Result {
    const { table, op } = this.entry;
    this.db.log.push(this.entry);
    const failure = this.db.takeFailure(table, op);
    if (failure) return { data: null, error: failure };

    const rows = this.db.table(table);
    const filtered = () => rows.filter((r) => this.entry.filters.every((f) => this.matches(r, f)));
    let result: Row[];
    let sel: string | null;

    if (op === 'insert') {
      const list = Array.isArray(this.entry.payload) ? this.entry.payload : [this.entry.payload];
      result = list.map((p: Row) => {
        const row = {
          id: randomUUID(),
          created_at: new Date().toISOString(),
          ...(DEFAULTS[table]?.() ?? {}),
          ...p,
        };
        rows.push(row);
        return row;
      });
      sel = this.returning;
    } else if (op === 'update') {
      result = filtered();
      for (const r of result) Object.assign(r, this.entry.payload);
      sel = this.returning;
    } else if (op === 'delete') {
      result = filtered();
      this.db.tables[table] = rows.filter((r) => !result.includes(r));
      sel = this.returning;
    } else {
      result = filtered();
      sel = this.entry.select ?? '*';
    }

    for (const o of [...this.entry.orders.filter((o) => !o.referencedTable)].reverse()) {
      result = [...result].sort((a, b) => {
        const x = a[o.col];
        const y = b[o.col];
        if (x == null || y == null) {
          if (x == null && y == null) return 0;
          const nullsFirst = o.nullsFirst ?? !o.ascending;
          return (x == null ? -1 : 1) * (nullsFirst ? 1 : -1);
        }
        return cmp(x, y) * (o.ascending ? 1 : -1);
      });
    }
    const offset = this.entry.offset ?? 0;
    if (this.entry.limit != null) result = result.slice(offset, offset + this.entry.limit);
    else if (offset) result = result.slice(offset);

    if (sel == null) return { data: null, error: null };
    const data = result.map((r) => this.db.project(table, r, sel!, this.entry.orders));

    if (this.entry.single) {
      if (data.length > 1) {
        return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple rows returned' } };
      }
      if (data.length === 0) {
        return this.entry.single === 'single'
          ? { data: null, error: { code: 'PGRST116', message: 'JSON object requested, 0 rows returned' } }
          : { data: null, error: null };
      }
      return { data: data[0], error: null };
    }
    return { data, error: null };
  }
}

// ───────────── Datos de prueba ─────────────

export const MEMBER_IDS = {
  JP: '00000000-0000-4000-8000-0000000000a1',
  SM: '00000000-0000-4000-8000-0000000000a2',
  SO: '00000000-0000-4000-8000-0000000000a3',
  MO: '00000000-0000-4000-8000-0000000000a4',
} as const;

export const TOKENS = {
  SM: 'token-sm',
  JP_UNLINKED: 'token-jp',
  STRANGER: 'token-stranger',
} as const;

export const AUTH_IDS = {
  SM: 'auth-user-sm',
  JP: 'auth-user-jp',
  STRANGER: 'auth-user-stranger',
} as const;

export function seedMembers(): Row[] {
  return [
    { id: MEMBER_IDS.JP, code: 'JP', full_name: 'Juan Pablo Rondón', role: 'Proyectos y comercial', color: '#2A7F86', email: 'jp@colectivo.test', auth_user_id: null },
    { id: MEMBER_IDS.SM, code: 'SM', full_name: 'Santiago Muñoz', role: 'Automatización y software', color: '#E8793A', email: 'sm@colectivo.test', auth_user_id: AUTH_IDS.SM },
    { id: MEMBER_IDS.SO, code: 'SO', full_name: 'Sara Ortegón', role: 'Mantenimiento y flotas', color: '#3D5A8A', email: null, auth_user_id: null },
    { id: MEMBER_IDS.MO, code: 'MO', full_name: 'Michel Osorio', role: 'SST y ambiental', color: '#4E8A3A', email: null, auth_user_id: null },
  ];
}

/** Fake con integrantes y usuarios de Auth estándar. */
export function makeFake(seed: Record<string, Row[]> = {}): FakeSupabase {
  const fake = new FakeSupabase({ members: seedMembers(), ...seed });
  fake.authUsers.set(TOKENS.SM, { id: AUTH_IDS.SM, email: 'sm@colectivo.test' });
  fake.authUsers.set(TOKENS.JP_UNLINKED, { id: AUTH_IDS.JP, email: 'JP@Colectivo.test' });
  fake.authUsers.set(TOKENS.STRANGER, { id: AUTH_IDS.STRANGER, email: 'nadie@otro.test' });
  return fake;
}
