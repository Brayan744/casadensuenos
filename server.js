// CasaDensueños — Tienda + Panel administrativo
// Node >= 22.13 (usa node:sqlite integrado, sin dependencias nativas)
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'casadensuenos2026';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('cds-' + ADMIN_PASSWORD).digest('hex');
// La sesión dura 400 días (máximo que permiten los navegadores) y se renueva sola cada vez que se abre el panel.
// Se cierra automáticamente en todos los dispositivos cuando cambias ADMIN_USER o ADMIN_PASSWORD.
const SESSION_DAYS = 400;
const CRED_FP = crypto.createHash('sha256').update(`${ADMIN_USER}:${ADMIN_PASSWORD}`).digest('hex').slice(0, 16);
const TZ_OFFSET_HOURS = -5; // Colombia (sin horario de verano)

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!process.env.ADMIN_PASSWORD) {
  console.warn('[aviso] ADMIN_PASSWORD no está definido: usando la contraseña por defecto. Cámbiala en Easypanel → Environment.');
}

// ───────────────────────── Base de datos ─────────────────────────
const db = new DatabaseSync(path.join(DATA_DIR, 'tienda.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Otros',
    description TEXT DEFAULT '',
    price INTEGER NOT NULL DEFAULT 0,
    compare_price INTEGER NOT NULL DEFAULT 0,
    cost INTEGER NOT NULL DEFAULT 0,
    stock INTEGER NOT NULL DEFAULT 0,
    min_stock INTEGER NOT NULL DEFAULT 2,
    sku TEXT DEFAULT '',
    sizes TEXT DEFAULT '',
    image TEXT DEFAULT '',
    featured INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    day TEXT NOT NULL,
    customer TEXT DEFAULT '',
    payment_method TEXT NOT NULL DEFAULT 'Efectivo',
    notes TEXT DEFAULT '',
    discount INTEGER NOT NULL DEFAULT 0,
    subtotal INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    items_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id INTEGER,
    product_name TEXT NOT NULL,
    unit_price INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    subtotal INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sales_day ON sales(day);
  CREATE INDEX IF NOT EXISTS idx_items_sale ON sale_items(sale_id);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

// Migración: precios por medida (variantes)
if (!db.prepare("SELECT 1 FROM pragma_table_info('products') WHERE name = 'variants'").get()) {
  db.exec("ALTER TABLE products ADD COLUMN variants TEXT NOT NULL DEFAULT '[]'");
}

// Ajuste único: dejar todo el stock en 0 (solo si aún no hay ventas registradas)
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'stock_reset_v1'").get()) {
  const ventas = db.prepare('SELECT COUNT(*) AS n FROM sales').get().n;
  if (ventas === 0) db.exec('UPDATE products SET stock = 0');
  db.prepare("INSERT INTO settings (key, value) VALUES ('stock_reset_v1', datetime('now'))").run();
}

// Datos iniciales (productos sacados del Instagram de la tienda)
const count = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
if (count === 0) {
  const seedFile = path.join(__dirname, 'seed', 'products.json');
  if (fs.existsSync(seedFile)) {
    const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
    const ins = db.prepare(`INSERT INTO products (name, category, description, price, compare_price, stock, min_stock, sku, sizes, image, featured, active, variants)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`);
    db.exec('BEGIN');
    for (const p of seed) {
      ins.run(p.name, p.category || 'Otros', p.description || '', p.price || 0, p.compare_price || 0,
        p.stock ?? 5, p.min_stock ?? 2, p.sku || '', p.sizes || '', p.image || '', p.featured ? 1 : 0, JSON.stringify(p.variants || []));
    }
    db.exec('COMMIT');
    console.log(`[seed] ${seed.length} productos cargados`);
  }
}

// ───────────────────────── Utilidades ─────────────────────────
const bogotaNow = () => new Date(Date.now() + TZ_OFFSET_HOURS * 3600e3);
const bogotaDay = (d = bogotaNow()) => d.toISOString().slice(0, 10);
const int = (v, def = 0) => { const n = Math.round(Number(String(v ?? '').replace(/[^\d.-]/g, ''))); return Number.isFinite(n) ? n : def; };
const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

// Variantes: [{ label: 'Queen', price: 150000 }]
function cleanVariants(v) {
  let arr = v;
  if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch { arr = []; } }
  if (!Array.isArray(arr)) return [];
  return arr.map(x => ({ label: str(x?.label, 60), price: Math.max(0, int(x?.price)) })).filter(x => x.label).slice(0, 20);
}
const withVariants = r => r ? { ...r, variants: cleanVariants(r.variants) } : r;

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const good = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() && p.fp === CRED_FP ? p : null;
  } catch { return null; }
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
function requireAdmin(req, res, next) {
  const s = verify(cookies(req).cds_session);
  if (!s) return res.status(401).json({ error: 'Sesión no válida. Inicia sesión de nuevo.' });
  req.user = s.u; next();
}
const safeEq = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

function setSession(req, res) {
  const token = sign({ u: ADMIN_USER, fp: CRED_FP, exp: Date.now() + SESSION_DAYS * 86400e3 });
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `cds_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}

// Límite simple de intentos de login
const attempts = new Map();

// ───────────────────────── App ─────────────────────────
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/health', (req, res) => res.json({ ok: true }));

// ── Público ──
const PUBLIC_FIELDS = 'id, name, category, description, price, compare_price, sizes, image, featured, variants, CASE WHEN stock > 0 THEN 1 ELSE 0 END AS available';

app.get('/api/products', (req, res) => {
  const { q = '', category = '', sort = 'featured', min = '', max = '' } = req.query;
  const where = ['active = 1'];
  const args = [];
  if (category) { where.push('category = ?'); args.push(category); }
  if (min !== '') { where.push('price >= ?'); args.push(int(min)); }
  if (max !== '') { where.push('price <= ?'); args.push(int(max)); }
  const order = {
    featured: 'featured DESC, id DESC',
    new: 'id DESC',
    price_asc: 'CASE WHEN price = 0 THEN 1 ELSE 0 END, price ASC',
    price_desc: 'price DESC',
    name: 'name COLLATE NOCASE ASC',
  }[sort] || 'featured DESC, id DESC';
  const rows = db.prepare(`SELECT ${PUBLIC_FIELDS} FROM products WHERE ${where.join(' AND ')} ORDER BY ${order}`).all(...args);
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = norm(q).split(/\s+/).filter(Boolean);
  const list = words.length ? rows.filter(r => { const h = norm(`${r.name} ${r.category} ${r.description} ${r.sizes} ${r.variants}`); return words.every(w => h.includes(w)); }) : rows;
  res.json(list.map(withVariants));
});

app.get('/api/products/:id', (req, res) => {
  const row = db.prepare(`SELECT ${PUBLIC_FIELDS} FROM products WHERE id = ? AND active = 1`).get(int(req.params.id));
  if (!row) return res.status(404).json({ error: 'Producto no encontrado' });
  res.json(withVariants(row));
});

app.get('/api/categories', (req, res) => {
  res.json(db.prepare(`SELECT category AS name, COUNT(*) AS count FROM products WHERE active = 1 GROUP BY category ORDER BY count DESC`).all());
});

// ── Sesión ──
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const a = attempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60e3) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 8) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  const { username = '', password = '' } = req.body || {};
  if (safeEq(username, ADMIN_USER) && safeEq(password, ADMIN_PASSWORD)) {
    attempts.delete(ip);
    setSession(req, res);
    return res.json({ ok: true, user: ADMIN_USER });
  }
  a.n++; attempts.set(ip, a);
  res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
});
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'cds_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/me', requireAdmin, (req, res) => { setSession(req, res); res.json({ user: req.user }); });

// ── Admin: productos ──
const admin = express.Router();
admin.use(requireAdmin);

admin.get('/products', (req, res) => {
  res.json(db.prepare('SELECT * FROM products ORDER BY id DESC').all().map(withVariants));
});

function productFromBody(b) {
  const variants = cleanVariants(b.variants);
  const priced = variants.filter(v => v.price > 0).map(v => v.price);
  return {
    variants: JSON.stringify(variants),
    ...(priced.length ? { _min: Math.min(...priced) } : {}),
    name: str(b.name, 160), category: str(b.category, 60) || 'Otros', description: str(b.description, 3000),
    price: Math.max(0, int(b.price)), compare_price: Math.max(0, int(b.compare_price)), cost: Math.max(0, int(b.cost)),
    stock: int(b.stock), min_stock: Math.max(0, int(b.min_stock, 2)), sku: str(b.sku, 60), sizes: str(b.sizes, 200),
    image: str(b.image, 500), featured: b.featured ? 1 : 0, active: b.active === false || b.active === 0 ? 0 : 1,
  };
}
function normalize(p) { if (p._min !== undefined) p.price = p._min; delete p._min; return p; }

admin.post('/products', (req, res) => {
  const p = normalize(productFromBody(req.body || {}));
  if (!p.name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  const r = db.prepare(`INSERT INTO products (name, category, description, price, compare_price, cost, stock, min_stock, sku, sizes, image, featured, active, variants)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(p.name, p.category, p.description, p.price, p.compare_price, p.cost, p.stock, p.min_stock, p.sku, p.sizes, p.image, p.featured, p.active, p.variants);
  res.json(withVariants(db.prepare('SELECT * FROM products WHERE id = ?').get(r.lastInsertRowid)));
});

admin.put('/products/:id', (req, res) => {
  const id = int(req.params.id);
  if (!db.prepare('SELECT id FROM products WHERE id = ?').get(id)) return res.status(404).json({ error: 'No existe' });
  const p = normalize(productFromBody(req.body || {}));
  if (!p.name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  db.prepare(`UPDATE products SET name=?, category=?, description=?, price=?, compare_price=?, cost=?, stock=?, min_stock=?, sku=?, sizes=?, image=?, featured=?, active=?, variants=?, updated_at=datetime('now') WHERE id=?`)
    .run(p.name, p.category, p.description, p.price, p.compare_price, p.cost, p.stock, p.min_stock, p.sku, p.sizes, p.image, p.featured, p.active, p.variants, id);
  res.json(withVariants(db.prepare('SELECT * FROM products WHERE id = ?').get(id)));
});

admin.patch('/products/:id/stock', (req, res) => {
  const id = int(req.params.id);
  const delta = int(req.body?.delta);
  db.prepare(`UPDATE products SET stock = MAX(0, stock + ?), updated_at=datetime('now') WHERE id = ?`).run(delta, id);
  res.json(withVariants(db.prepare('SELECT * FROM products WHERE id = ?').get(id)));
});

admin.delete('/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

admin.post('/upload', (req, res) => {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(req.body?.dataUrl || '');
  if (!m) return res.status(400).json({ error: 'Imagen no válida (usa JPG, PNG o WEBP)' });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) return res.status(400).json({ error: 'La imagen supera 8 MB' });
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, name), buf);
  res.json({ url: `/uploads/${name}` });
});

// ── Admin: ventas ──
admin.post('/sales', (req, res) => {
  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) return res.status(400).json({ error: 'Agrega al menos un producto a la venta' });
  const clean = [];
  for (const it of items) {
    const qty = Math.max(1, int(it.quantity, 1));
    let name = str(it.name, 200), price = Math.max(0, int(it.unit_price)), pid = it.product_id ? int(it.product_id) : null;
    if (pid) {
      const p = db.prepare('SELECT id, name, price FROM products WHERE id = ?').get(pid);
      if (!p) return res.status(400).json({ error: `El producto #${pid} ya no existe` });
      name = name || p.name;
      if (it.unit_price === undefined || it.unit_price === '') price = p.price;
    }
    if (!name) return res.status(400).json({ error: 'Hay un producto sin nombre' });
    clean.push({ pid, name, price, qty, sub: price * qty });
  }
  const subtotal = clean.reduce((s, i) => s + i.sub, 0);
  const discount = Math.min(subtotal, Math.max(0, int(b.discount)));
  const total = subtotal - discount;
  const now = new Date();
  let day = bogotaDay();
  if (b.day && /^\d{4}-\d{2}-\d{2}$/.test(b.day)) day = b.day;

  db.exec('BEGIN');
  try {
    const r = db.prepare(`INSERT INTO sales (created_at, day, customer, payment_method, notes, discount, subtotal, total, items_count) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(now.toISOString(), day, str(b.customer, 120), str(b.payment_method, 40) || 'Efectivo', str(b.notes, 500), discount, subtotal, total, clean.reduce((s, i) => s + i.qty, 0));
    const sid = r.lastInsertRowid;
    const insI = db.prepare('INSERT INTO sale_items (sale_id, product_id, product_name, unit_price, quantity, subtotal) VALUES (?,?,?,?,?,?)');
    const dec = db.prepare(`UPDATE products SET stock = MAX(0, stock - ?), updated_at=datetime('now') WHERE id = ?`);
    for (const i of clean) { insI.run(sid, i.pid, i.name, i.price, i.qty, i.sub); if (i.pid) dec.run(i.qty, i.pid); }
    db.exec('COMMIT');
    res.json(getSale(sid));
  } catch (e) {
    db.exec('ROLLBACK');
    console.error(e);
    res.status(500).json({ error: 'No se pudo registrar la venta' });
  }
});

function getSale(id) {
  const s = db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
  if (s) s.items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(id);
  return s;
}

admin.get('/sales', (req, res) => {
  const { from = '', to = '', q = '', method = '' } = req.query;
  const where = ['1=1']; const args = [];
  if (from) { where.push('s.day >= ?'); args.push(from); }
  if (to) { where.push('s.day <= ?'); args.push(to); }
  if (method) { where.push('s.payment_method = ?'); args.push(method); }
  if (q) { where.push('(s.customer LIKE ? OR s.notes LIKE ? OR EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id = s.id AND i.product_name LIKE ?))'); const l = `%${q}%`; args.push(l, l, l); }
  const sales = db.prepare(`SELECT s.* FROM sales s WHERE ${where.join(' AND ')} ORDER BY s.created_at DESC LIMIT 1000`).all(...args);
  const itemsStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');
  for (const s of sales) s.items = itemsStmt.all(s.id);
  const totals = sales.reduce((a, s) => ({ total: a.total + s.total, count: a.count + 1, units: a.units + s.items_count }), { total: 0, count: 0, units: 0 });
  res.json({ sales, totals });
});

admin.delete('/sales/:id', (req, res) => {
  const id = int(req.params.id);
  const s = getSale(id);
  if (!s) return res.status(404).json({ error: 'No existe' });
  db.exec('BEGIN');
  const inc = db.prepare(`UPDATE products SET stock = stock + ? WHERE id = ?`);
  if (req.query.restock !== '0') for (const i of s.items) if (i.product_id) inc.run(i.quantity, i.product_id);
  db.prepare('DELETE FROM sales WHERE id = ?').run(id);
  db.exec('COMMIT');
  res.json({ ok: true });
});

admin.get('/stats', (req, res) => {
  const today = bogotaDay();
  const month = today.slice(0, 7);
  const d = bogotaNow(); d.setUTCDate(d.getUTCDate() - 29);
  const since = bogotaDay(d);
  const sum = (where, ...a) => db.prepare(`SELECT COALESCE(SUM(total),0) AS total, COUNT(*) AS count, COALESCE(SUM(items_count),0) AS units FROM sales WHERE ${where}`).get(...a);
  const series = db.prepare(`SELECT day, SUM(total) AS total, COUNT(*) AS count FROM sales WHERE day >= ? GROUP BY day ORDER BY day`).all(since);
  const byMethod = db.prepare(`SELECT payment_method AS method, SUM(total) AS total, COUNT(*) AS count FROM sales WHERE day LIKE ? GROUP BY payment_method ORDER BY total DESC`).all(`${month}%`);
  const top = db.prepare(`SELECT i.product_name AS name, SUM(i.quantity) AS units, SUM(i.subtotal) AS total FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE s.day >= ? GROUP BY i.product_name ORDER BY units DESC LIMIT 6`).all(since);
  const inv = db.prepare(`SELECT COUNT(*) AS products, COALESCE(SUM(stock),0) AS units, COALESCE(SUM(stock*price),0) AS value, SUM(CASE WHEN stock <= min_stock THEN 1 ELSE 0 END) AS low, SUM(CASE WHEN price = 0 THEN 1 ELSE 0 END) AS no_price FROM products WHERE active = 1`).get();
  const low = db.prepare(`SELECT id, name, stock, min_stock, image FROM products WHERE active = 1 AND stock <= min_stock ORDER BY stock ASC LIMIT 8`).all();
  const recent = db.prepare(`SELECT * FROM sales ORDER BY created_at DESC LIMIT 6`).all();
  res.json({
    today: { day: today, ...sum('day = ?', today) },
    month: { month, ...sum('day LIKE ?', `${month}%`) },
    all: sum('1=1'),
    series, byMethod, top, inventory: inv, low, recent,
  });
});

app.use('/api/admin', admin);

// ── Estáticos ──
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '30d', immutable: true }));
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders(res, file) {
    // HTML, JS y CSS siempre se revalidan: así cada despliegue se ve al instante
    if (/\.(html|js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    else res.setHeader('Cache-Control', 'public, max-age=86400');
  },
}));
// ── App instalable del panel (solo /admin) ──
app.get('/admin.webmanifest', (req, res) => {
  res.type('application/manifest+json').setHeader('Cache-Control', 'no-cache');
  res.send(JSON.stringify({
    id: '/admin',
    name: 'CasaDensueños · Admin',
    short_name: 'CDS Admin',
    description: 'Inventario y ventas de CasaDensueños',
    start_url: '/admin#venta',
    scope: '/admin',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#2a231c',
    theme_color: '#2a231c',
    lang: 'es',
    icons: [
      { src: '/img/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/img/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/img/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }));
});
app.get('/admin-sw.js', (req, res) => {
  res.type('application/javascript').setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/admin');
  res.send(`// Service worker del panel: red primero, y una pantalla amable si no hay internet
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;background:#2a231c;color:#f3e9cf;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><div><h2>Sin conexión</h2><p>Revisa tu internet y vuelve a intentar.</p><button onclick="location.reload()" style="padding:12px 22px;border-radius:99px;border:0;background:#c9a24c;color:#fff;font-size:16px">Reintentar</button></div>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});`);
});
app.get('/admin*', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'public', 'admin.html')); });

// Página para compartir un producto: WhatsApp/Facebook leen estas etiquetas y muestran la foto
const htmlEsc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
app.get('/p/:id', (req, res) => {
  const p = withVariants(db.prepare('SELECT id, name, category, description, price, image, variants FROM products WHERE id = ? AND active = 1').get(int(req.params.id)));
  if (!p) return res.redirect('/');
  const base = `${req.protocol}://${req.get('host')}`;
  const img = p.image && !p.image.endsWith('.svg') ? base + p.image : `${base}/img/logo.png`;
  const prices = p.variants.filter(v => v.price > 0).map(v => v.price);
  const fmt = n => '$' + Number(n).toLocaleString('es-CO');
  const priceTxt = prices.length > 1 ? `Desde ${fmt(Math.min(...prices))}` : p.price ? fmt(p.price) : 'Consultar precio';
  const desc = `${priceTxt} · ${p.category} · CasaDensueños, lencería para tu hogar. Envíos a todo el país.`;
  const target = `/?p=${p.id}`;
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.type('html').send(`<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>${htmlEsc(p.name)} · CasaDensueños</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${htmlEsc(desc)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="CasaDensueños">
<meta property="og:title" content="${htmlEsc(p.name)}">
<meta property="og:description" content="${htmlEsc(desc)}">
<meta property="og:image" content="${htmlEsc(img)}">
<meta property="og:image:alt" content="${htmlEsc(p.name)}">
<meta property="og:url" content="${htmlEsc(base + '/p/' + p.id)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/img/favicon.png">
<meta http-equiv="refresh" content="0; url=${target}">
</head><body style="font-family:sans-serif;text-align:center;padding:40px">
<script>location.replace(${JSON.stringify(target)});</script>
<p><a href="${target}">Ver ${htmlEsc(p.name)}</a></p></body></html>`);
});
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Ruta no encontrada' });
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => console.log(`CasaDensueños lista en http://localhost:${PORT}  (admin: /admin)`));
