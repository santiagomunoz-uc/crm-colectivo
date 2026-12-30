import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvFiles, parseEnv } from '../src/env-file';

describe('.env', () => {
  it('parsea comentarios, comillas y export', () => {
    expect(parseEnv('# c\nA=1\nexport B="dos tres"\nC=\'x#y\'\nD=valor # comentario\n\nmal linea\nE=')).toEqual({ A: '1', B: 'dos tres', C: 'x#y', D: 'valor', E: '' });
  });

  it('carga varios archivos (el último gana) sin pisar el entorno y omite los que no existen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'envf-'));
    writeFileSync(join(dir, 'a.env'), 'X=a\nY=a\n');
    writeFileSync(join(dir, 'b.env'), 'Y=b\n');
    const target: NodeJS.ProcessEnv = { X: 'proceso' };
    expect(loadEnvFiles([join(dir, 'a.env'), join(dir, 'no.env'), join(dir, 'b.env')], target)).toHaveLength(2);
    expect(target).toEqual({ X: 'proceso', Y: 'b' });
    rmSync(dir, { recursive: true, force: true });
  });
});
