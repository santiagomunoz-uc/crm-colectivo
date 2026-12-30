// Arranca el servidor de OpenCode que trae la app de escritorio, sin ventana.
// Se ejecuta con: ELECTRON_RUN_AS_NODE=1 OpenCode.exe opencode-launch.mjs <ruta app.asar> <puerto> <contraseña>
// El nombre del chunk cambia con cada versión de la app: se lee de out/main/sidecar.js, nunca se fija.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const [asar, portArg, password] = process.argv.slice(2);
const port = Number(portArg);
if (!asar || !port || !password) {
  console.error('uso: opencode-launch.mjs <app.asar> <puerto> <contraseña>');
  process.exit(2);
}

let listener;
try {
  const sidecar = fs.readFileSync(`${asar}/out/main/sidecar.js`, 'utf8');
  const m = sidecar.match(/import\(["']\.\/chunks\/([^"']+)["']\)/);
  if (!m) throw new Error('no se encontró el chunk del servidor en sidecar.js');
  const mod = await import(pathToFileURL(`${asar}/out/main/chunks/${m[1]}`).href);
  if (!mod.Server || typeof mod.Server.listen !== 'function') throw new Error('el chunk no exporta Server.listen');
  process.env.OPENCODE_SERVER_USERNAME = 'opencode';
  process.env.OPENCODE_SERVER_PASSWORD = password;
  listener = await mod.Server.listen({ port, hostname: '127.0.0.1', username: 'opencode', password, cors: [] });
  console.log(`LISTO ${port}`);
} catch (e) {
  console.error(`No se pudo iniciar el servidor de OpenCode: ${e && e.message ? e.message : e}`);
  process.exit(1);
}

const stop = async () => {
  try {
    await listener?.stop?.();
  } finally {
    process.exit(0);
  }
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
// Si el worker muere, stdin se cierra: el servidor no queda huérfano.
process.stdin.on('end', stop);
process.stdin.resume();
