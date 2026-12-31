/**
 * Fake en memoria del cliente de supabase-js para las pruebas de projects / dashboard / catálogos.
 * Implementa solo lo que usa la API: from().select/insert/update/delete + filtros (eq, neq, in, gt, gte,
 * lt, lte, is, not, ilike), order (incluido referencedTable), limit, single, maybeSingle, count/head,
 * selects embebidos `alias:tabla!fk(cols)` y `tabla(cols)`, y auth.getUser(token).
 * NUNCA llama a la red.
 */
import { randomUUID } from 'crypto';

export type Row = Record<string, any>;
export type Tables = Record<string, Row[]>;

interface DbError {
  code: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

interface Order {
  col: string;
  asc: boolean;
  nullsFirst?: boolean;
}

type SelectNode = { kind: 'star' } | { kind: 'col'; name: string } | { kind: 'embed'; alias: string; table: string; fk?: string; inner: SelectNode[] };

/** Ids fijos (uuid v4 válidos) de los 4 integrantes. */
export const MEMBER_IDS = {
  JP: '11111111-1111-4111-8111-111111111111',
  SM: '22222222-2222-4222-8222-222222222222',
  SO: '33333333-3333-4333-8333-333333333333',
  MO: '44444444-4444-4444-8444-444444444444',
} as const;

export const TEST_TOKEN = 'test-token-sm';
export const TEST_AUTH_USER = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'santiago@example.test' };

export function seedMembers(): Row[] {
  const base = '2026-01-01T00:00:00.000Z';
  return [
    { id: MEMBER_IDS.JP, code: 'JP', full_name: 'Juan Pablo Rondón', role: 'Proyectos y comercial', color: '#2A7F86', email: 'jp@example.test', auth_user_id: null, created_at: base },
    { id: MEMBER_IDS.SM, code: 'SM', full_name: 'Santiago Muñoz', role: 'Automatización y software', color: '#E8793A', email: TEST_AUTH_USER.email, auth_user_id: TEST_AUTH_USER.id, created_at: base },
    { id: MEMBER_IDS.SO, code: 'SO', full_name: 'Sara Ortegón', role: 'Mantenimiento y flotas', color: '#3D5A8A', email: 'so@example.test', auth_user_id: null, created_at: base },
    { id: MEMBER_IDS.MO, code: 'MO', full_name: 'Michel Osorio', role: 'SST y ambiental', color: '#4E8A3A', email: 'mo@example.test', auth_user_id: null, created_at: base },
  ];
}

export function seedServiceLines(): Row[] {
  return [
    { id: 3, name: 'Mantenimiento y flotas', color: '#3D5A8A' },
    { id: 1, name: 'Diseño mecánico y CAD', color: '#2A7F86' },
    { id: 6, name: 'Línea abierta', color: '#6B7A99' },
    { id: 2, name: 'Automatización y software', color: '#E8793A' },
    { id: 5, name: 'Proyectos y documentos', color: '#7A4E8A' },
    { id: 4, name: 'SST y ambiental', color: '#4E8A3A' },
  ];
}

export function seedTemplates(): Row[] {
  return [
    { id: randomUUID(), name: 'Zeta', language: 'es', audience: 'taller', body: '...' },
    { id: randomUUID(), name: 'Alfa', language: 'es', audience: 'taller', body: '...' },
    { id: randomUUID(), name: 'Primer contacto', language: 'en', audience: 'general', body: '...' },
  ];
}

const nowIso = () => new Date().toISOString();

/** Defaults de columnas según supabase/migrations/0001_schema.sql. */
const DEFAULTS: Record<string, () => Row> = {
  members: () => ({ email: null, auth_user_id: null, created_at: nowIso() }),
  accounts: () => ({
    kind: 'empresa', status: 'frio', priority: null, owner_id: null, last_contact_at: null, next_followup_at: null,
    created_at: nowIso(), updated_at: nowIso(),
  }),
  activities: () => ({
    account_id: null, project_id: null, member_id: null, channel: null, from_status: null, to_status: null,
    occurred_at: nowIso(), created_at: nowIso(),
  }),
  projects: () => ({
    account_id: null, description: null, status: 'propuesta', package: 'a_medida', billing: 'proyecto_cerrado',
    lead_id: null, sold_by_id: null, service_line_ids: [], estimated_hours: null, hourly_rate_cop: 42000,
    direct_costs_cop: 0, amount_cop: null, platform_fee_cop: 0, advance_paid: false, final_paid: false,
    start_date: null, due_date: null, delivered_at: null, created_at: nowIso(), updated_at: nowIso(),
  }),
  project_tasks: () => ({ status: 'pendiente', assignee_id: null, due_date: null, position: 0, created_at: nowIso() }),
  // `current_date` de Postgres = fecha UTC del servidor.
  time_entries: () => ({ worked_on: nowIso().slice(0, 10), note: null, created_at: nowIso() }),
};

const NOT_NULL: Record<string, string[]> = {
  projects: ['name'],
  project_tasks: ['project_id', 'title'],
  time_entries: ['project_id', 'member_id', 'hours'],
  activities: ['type', 'summary'],
};

/** FKs que se validan al insertar (col → tabla). */
const FKS: Record<string, Record<string, string>> = {
  projects: { account_id: 'accounts', lead_id: 'members', sold_by_id: 'members' },
  project_tasks: { project_id: 'projects', assignee_id: 'members' },
  time_entries: { project_id: 'projects', member_id: 'members' },
  activities: { account_id: 'accounts', project_id: 'projects', member_id: 'members' },
};

/** Borrados en cascada / set null (padre → [hija, columna, acción]). */
const ON_DELETE: Record<string, [string, string, 'cascade' | 'set null'][]> = {
  projects: [
    ['project_tasks', 'project_id', 'cascade'],
    ['time_entries', 'project_id', 'cascade'],
    ['activities', 'project_id', 'cascade'],
  ],
  accounts: [
    ['projects', 'account_id', 'set null'],
    ['activities', 'account_id', 'cascade'],
  ],
};

export interface Call {
  table: string;
  op: 'select' | 'insert' | 'update' | 'delete';
  payload?: unknown;
  filters: string[];
}

export class FakeSupabase {
  tables: Tables;
  calls: Call[] = [];
  /** token → usuario de auth */
  users = new Map<string, { id: string; email: string | null }>([[TEST_TOKEN, TEST_AUTH_USER]]);
  private failures: { table: string; op?: string; error: DbError }[] = [];

  constructor(seed: Partial<Tables> = {}) {
    this.tables = {
      members: seedMembers(),
      service_lines: seedServiceLines(),
      message_templates: seedTemplates(),
      accounts: [],
      contacts: [],
      activities: [],
      projects: [],
      project_tasks: [],
      time_entries: [],
      ...clone(seed),
    };
  }

  /** La próxima operación sobre `table` (y `op`, si se da) devuelve este error. */
  failNext(table: string, error: Partial<DbError> = {}, op?: Call['op']) {
    this.failures.push({ table, op, error: { code: error.code ?? 'XX000', message: error.message ?? 'boom' } });
  }

  takeFailure(table: string, op: string): DbError | null {
    const i = this.failures.findIndex((f) => f.table === table && (!f.op || f.op === op));
    if (i < 0) return null;
    return this.failures.splice(i, 1)[0].error;
  }

  /** Inserta filas con defaults (útil para preparar datos). */
  insert(table: string, rows: Row | Row[]): Row[] {
    const arr = (Array.isArray(rows) ? rows : [rows]).map((r) => withDefaults(table, r));
    (this.tables[table] ??= []).push(...arr);
    return arr;
  }

  get client(): any {
    return {
      from: (table: string) => new Query(this, table),
      auth: {
        getUser: async (token: string) => {
          const user = this.users.get(token);
          return user
            ? { data: { user }, error: null }
            : { data: { user: null }, error: { message: 'invalid JWT', status: 401 } };
        },
        // Preferencias (user_metadata): en estas pruebas nadie tiene ninguna guardada.
        admin: {
          getUserById: async (id: string) => ({ data: { user: { id, user_metadata: {} } }, error: null }),
        },
      },
    };
  }
}

function withDefaults(table: string, r: Row): Row {
  return { id: randomUUID(), ...(DEFAULTS[table]?.() ?? {}), ...clone(r) };
}

function clone<T>(v: T): T {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

function cmp(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function same(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a === b;
  return String(a) === String(b);
}

function parseList(raw: string): string[] {
  return raw
    .replace(/^\(/, '')
    .replace(/\)$/, '')
    .split(',')
    .map((s) => s.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}

function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out.filter(Boolean);
}

export function parseSelect(sel: string): SelectNode[] {
  const s = sel.replace(/\s+/g, '');
  return splitTop(s).map((item) => {
    if (item === '*') return { kind: 'star' } as const;
    const m = item.match(/^(?:([a-z_]+):)?([a-z_]+)(?:!([a-z_]+))?\((.*)\)$/);
    if (m) {
      return { kind: 'embed', alias: m[1] ?? m[2], table: m[2], fk: m[3], inner: parseSelect(m[4]) } as const;
    }
    return { kind: 'col', name: item } as const;
  });
}

const singular = (t: string) => t.replace(/s$/, '');

class Query implements PromiseLike<any> {
  private op: Call['op'] = 'select';
  private selectStr = '*';
  private returning: string | null = null;
  private countMode = false;
  private head = false;
  private filters: ((r: Row) => boolean)[] = [];
  private filterDesc: string[] = [];
  private orders: Order[] = [];
  private refOrders = new Map<string, Order[]>();
  private limitN: number | null = null;
  private mode: 'single' | 'maybe' | null = null;
  private payload: any;

  constructor(
    private readonly fake: FakeSupabase,
    private readonly table: string,
  ) {}

  select(cols = '*', opts?: { count?: string; head?: boolean }) {
    if (this.op === 'select') {
      this.selectStr = cols;
      this.countMode = !!opts?.count;
      this.head = !!opts?.head;
    } else this.returning = cols;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.op = 'insert';
    this.payload = rows;
    return this;
  }
  update(patch: Row) {
    this.op = 'update';
    this.payload = patch;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  private where(desc: string, fn: (r: Row) => boolean) {
    this.filterDesc.push(desc);
    this.filters.push(fn);
    return this;
  }
  eq(col: string, v: unknown) {
    return this.where(`${col}=eq.${v}`, (r) => same(r[col], v));
  }
  neq(col: string, v: unknown) {
    return this.where(`${col}=neq.${v}`, (r) => r[col] != null && !same(r[col], v));
  }
  in(col: string, vs: unknown[]) {
    return this.where(`${col}=in.(${vs.join(',')})`, (r) => vs.some((v) => same(r[col], v)));
  }
  gt(col: string, v: unknown) {
    return this.where(`${col}=gt.${v}`, (r) => r[col] != null && cmp(r[col], v) > 0);
  }
  gte(col: string, v: unknown) {
    return this.where(`${col}=gte.${v}`, (r) => r[col] != null && cmp(r[col], v) >= 0);
  }
  lt(col: string, v: unknown) {
    return this.where(`${col}=lt.${v}`, (r) => r[col] != null && cmp(r[col], v) < 0);
  }
  lte(col: string, v: unknown) {
    return this.where(`${col}=lte.${v}`, (r) => r[col] != null && cmp(r[col], v) <= 0);
  }
  is(col: string, v: null | boolean) {
    return this.where(`${col}=is.${v}`, (r) => (v === null ? r[col] == null : r[col] === v));
  }
  ilike(col: string, pattern: string) {
    const re = new RegExp(
      '^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$',
      'i',
    );
    return this.where(`${col}=ilike.${pattern}`, (r) => r[col] != null && re.test(String(r[col])));
  }
  not(col: string, operator: string, v: unknown) {
    if (operator === 'is') return this.where(`${col}=not.is.${v}`, (r) => (v === null ? r[col] != null : r[col] !== v));
    if (operator === 'in') {
      const list = parseList(String(v));
      // En SQL, NULL NOT IN (...) es NULL → la fila no pasa.
      return this.where(`${col}=not.in.${v}`, (r) => r[col] != null && !list.some((x) => same(r[col], x)));
    }
    if (operator === 'eq') return this.where(`${col}=not.eq.${v}`, (r) => r[col] != null && !same(r[col], v));
    throw new Error(`fake-supabase: not(${operator}) no implementado`);
  }
  order(col: string, opts: { ascending?: boolean; nullsFirst?: boolean; referencedTable?: string; foreignTable?: string } = {}) {
    const o: Order = { col, asc: opts.ascending !== false, nullsFirst: opts.nullsFirst };
    const ref = opts.referencedTable ?? opts.foreignTable;
    if (ref) this.refOrders.set(ref, [...(this.refOrders.get(ref) ?? []), o]);
    else this.orders.push(o);
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  single() {
    this.mode = 'single';
    return this;
  }
  maybeSingle() {
    this.mode = 'maybe';
    return this;
  }

  then<A = any, B = never>(ok?: ((v: any) => A | PromiseLike<A>) | null, ko?: ((e: any) => B | PromiseLike<B>) | null) {
    return Promise.resolve()
      .then(() => this.run())
      .then(ok, ko);
  }

  private run() {
    this.fake.calls.push({ table: this.table, op: this.op, payload: clone(this.payload), filters: this.filterDesc });
    const failure = this.fake.takeFailure(this.table, this.op);
    if (failure) return { data: null, error: failure, count: null, status: 500 };
    const tbl = (this.fake.tables[this.table] ??= []);
    const match = (r: Row) => this.filters.every((f) => f(r));

    let rows: Row[];
    let projectWith: string | null;
    if (this.op === 'select') {
      rows = tbl.filter(match);
      projectWith = this.selectStr;
    } else if (this.op === 'insert') {
      const input = Array.isArray(this.payload) ? this.payload : [this.payload];
      rows = input.map((r: Row) => withDefaults(this.table, r));
      for (const r of rows) {
        const err = this.check(r);
        if (err) return { data: null, error: err, count: null };
      }
      tbl.push(...rows);
      projectWith = this.returning;
    } else if (this.op === 'update') {
      rows = tbl.filter(match);
      for (const r of rows) {
        Object.assign(r, clone(this.payload));
        if ('updated_at' in r) r.updated_at = nowIso();
        const err = this.check(r);
        if (err) return { data: null, error: err, count: null };
      }
      projectWith = this.returning;
    } else {
      rows = tbl.filter(match);
      this.fake.tables[this.table] = tbl.filter((r) => !match(r));
      for (const r of rows) this.cascade(this.table, r.id);
      projectWith = this.returning;
    }

    rows = this.sort(rows, this.orders);
    if (this.limitN != null) rows = rows.slice(0, this.limitN);
    const count = rows.length;

    if (this.head) return { data: null, error: null, count };
    if (projectWith == null) return { data: null, error: null, count: this.countMode ? count : null };

    const nodes = parseSelect(projectWith);
    const data = rows.map((r) => this.project(this.table, r, nodes));
    if (this.mode === 'single') {
      if (data.length !== 1) {
        return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, count: null };
      }
      return { data: data[0], error: null, count: null };
    }
    if (this.mode === 'maybe') {
      if (data.length > 1) return { data: null, error: { code: 'PGRST116', message: 'multiple rows' }, count: null };
      return { data: data[0] ?? null, error: null, count: null };
    }
    return { data, error: null, count: this.countMode ? count : null };
  }

  private check(r: Row): DbError | null {
    for (const col of NOT_NULL[this.table] ?? []) {
      if (r[col] == null) return { code: '23502', message: `null value in column "${col}" violates not-null constraint` };
    }
    if (this.table === 'time_entries' && !(Number(r.hours) > 0)) {
      return { code: '23514', message: 'new row for relation "time_entries" violates check constraint "time_entries_hours_check"' };
    }
    for (const [col, target] of Object.entries(FKS[this.table] ?? {})) {
      if (r[col] != null && !(this.fake.tables[target] ?? []).some((t) => same(t.id, r[col]))) {
        return { code: '23503', message: `insert or update on table "${this.table}" violates foreign key constraint (${col})` };
      }
    }
    return null;
  }

  private cascade(table: string, id: string) {
    for (const [child, col, action] of ON_DELETE[table] ?? []) {
      const rows = this.fake.tables[child] ?? [];
      if (action === 'cascade') {
        const gone = rows.filter((r) => same(r[col], id));
        this.fake.tables[child] = rows.filter((r) => !same(r[col], id));
        for (const g of gone) this.cascade(child, g.id);
      } else rows.forEach((r) => same(r[col], id) && (r[col] = null));
    }
  }

  private sort(rows: Row[], orders: Order[]): Row[] {
    if (!orders.length) return rows;
    return [...rows].sort((a, b) => {
      for (const o of orders) {
        const va = a[o.col];
        const vb = b[o.col];
        if (va == null && vb == null) continue;
        // PostgREST: asc → nulls last, desc → nulls first (salvo nullsFirst explícito)
        const nullsFirst = o.nullsFirst ?? !o.asc;
        if (va == null) return nullsFirst ? -1 : 1;
        if (vb == null) return nullsFirst ? 1 : -1;
        const c = cmp(va, vb);
        if (c !== 0) return o.asc ? c : -c;
      }
      return 0;
    });
  }

  private project(table: string, row: Row, nodes: SelectNode[]): Row {
    const out: Row = {};
    for (const n of nodes) {
      if (n.kind === 'star') Object.assign(out, clone(row));
      else if (n.kind === 'col') out[n.name] = clone(row[n.name]);
      else out[n.alias] = this.embed(table, row, n);
    }
    return out;
  }

  private embed(table: string, row: Row, n: Extract<SelectNode, { kind: 'embed' }>): Row | Row[] | null {
    const target = this.fake.tables[n.table] ?? [];
    let manyToOneCol: string | null = null;
    let oneToManyCol: string | null = null;
    if (n.fk) {
      const body = n.fk.replace(/_fkey$/, '');
      if (body.startsWith(`${table}_`)) manyToOneCol = body.slice(table.length + 1);
      else if (body.startsWith(`${n.table}_`)) oneToManyCol = body.slice(n.table.length + 1);
      else throw new Error(`fake-supabase: fk ${n.fk} no relaciona ${table} con ${n.table}`);
    } else if (`${singular(n.table)}_id` in row) manyToOneCol = `${singular(n.table)}_id`;
    else oneToManyCol = `${singular(table)}_id`;

    if (manyToOneCol) {
      const rel = row[manyToOneCol] == null ? undefined : target.find((t) => same(t.id, row[manyToOneCol!]));
      return rel ? this.project(n.table, rel, n.inner) : null;
    }
    const children = target.filter((t) => same(t[oneToManyCol!], row.id));
    const orders = this.refOrders.get(n.alias) ?? this.refOrders.get(n.table) ?? [];
    return this.sort(children, orders).map((c) => this.project(n.table, c, n.inner));
  }
}

/** Congela solo `Date` (los timers reales siguen funcionando para supertest/http). */
export function freezeTime(iso: string) {
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'nextTick', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout',
      'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame',
      'requestIdleCallback', 'cancelIdleCallback',
    ],
  });
}
