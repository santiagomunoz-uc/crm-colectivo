// Sustituto de OpenCode.exe + opencode-launch.mjs para pruebas: args = <modo> <puerto> <contraseña>.
const http = require('node:http');
const [mode, port, password] = process.argv.slice(2);
if (mode === 'never') {
  setInterval(() => {}, 1000);
} else {
  const auth = 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
  http
    .createServer((req, res) => {
      if (req.headers.authorization !== auth) return res.writeHead(401).end();
      if (req.url.startsWith('/global/health')) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ healthy: true, electron: process.env.ELECTRON_RUN_AS_NODE, supa: Object.keys(process.env).filter((k) => /^SUPABASE_/i.test(k)) }));
      res.writeHead(404).end();
    })
    .listen(Number(port), '127.0.0.1');
}
