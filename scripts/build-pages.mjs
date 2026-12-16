// Arma la carpeta _site para GitHub Pages:
//  1) copia la tienda (site/)
//  2) crea una página /p/<id>/ por producto con la foto y el precio,
//     para que WhatsApp muestre la vista previa al compartir.
// También sirve para mantener despierta la base gratuita de Supabase.
import { cpSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://epfigwfajmxidbipyvrr.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_KEY || 'sb_publishable_4_Fr7tnGJ2DLOgo3EOus5A_rOaFkp_o';
const SITE_URL = (process.env.SITE_URL || 'https://casadensuenos.asysweb.com').replace(/\/$/, '');
const OUT = '_site';

rmSync(OUT, { recursive: true, force: true });
cpSync('site', OUT, { recursive: true });
if (process.env.CUSTOM_DOMAIN) writeFileSync(`${OUT}/CNAME`, process.env.CUSTOM_DOMAIN + '\n');

const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/store_products`, {
  method: 'POST',
  headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
  body: '{}',
});
if (!res.ok) throw new Error(`Supabase respondió ${res.status}: ${await res.text()}`);
const products = await res.json();

const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => '$' + Number(n).toLocaleString('es-CO');

for (const p of products) {
  const img = !p.image || p.image.endsWith('.svg') ? `${SITE_URL}/img/logo.png`
    : /^https?:/.test(p.image) ? p.image : `${SITE_URL}/${p.image.replace(/^\//, '')}`;
  const prices = (p.variants || []).filter(v => v.price > 0).map(v => v.price);
  const priceTxt = prices.length > 1 ? `Desde ${fmt(Math.min(...prices))}` : p.price ? fmt(p.price) : 'Consultar precio';
  const desc = `${priceTxt} · ${p.category} · CasaDensueños, lencería para tu hogar. Envíos a todo el país.`;
  const dir = `${OUT}/p/${p.id}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/index.html`, `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>${esc(p.name)} · CasaDensueños</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="CasaDensueños">
<meta property="og:title" content="${esc(p.name)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:alt" content="${esc(p.name)}">
<meta property="og:url" content="${esc(`${SITE_URL}/p/${p.id}/`)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="../../img/favicon.png">
<script>location.replace('../../?p=${p.id}');</script>
</head><body style="font-family:sans-serif;background:#f8f3e8;color:#2a231c;text-align:center;padding:60px 20px">
<p>Abriendo <a href="../../?p=${p.id}">${esc(p.name)}</a>…</p></body></html>`);
}
console.log(`Listo: ${products.length} páginas de producto en ${OUT}/p/`);
