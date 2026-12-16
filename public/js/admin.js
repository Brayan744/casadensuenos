import { api, money, num, esc, $, $$, debounce, icon, toast, openModal, closeModal, confirmDialog, resizeImage, parseMoney, PLACEHOLDER } from './common.js?v=16';
import { buildReport } from './report.js?v=16';
import { createDayNav, todayStr, addDays as addD, addMonths, weekStart, monthStart, monthEnd, parts, relativeDay, longDay, MONTH_NAMES, MONTH_SHORT } from './datepicker.js?v=16';

const paintIcons = (root = document) => $$('[data-icon]', root).forEach(el => { if (!el.firstChild) el.innerHTML = icon(el.dataset.icon); });
paintIcons();

const today = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10); // Colombia
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmtDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtTime = iso => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
const METHOD_COLORS = { 'Efectivo': '#2f8a57', 'Transferencia': '#3c6fb6', 'Nequi': '#8a3fb6', 'Daviplata': '#c8483f', 'Tarjeta': '#b8913a', 'Crédito / fiado': '#8f8378' };

let products = [];
const cart = new Map(); // key -> {product_id, name, image, unit_price, quantity}

// Formatear campos de dinero mientras se escribe
document.addEventListener('input', e => {
  if (e.target.classList?.contains('money') || e.target.id === 'saleDiscount') {
    const v = parseMoney(e.target.value);
    e.target.value = v ? money(v) : '';
  }
});

// ───────────────── Sesión ─────────────────
async function boot() {
  try { await api('/api/me'); showApp(); }
  catch { showLogin(); }
}
function showLogin() { $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); setTimeout(() => $('#lp').focus(), 50); }
async function showApp() {
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  await loadProducts();
  route();
}
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('#loginErr').classList.add('hidden');
  const btn = e.submitter; btn.disabled = true;
  try {
    await api('/api/login', { method: 'POST', body: { username: $('#lu').value.trim(), password: $('#lp').value } });
    $('#lp').value = '';
    showApp();
  } catch (err) {
    $('#loginErr').textContent = err.message; $('#loginErr').classList.remove('hidden');
  } finally { btn.disabled = false; }
});
$('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); location.hash = ''; showLogin(); });

// Si la sesión expira en cualquier llamada
async function call(url, opts) {
  try { return await api(url, opts); }
  catch (e) { if (e.status === 401) { toast('Tu sesión expiró, ingresa de nuevo', 'err'); showLogin(); } throw e; }
}

// ───────────────── Navegación ─────────────────
const VIEWS = ['resumen', 'inventario', 'venta', 'ventas'];
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'venta';
  VIEWS.forEach(x => $(`#view-${x}`).classList.toggle('hidden', x !== v));
  $$('[data-view]').forEach(a => a.classList.toggle('active', a.dataset.view === v));
  window.scrollTo({ top: 0 });
  updateCartBar();
  ({ resumen: loadStats, inventario: renderInventory, venta: renderPos, ventas: loadSales })[v]();
}
addEventListener('hashchange', () => { if (!$('#app').classList.contains('hidden')) route(); });
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (!g) return;
  if (g.dataset.filter) $('#invStatus').value = g.dataset.filter;
  if (location.hash === '#' + g.dataset.go) route(); else location.hash = g.dataset.go;
});

async function loadProducts() {
  products = await call('/api/admin/products');
  const cats = [...new Set(products.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const opts = cats.map(c => `<option>${esc(c)}</option>`).join('');
  renderCatPills(cats);
  renderPosCats(cats);
  $('#catList').innerHTML = cats.map(c => `<option value="${esc(c)}">`).join('');
}

// ───────────────── Resumen ─────────────────
function kpi(label, value, sub, ic, dark = false) {
  return `<div class="kpi ${dark ? 'dark' : ''}"><div class="kpi-top"><span class="kpi-label">${label}</span><span class="kpi-ico">${icon(ic)}</span></div><div class="kpi-value">${value}</div><div class="kpi-sub">${sub}</div></div>`;
}
async function loadStats() {
  $('#todayLabel').textContent = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' });
  let s;
  try { s = await call('/api/admin/stats'); } catch { return; }
  const avg = s.month.count ? Math.round(s.month.total / s.month.count) : 0;
  $('#kpis').innerHTML = [
    kpi('Ventas de hoy', money(s.today.total), `${s.today.count} ventas · ${s.today.units} unidades`, 'wallet', true),
    kpi('Ventas del mes', money(s.month.total), `${s.month.count} ventas · ticket prom. ${money(avg)}`, 'trendUp'),
    kpi('Ventas totales', money(s.all.total), `${num(s.all.count)} ventas registradas`, 'receipt'),
    kpi('Inventario', `${num(s.inventory.units)} und.`, `${s.inventory.products} productos · valor ${money(s.inventory.value)}`, 'box'),
  ].join('');

  lastSeries = s.series;
  renderDayChart();

  const mt = s.byMethod.reduce((a, b) => a + b.total, 0) || 1;
  $('#methods').innerHTML = s.byMethod.length ? s.byMethod.map(m => `<div class="bar-row"><div class="top"><span class="method" style="--dot:${METHOD_COLORS[m.method] || 'var(--gold)'}">${esc(m.method)}</span><strong>${money(m.total)}</strong></div><div class="bar-track"><div class="bar-fill" style="width:${(m.total / mt * 100).toFixed(1)}%;background:${METHOD_COLORS[m.method] || ''}"></div></div></div>`).join('')
    : `<p class="muted small">Aún no hay ventas este mes.</p>`;

  const tu = Math.max(...s.top.map(t => t.units), 1);
  $('#top').innerHTML = s.top.length ? s.top.map(t => `<div class="bar-row"><div class="top"><span>${esc(t.name)}</span><strong>${t.units} und.</strong></div><div class="bar-track"><div class="bar-fill" style="width:${(t.units / tu * 100).toFixed(1)}%"></div></div></div>`).join('')
    : `<p class="muted small">Registra ventas para ver tus productos estrella.</p>`;

  $('#lowStock').innerHTML = s.low.length ? `<div class="mini-list">${s.low.map(p => `<div class="mini-row"><img src="${esc(p.image || PLACEHOLDER)}" alt="" onerror="this.src='${PLACEHOLDER}'"><div class="grow"><div class="t">${esc(p.name)}</div><div class="s">Mínimo ${p.min_stock}</div></div><span class="badge ${p.stock ? 'badge-amber' : 'badge-red'}">${p.stock} und.</span></div>`).join('')}</div>`
    : `<p class="muted small">${icon('check')} Todo el inventario está por encima del mínimo.</p>`;

  $('#recent').innerHTML = s.recent.length ? `<div class="mini-list">${s.recent.map(v => `<div class="mini-row"><div class="grow"><div class="t">${esc(v.customer || 'Cliente de mostrador')}</div><div class="s">${fmtDay(v.day)} · ${fmtTime(v.created_at)} · ${esc(v.payment_method)}</div></div><span class="v">${money(v.total)}</span></div>`).join('')}</div>`
    : `<p class="muted small">Aún no hay ventas registradas.</p>`;
}

// ── Gráfica de ventas por día ──
let lastSeries = [];
let chartDays = (() => { try { return Number(localStorage.getItem('cds_chart_days')) || 14; } catch { return 14; } })();
const DOW_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DOW_LONG = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MON_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const shortMoney = v => v >= 1e6 ? '$' + (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace('.0', '').replace('.', ',') + 'M' : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'k' : '$' + v;
function renderDayChart() {
  const n = chartDays, t = today();
  $$('#chartRange button').forEach(b => b.classList.toggle('active', Number(b.dataset.d) === n));
  const map = Object.fromEntries(lastSeries.map(r => [r.day, r]));
  const days = Array.from({ length: n }, (_, i) => {
    const d = addDays(t, i - (n - 1));
    const dt = new Date(d + 'T12:00:00Z');
    const r = map[d] || { total: 0, count: 0 };
    return { d, dow: dt.getUTCDay(), day: dt.getUTCDate(), mon: dt.getUTCMonth(), total: r.total, count: r.count };
  });
  const total = days.reduce((a, x) => a + x.total, 0);
  const withSales = days.filter(x => x.total > 0);
  const avg = Math.round(total / n);
  const best = withSales.reduce((b, x) => (!b || x.total > b.total ? x : b), null);
  const max = Math.max(...days.map(x => x.total), 1);
  $('#chartSum').innerHTML = `
    <div><span>Total ${n} días</span><strong>${money(total)}</strong></div>
    <div><span><i class="avg-key"></i>Promedio por día</span><strong>${money(avg)}</strong></div>
    <div><span>Mejor día</span><strong>${best ? `${DOW_LONG[best.dow]} ${best.day} ${MON_SHORT[best.mon]}` : '—'}</strong>${best ? `<small>${money(best.total)}</small>` : ''}</div>
    <div><span>Días con ventas</span><strong>${withSales.length} de ${n}</strong></div>`;
  const dense = n > 14;
  $('#chartDetail').textContent = 'Toca una barra para ver el detalle del día';
  $('#chartDetail').classList.remove('active');
  const avgPct = Math.min(100, avg / max * 100);
  $('#chart').className = `dchart d${n}`;
  $('#chart').innerHTML = `
    <div class="dc-plot-bg"><div class="dc-avg" style="bottom:${avgPct}%" ${avg ? '' : 'hidden'}></div></div>
    ${days.map((x, i) => {
      const pct = x.total ? Math.max(3, x.total / max * 100) : 0;
      const cls = ['dc-col', x.d === t ? 'today' : '', best && x.d === best.d ? 'best' : '', x.total ? '' : 'zero', x.dow === 1 ? 'week-start' : '', x.dow === 0 || x.dow === 6 ? 'weekend' : '', i < n * 0.2 ? 'tip-left' : i >= n * 0.75 ? 'tip-right' : ''].join(' ');
      const showVal = x.total && (!dense || x.d === t || (best && x.d === best.d));
      const tip = `${DOW_LONG[x.dow]} ${x.day} de ${MONTH_NAMES[x.mon]} · ${x.total ? money(x.total) + ' · ' + x.count + (x.count === 1 ? ' venta' : ' ventas') : 'sin ventas'}`;
      return `<button type="button" class="${cls}" aria-label="${esc(tip)}" data-tip="${esc(tip)}">
        <span class="dc-plot">${showVal ? `<span class="dc-val">${n === 7 ? money(x.total) : shortMoney(x.total)}</span>` : ''}<span class="dc-bar" style="height:${pct}%"></span></span>
        <span class="dc-dow">${x.d === t ? 'Hoy' : dense ? DOW_SHORT[x.dow][0] : DOW_SHORT[x.dow]}</span>
        <span class="dc-date">${x.day}${dense ? '' : ' ' + MON_SHORT[x.mon]}</span>
      </button>`;
    }).join('')}`;
}
$('#chartRange').addEventListener('click', e => {
  const b = e.target.closest('[data-d]'); if (!b) return;
  chartDays = Number(b.dataset.d);
  try { localStorage.setItem('cds_chart_days', String(chartDays)); } catch { /* */ }
  renderDayChart();
});
// Al tocar un día (sobre todo en celular) se muestra su detalle en la franja de arriba
$('#chart').addEventListener('click', e => {
  const c = e.target.closest('.dc-col'); if (!c) return;
  const on = !c.classList.contains('tip-on');
  $$('#chart .dc-col.tip-on').forEach(x => x.classList.remove('tip-on'));
  c.classList.toggle('tip-on', on);
  $('#chartDetail').textContent = on ? c.dataset.tip : 'Toca una barra para ver el detalle del día';
  $('#chartDetail').classList.toggle('active', on);
});

// ───────────────── Inventario ─────────────────
let invView = 'cards';
let invCat = '';
const hasImg = p => p.image && !p.image.endsWith('placeholder.svg');
function renderCatPills(cats = [...new Set(products.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))) {
  const count = c => products.filter(p => p.category === c).length;
  if (invCat && !cats.includes(invCat)) invCat = '';
  $('#invCats').innerHTML = [`<button class="cat-pill ${!invCat ? 'active' : ''}" data-cat=""><span>Todas</span><b>${products.length}</b></button>`]
    .concat(cats.map(c => `<button class="cat-pill ${invCat === c ? 'active' : ''}" data-cat="${esc(c)}"><span>${esc(c)}</span><b>${count(c)}</b></button>`)).join('');
}
let posCat = '';
function renderPosCats(cats) {
  const count = c => products.filter(p => p.category === c).length;
  if (posCat && !cats.includes(posCat)) posCat = '';
  $('#posCats').innerHTML = [`<button class="cat-pill ${!posCat ? 'active' : ''}" data-cat=""><span>Todas</span><b>${products.length}</b></button>`]
    .concat(cats.map(c => `<button class="cat-pill ${posCat === c ? 'active' : ''}" data-cat="${esc(c)}"><span>${esc(c)}</span><b>${count(c)}</b></button>`)).join('');
}
$('#posCats').addEventListener('click', e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  posCat = b.dataset.cat;
  $$('#posCats .cat-pill').forEach(x => x.classList.toggle('active', x === b));
  renderPos();
});
$('#invCats').addEventListener('click', e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  invCat = b.dataset.cat;
  $$('#invCats .cat-pill').forEach(x => x.classList.toggle('active', x === b));
  renderInventory();
});
function filteredProducts() {
  const q = $('#invQ').value.trim().toLowerCase();
  const cat = invCat, st = $('#invStatus').value;
  const words = q.split(/\s+/).filter(Boolean);
  let list = products.filter(p => {
    const hay = `${p.name} ${p.sku} ${p.category} ${p.description} ${p.sizes} ${(p.variants || []).map(v => v.label).join(' ')}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (words.length && !words.every(w => hay.includes(w.normalize('NFD').replace(/[̀-ͯ]/g, '')))) return false;
    if (cat && p.category !== cat) return false;
    if (st === 'ok' && p.stock <= p.min_stock) return false;
    if (st === 'low' && !(p.stock <= p.min_stock && p.stock > 0)) return false;
    if (st === 'out' && p.stock > 0) return false;
    if (st === 'noprice' && p.price > 0) return false;
    if (st === 'hidden' && p.active) return false;
    if (st === 'noimg' && hasImg(p)) return false;
    return true;
  });
  return list.sort((a, b) => b.id - a.id);
}
function stockBadge(p) {
  if (p.stock <= 0) return '<span class="badge badge-red">Agotado</span>';
  if (p.stock <= p.min_stock) return '<span class="badge badge-amber">Stock bajo</span>';
  return '<span class="badge badge-green">En stock</span>';
}
function renderInvStats() {
  const units = products.reduce((s, p) => s + Math.max(0, p.stock), 0);
  const value = products.reduce((s, p) => s + Math.max(0, p.stock) * p.price, 0);
  const low = products.filter(p => p.stock > 0 && p.stock <= p.min_stock).length;
  const out = products.filter(p => p.stock <= 0).length;
  const np = products.filter(p => !p.price).length;
  const ni = products.filter(p => !hasImg(p)).length;
  $('#invStats').innerHTML = `
    <div class="inv-stat" data-st=""><strong>${products.length}</strong><span>productos</span></div>
    <div class="inv-stat" data-st=""><strong>${num(units)}</strong><span>unidades</span></div>
    <div class="inv-stat" data-st=""><strong>${money(value)}</strong><span>valor a precio de venta</span></div>
    <div class="inv-stat" data-st="low"><strong style="color:var(--amber)">${low}</strong><span>stock bajo</span></div>
    <div class="inv-stat" data-st="out"><strong style="color:var(--red)">${out}</strong><span>agotados</span></div>
    <div class="inv-stat" data-st="noprice"><strong style="color:var(--gold-700)">${np}</strong><span>sin precio</span></div>
    <div class="inv-stat" data-st="noimg"><strong style="color:var(--blue)">${ni}</strong><span>sin foto</span></div>`;
}
$('#invStats').addEventListener('click', e => { const s = e.target.closest('[data-st]'); if (!s) return; $('#invStatus').value = s.dataset.st; renderInventory(); });

function renderInventory() {
  renderInvStats();
  const list = filteredProducts();
  $('#invCount').textContent = `Mostrando ${list.length} de ${products.length} productos`;
  if (!list.length) { $('#invList').innerHTML = `<div class="card empty">${icon('search')}<h4>Sin coincidencias</h4><p>Prueba con otra búsqueda o cambia los filtros.</p></div>`; return; }
  if (invView === 'cards') {
    $('#invList').innerHTML = `<div class="inv-cards">${list.map(p => `
      <div class="inv-card" data-id="${p.id}">
        <div class="media"><img src="${esc(p.image || PLACEHOLDER)}" alt="" loading="lazy" onerror="this.src='${PLACEHOLDER}'">${stockBadge(p)}</div>
        <div class="body">
          <span class="eyebrow" style="font-size:10.5px">${esc(p.category)}${p.active ? '' : ' · oculto'}</span>
          <div class="t">${esc(p.name)}</div>
          ${priceCell(p, true)}
          <div class="foot">${stepper(p)}<button class="btn btn-icon btn-sm" data-edit="${p.id}" title="Editar">${icon('edit')}</button></div>
        </div>
      </div>`).join('')}</div>`;
    return;
  }
  $('#invList').innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr>
    <th>Producto</th><th>Categoría</th><th class="num">Precio</th><th>Stock</th><th>Estado</th><th></th></tr></thead><tbody>
    ${list.map(p => `<tr data-id="${p.id}">
      <td><div class="prod-cell"><img src="${esc(p.image || PLACEHOLDER)}" alt="" loading="lazy" data-zoom="${esc(p.image || '')}" onerror="this.src='${PLACEHOLDER}'"><div><div class="t">${esc(p.name)}</div><div class="s">${p.sku ? 'Ref. ' + esc(p.sku) + ' · ' : ''}#${p.id}${p.active ? '' : ' · <span style="color:var(--red)">oculto</span>'}${p.featured ? ' · ★' : ''}</div></div></div></td>
      <td><span class="badge badge-gray">${esc(p.category)}</span></td>
      <td class="num">${priceCell(p)}</td>
      <td>${stepper(p)}</td>
      <td>${stockBadge(p)}</td>
      <td><div class="row-actions"><button class="btn btn-icon btn-sm" data-sell="${p.id}" title="Vender">${icon('cart')}</button><button class="btn btn-icon btn-sm" data-edit="${p.id}" title="Editar">${icon('edit')}</button></div></td>
    </tr>`).join('')}</tbody></table></div>`;
}
const priced = p => (p.variants || []).filter(v => v.price > 0);
function priceCell(p, wide = false) {
  if ((p.variants || []).length) {
    const pv = priced(p);
    const label = pv.length ? `Desde ${money(Math.min(...pv.map(v => v.price)))}` : 'Sin precio';
    return `<button class="var-pill ${wide ? 'wide' : ''}" data-edit="${p.id}" title="${esc(p.variants.map(v => `${v.label}: ${v.price ? money(v.price) : '—'}`).join('\n'))}"><strong>${label}</strong><span>${p.variants.length} medidas</span></button>`;
  }
  return `<input class="input price-edit money" data-price="${p.id}" value="${p.price ? money(p.price) : ''}" placeholder="Sin precio"${wide ? ' style="width:100%;text-align:left"' : ''}>`;
}
const stepper = p => `<div class="stepper"><button data-step="-1" data-id="${p.id}" aria-label="Restar">${icon('minus')}</button><input type="number" value="${p.stock}" data-stock="${p.id}" aria-label="Stock"><button data-step="1" data-id="${p.id}" aria-label="Sumar">${icon('plus')}</button></div>`;

$('#invQ').addEventListener('input', debounce(renderInventory, 200));
$('#invStatus').addEventListener('change', renderInventory);
$('#invView').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; invView = b.dataset.v; $$('#invView button').forEach(x => x.classList.toggle('active', x === b)); renderInventory(); });

function replaceProduct(p) { const i = products.findIndex(x => x.id === p.id); if (i >= 0) products[i] = p; else products.unshift(p); }
async function saveProduct(p, patch) {
  const updated = await call(`/api/admin/products/${p.id}`, { method: 'PUT', body: { ...p, ...patch } });
  replaceProduct(updated); return updated;
}

$('#invList').addEventListener('click', async e => {
  const step = e.target.closest('[data-step]');
  if (step) {
    const id = Number(step.dataset.id);
    const p = await call(`/api/admin/products/${id}/stock`, { method: 'PATCH', body: { delta: Number(step.dataset.step) } });
    replaceProduct(p);
    const inp = $(`[data-stock="${id}"]`); if (inp) inp.value = p.stock;
    const row = step.closest('tr'); if (row) row.children[4].innerHTML = stockBadge(p);
    renderInvStats();
    return;
  }
  const ed = e.target.closest('[data-edit]'); if (ed) return openProductForm(products.find(p => p.id === Number(ed.dataset.edit)));
  const sell = e.target.closest('[data-sell]'); if (sell) { addToCart(products.find(p => p.id === Number(sell.dataset.sell))); location.hash = 'venta'; return; }
  const z = e.target.closest('[data-zoom]'); if (z && z.dataset.zoom) lightbox(z.dataset.zoom);
});
$('#invList').addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.dataset.price) {
      const p = products.find(x => x.id === Number(t.dataset.price));
      await saveProduct(p, { price: parseMoney(t.value) });
      toast(`Precio actualizado: ${money(parseMoney(t.value))}`);
      renderInvStats();
    } else if (t.dataset.stock) {
      const p = products.find(x => x.id === Number(t.dataset.stock));
      const np = await saveProduct(p, { stock: Math.max(0, Number(t.value) || 0) });
      t.value = np.stock;
      const row = t.closest('tr'); if (row) row.children[4].innerHTML = stockBadge(np);
      renderInvStats();
      toast('Stock actualizado');
    }
  } catch (err) { toast(err.message, 'err'); }
});
$('#invList').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });

function lightbox(src) {
  const m = document.createElement('div');
  m.className = 'modal-backdrop lightbox';
  m.innerHTML = `<div class="modal" style="width:min(100%,720px);padding:10px;background:#fff"><img src="${esc(src)}" alt=""></div>`;
  document.body.appendChild(m); requestAnimationFrame(() => openModal(m));
  m.addEventListener('click', () => { closeModal(m); setTimeout(() => m.remove(), 300); });
}

// ── Formulario de producto ──
let editing = null;
let pfImage = '';
function setImage(url) {
  pfImage = url || '';
  $('#pfImg').src = pfImage; $('#pfImg').classList.toggle('hidden', !pfImage);
  $('#dropHint').classList.toggle('hidden', !!pfImage);
  $('#pfRemoveImg').classList.toggle('hidden', !pfImage);
}
function openProductForm(p = null) {
  editing = p;
  $('#pfTitle').textContent = p ? 'Editar producto' : 'Nuevo producto';
  $('#pfName').value = p?.name || '';
  $('#pfCategory').value = p?.category || '';
  $('#pfSku').value = p?.sku || '';
  $('#pfPrice').value = p?.price ? money(p.price) : '';
  $('#pfCompare').value = p?.compare_price ? money(p.compare_price) : '';
  $('#pfCost').value = p?.cost ? money(p.cost) : '';
  $('#pfStock').value = p?.stock ?? 1;
  $('#pfMin').value = p?.min_stock ?? 2;
  $('#pfSizes').value = p?.sizes || '';
  $('#pfDesc').value = p?.description || '';
  $('#pfFeatured').checked = !!p?.featured;
  $('#pfActive').checked = p ? !!p.active : true;
  $('#pfDelete').classList.toggle('hidden', !p);
  renderVariantRows(p?.variants || []);
  setImage(p?.image);
  updateMargin();
  openModal($('#productModal'));
  setTimeout(() => $('#pfName').focus(), 100);
}
// ── Precios por medida ──
function renderVariantRows(list) {
  $('#pfVariants').innerHTML = list.map(v => variantRow(v)).join('');
  syncVariantState();
}
const variantRow = (v = { label: '', price: 0 }) => `<div class="vrow">
  <input class="input" data-vl placeholder="Medida (ej: Queen)" value="${esc(v.label)}">
  <input class="input money" data-vp inputmode="numeric" placeholder="$ precio" value="${v.price ? money(v.price) : ''}">
  <button type="button" class="btn btn-icon btn-sm btn-ghost" data-vrm title="Quitar">${icon('trash')}</button></div>`;
function readVariants() {
  return $$('#pfVariants .vrow').map(r => ({ label: $('[data-vl]', r).value.trim(), price: parseMoney($('[data-vp]', r).value) })).filter(v => v.label);
}
function syncVariantState() {
  const vs = readVariants(); const pv = vs.filter(v => v.price > 0);
  const has = $$('#pfVariants .vrow').length > 0;
  $('#pfPrice').disabled = has;
  if (has) $('#pfPrice').value = pv.length ? money(Math.min(...pv.map(v => v.price))) : '';
  $('#pfVarHint').classList.toggle('hidden', !has);
  updateMargin();
}
$('#pfVarAdd').addEventListener('click', () => { $('#pfVariants').insertAdjacentHTML('beforeend', variantRow()); syncVariantState(); $('#pfVariants .vrow:last-child [data-vl]').focus(); });
$('#pfVarPreset').addEventListener('click', () => {
  const have = readVariants().map(v => v.label.toLowerCase());
  ['Sencilla', 'Doble', 'Queen', 'King'].filter(l => !have.includes(l.toLowerCase())).forEach(l => $('#pfVariants').insertAdjacentHTML('beforeend', variantRow({ label: l, price: 0 })));
  syncVariantState();
});
$('#pfVariants').addEventListener('click', e => { if (e.target.closest('[data-vrm]')) { e.target.closest('.vrow').remove(); syncVariantState(); } });
$('#pfVariants').addEventListener('input', () => syncVariantState());

function updateMargin() {
  const pr = parseMoney($('#pfPrice').value), c = parseMoney($('#pfCost').value);
  $('#pfMargin').textContent = pr && c ? `${money(pr - c)} · ${Math.round((pr - c) / pr * 100)}%` : '—';
}
['#pfPrice', '#pfCost'].forEach(s => $(s).addEventListener('input', updateMargin));
$('#newProduct').addEventListener('click', () => openProductForm());
$('#pfRemoveImg').addEventListener('click', () => setImage(''));

async function uploadFile(file) {
  if (!file || !file.type.startsWith('image/')) return toast('Elige un archivo de imagen', 'err');
  const drop = $('#drop'); drop.classList.add('loading');
  try {
    const dataUrl = await resizeImage(file);
    const { url } = await call('/api/admin/upload', { method: 'POST', body: { dataUrl } });
    setImage(url);
  } catch (e) { toast(e.message || 'No se pudo subir la imagen', 'err'); }
  finally { drop.classList.remove('loading'); }
}
$('#pfFile').addEventListener('change', e => uploadFile(e.target.files[0]));
$('#drop').addEventListener('dragover', e => { e.preventDefault(); $('#drop').classList.add('over'); });
$('#drop').addEventListener('dragleave', () => $('#drop').classList.remove('over'));
$('#drop').addEventListener('drop', e => { e.preventDefault(); $('#drop').classList.remove('over'); uploadFile(e.dataTransfer.files[0]); });

$('#productForm').addEventListener('submit', async e => {
  e.preventDefault();
  const body = {
    name: $('#pfName').value, category: $('#pfCategory').value, sku: $('#pfSku').value,
    price: parseMoney($('#pfPrice').value), compare_price: parseMoney($('#pfCompare').value), cost: parseMoney($('#pfCost').value),
    stock: Number($('#pfStock').value) || 0, min_stock: Number($('#pfMin').value) || 0, sizes: $('#pfSizes').value,
    description: $('#pfDesc').value, image: pfImage, featured: $('#pfFeatured').checked, active: $('#pfActive').checked,
    variants: readVariants(),
  };
  $('#pfSave').disabled = true;
  try {
    const p = editing ? await call(`/api/admin/products/${editing.id}`, { method: 'PUT', body }) : await call('/api/admin/products', { method: 'POST', body });
    replaceProduct(p);
    await loadProducts();
    closeModal($('#productModal'));
    toast(editing ? 'Producto actualizado' : 'Producto creado');
    renderInventory();
  } catch (err) { toast(err.message, 'err'); }
  finally { $('#pfSave').disabled = false; }
});
$('#pfDelete').addEventListener('click', async () => {
  if (!editing) return;
  const ok = await confirmDialog({ title: 'Eliminar producto', text: `“${editing.name}” se borrará del inventario y de la tienda. Las ventas pasadas se conservan.`, ok: 'Eliminar', danger: true });
  if (!ok) return;
  await call(`/api/admin/products/${editing.id}`, { method: 'DELETE' });
  products = products.filter(p => p.id !== editing.id);
  closeModal($('#productModal'));
  toast('Producto eliminado');
  renderInventory();
});

// ───────────────── Punto de venta ─────────────────
const saleDayNav = createDayNav($('#saleDayNav'), {
  value: today(),
  label: v => ({ top: v === today() ? 'Venta de hoy' : 'Registrar con fecha', main: v === today() ? longDay(v) : `${relativeDay(v)}, ${longDay(v)}` }),
});
function renderPos() {
  const q = $('#posQ').value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const cat = posCat;
  const list = products.filter(p => {
    const hay = `${p.name} ${p.sku} ${p.category}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return (!q || q.split(/\s+/).every(w => hay.includes(w))) && (!cat || p.category === cat);
  }).sort((a, b) => (b.stock > 0) - (a.stock > 0) || b.id - a.id);
  $('#posGrid').innerHTML = list.length ? list.map(p => {
    const inCart = [...cart.entries()].filter(([k]) => k === 'p' + p.id || k.startsWith(`p${p.id}|`)).reduce((s, [, i]) => s + i.quantity, 0);
    return `<button class="pos-item ${p.stock > 0 ? '' : 'out'}" data-add="${p.id}">
      <img src="${esc(p.image || PLACEHOLDER)}" alt="" loading="lazy" onerror="this.src='${PLACEHOLDER}'">
      <span class="add">${icon('plus')}</span>
      ${inCart ? `<span class="badge badge-gold incart">${inCart} en venta</span>` : ''}
      <span class="b"><span class="t">${esc(p.name)}</span><span class="p">${priced(p).length > 1 ? `<small class="muted" style="font-weight:500">Desde</small> ${money(Math.min(...priced(p).map(v => v.price)))}` : p.price ? money(p.price) : '<span class="muted">Sin precio</span>'}</span><span class="st">${p.stock > 0 ? `${p.stock} disponibles` : 'Sin stock'}</span></span>
    </button>`;
  }).join('') : `<div class="card empty" style="grid-column:1/-1">${icon('search')}<h4>Sin resultados</h4><p>Prueba con otra palabra o elige otra categoría.</p></div>`;
  renderCart();
}
$('#posQ').addEventListener('input', debounce(renderPos, 180));
// ── Editar precio rápido: clic derecho (PC) o mantener presionado (celular) ──
let qpProduct = null;
function openQuickPrice(p) {
  qpProduct = p;
  $('#qpImg').src = p.image || PLACEHOLDER;
  $('#qpName').textContent = p.name;
  $('#qpCat').textContent = p.category;
  const vs = p.variants || [];
  $('#qpFields').innerHTML = vs.length
    ? `<span class="label">Precio por medida</span><div class="qp-list">${vs.map((v, i) => `<label class="qp-row"><span>${esc(v.label)}</span><input class="input money" data-qv="${i}" inputmode="numeric" value="${v.price ? money(v.price) : ''}" placeholder="$ precio"></label>`).join('')}</div>`
    : `<label class="label" for="qpPrice">Precio de venta</label><input class="input money qp-single" id="qpPrice" inputmode="numeric" value="${p.price ? money(p.price) : ''}" placeholder="$ precio">`;
  openModal($('#quickPriceModal'));
  setTimeout(() => { const f = $('#qpFields input'); f?.focus(); f?.select(); }, 120);
}
$('#quickPriceForm').addEventListener('submit', async e => {
  e.preventDefault();
  const p = qpProduct; if (!p) return;
  const patch = (p.variants || []).length
    ? { variants: p.variants.map((v, i) => ({ label: v.label, price: parseMoney($(`[data-qv="${i}"]`).value) })) }
    : { price: parseMoney($('#qpPrice').value) };
  $('#qpSave').disabled = true;
  try {
    const upd = await saveProduct(p, patch);
    // Actualiza el precio de ese producto si ya está en la venta actual
    for (const [k, it] of cart) {
      if (it.product_id !== upd.id) continue;
      const label = k.includes('|') ? k.split('|').slice(1).join('|') : null;
      const v = label ? (upd.variants || []).find(x => x.label === label) : null;
      it.unit_price = label ? (v ? v.price : it.unit_price) : upd.price;
    }
    closeModal($('#quickPriceModal'));
    toast('Precio actualizado');
    renderPos();
  } catch (err) { toast(err.message, 'err'); }
  finally { $('#qpSave').disabled = false; }
});
$('#posGrid').addEventListener('contextmenu', e => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  e.preventDefault();
  openQuickPrice(products.find(x => x.id === Number(b.dataset.add)));
});
// Mantener presionado en celular (iPhone no tiene clic derecho)
let lpTimer = null, lpFired = false;
$('#posGrid').addEventListener('touchstart', e => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  lpFired = false;
  lpTimer = setTimeout(() => { lpFired = true; navigator.vibrate?.(30); openQuickPrice(products.find(x => x.id === Number(b.dataset.add))); }, 550);
}, { passive: true });
['touchend', 'touchmove', 'touchcancel'].forEach(ev => $('#posGrid').addEventListener(ev, () => clearTimeout(lpTimer), { passive: true }));

$('#posGrid').addEventListener('click', e => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  if (lpFired) { lpFired = false; return; }
  const p = products.find(x => x.id === Number(b.dataset.add));
  if ((p.variants || []).length) return chooseVariant(p);
  warnStock(p); addToCart(p); renderPos();
});
function warnStock(p) {
  const cur = [...cart.values()].filter(i => i.product_id === p.id).reduce((s, i) => s + i.quantity, 0);
  if (p.stock > 0 && cur >= p.stock) toast(`Solo hay ${p.stock} en stock (se registrará igual)`, 'err');
}
function chooseVariant(p) {
  $('#vmName').textContent = p.name;
  $('#vmList').innerHTML = p.variants.map((v, i) => `<button class="vm-item" data-vi="${i}"><span>${esc(v.label)}</span><strong>${v.price ? money(v.price) : 'Sin precio'}</strong></button>`).join('');
  $('#vmList').onclick = e => {
    const b = e.target.closest('[data-vi]'); if (!b) return;
    warnStock(p); addToCart(p, p.variants[Number(b.dataset.vi)]);
    closeModal($('#variantModal')); renderPos();
  };
  openModal($('#variantModal'));
}
function addToCart(p, v = null) {
  if (!v && (p.variants || []).length) v = priced(p)[0] || p.variants[0];
  const k = v ? `p${p.id}|${v.label}` : 'p' + p.id;
  const it = cart.get(k) || { product_id: p.id, name: v ? `${p.name} — ${v.label}` : p.name, image: p.image, unit_price: v ? v.price : p.price, quantity: 0 };
  it.quantity++; cart.set(k, it);
}
function totals() {
  const subtotal = [...cart.values()].reduce((s, i) => s + i.unit_price * i.quantity, 0);
  const discount = Math.min(subtotal, parseMoney($('#saleDiscount').value));
  return { subtotal, discount, total: subtotal - discount };
}
function renderCart() {
  const items = [...cart.entries()];
  $('#cartItems').innerHTML = items.length ? items.map(([k, i]) => `
    <div class="ci" data-k="${k}">
      <img src="${esc(i.image || PLACEHOLDER)}" alt="" onerror="this.src='${PLACEHOLDER}'">
      <div><div class="t">${esc(i.name)}</div>
        <div class="meta"><div class="stepper"><button data-q="-1">${icon('minus')}</button><input type="number" min="1" value="${i.quantity}" data-qty><button data-q="1">${icon('plus')}</button></div>
        <input class="input unit" data-unit value="${i.unit_price ? money(i.unit_price) : ''}" placeholder="$ precio" inputmode="numeric"></div></div>
      <div><div class="sub">${money(i.unit_price * i.quantity)}</div><button class="rm" data-rm title="Quitar">${icon('trash')}</button></div>
    </div>`).join('') : `<div class="cart-empty">${icon('cart')}Toca un producto para agregarlo a la venta</div>`;
  const t = totals();
  $('#cartSubtotal').textContent = money(t.subtotal);
  $('#cartDiscount').textContent = t.discount ? '−' + money(t.discount) : money(0);
  $('#cartTotal').textContent = money(t.total);
  $('#saleSave').disabled = !items.length;
  updateCartBar();
}
$('#cartItems').addEventListener('click', e => {
  const row = e.target.closest('.ci'); if (!row) return;
  const it = cart.get(row.dataset.k);
  const q = e.target.closest('[data-q]');
  if (q) { it.quantity = Math.max(1, it.quantity + Number(q.dataset.q)); renderPos(); }
  if (e.target.closest('[data-rm]')) { cart.delete(row.dataset.k); renderPos(); }
});
$('#cartItems').addEventListener('change', e => {
  const row = e.target.closest('.ci'); if (!row) return;
  const it = cart.get(row.dataset.k);
  if (e.target.matches('[data-qty]')) it.quantity = Math.max(1, Number(e.target.value) || 1);
  if (e.target.matches('[data-unit]')) it.unit_price = parseMoney(e.target.value);
  renderPos();
});
$('#cartItems').addEventListener('input', e => { if (e.target.matches('[data-unit]')) { const v = parseMoney(e.target.value); e.target.value = v ? money(v) : ''; } });
$('#saleDiscount').addEventListener('input', () => renderCart());
$('#cartClear').addEventListener('click', () => { cart.clear(); renderPos(); });
$('#saleSave').addEventListener('click', async () => {
  const items = [...cart.values()];
  if (!items.length) return;
  const zero = items.find(i => !i.unit_price);
  if (zero && !(await confirmDialog({ title: 'Producto sin precio', text: `“${zero.name}” está en $0. ¿Registrar la venta así?`, ok: 'Sí, registrar' }))) return;
  const t = totals();
  $('#saleSave').disabled = true;
  try {
    await call('/api/admin/sales', { method: 'POST', body: {
      items: items.map(i => ({ product_id: i.product_id, name: i.name, unit_price: i.unit_price, quantity: i.quantity })),
      payment_method: $('#saleMethod').value, customer: $('#saleCustomer').value, notes: $('#saleNotes').value,
      discount: t.discount, day: saleDayNav.value,
    } });
    toast(`Venta registrada por ${money(t.total)}`);
    cart.clear();
    ['#saleCustomer', '#saleNotes', '#saleDiscount'].forEach(s => $(s).value = '');
    saleDayNav.set(today(), false);
    await loadProducts();
    renderPos();
  } catch (err) { toast(err.message, 'err'); }
  finally { $('#saleSave').disabled = false; renderCart(); }
});

// ───────────────── Historial de ventas ─────────────────
let lastSales = [];
let salesMode = 'day';
let salesFrom = today(), salesTo = today();
const cap = t => t[0].toUpperCase() + t.slice(1);
function periodOf(v, mode = salesMode) {
  if (mode === 'day') return [v, v];
  if (mode === 'week') { const a = weekStart(v); return [a, addD(a, 6)]; }
  if (mode === 'month') return [monthStart(v), monthEnd(v)];
  return ['', ''];
}
function periodLabel(v) {
  if (salesMode === 'day') return { top: relativeDay(v), main: longDay(v) };
  if (salesMode === 'week') {
    const [a, b] = periodOf(v), pa = parts(a), pb = parts(b);
    const thisWeek = a === weekStart(today());
    return { top: thisWeek ? 'Esta semana' : 'Semana', main: pa.m === pb.m ? `${pa.d} – ${pb.d} ${MONTH_SHORT[pb.m]}` : `${pa.d} ${MONTH_SHORT[pa.m]} – ${pb.d} ${MONTH_SHORT[pb.m]}` };
  }
  const p = parts(v);
  return { top: monthStart(v) === monthStart(today()) ? 'Este mes' : String(p.y), main: cap(MONTH_NAMES[p.m]) + (monthStart(v) === monthStart(today()) ? ` ${p.y}` : '') };
}
const salesNav = createDayNav($('#salesNav'), {
  value: today(),
  label: periodLabel,
  step: (v, dir) => salesMode === 'week' ? addD(v, 7 * dir) : salesMode === 'month' ? addMonths(v, dir) : addD(v, dir),
  canNext: v => periodOf(v)[1] < today(),
  range: v => periodOf(v),
  onChange: v => { [salesFrom, salesTo] = periodOf(v); loadSales(); },
});
function setMode(m) {
  salesMode = m;
  $('#reportBtnText').textContent = { day: 'Reporte del día', week: 'Reporte de la semana', month: 'Reporte del mes', all: 'Reporte general' }[m];
  $$('#range button').forEach(b => b.classList.toggle('active', b.dataset.r === m));
  $('#salesNav').classList.toggle('hidden', m === 'all');
  [salesFrom, salesTo] = periodOf(salesNav.value);
  salesNav.refresh();
}
$('#range').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b) return; setMode(b.dataset.r); loadSales(); });
$('#salesMethod').addEventListener('change', loadSales);
$('#salesQ').addEventListener('input', debounce(loadSales, 300));

async function loadSales() {
  const p = new URLSearchParams();
  if (salesFrom) p.set('from', salesFrom);
  if (salesTo) p.set('to', salesTo);
  if ($('#salesMethod').value) p.set('method', $('#salesMethod').value);
  if ($('#salesQ').value.trim()) p.set('q', $('#salesQ').value.trim());
  let r;
  try { r = await call(`/api/admin/sales?${p}`); } catch { return; }
  lastSales = r.sales;
  const avg = r.totals.count ? Math.round(r.totals.total / r.totals.count) : 0;
  $('#salesTotals').innerHTML = [
    kpi('Total vendido', money(r.totals.total), 'en el periodo seleccionado', 'wallet', true),
    kpi('Número de ventas', num(r.totals.count), `ticket promedio ${money(avg)}`, 'receipt'),
    kpi('Unidades vendidas', num(r.totals.units), 'productos entregados', 'box'),
  ].join('');
  if (!r.sales.length) { $('#salesList').innerHTML = `<div class="empty">${icon('receipt')}<h4>Sin ventas en este periodo</h4><p>Registra una venta desde “Nueva venta”.</p></div>`; return; }
  $('#salesList').innerHTML = `<div class="table-wrap" style="border:0;box-shadow:none"><table class="tbl"><thead><tr><th>#</th><th>Fecha</th><th>Cliente</th><th>Productos</th><th>Pago</th><th class="num">Total</th><th></th></tr></thead><tbody>
    ${r.sales.map(s => `<tr class="sale-row" data-sale="${s.id}">
      <td class="muted">#${s.id}</td>
      <td><strong style="font-weight:500">${fmtDay(s.day)}</strong><div class="muted small">${fmtTime(s.created_at)}</div></td>
      <td>${esc(s.customer || 'Mostrador')}${s.notes ? `<div class="muted small">${esc(s.notes)}</div>` : ''}</td>
      <td>${s.items_count} und. <span class="muted small">· ${esc(s.items.map(i => i.product_name).slice(0, 2).join(', '))}${s.items.length > 2 ? '…' : ''}</span></td>
      <td><span class="method" style="--dot:${METHOD_COLORS[s.payment_method] || 'var(--gold)'}">${esc(s.payment_method)}</span></td>
      <td class="num"><strong>${money(s.total)}</strong>${s.discount ? `<div class="muted small">desc. ${money(s.discount)}</div>` : ''}</td>
      <td><div class="row-actions"><button class="btn btn-icon btn-sm btn-ghost" data-del-sale="${s.id}" title="Anular venta">${icon('trash')}</button></div></td>
    </tr>
    <tr class="sale-items hidden" data-items="${s.id}"><td colspan="7"><ul>${s.items.map(i => `<li><span>${i.quantity} × ${esc(i.product_name)} <span class="muted">(${money(i.unit_price)})</span></span><strong>${money(i.subtotal)}</strong></li>`).join('')}</ul></td></tr>`).join('')}
  </tbody></table></div>`;
}
$('#salesList').addEventListener('click', async e => {
  const del = e.target.closest('[data-del-sale]');
  if (del) {
    e.stopPropagation();
    const ok = await confirmDialog({ title: 'Anular venta', text: 'La venta se eliminará y las unidades volverán al inventario.', ok: 'Anular venta', danger: true });
    if (!ok) return;
    await call(`/api/admin/sales/${del.dataset.delSale}`, { method: 'DELETE' });
    toast('Venta anulada y stock restaurado');
    await loadProducts(); loadSales();
    return;
  }
  const row = e.target.closest('[data-sale]');
  if (row) $(`[data-items="${row.dataset.sale}"]`).classList.toggle('hidden');
});
// ── Reporte en imagen (tiquete) ──
let reportBlob = null, reportName = '';
const WEEKDAY = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
$('#reportBtn').addEventListener('click', async () => {
  const m = salesMode, v = salesNav.value;
  const [from, to] = periodOf(v);
  const pv = parts(v);
  const info = {
    day: { title: 'Reporte de ventas del día', dateMain: `${cap(WEEKDAY[pv.dow])} ${pv.d} de ${MONTH_NAMES[pv.m]}`, dateTop: v === today() ? `Hoy · ${pv.y}` : String(pv.y) },
    week: { title: 'Reporte de ventas semanal', dateMain: periodLabel(v).main, dateTop: `Semana · ${pv.y}` },
    month: { title: 'Reporte de ventas mensual', dateMain: cap(MONTH_NAMES[pv.m]), dateTop: String(pv.y) },
    all: { title: 'Reporte general de ventas', dateMain: 'Todas las ventas', dateTop: 'Histórico completo' },
  }[m];
  $('#reportTitle').textContent = $('#reportBtnText').textContent;
  $('#reportPreview').innerHTML = '<div class="report-loading">Generando reporte…</div>';
  $('#reportShare').classList.add('hidden');
  reportBlob = null;
  openModal($('#reportModal'));
  try {
    const q = new URLSearchParams(); if (from) q.set('from', from); if (to) q.set('to', to);
    const r = await call(`/api/admin/sales?${q}`);
    const canvas = await buildReport({ ...info, sales: r.sales, generatedAt: new Date() });
    reportBlob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    reportName = `reporte-ventas-casadensuenos-${m === 'all' ? 'general' : from + (to !== from ? '_' + to : '')}.png`;
    const url = URL.createObjectURL(reportBlob);
    $('#reportPreview').innerHTML = `<img src="${url}" alt="Reporte de ventas">`;
    const file = new File([reportBlob], reportName, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) $('#reportShare').classList.remove('hidden');
  } catch (e) {
    $('#reportPreview').innerHTML = `<div class="report-loading">No se pudo generar el reporte: ${esc(e.message)}</div>`;
  }
});
$('#reportDownload').addEventListener('click', () => {
  if (!reportBlob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(reportBlob); a.download = reportName;
  document.body.appendChild(a); a.click(); a.remove();
  toast('Reporte descargado');
});
$('#reportShare').addEventListener('click', async () => {
  if (!reportBlob) return;
  // Abre el menú de compartir del celular con la imagen adjunta (ahí se elige WhatsApp)
  try { await navigator.share({ files: [new File([reportBlob], reportName, { type: 'image/png' })] }); }
  catch (e) { if (e?.name !== 'AbortError') toast('No se pudo compartir. Descarga la imagen y envíala por WhatsApp.', 'err'); }
});

$('#exportCsv').addEventListener('click', () => {
  if (!lastSales.length) return toast('No hay ventas para exportar', 'err');
  const rows = [['Venta', 'Fecha', 'Hora', 'Cliente', 'Método de pago', 'Producto', 'Cantidad', 'Precio unitario', 'Subtotal', 'Descuento venta', 'Total venta', 'Nota']];
  for (const s of lastSales) for (const i of s.items) rows.push([s.id, s.day, fmtTime(s.created_at), s.customer, s.payment_method, i.product_name, i.quantity, i.unit_price, i.subtotal, s.discount, s.total, s.notes]);
  const csv = '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `ventas-casadensuenos-${salesFrom || 'todo'}${salesTo && salesTo !== salesFrom ? '-' + salesTo : ''}.csv`;
  a.click();
});

// ── Barra flotante de la venta (celular) ──
function updateCartBar() {
  const items = [...cart.values()];
  const units = items.reduce((s, i) => s + i.quantity, 0);
  const show = !$('#view-venta').classList.contains('hidden');
  $('#cartBar').classList.toggle('hidden', !(show && units > 0));
  $('#cbCount').textContent = units;
  $('#cbTotal').textContent = money(totals().total);
}
$('#cbGo').addEventListener('click', () => $('.cart').scrollIntoView({ behavior: 'smooth', block: 'start' }));

// ── Instalar como app ──
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' }).catch(() => {});
let installPrompt = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const dismissed = () => { try { return localStorage.getItem('cds_install_dismissed') === '1'; } catch { return false; } };
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); installPrompt = e;
  if (!standalone && !dismissed()) $('#installBanner').classList.remove('hidden');
});
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
if (isIOS && !standalone && !dismissed()) {
  $('#installText').textContent = 'En Safari toca Compartir (□↑) y luego “Agregar a inicio”.';
  $('#installBtn').classList.add('hidden');
  $('#installBanner').classList.remove('hidden');
}
$('#installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null; $('#installBanner').classList.add('hidden');
});
$('#installClose').addEventListener('click', () => { $('#installBanner').classList.add('hidden'); try { localStorage.setItem('cds_install_dismissed', '1'); } catch { /* */ } });
addEventListener('appinstalled', () => $('#installBanner').classList.add('hidden'));

boot();
