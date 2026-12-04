// Reporte de ventas en imagen, estilo tiquete (pensado para verse en el celular)
const W = 1080;            // ancho de la imagen
const PAD = 54;            // margen exterior (fondo oscuro)
const TX = PAD + 64;       // margen interior del tiquete
const TW = W - TX * 2;     // ancho útil del contenido
const C = {
  bg: '#2a231c', paper: '#fdfaf4', ink: '#2a231c', ink2: '#5b5047', ink3: '#8f8378',
  gold: '#b8913a', gold7: '#7d6122', gold3: '#d9bf7f', gold1: '#f3e9cf', gold05: '#faf5e8', line: '#e6dccb',
};
const SERIF = '"Cormorant Garamond", Georgia, serif';
const SANS = 'Poppins, "Segoe UI", Roboto, sans-serif';
const METHOD_COLORS = { 'Efectivo': '#2f8a57', 'Transferencia': '#3c6fb6', 'Nequi': '#8a3fb6', 'Daviplata': '#c8483f', 'Tarjeta': '#b8913a', 'Crédito / fiado': '#8f8378' };

const cop = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const money = n => cop.format(Number(n) || 0).replace(/\s/g, ' ');
const time = iso => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

function loadImage(src) {
  return new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
function spaced(ctx, text, x, y, spacing, align = 'left') {
  const chars = [...text]; const w = chars.reduce((s, c) => s + ctx.measureText(c).width + spacing, -spacing);
  let cx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  const prev = ctx.textAlign; ctx.textAlign = 'left';
  for (const c of chars) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + spacing; }
  ctx.textAlign = prev;
}

/**
 * data: { title, dateTop, dateMain, sales: [...], generatedAt: Date }
 * Devuelve un <canvas> listo para exportar.
 */
export async function buildReport(data) {
  await Promise.all([
    document.fonts.load('600 64px "Cormorant Garamond"'), document.fonts.load('700 64px "Cormorant Garamond"'),
    document.fonts.load('400 30px Poppins'), document.fonts.load('500 30px Poppins'), document.fonts.load('600 30px Poppins'),
  ]).catch(() => {});
  const logo = await loadImage('/img/logo-wide.png');

  const sales = [...data.sales].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const total = sales.reduce((s, v) => s + v.total, 0);
  const units = sales.reduce((s, v) => s + v.items_count, 0);
  const discount = sales.reduce((s, v) => s + (v.discount || 0), 0);
  const avg = sales.length ? Math.round(total / sales.length) : 0;
  const methods = {};
  for (const s of sales) { const m = methods[s.payment_method] ||= { total: 0, count: 0 }; m.total += s.total; m.count++; }
  const methodList = Object.entries(methods).sort((a, b) => b[1].total - a[1].total);
  const prodMap = {};
  for (const s of sales) for (const i of s.items) { const k = i.product_name; const p = prodMap[k] ||= { units: 0, total: 0 }; p.units += i.quantity; p.total += i.subtotal; }
  const top = Object.entries(prodMap).sort((a, b) => b[1].units - a[1].units || b[1].total - a[1].total).slice(0, 3);

  // Dos pasadas: la primera mide la altura, la segunda dibuja
  const canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d');
  const render = (draw) => {
    let y = PAD + 40;
    const T = (txt, x, yy, font, color, align = 'left') => { ctx.font = font; if (draw) { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(txt, x, yy); } };
    const dashed = (yy, color = C.line) => {
      if (!draw) return;
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.setLineDash([14, 12]);
      ctx.beginPath(); ctx.moveTo(TX, yy); ctx.lineTo(W - TX, yy); ctx.stroke(); ctx.restore();
    };
    const notch = (yy) => { // muescas laterales del tiquete
      if (!draw) return;
      ctx.fillStyle = C.bg;
      ctx.beginPath(); ctx.arc(PAD, yy, 26, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(W - PAD, yy, 26, 0, Math.PI * 2); ctx.fill();
      dashed(yy, C.gold3);
    };
    const sectionTitle = (txt) => {
      ctx.font = `600 24px ${SANS}`;
      if (draw) { ctx.fillStyle = C.gold; spaced(ctx, txt.toUpperCase(), TX, y, 5); }
      y += 22;
      if (draw) { ctx.fillStyle = C.gold1; ctx.fillRect(TX, y, TW, 3); }
      y += 34;
    };

    // ── Encabezado ──
    y += 30;
    if (logo) {
      const lw = 420, lh = lw * logo.height / logo.width;
      if (draw) ctx.drawImage(logo, (W - lw) / 2, y, lw, lh);
      y += lh + 48;
    }
    ctx.font = `600 24px ${SANS}`;
    if (draw) { ctx.fillStyle = C.gold; spaced(ctx, (data.title || 'Reporte de ventas').toUpperCase(), W / 2, y, 8, 'center'); }
    y += 74;
    T(data.dateMain, W / 2, y, `700 68px ${SERIF}`, C.ink, 'center');
    y += 46;
    T(data.dateTop, W / 2, y, `500 28px ${SANS}`, C.ink3, 'center');
    y += 58;
    notch(y);
    y += 64;

    // ── Total ──
    const boxH = 250;
    if (draw) {
      const g = ctx.createLinearGradient(TX, y, TX + TW, y + boxH);
      g.addColorStop(0, '#2a231c'); g.addColorStop(1, '#4a3c2d');
      ctx.fillStyle = g; roundRect(ctx, TX, y, TW, boxH, 34); ctx.fill();
      ctx.save(); roundRect(ctx, TX, y, TW, boxH, 34); ctx.clip(); ctx.globalAlpha = .12; ctx.fillStyle = C.gold3;
      ctx.beginPath(); ctx.arc(TX + TW - 40, y + 30, 150, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(TX + TW - 120, y + boxH + 40, 90, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      ctx.font = `600 24px ${SANS}`; ctx.fillStyle = C.gold3; spaced(ctx, 'TOTAL VENDIDO', TX + 48, y + 72, 5);
    }
    T(money(total), TX + 46, y + 170, `600 96px ${SANS}`, '#ffffff');
    if (discount) T(`Incluye ${money(discount)} en descuentos`, TX + 48, y + 218, `400 24px ${SANS}`, '#cdbfa8');
    y += boxH + 34;

    // ── Indicadores ──
    const stats = [['Ventas', String(sales.length)], ['Unidades', String(units)], ['Ticket prom.', money(avg)]];
    const gap = 20, sw = (TW - gap * 2) / 3, sh = 150;
    stats.forEach(([k, v], i) => {
      const x = TX + i * (sw + gap);
      if (draw) { ctx.fillStyle = C.gold05; roundRect(ctx, x, y, sw, sh, 26); ctx.fill(); ctx.strokeStyle = C.gold1; ctx.lineWidth = 2; ctx.stroke(); }
      T(k, x + sw / 2, y + 54, `500 24px ${SANS}`, C.ink3, 'center');
      ctx.font = `600 ${v.length > 9 ? 38 : 48}px ${SANS}`;
      if (draw) { ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.fillText(v, x + sw / 2, y + 116); }
    });
    y += sh + 66;

    // ── Métodos de pago ──
    if (methodList.length) {
      sectionTitle('Métodos de pago');
      for (const [m, v] of methodList) {
        const col = METHOD_COLORS[m] || C.gold;
        if (draw) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(TX + 12, y - 10, 11, 0, Math.PI * 2); ctx.fill(); }
        T(m, TX + 38, y, `500 32px ${SANS}`, C.ink);
        T(`${v.count} ${v.count === 1 ? 'venta' : 'ventas'}`, TX + 38 + (ctx.font = `500 32px ${SANS}`, ctx.measureText(m).width) + 18, y, `400 26px ${SANS}`, C.ink3);
        T(money(v.total), W - TX, y, `600 32px ${SANS}`, C.ink, 'right');
        y += 22;
        if (draw) {
          ctx.fillStyle = '#f1ebe0'; roundRect(ctx, TX, y, TW, 12, 6); ctx.fill();
          ctx.fillStyle = col; roundRect(ctx, TX, y, Math.max(12, TW * v.total / (total || 1)), 12, 6); ctx.fill();
        }
        y += 58;
      }
      y += 10;
    }

    // ── Detalle de ventas ──
    sectionTitle(`Detalle de ventas (${sales.length})`);
    if (!sales.length) {
      T('No hay ventas registradas en este periodo.', W / 2, y + 30, `400 30px ${SANS}`, C.ink3, 'center');
      y += 90;
    }
    sales.forEach((s, idx) => {
      // encabezado de la venta
      T(`#${s.id}`, TX, y, `600 30px ${SANS}`, C.gold7);
      ctx.font = `600 30px ${SANS}`; const idw = ctx.measureText(`#${s.id}`).width;
      T(`${time(s.created_at)} · ${s.customer || 'Mostrador'}`, TX + idw + 16, y, `500 28px ${SANS}`, C.ink2);
      T(money(s.total), W - TX, y, `700 34px ${SANS}`, C.ink, 'right');
      y += 40;
      const col = METHOD_COLORS[s.payment_method] || C.gold;
      ctx.font = `500 22px ${SANS}`; const pw = ctx.measureText(s.payment_method).width + 36;
      if (draw) {
        ctx.fillStyle = col + '1f'; roundRect(ctx, TX, y - 26, pw, 38, 19); ctx.fill();
        ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(s.payment_method, TX + 18, y);
      }
      y += 44;
      for (const it of s.items) {
        ctx.font = `400 28px ${SANS}`;
        const qty = `${it.quantity} ×`;
        const lines = wrap(ctx, it.product_name, TW - 330);
        T(qty, TX + 8, y, `600 28px ${SANS}`, C.ink3);
        lines.forEach((ln, k) => { T(ln, TX + 74, y + k * 38, `400 28px ${SANS}`, C.ink); });
        T(money(it.subtotal), W - TX, y, `500 28px ${SANS}`, C.ink2, 'right');
        if (it.quantity > 1) T(`${money(it.unit_price)} c/u`, W - TX, y + 34, `400 22px ${SANS}`, C.ink3, 'right');
        y += Math.max(lines.length * 38, it.quantity > 1 ? 72 : 0) + 10;
      }
      if (s.discount) { T(`Descuento −${money(s.discount)}`, W - TX, y, `500 24px ${SANS}`, '#c8483f', 'right'); y += 38; }
      if (s.notes) { ctx.font = `400 italic 24px ${SANS}`; wrap(ctx, `Nota: ${s.notes}`, TW).forEach(l => { T(l, TX + 8, y, `400 italic 24px ${SANS}`, C.ink3); y += 34; }); }
      y += 14;
      if (idx < sales.length - 1) { if (draw) { ctx.save(); ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.setLineDash([4, 10]); ctx.beginPath(); ctx.moveTo(TX, y); ctx.lineTo(W - TX, y); ctx.stroke(); ctx.restore(); } y += 50; }
    });
    y += 24;

    // ── Más vendidos ──
    if (top.length) {
      notch(y); y += 70;
      sectionTitle('Lo más vendido');
      top.forEach(([name, v], i) => {
        const r = 30, cx = TX + r, cy = y - 10;
        if (draw) {
          ctx.fillStyle = i === 0 ? C.gold : C.gold1; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = i === 0 ? '#fff' : C.gold7; ctx.font = `700 28px ${SANS}`; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), cx, cy + 10);
        }
        ctx.font = `500 28px ${SANS}`;
        const ln = wrap(ctx, name, TW - 300)[0] + (wrap(ctx, name, TW - 300).length > 1 ? '…' : '');
        T(ln, TX + 82, y, `500 28px ${SANS}`, C.ink);
        T(`${v.units} und.`, W - TX, y, `600 28px ${SANS}`, C.ink, 'right');
        y += 76;
      });
    }

    // ── Pie ──
    notch(y); y += 74;
    if (draw) { // código de barras decorativo
      const seed = String(total) + sales.length + (data.dateMain || '');
      let x = W / 2 - 220; let k = 0;
      ctx.fillStyle = C.ink;
      while (x < W / 2 + 220) { const c = seed.charCodeAt(k++ % seed.length); const w = 2 + (c % 4) * 2; ctx.fillRect(x, y, w, 84); x += w + 3 + ((c >> 2) % 3) * 2; }
    }
    y += 84 + 50;
    T('CasaDensueños · Lencería para tu hogar', W / 2, y, `600 28px ${SANS}`, C.ink, 'center');
    y += 40;
    T('Turbaco, Bolívar · WhatsApp 300 195 8435', W / 2, y, `400 24px ${SANS}`, C.ink3, 'center');
    y += 38;
    const g = data.generatedAt || new Date();
    T(`Generado el ${g.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' })} a las ${time(g.toISOString())}`, W / 2, y, `400 22px ${SANS}`, C.ink3, 'center');
    y += 70;
    return y + PAD;
  };

  const H = Math.ceil(render(false));
  canvas.width = W; canvas.height = H;
  ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  // fondo
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // papel con bordes dentados arriba y abajo
  const top0 = PAD, bot = H - PAD, z = (W - PAD * 2) / (2 * 22);
  ctx.fillStyle = C.paper;
  ctx.beginPath(); ctx.moveTo(PAD, top0 + z);
  for (let x = PAD; x < W - PAD; x += z * 2) { ctx.lineTo(x + z, top0); ctx.lineTo(Math.min(x + z * 2, W - PAD), top0 + z); }
  ctx.lineTo(W - PAD, bot - z);
  for (let x = W - PAD; x > PAD; x -= z * 2) { ctx.lineTo(x - z, bot); ctx.lineTo(Math.max(x - z * 2, PAD), bot - z); }
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // franja dorada superior
  ctx.fillStyle = C.gold; ctx.fillRect(PAD, top0 + z + 6, W - PAD * 2, 8);
  render(true);
  return canvas;
}
