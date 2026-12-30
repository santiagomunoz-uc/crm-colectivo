import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeCandidates, CliNotFoundError, compareVersions, opencodeCandidates, parseCmdShim, resolveCli, versionOf } from '../src/resolve';

let root: string;
const touch = (...parts: string[]) => {
  const p = join(root, ...parts);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, 'x');
  return p;
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'resolve-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const winEnv = () => ({ USERPROFILE: join(root, 'home'), LOCALAPPDATA: join(root, 'local'), APPDATA: join(root, 'roaming'), PATH: join(root, 'nada'), PATHEXT: '.EXE;.CMD' });

describe('detección del CLI (Windows)', () => {
  it('claude: el de versión más alta entre VS Code y Claude-Data', () => {
    touch('home', '.vscode', 'extensions', 'anthropic.claude-code-2.1.9-win32-x64', 'resources', 'native-binary', 'claude.exe');
    touch('home', '.vscode', 'extensions', 'anthropic.claude-code-2.1.345-win32-x64', 'resources', 'native-binary', 'claude.exe');
    touch('local', 'Claude-Data', 'claude_abc', 'claude-code', '2.1.352', 'aaa', 'claude.exe');
    const newest = touch('local', 'Claude-Data', 'claude_abc', 'claude-code', '2.1.355', 'bbb', 'claude.exe');
    mkdirSync(join(root, 'local', 'Claude-Data', 'claude_abc', 'claude-code', '9.9.9', 'vacio'), { recursive: true });
    const list = claudeCandidates(winEnv());
    expect(list[0]).toBe(newest);
    expect(list).toHaveLength(4);
    const r = resolveCli('claude', 'claude', null, { env: winEnv(), platform: 'win32' });
    expect(r).toEqual({ file: newest, prefixArgs: [], path: newest });
  });

  it('el PATH gana a las rutas conocidas; AI_CLI_PATH gana a todo', () => {
    touch('local', 'Claude-Data', 'c', 'claude-code', '2.0.0', 'x', 'claude.exe');
    const onPath = touch('bin', 'claude.exe');
    const env = { ...winEnv(), PATH: join(root, 'bin') };
    expect(resolveCli('claude', 'claude', null, { env, platform: 'win32' }).file).toBe(onPath);
    const explicit = touch('mio', 'claude.exe');
    expect(resolveCli('claude', 'claude', explicit, { env, platform: 'win32' }).file).toBe(explicit);
    expect(() => resolveCli('claude', 'claude', join(root, 'no.exe'), { env, platform: 'win32' })).toThrow('AI_CLI_PATH no existe');
  });

  it('opencode: shim .cmd de npm → node + script; luego .opencode y .bun', () => {
    const script = touch('roaming', 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode');
    writeFileSync(
      join(root, 'roaming', 'npm', 'opencode.cmd'),
      '@ECHO off\r\nGOTO start\r\n:start\r\nSETLOCAL\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n' +
        'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\opencode-ai\\bin\\opencode" %*\r\n',
    );
    const r = resolveCli('opencode', 'opencode', null, { env: winEnv(), platform: 'win32', nodePath: 'NODE' });
    expect(r).toEqual({ file: 'NODE', prefixArgs: [script], path: join(root, 'roaming', 'npm', 'opencode.cmd') });

    rmSync(join(root, 'roaming'), { recursive: true, force: true });
    const bun = touch('home', '.bun', 'bin', 'opencode.exe');
    expect(opencodeCandidates(winEnv())).toEqual([bun]);
    const dot = touch('home', '.opencode', 'bin', 'opencode.exe');
    expect(resolveCli('opencode', 'opencode', null, { env: winEnv(), platform: 'win32' }).file).toBe(dot);
  });

  it('shim .cmd con .exe directo', () => {
    const exe = touch('npm', 'node_modules', 'x', 'bin', 'x.exe');
    const shim = join(root, 'npm', 'x.cmd');
    writeFileSync(shim, '@"%dp0%\\node_modules\\x\\bin\\x.exe" %*\r\n');
    expect(parseCmdShim(shim, 'NODE')).toEqual({ file: exe, prefixArgs: [], path: shim });
    writeFileSync(shim, '@echo raro');
    expect(parseCmdShim(shim, 'NODE')).toBeNull();
  });

  it('no encontrado → mensaje en español con AI_CLI_PATH y npm i -g opencode-ai', () => {
    expect(() => resolveCli('opencode', 'opencode', null, { env: winEnv(), platform: 'win32' })).toThrow(CliNotFoundError);
    expect(() => resolveCli('opencode', 'opencode', null, { env: winEnv(), platform: 'win32' })).toThrow(/npm i -g opencode-ai[\s\S]*AI_CLI_PATH/);
    expect(() => resolveCli('claude', 'claude', null, { env: winEnv(), platform: 'win32' })).toThrow(/AI_CLI_PATH/);
  });

  it('versiones', () => {
    expect(versionOf('anthropic.claude-code-2.1.345-win32-x64')).toEqual([2, 1, 345]);
    expect(compareVersions([2, 1, 355], [2, 1, 9])).toBeGreaterThan(0);
    expect(compareVersions(null, [1, 0, 0])).toBeLessThan(0);
  });
});
