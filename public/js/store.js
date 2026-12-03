import { api, money, esc, $, $$, debounce, icon, openModal, waLink, parseMoney, PLACEHOLDER } from './common.js';

const state = { q: '', category: '', sort: 'featured', min: '', max: '', onlyAvail: false, onlyPrice: false };
let products = [];
let categories = [];

// Iconos declarativos
const paintIcons = (root = document) => $$('[data-icon]', root).forEach(el => { if (!el.firstChild) el.innerHTML = icon(el.dataset.icon); });
paintIcons();

// WhatsApp
const hello = 'Hola CasaDensueños 👋, vengo de su página web y quisiera más información.';
['waTop', 'waHero', 'waVisit', 'waFloat', 'waHelp'].forEach(id => { const a = document.getElementById(id); if (a) a.href = waLink(hello); });
$('#year').textContent = new Date().getFullYear();

// Barra superior con sombra al hacer scroll
addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', scrollY > 10), { passive: true });

// ── Carga ──
async function load() {
  renderSkeleton();
  const params = new URLSearchParams({ sort: state.sort });
  if (state.q) params.set('q', state.q);
  if (state.category) params.set('category', state.category);
  if (state.min !== '') params.set('min', state.min);
  if (state.max !== '') params.set('max', state.max);
  try {
    products = await api(`/api/products?${params}`);
    render();
  } catch (e) {
    $('#grid').innerHTML = `<div class="empty" style="grid-column:1/-1">${icon('alert')}<h4>No pudimos cargar el catálogo</h4><p>Revisa tu conexión e intenta de nuevo.</p></div>`;
  }
}

async function loadCategories() {
  try { categories = await api('/api/categories'); } catch { categories = []; }
  const total = categories.reduce((s, c) => s + c.count, 0);
  $('#cats').innerHTML = [`<button class="chip ${!state.category ? 'active' : ''}" data-cat="">Todo <span class="count">${total}</span></button>`]
    .concat(categories.map(c => `<button class="chip ${state.category === c.name ? 'active' : ''}" data-cat="${esc(c.name)}">${esc(c.name)} <span class="count">${c.count}</span></button>`)).join('');
}

function renderSkeleton() {
  $('#grid').innerHTML = Array.from({ length: 8 }, () => `<div class="pcard" style="pointer-events:none"><div class="pcard-media skeleton"></div><div class="pcard-body"><div class="skeleton" style="height:10px;width:40%"></div><div class="skeleton" style="height:14px;width:90%;margin-top:6px"></div><div class="skeleton" style="height:18px;width:50%;margin-top:8px"></div></div></div>`).join('');
}

function discount(p) { return p.compare_price > p.price && p.price > 0 ? Math.round((1 - p.price / p.compare_price) * 100) : 0; }

const pricedVariants = p => (p.variants || []).filter(v => v.price > 0);
function priceHTML(p, big = false) {
  const pv = pricedVariants(p);
  if (pv.length > 1 && !big) {
    const min = Math.min(...pv.map(v => v.price)), max = Math.max(...pv.map(v => v.price));
    if (min !== max) return `<span class="price-from">Desde</span><span class="price">${money(min)}</span>`;
  }
  if (!p.price) return `<span class="price-ask">${icon('whatsapp')} Consultar precio</span>`;
  const d = discount(p);
  return `<span class="price">${money(p.price)}</span>${d ? `<span class="price-old">${money(p.compare_price)}</span>` : ''}${big && d ? `<span class="badge badge-rose">-${d}%</span>` : ''}`;
}

function render() {
  let list = products;
  if (state.onlyAvail) list = list.filter(p => p.available);
  if (state.onlyPrice) list = list.filter(p => p.price > 0);

  $('#resultsTitle').textContent = state.q ? `Resultados para “${state.q}”` : (state.category || 'Todo el catálogo');
  $('#resultsCount').textContent = `${list.length} ${list.length === 1 ? 'producto' : 'productos'}`;

  if (!list.length) {
    $('#grid').innerHTML = `<div class="empty" style="grid-column:1/-1">${icon('search')}<h4>Sin resultados</h4><p>Prueba con otra palabra o limpia los filtros.</p></div>`;
    return;
  }
  $('#grid').innerHTML = list.map(p => {
    const d = discount(p);
    const badges = [
      p.featured ? '<span class="badge badge-gold">★ Destacado</span>' : '',
      d ? `<span class="badge badge-rose">-${d}%</span>` : '',
      !p.available ? '<span class="badge badge-gray">Agotado</span>' : '',
    ].join('');
    return `<button class="pcard ${p.available ? '' : 'soldout'}" data-id="${p.id}" aria-label="${esc(p.name)}">
      <div class="pcard-media">
        <img src="${esc(p.image || PLACEHOLDER)}" alt="${esc(p.name)}" loading="lazy" onerror="this.src='${PLACEHOLDER}'">
        <div class="pcard-badges">${badges}</div>
        <div class="pcard-view"><span class="btn btn-sm">${icon('eye')} Ver detalle</span></div>
      </div>
      <div class="pcard-body">
        <span class="pcard-cat">${esc(p.category)}</span>
        <span class="pcard-name">${esc(p.name)}</span>
        <div class="pcard-price">${priceHTML(p)}</div>
      </div>
    </button>`;
  }).join('');
}

function heroImages(list) {
  const pics = list.filter(p => p.image).slice(0, 3);
  ['a', 'b', 'c'].forEach((k, i) => {
    const el = $(`.hero-img.${k}`);
    if (pics[i]) { el.classList.remove('skeleton'); el.style.backgroundImage = `url("${pics[i].image}")`; }
  });
}

// ── Detalle ──
function openProduct(id) {
  const p = products.find(x => x.id === id);
  if (!p) return;
  $('#pmImg').src = p.image || PLACEHOLDER;
  $('#pmImg').alt = p.name;
  $('#pmCat').textContent = p.category;
  $('#pmName').textContent = p.name;
  $('#pmPrice').innerHTML = priceHTML(p, true);
  $('#pmStock').innerHTML = p.available ? '' : '<span class="badge badge-gray">Agotado por ahora · pregunta por reposición</span>';
  $('#pmDesc').textContent = p.description || 'Pregúntanos por medidas, colores y diseños disponibles.';
  const pv = pricedVariants(p);
  const setWa = v => {
    const pr = v ? v.price : p.price;
    const msg = `Hola CasaDensueños 👋, me interesa: *${p.name}*${v ? ` — medida *${v.label}*` : ''}${pr ? ` (${money(pr)})` : ''}. ¿Está disponible?`;
    $('#pmWa').href = waLink(msg);
  };
  if (pv.length) {
    $('#pmSizes').innerHTML = `<span class="label">Elige la medida</span><div class="pm-variants">${pv.map((v, i) => `<button class="variant ${i === 0 ? 'active' : ''}" data-vi="${i}"><span>${esc(v.label)}</span><strong>${money(v.price)}</strong></button>`).join('')}</div>`;
    const pick = i => {
      $$('#pmSizes .variant').forEach((b, k) => b.classList.toggle('active', k === i));
      $('#pmPrice').innerHTML = `<span class="price">${money(pv[i].price)}</span><span class="muted" style="font-size:14px">· ${esc(pv[i].label)}</span>`;
      setWa(pv[i]);
    };
    $('#pmSizes').onclick = e => { const b = e.target.closest('[data-vi]'); if (b) pick(Number(b.dataset.vi)); };
    pick(0);
  } else {
    $('#pmSizes').innerHTML = p.sizes ? `<span class="label">Medidas / tallas</span><div class="pm-sizes">${p.sizes.split(',').map(s => `<span class="chip" style="cursor:default;height:32px">${esc(s.trim())}</span>`).join('')}</div>` : '';
    $('#pmSizes').onclick = null;
    setWa(null);
  }
  openModal($('#productModal'));
}

// ── Eventos ──
$('#grid').addEventListener('click', e => { const c = e.target.closest('.pcard'); if (c) openProduct(Number(c.dataset.id)); });
$('#cats').addEventListener('click', e => {
  const c = e.target.closest('[data-cat]'); if (!c) return;
  state.category = c.dataset.cat;
  $$('#cats .chip').forEach(x => x.classList.toggle('active', x === c));
  load();
  document.getElementById('catalogo').scrollIntoView({ behavior: 'smooth' });
});
$('#q').addEventListener('input', debounce(e => { state.q = e.target.value.trim(); load(); }, 280));
$('#q').addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('catalogo').scrollIntoView({ behavior: 'smooth' }); });
$('#sort').addEventListener('change', e => { state.sort = e.target.value; load(); });
const priceChange = debounce(() => { state.min = $('#min').value ? parseMoney($('#min').value) : ''; state.max = $('#max').value ? parseMoney($('#max').value) : ''; syncPresets(); load(); }, 400);
$('#min').addEventListener('input', priceChange);
$('#max').addEventListener('input', priceChange);
$('#presets').addEventListener('click', e => {
  const b = e.target.closest('[data-min]'); if (!b) return;
  const same = String(state.min) === b.dataset.min && String(state.max) === b.dataset.max;
  state.min = same ? '' : (b.dataset.min === '' ? '' : Number(b.dataset.min));
  state.max = same ? '' : (b.dataset.max === '' ? '' : Number(b.dataset.max));
  $('#min').value = state.min; $('#max').value = state.max;
  syncPresets(); load();
});
function syncPresets() { $$('#presets [data-min]').forEach(b => b.classList.toggle('active', String(state.min) === b.dataset.min && String(state.max) === b.dataset.max && (state.min !== '' || state.max !== ''))); }
$('#onlyAvail').addEventListener('change', e => { state.onlyAvail = e.target.checked; render(); });
$('#onlyPrice').addEventListener('change', e => { state.onlyPrice = e.target.checked; render(); });
$('#clearFilters').addEventListener('click', () => {
  Object.assign(state, { q: '', category: '', sort: 'featured', min: '', max: '', onlyAvail: false, onlyPrice: false });
  $('#q').value = ''; $('#sort').value = 'featured'; $('#min').value = ''; $('#max').value = '';
  $('#onlyAvail').checked = false; $('#onlyPrice').checked = false;
  syncPresets(); loadCategories(); load();
});

// Filtros en móvil
let scrim;
$('#openFilters').addEventListener('click', () => {
  $('#filters').classList.add('open');
  scrim = document.createElement('div'); scrim.className = 'filters-scrim';
  scrim.onclick = closeFilters; document.body.appendChild(scrim);
});
function closeFilters() { $('#filters').classList.remove('open'); scrim?.remove(); }
$('[data-close-filters]').addEventListener('click', closeFilters);

// Inicio
await loadCategories();
await load();
heroImages(products);
