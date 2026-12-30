/** Ejecuta el CLI sin shell, con carpeta temporal vacía, entorno mínimo, tiempo máximo y tope de salida. */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

export const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

export interface RunOptions {
  file: string;
  args: string[];
  stdin: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  files?: Record<string, string>;
  maxBytes?: number;
  signal?: AbortSignal;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  aborted: boolean;
  spawnError: string | null;
}

/** Mata el proceso y sus hijos. */
export function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      const k = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, shell: false });
      k.on('error', () => undefined);
    } catch {
      /* ya terminó */
    }
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* ya terminó */
    }
  }
}

export async function runCli(opts: RunOptions): Promise<RunResult> {
  const cwd = await mkdtemp(join(tmpdir(), 'crm-ia-'));
  try {
    for (const [name, content] of Object.entries(opts.files ?? {})) {
      const target = join(cwd, name);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content, 'utf8');
    }
    return await new Promise<RunResult>((resolve) => {
      const max = opts.maxBytes ?? MAX_OUTPUT_BYTES;
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      let outBytes = 0;
      let errBytes = 0;
      let timedOut = false;
      let truncated = false;
      let aborted = false;
      let done = false;

      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(opts.file, opts.args, {
          cwd,
          env: opts.env,
          shell: false,
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (e) {
        resolve({ code: null, stdout: '', stderr: '', timedOut, truncated, aborted, spawnError: (e as NodeJS.ErrnoException).code ?? 'spawn' });
        return;
      }

      const stop = () => killTree(child.pid);
      const timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, opts.timeoutMs);
      const onAbort = () => {
        aborted = true;
        stop();
      };
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      if (opts.signal?.aborted) onAbort();

      const collect = (chunks: Buffer[], which: 'out' | 'err') => (b: Buffer) => {
        const used = which === 'out' ? outBytes : errBytes;
        const room = Math.max(0, max - used);
        const piece = b.length > room ? b.subarray(0, room) : b;
        if (piece.length) chunks.push(piece);
        if (which === 'out') outBytes += piece.length;
        else errBytes += piece.length;
        // Pasarse del tope en stdout invalida la respuesta: se corta el proceso. En stderr solo se descarta el resto.
        if (b.length > room && which === 'out' && !truncated) {
          truncated = true;
          stop();
        }
      };
      child.stdout!.on('data', collect(out, 'out'));
      child.stderr!.on('data', collect(err, 'err'));

      const finish = (code: number | null, spawnError: string | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        resolve({
          code,
          stdout: Buffer.concat(out).toString('utf8'),
          stderr: Buffer.concat(err).toString('utf8'),
          timedOut,
          truncated,
          aborted,
          spawnError,
        });
      };
      child.on('error', (e: NodeJS.ErrnoException) => finish(null, e.code ?? 'spawn'));
      child.on('close', (code) => finish(code, null));

      child.stdin!.on('error', () => undefined); // EPIPE si el CLI no lee stdin
      child.stdin!.end(opts.stdin, 'utf8');
    });
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
