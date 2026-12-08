// Gráficos SVG leves, sem bibliotecas externas.
import { esc, number, compact, price } from './ui.js';

let uid = 0;
const nextId = () => 'g' + (++uid);

function niceBounds(min, max) {
  if (!isFinite(min) || !isFinite(max)) return [0, 1];
  if (min === max) { const pad = Math.abs(min) * .05 || 1; return [min - pad, max + pad]; }
  const pad = (max - min) * .08;
  return [min - pad, max + pad];
}

export function sparkline(values, opts = {}) {
  const w = opts.w || 100, h = opts.h || 30;
  const arr = (values || []).map(Number).filter(v => isFinite(v));
  if (arr.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"></svg>`;
  const [lo, hi] = niceBounds(Math.min(...arr), Math.max(...arr));
  const x = i => (i / (arr.length - 1)) * w;
  const y = v => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
  const color = opts.color || (arr[arr.length - 1] >= arr[0] ? '#2ee6a8' : '#ff5f7e');
  const id = nextId();
  const d = arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${d} L${w},${h} L0,${h} Z`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${opts.fill === false ? '' : `<path d="${area}" fill="url(#${id})"/>`}
    <path d="${d}" fill="none" stroke="${color}" stroke-width="${opts.stroke || 1.8}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

/**
 * Gráfico de linhas interativo.
 * series: [{ name, color, values:[{t,c}] }]
 */
export function line(container, series, opts = {}) {
  if (!container) return;
  series = (series || []).filter(s => s.values && s.values.length > 1);
  if (!series.length) { container.innerHTML = '<div class="empty">Sem dados históricos para este período.</div>'; return; }
  const W = 900, H = opts.height || 300, L = opts.padLeft || 58, R = 16, T = 18, B = 30;
  const plotW = W - L - R, plotH = H - T - B;
  const n = Math.min(...series.map(s => s.values.length));
  const all = series.flatMap(s => s.values.slice(0, n).map(v => +v.c)).filter(v => isFinite(v));
  const [lo, hi] = opts.bounds || niceBounds(Math.min(...all), Math.max(...all));
  const X = i => L + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
  const Y = v => T + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const fmtY = opts.fmtY || (v => Math.abs(v) >= 1000 ? compact(v) : number(v, 2));
  const gid = nextId();

  const grid = Array.from({ length: 5 }, (_, i) => {
    const v = lo + ((hi - lo) * i) / 4;
    const y = Y(v);
    return `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/>
      <text class="axis-label" x="${L - 8}" y="${y + 3}" text-anchor="end">${esc(fmtY(v))}</text>`;
  }).join('');

  const labelIdx = [0, Math.round((n - 1) * .25), Math.round((n - 1) * .5), Math.round((n - 1) * .75), n - 1];
  const xLabels = [...new Set(labelIdx)].map(i =>
    `<text class="axis-label" x="${X(i)}" y="${H - 8}" text-anchor="middle">${esc(String(series[0].values[i]?.t || '').slice(2))}</text>`).join('');

  let paths = '';
  const circles = [];
  series.forEach((s, k) => {
    const vals = s.values.slice(0, n);
    const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(+v.c).toFixed(1)}`).join(' ');
    const color = s.color || ['#7b6cff', '#2ee6a8', '#4cc9f0', '#ffc857'][k % 4];
    if (opts.area !== false && series.length === 1) {
      paths += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
        <path d="${d} L${X(n - 1)},${T + plotH} L${X(0)},${T + plotH} Z" fill="url(#${gid})"/>`;
    }
    paths += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${opts.stroke || 2.2}" stroke-linecap="round" stroke-linejoin="round"/>`;
    circles.push(`<circle class="cross-dot" data-k="${k}" r="4.5" fill="${color}" stroke="#0b1020" stroke-width="2"/>`);
  });

  container.innerHTML = `<div class="chart-box">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px">
      ${grid}${xLabels}${paths}
      <g class="cross" style="display:none"><line class="cross-line" y1="${T}" y2="${T + plotH}"/>${circles.join('')}</g>
      <rect x="${L}" y="${T}" width="${plotW}" height="${plotH}" fill="transparent" class="hit"/>
    </svg><div class="chart-tip"></div></div>`;

  const svg = container.querySelector('svg');
  const cross = container.querySelector('.cross');
  const lineEl = cross.querySelector('line');
  const dots = [...cross.querySelectorAll('.cross-dot')];
  const tip = container.querySelector('.chart-tip');
  const box = container.querySelector('.chart-box');
  const fmtTip = opts.fmtTip || (v => price(v));

  function move(e) {
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.max(0, Math.min(n - 1, Math.round(((px - L) / plotW) * (n - 1))));
    const cx = X(idx);
    cross.style.display = '';
    lineEl.setAttribute('x1', cx); lineEl.setAttribute('x2', cx);
    dots.forEach((dot, k) => {
      dot.setAttribute('cx', cx);
      dot.setAttribute('cy', Y(+series[k].values[idx].c));
      dot.style.display = '';
    });
    const rows = series.map((s, k) => `<div style="color:${s.color || '#7b6cff'}">${esc(s.name)} <b>${esc(fmtTip(+s.values[idx].c, idx))}</b></div>`).join('');
    tip.innerHTML = `<span class="muted">${esc(series[0].values[idx]?.t || '')}</span>${rows}`;
    tip.style.opacity = '1';
    tip.style.left = ((cx / W) * rect.width) + 'px';
    tip.style.top = ((Y(+series[0].values[idx].c) / H) * rect.height) + 'px';
  }
  svg.querySelector('.hit').addEventListener('pointermove', move);
  svg.querySelector('.hit').addEventListener('pointerleave', () => { cross.style.display = 'none'; tip.style.opacity = '0'; });
}

export function bars(items, opts = {}) {
  const W = 900, H = opts.height || 210, L = 50, R = 16, T = 14, B = 30;
  const arr = (items || []).slice(-24).map(i => ({ label: i.label, value: +i.value || 0 }));
  if (!arr.length) return '<div class="empty">Sem dados para exibir.</div>';
  const max = Math.max(...arr.map(i => i.value), 1);
  const bw = (W - L - R) / arr.length;
  const barW = Math.min(34, bw * .58);
  const y = v => T + (H - T - B) * (1 - v / max);
  const rects = arr.map((it, i) => {
    const x = L + i * bw + (bw - barW) / 2;
    const h = Math.max(1, (H - T - B) - (y(it.value) - T));
    return `<g><rect x="${x.toFixed(1)}" y="${y(it.value).toFixed(1)}" width="${barW}" height="${h}" rx="4" fill="url(#${opts.gid || 'barGrad'})"><title>${esc(it.label)}: ${number(it.value, 2)}</title></rect>
      <text class="axis-label" x="${(x + barW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(String(it.label).slice(2))}</text></g>`;
  }).join('');
  return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px">
    <defs><linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4cc9f0"/><stop offset="1" stop-color="#7b6cff"/></linearGradient></defs>
    <line class="grid-line" x1="${L}" x2="${W - R}" y1="${T}" y2="${T}"/>
    <line class="grid-line" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>
    <text class="axis-label" x="${L - 8}" y="${T + 3}" text-anchor="end">${number(max, 1)}</text>
    <text class="axis-label" x="${L - 8}" y="${H - B}" text-anchor="end">0</text>
    ${rects}</svg></div>`;
}

export function donut(segments, opts = {}) {
  const list = (segments || []).filter(s => +s.value > 0);
  const total = list.reduce((a, b) => a + +b.value, 0);
  if (!total) return '<div class="empty">Sem posições para alocar.</div>';
  const r = 52, c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = list.map(s => {
    const len = (+s.value / total) * c;
    const el = `<circle cx="70" cy="70" r="${r}" fill="none" stroke="${s.color}" stroke-width="18"
      stroke-dasharray="${(len - 2).toFixed(2)} ${(c - len + 2).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 70 70)" stroke-linecap="round"><title>${esc(s.name)}</title></circle>`;
    offset += len;
    return el;
  }).join('');
  return `<svg class="donut" viewBox="0 0 140 140">${arcs}
    <text class="donut-center" x="70" y="68" text-anchor="middle">${esc(opts.center || number(total, 0))}</text>
    <text class="donut-sub" x="70" y="84" text-anchor="middle">${esc(opts.centerSub || 'total')}</text></svg>`;
}

export function normalize(series) {
  return series.map(s => {
    const vals = s.values.filter(v => isFinite(+v.c) && +v.c > 0);
    const base = vals[0]?.c || 1;
    return { ...s, values: vals.map(v => ({ t: v.t, c: (+v.c / base) * 100 })) };
  });
}

export const Charts = { sparkline, line, bars, donut, normalize };
