// `npm run dev:local`: el sitio completo en tu PC con una base de PRUEBA.
// No toca la base real ni manda mails, WhatsApp ni cobros. Ver README.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '../..');
const datos = path.join(raiz, '.local-dev');
fs.mkdirSync(datos, { recursive: true });

// PGlite no es dependencia del sitio: se instala la primera vez, sin tocar package.json.
if (!fs.existsSync(path.join(raiz, 'node_modules/@electric-sql/pglite'))) {
  console.log('Instalando la base local (solo la primera vez)…');
  spawnSync('npm', ['install', '--no-save', '@electric-sql/pglite'], { cwd: raiz, stdio: 'inherit', shell: true });
}

// Contraseña del panel solo para este modo: se genera una vez y queda en .local-dev (no se sube).
const archivoClave = path.join(datos, 'clave-panel.txt');
if (!fs.existsSync(archivoClave)) fs.writeFileSync(archivoClave, 'local-' + randomBytes(9).toString('base64url'));
const clave = fs.readFileSync(archivoClave, 'utf8').trim();

const puerto = process.env.LOCAL_DB_PORT || '5544';
const base = spawn(process.execPath, [path.join(aqui, 'db-server.mjs'), path.join(raiz, 'supabase/migrations'), path.join(datos, 'pgdata'), puerto], { cwd: raiz, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, mal) => {
  base.stdout.on('data', (d) => { if (String(d).includes('base-local-lista')) ok(); });
  // Si la PC se apagó con el servidor prendido, la base local puede quedar dañada.
  base.on('exit', (c) => mal(new Error(`La base local no arrancó (código ${c}). Si la PC se apagó con el servidor prendido, borrá la carpeta .local-dev/pgdata y probá de nuevo (se pierden solo los datos de prueba).`)));
});

const sitio = spawn(process.execPath, ['--import', pathToFileURL(path.join(aqui, 'preload.mjs')).href, path.join(raiz, 'node_modules/astro/bin/astro.mjs'), 'dev', ...process.argv.slice(2)], {
  cwd: raiz, stdio: 'inherit', env: { ...process.env, ADMIN_PASSWORD: clave, LOCAL_DB_PORT: puerto },
});

console.log(`
  Modo local con base de PRUEBA (carpeta .local-dev).
  Panel:      /admin   · contraseña en .local-dev/clave-panel.txt
  Mi cuenta:  /mi-cuenta con ana@resend.dev (el link de entrada aparece en pantalla)
  Datos de ejemplo:  npm run dev:local:datos   (con este servidor prendido)
`);
const cerrar = () => { sitio.kill(); base.kill(); process.exit(0); };
process.on('SIGINT', cerrar); process.on('SIGTERM', cerrar);
sitio.on('exit', cerrar);
