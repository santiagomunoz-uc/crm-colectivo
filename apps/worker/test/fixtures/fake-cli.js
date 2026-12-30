// CLI falso para las pruebas del worker. Modo = primer argumento.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const mode = process.argv[2];
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  switch (mode) {
    case 'envelope': {
      const text = 'Listo. Aquí va:\n```json\n' + JSON.stringify({ subject: null, body: `recibí ${input.length} caracteres`, missing: [], args: process.argv.slice(3) }) + '\n```\nGracias.';
      process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: 's1' }));
      break;
    }
    case 'plain':
      process.stdout.write('Resultado:\n{"candidates":[{"name":"A {x}"}]}\n');
      break;
    case 'env':
      process.stdout.write(JSON.stringify({ env: process.env, cwd: process.cwd(), files: fs.readdirSync(process.cwd()), stdin: input }));
      break;
    case 'fail':
      process.stderr.write('boom: clave sk-abcdefghijklmnop rota\n');
      process.exit(3);
      break;
    case 'huge':
      process.stdout.write('x'.repeat(3 * 1024 * 1024));
      break;
    case 'sleep': {
      const kid = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      process.stdout.write(JSON.stringify({ grandchild: kid.pid }) + '\n');
      setInterval(() => {}, 1000);
      return;
    }
    default:
      process.stdout.write('{}');
  }
});
