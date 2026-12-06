// Base de datos LOCAL de prueba: Postgres embebido (PGlite) detrás de un servidor
// HTTP que habla el mismo protocolo que usa @neondatabase/serverless. Así el
// sitio corre completo en la PC (panel, Mi cuenta, compras) sin tocar la base
// real. Lo levanta scripts/local/dev.mjs; no se usa en producción.
import { PGlite } from '@electric-sql/pglite';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const [, , migDir, dataDir, port = '5544'] = process.argv;
const db = new PGlite(dataDir);
await db.waitReady;

// El driver de Neon pide los valores como texto crudo y los interpreta él.
const crudo = (x) => x;
const sinParsear = {};
for (let i = 1; i < 60000; i++) sinParsear[i] = crudo;

const marca = path.join(dataDir, '.migrada');
if (!fs.existsSync(marca)) {
  for (const f of fs.readdirSync(migDir).sort()) {
    // Alguna migración vieja falla sobre una base vacía; lo que falte lo crean
    // los ensure*() de src/lib/db.ts al primer uso.
    try { await db.exec(fs.readFileSync(path.join(migDir, f), 'utf8')); } catch { /* ver arriba */ }
  }
  fs.writeFileSync(marca, 'ok');
}

async function correr(q, tx = db) {
  const r = await tx.query(q.query, q.params ?? [], { rowMode: 'array', parsers: sinParsear, serializers: sinParsear });
  return {
    command: '', rowCount: r.affectedRows ?? r.rows.length, rowAsArray: true,
    fields: r.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })), rows: r.rows,
  };
}

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    try {
      const j = JSON.parse(body);
      const out = j.queries
        ? { results: await db.transaction(async (tx) => { const rs = []; for (const q of j.queries) rs.push(await correr(q, tx)); return rs; }) }
        : await correr(j);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: e.message, code: e.code, detail: e.detail, constraint: e.constraint }));
    }
  });
}).listen(Number(port), '127.0.0.1', () => console.log('base-local-lista'));
