import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
// Utilidades compartidas
export const STORE = {
  name: 'CasaDensueños',
  tagline: 'Lencería para tu hogar',
  whatsapp: '573001958435',
  instagram: 'https://www.instagram.com/casadensuenosmjac/',
  address: 'Urbanización La Granja, Edificio Horeb, Local 1 — Turbaco, Bolívar',
};

const cop = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const money = n => cop.format(Number(n) || 0).replace(/\s/g, ' ');
export const num = n => new Intl.NumberFormat('es-CO').format(Number(n) || 0);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const parseMoney = v => Number(String(v ?? '').replace(/[^\d]/g, '')) || 0;
export const waLink = text => `https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(text)}`;

// ── Datos: Supabase (reemplaza al servidor) ──
export const SUPABASE_URL = 'https://epfigwfajmxidbipyvrr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_4_Fr7tnGJ2DLOgo3EOus5A_rOaFkp_o';
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cds_auth' } });

const fail = (msg, status = 400) => { const e = new Error(msg); e.status = status; throw e; };
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const int = v => { const n = Math.round(Number(String(v ?? '').replace(/[^\d.-]/g, ''))); return Number.isFinite(n) ? n : 0; };
const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) fail(/autorizado|JWT|permission/i.test(error.message) ? 'Sesión no válida. Inicia sesión de nuevo.' : error.message, /autorizado|JWT|permission/i.test(error.message) ? 401 : 400);
  return data;
}
let storeCache = null;
const storeProducts = async () => (storeCache ||= rpc('store_products'));

function productRow(b) {
  const variants = (Array.isArray(b.variants) ? b.variants : []).map(x => ({ label: str(x?.label, 60), price: Math.max(0, int(x?.price)) })).filter(x => x.label).slice(0, 20);
  const priced = variants.filter(v => v.price > 0).map(v => v.price);
  return {
    name: str(b.name, 160), category: str(b.category, 60) || 'Otros', description: str(b.description, 3000),
    price: priced.length ? Math.min(...priced) : Math.max(0, int(b.price)), compare_price: Math.max(0, int(b.compare_price)), cost: Math.max(0, int(b.cost)),
    stock: int(b.stock), min_stock: b.min_stock === undefined || b.min_stock === '' ? 2 : Math.max(0, int(b.min_stock)), sku: str(b.sku, 60), sizes: str(b.sizes, 200),
    image: str(b.image, 500), featured: !!b.featured && b.featured !== '0', active: !(b.active === false || b.active === 0), variants, updated_at: new Date().toISOString(),
  };
}
const asRow = p => p && ({ ...p, featured: p.featured ? 1 : 0, active: p.active ? 1 : 0, ...(p.available !== undefined ? { available: p.available ? 1 : 0 } : {}) });
async function table(q) { const { data, error } = await q; if (error) fail(error.message, error.code === '42501' ? 401 : 400); return data; }

// Misma interfaz que tenía el servidor: api('/api/...', { method, body })
export async function api(url, opts = {}) {
  const u = new URL(url, location.href);
  const path = u.pathname.replace(/^.*?\/api\//, '/api/');
  const q = Object.fromEntries(u.searchParams);
  const method = (opts.method || 'GET').toUpperCase();
  const body = opts.body || {};
  let m;

  // Público
  if (path === '/api/products' && method === 'GET') {
    let list = (await storeProducts()).map(asRow);
    if (q.category) list = list.filter(p => p.category === q.category);
    if (q.min) list = list.filter(p => p.price >= int(q.min));
    if (q.max) list = list.filter(p => p.price <= int(q.max));
    const words = norm(q.q).split(/\s+/).filter(Boolean);
    if (words.length) list = list.filter(r => { const h = norm(`${r.name} ${r.category} ${r.description} ${r.sizes} ${JSON.stringify(r.variants)}`); return words.every(w => h.includes(w)); });
    const by = {
      new: (a, b) => b.id - a.id,
      price_asc: (a, b) => (a.price === 0) - (b.price === 0) || a.price - b.price,
      price_desc: (a, b) => b.price - a.price,
      name: (a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }),
    }[q.sort] || ((a, b) => b.featured - a.featured || b.id - a.id);
    return list.sort(by);
  }
  if ((m = path.match(/^\/api\/products\/(\d+)$/))) {
    const p = (await storeProducts()).find(x => x.id === Number(m[1]));
    if (!p) fail('Producto no encontrado', 404);
    return asRow(p);
  }
  if (path === '/api/categories') {
    const c = {}; (await storeProducts()).forEach(p => { c[p.category] = (c[p.category] || 0) + 1; });
    return Object.entries(c).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }

  // Sesión
  if (path === '/api/login') {
    const { error } = await sb.auth.signInWithPassword({ email: str(body.username).toLowerCase(), password: body.password || '' });
    if (error) fail(/invalid/i.test(error.message) ? 'Correo o contraseña incorrectos' : error.message, 401);
    const ok = await sb.rpc('admin_stats').then(r => !r.error);
    if (!ok) { await sb.auth.signOut(); fail('Este usuario no tiene permiso de administrador', 401); }
    return { ok: true };
  }
  if (path === '/api/logout') { await sb.auth.signOut(); return { ok: true }; }
  if (path === '/api/me') {
    const { data } = await sb.auth.getSession();
    if (!data.session) fail('Sin sesión', 401);
    return { user: data.session.user.email };
  }

  // Admin: productos
  if (path === '/api/admin/products' && method === 'GET') return (await table(sb.from('products').select('*').order('id', { ascending: false }))).map(asRow);
  if (path === '/api/admin/products' && method === 'POST') {
    const row = productRow(body); if (!row.name) fail('El nombre es obligatorio');
    return asRow(await table(sb.from('products').insert(row).select().single()));
  }
  if ((m = path.match(/^\/api\/admin\/products\/(\d+)\/stock$/))) return asRow(await rpc('adjust_stock', { p_id: Number(m[1]), p_delta: int(body.delta) }));
  if ((m = path.match(/^\/api\/admin\/products\/(\d+)$/))) {
    const id = Number(m[1]);
    if (method === 'DELETE') { await table(sb.from('products').delete().eq('id', id)); return { ok: true }; }
    const row = productRow(body); if (!row.name) fail('El nombre es obligatorio');
    return asRow(await table(sb.from('products').update(row).eq('id', id).select().single()));
  }
  if (path === '/api/admin/upload') {
    const mm = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(body.dataUrl || '');
    if (!mm) fail('Imagen no válida (usa JPG, PNG o WEBP)');
    const bin = Uint8Array.from(atob(mm[2]), c => c.charCodeAt(0));
    if (bin.length > 8 * 1024 * 1024) fail('La imagen supera 8 MB');
    const ext = mm[1] === 'jpeg' ? 'jpg' : mm[1];
    const name = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}.${ext}`;
    const { error } = await sb.storage.from('uploads').upload(name, bin, { contentType: `image/${mm[1]}`, cacheControl: '2592000' });
    if (error) fail(error.message);
    return { url: sb.storage.from('uploads').getPublicUrl(name).data.publicUrl };
  }

  // Admin: ventas
  if (path === '/api/admin/sales' && method === 'POST') return rpc('create_sale', { p: body });
  if (path === '/api/admin/sales' && method === 'GET') return rpc('list_sales', { p_from: q.from || null, p_to: q.to || null, p_method: q.method || null, p_q: q.q || null });
  if ((m = path.match(/^\/api\/admin\/sales\/(\d+)$/)) && method === 'DELETE') return rpc('delete_sale', { p_id: Number(m[1]), p_restock: q.restock !== '0' }).then(() => ({ ok: true }));
  if (path === '/api/admin/stats') return rpc('admin_stats');

  fail('Ruta no encontrada: ' + path, 404);
}

// Iconos (trazo 1.7, estilo lineal)
const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m14 6 4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9z"/><path d="m3 7.5 9 4.5 9-4.5M12 12v9"/>',
  cart: '<path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/><circle cx="10" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  home: '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>',
  filter: '<path d="M3 5h18M6 12h12M10 19h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
  pin: '<path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  heart: '<path d="M12 20s-7.5-4.6-9.2-9.3C1.6 7.4 4 4 7.4 4c2 0 3.5 1.1 4.6 2.6C13.1 5.1 14.6 4 16.6 4 20 4 22.4 7.4 21.2 10.7 19.5 15.4 12 20 12 20z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>',
  whatsapp: '<path d="M3.5 20.5 4.7 16A8.6 8.6 0 1 1 8 19.3z"/><path d="M9 9c.3 2.6 3.2 5.6 6 6l1-1.3-2-1-.9.8c-1-.4-2.2-1.6-2.6-2.6l.8-.9-1-2z"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5v.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="3"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  store: '<path d="M4 9 5.5 4h13L20 9M4 9h16v2a3 3 0 0 1-5.3 2 3 3 0 0 1-5.4 0A3 3 0 0 1 4 11V9z"/><path d="M5 13v7h14v-7M10 20v-4h4v4"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/>',
  trendUp: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
};
export const icon = (name, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// Toasts
export function toast(msg, type = 'ok') {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `${icon(type === 'err' ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
  box.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateY(8px)'; }, 2800);
  setTimeout(() => t.remove(), 3200);
}

// Modales
export function openModal(el) { el.classList.add('open'); document.body.style.overflow = 'hidden'; }
export function closeModal(el) { el.classList.remove('open'); if (!$('.modal-backdrop.open')) document.body.style.overflow = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.modal-backdrop.open').forEach(closeModal); });
document.addEventListener('click', e => {
  if (e.target.classList?.contains('modal-backdrop')) closeModal(e.target);
  const c = e.target.closest?.('[data-close]');
  if (c) closeModal(c.closest('.modal-backdrop'));
});

export function confirmDialog({ title = '¿Seguro?', text = '', ok = 'Confirmar', danger = false } = {}) {
  return new Promise(resolve => {
    const m = document.createElement('div');
    m.className = 'modal-backdrop';
    m.innerHTML = `<div class="modal" style="width:min(100%,420px)">
      <div class="modal-head"><h3>${esc(title)}</h3></div>
      <div class="modal-body"><p class="muted" style="margin:0">${esc(text)}</p></div>
      <div class="modal-foot"><button class="btn" data-a="0">Cancelar</button><button class="btn ${danger ? 'btn-danger' : 'btn-gold'}" data-a="1">${esc(ok)}</button></div></div>`;
    document.body.appendChild(m);
    requestAnimationFrame(() => openModal(m));
    m.addEventListener('click', e => {
      const a = e.target.closest('[data-a]');
      if (a || e.target === m) { closeModal(m); setTimeout(() => m.remove(), 300); resolve(a?.dataset.a === '1'); }
    });
  });
}

// Reducir imagen en el navegador antes de subirla
export function resizeImage(file, max = 1400, quality = .86) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', quality));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

export const PLACEHOLDER = 'img/placeholder.svg';
