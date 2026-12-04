// Calendario y navegador de días con el diseño de CasaDensueños (reemplaza al calendario nativo del navegador)
import { icon } from './common.js?v=12';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DOW = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export const todayStr = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10); // Colombia
const toDate = s => new Date(s + 'T12:00:00Z');
const toStr = d => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return toStr(d); };
export const addMonths = (s, n) => { const d = toDate(s); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return toStr(d); };
export const weekStart = s => { const d = toDate(s); const dow = (d.getUTCDay() + 6) % 7; return addDays(s, -dow); };
export const monthStart = s => s.slice(0, 8) + '01';
export const monthEnd = s => { const d = toDate(monthStart(s)); return toStr(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12))); };
export const parts = s => { const d = toDate(s); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay() }; };
export const MONTH_NAMES = MONTHS;
export const MONTH_SHORT = MONTHS_SHORT;
export const WEEKDAY_NAMES = WEEKDAYS;

export function relativeDay(s) {
  const t = todayStr();
  if (s === t) return 'Hoy';
  if (s === addDays(t, -1)) return 'Ayer';
  if (s === addDays(t, 1)) return 'Mañana';
  const p = parts(s);
  return WEEKDAYS[p.dow][0].toUpperCase() + WEEKDAYS[p.dow].slice(1);
}
export const longDay = s => { const p = parts(s); return `${p.d} de ${MONTHS[p.m]}${p.y !== parts(todayStr()).y ? ' de ' + p.y : ''}`; };

// ── Calendario emergente ──
let openPop = null;
function closeCalendar() {
  if (!openPop) return;
  const { pop, backdrop, onKey, onDoc } = openPop;
  pop.classList.remove('open'); backdrop?.classList.remove('open');
  setTimeout(() => { pop.remove(); backdrop?.remove(); }, 200);
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('mousedown', onDoc, true);
  openPop = null;
}

/**
 * Abre el calendario junto a `anchor`.
 * opts: { value, max, range: [from, to], onPick(dateStr) }
 */
export function openCalendar(anchor, opts) {
  if (openPop && openPop.anchor === anchor) return closeCalendar();
  closeCalendar();
  const max = opts.max || null;
  let view = monthStart(opts.value || todayStr());
  const mobile = matchMedia('(max-width: 640px)').matches;

  const pop = document.createElement('div');
  pop.className = 'cal-pop' + (mobile ? ' sheet' : '');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Calendario');
  let backdrop = null;
  if (mobile) { backdrop = document.createElement('div'); backdrop.className = 'cal-backdrop'; backdrop.onclick = closeCalendar; document.body.appendChild(backdrop); }

  const render = () => {
    const p = parts(view);
    const first = (toDate(view).getUTCDay() + 6) % 7; // lunes = 0
    const days = new Date(Date.UTC(p.y, p.m + 1, 0)).getUTCDate();
    const t = todayStr();
    const [rf, rt] = opts.range || [];
    const nextDisabled = max && monthStart(addMonths(view, 1)) > max;
    let cells = '';
    for (let i = 0; i < first; i++) cells += '<span class="cal-cell cal-blank"></span>';
    for (let d = 1; d <= days; d++) {
      const s = `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const cls = ['cal-cell', 'cal-day'];
      if (s === t) cls.push('today');
      if (s === opts.value) cls.push('selected');
      if (rf && rt && rf !== rt && s >= rf && s <= rt) cls.push('in-range', s === rf ? 'range-start' : '', s === rt ? 'range-end' : '');
      const dis = max && s > max;
      cells += `<button type="button" class="${cls.join(' ')}" data-day="${s}" ${dis ? 'disabled' : ''}>${d}</button>`;
    }
    pop.innerHTML = `
      ${mobile ? '<div class="cal-grip"></div>' : ''}
      <div class="cal-head">
        <button type="button" class="cal-nav" data-m="-1" aria-label="Mes anterior">${icon('arrowRight')}</button>
        <div class="cal-title"><strong>${MONTHS[p.m][0].toUpperCase() + MONTHS[p.m].slice(1)}</strong><span>${p.y}</span></div>
        <button type="button" class="cal-nav next" data-m="1" aria-label="Mes siguiente" ${nextDisabled ? 'disabled' : ''}>${icon('arrowRight')}</button>
      </div>
      <div class="cal-dow">${DOW.map(d => `<span>${d}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
      <div class="cal-foot">
        <button type="button" class="cal-quick" data-day="${addDays(t, -1)}">Ayer</button>
        <button type="button" class="cal-quick primary" data-day="${t}">Hoy</button>
      </div>`;
  };
  render();
  pop.addEventListener('click', e => {
    const m = e.target.closest('[data-m]');
    if (m && !m.disabled) { view = addMonths(view, Number(m.dataset.m)); render(); return; }
    const d = e.target.closest('[data-day]');
    if (d && !d.disabled) { opts.onPick(d.dataset.day); closeCalendar(); }
  });
  document.body.appendChild(pop);

  if (!mobile) {
    const r = anchor.getBoundingClientRect();
    const w = 320;
    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(12, Math.min(left, innerWidth - w - 12));
    let top = r.bottom + 8;
    const h = pop.offsetHeight || 380;
    if (top + h > innerHeight - 12 && r.top - h - 8 > 12) top = r.top - h - 8;
    pop.style.left = left + scrollX + 'px';
    pop.style.top = top + scrollY + 'px';
  }
  requestAnimationFrame(() => { pop.classList.add('open'); backdrop?.classList.add('open'); });

  const onKey = e => { if (e.key === 'Escape') closeCalendar(); };
  const onDoc = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closeCalendar(); };
  document.addEventListener('keydown', onKey);
  if (!mobile) setTimeout(() => document.addEventListener('mousedown', onDoc, true), 0);
  openPop = { pop, backdrop, anchor, onKey, onDoc };
}
addEventListener('resize', () => closeCalendar());

/**
 * Navegador ◀ [fecha] ▶
 * opts: { value, max, label(value) → {top, main}, step(value, dir) → value, canNext(value), canPrev(value), range(value) → [from,to], onChange(value) }
 */
export function createDayNav(el, opts) {
  let value = opts.value || todayStr();
  const step = opts.step || ((v, dir) => addDays(v, dir));
  const max = opts.max === undefined ? todayStr : opts.max;
  const maxVal = () => (typeof max === 'function' ? max() : max);
  el.classList.add('daynav');
  el.innerHTML = `
    <button type="button" class="dn-btn prev" aria-label="Anterior">${icon('arrowRight')}</button>
    <button type="button" class="dn-label" aria-label="Elegir fecha en el calendario">
      <span class="dn-ico">${icon('calendar')}</span>
      <span class="dn-text"><small></small><strong></strong></span>
    </button>
    <button type="button" class="dn-btn next" aria-label="Siguiente">${icon('arrowRight')}</button>`;
  const prev = el.querySelector('.prev'), next = el.querySelector('.next'), lab = el.querySelector('.dn-label');
  const paint = () => {
    const l = (opts.label || (v => ({ top: relativeDay(v), main: longDay(v) })))(value);
    el.querySelector('small').textContent = l.top;
    el.querySelector('strong').textContent = l.main;
    const mv = maxVal();
    next.disabled = opts.canNext ? !opts.canNext(value) : (mv ? step(value, 1) > mv : false);
    prev.disabled = opts.canPrev ? !opts.canPrev(value) : false;
    el.classList.toggle('not-today', value !== todayStr());
  };
  const set = (v, fire = true) => { value = v; paint(); if (fire) opts.onChange?.(value); };
  prev.onclick = () => set(step(value, -1));
  next.onclick = () => set(step(value, 1));
  lab.onclick = () => openCalendar(lab, { value, max: maxVal(), range: opts.range ? opts.range(value) : null, onPick: v => set(v) });
  paint();
  return { get value() { return value; }, set, refresh: paint };
}
