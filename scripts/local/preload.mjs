// Se carga antes de Astro (node --import): apunta el driver de Neon a la base
// local y prende los interruptores para probar todo. Solo para `npm run dev:local`.
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { neonConfig } = await import(pathToFileURL(path.join(process.cwd(), 'node_modules/@neondatabase/serverless/index.mjs')).href);
neonConfig.fetchEndpoint = `http://127.0.0.1:${process.env.LOCAL_DB_PORT || '5544'}/sql`;

Object.assign(process.env, {
  DATABASE_URL: 'postgres://local:local@localhost/local',
  PERFIL_PACIENTES_ACTIVO: 'true',
  PORTAL_MENSAJES_ACTIVO: 'true',
  PERFIL_LINK_EN_PANTALLA: 'true', // el link de entrada se ve en pantalla (solo emails @resend.dev)
  FORMACION_ACTIVA: '1',
  PAGO_MEMBRESIAS_ACTIVO: '1',
  // Sin RESEND_API_KEY, MP_ACCESS_TOKEN, GOOGLE_* ni WHATSAPP_*: no sale ningún
  // mail, cobro, evento ni mensaje real desde el modo local.
});
