import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import vercel from '@astrojs/vercel';

// Formación (cursos): mientras la venta esté apagada (FORMACION_ACTIVA, ver
// src/lib/cursos.ts) sus páginas son noindex, así que tampoco van al sitemap.
const formacionActiva = ['1', 'true', 'si', 'sí', 'on'].includes(
  String(process.env.FORMACION_ACTIVA ?? '').trim().toLowerCase()
);

// IMPORTANTE: cuando tengas el dominio definitivo, cambiá `site`.
// Se usa para el sitemap, las URLs canónicas y las etiquetas Open Graph.
export default defineConfig({
  // Dominio de producción.
  site: 'https://cgcosmetologiamedica.com',
  // El sitemap deja afuera las páginas con noindex (transaccionales, 404, Formación
  // apagada) y el panel.
  // Los borradores del blog no se generan en el build, así que tampoco entran.
  integrations: [
    sitemap({
      filter: (page) => {
        const ruta = new URL(page).pathname;
        if (/\/(admin|reservar|mi-turno|404)\/?$/.test(ruta)) return false;
        if (!formacionActiva && ruta.startsWith('/formacion')) return false;
        return true;
      },
    }),
  ],
  // Sitio estático + endpoints de servidor (las páginas siguen prerenderizadas;
  // solo /api/* corre en serverless, marcado con `export const prerender = false`).
  // maxDuration: el research semanal (api/cron/research) busca en la web y
  // puede tardar un par de minutos; el resto de las funciones termina enseguida.
  adapter: vercel({ maxDuration: 300 }),
  build: {
    inlineStylesheets: 'auto',
  },
});
