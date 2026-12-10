/* Small hand-rolled SVG/HTML charts with hover tooltips. No dependencies. */
(function (global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const fmt = (n) => Number(n).toLocaleString();

  let tipEl = null;
  function tip() {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'tooltip';
      document.body.appendChild(tipEl);
    }
    return tipEl;
  }
  function showTip(evt, html) {
    const t = tip();
    t.innerHTML = html;
    t.style.display = 'block';
    const pad = 14;
    let x = evt.clientX + pad, y = evt.clientY + pad;
    const r = t.getBoundingClientRect();
    if (x + r.width > window.innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 8) y = evt.clientY - r.height - pad;
    t.style.left = x + 'px';
    t.style.top = y + 'px';
  }
  function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  // Bar path with 4px rounded top, square at the baseline.
  function barPath(x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    if (h <= 0) return '';
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  /** Vertical bars. rows: [{label, value}] */
  function bars(container, rows, opts) {
    opts = opts || {};
    container.innerHTML = '';
    const W = container.clientWidth || 600, H = opts.height || 240;
    const m = { t: 12, r: 8, b: 28, l: 40 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart' }, container);
    const max = niceMax(Math.max(1, ...rows.map((r) => r.value)));
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    for (let i = 0; i <= 4; i++) {
      const y = m.t + ih - (ih * i) / 4;
      el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: 'grid' }, svg);
      const tv = (max * i) / 4;
      el('text', { x: m.l - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, svg).textContent = max < 10 ? String(Math.round(tv * 10) / 10) : fmt(Math.round(tv));
    }
    const step = iw / rows.length;
    const bw = Math.max(2, step - 2);
    const labelEvery = Math.ceil(rows.length / Math.max(1, Math.floor(iw / 44)));
    rows.forEach((r, i) => {
      const x = m.l + i * step + (step - bw) / 2;
      const h = (r.value / max) * ih;
      const g = el('g', { class: 'bar-g' }, svg);
      el('rect', { x: m.l + i * step, y: m.t, width: step, height: ih, class: 'hit' }, g);
      if (h > 0) el('path', { d: barPath(x, m.t + ih - h, bw, h, 4), class: 'bar' }, g);
      g.addEventListener('mousemove', (e) => showTip(e, `<b>${esc(r.label)}</b><br>${fmt(r.value)} ${esc(opts.unit || '')}`));
      g.addEventListener('mouseleave', hideTip);
      if (i % labelEvery === 0) {
        el('text', { x: m.l + i * step + step / 2, y: H - 8, 'text-anchor': 'middle', class: 'axis' }, svg).textContent = r.label;
      }
    });
    el('line', { x1: m.l, x2: W - m.r, y1: m.t + ih, y2: m.t + ih, class: 'baseline' }, svg);
  }

  /** Line with crosshair tooltip. rows: [{label, value}] */
  function line(container, rows, opts) {
    opts = opts || {};
    container.innerHTML = '';
    const W = container.clientWidth || 600, H = opts.height || 220;
    const m = { t: 12, r: 12, b: 28, l: 48 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart' }, container);
    const max = niceMax(Math.max(1, ...rows.map((r) => r.value)));
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    for (let i = 0; i <= 4; i++) {
      const y = m.t + ih - (ih * i) / 4;
      el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: 'grid' }, svg);
      el('text', { x: m.l - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, svg).textContent = fmt(Math.round((max * i) / 4));
    }
    const X = (i) => m.l + (rows.length <= 1 ? iw / 2 : (i * iw) / (rows.length - 1));
    const Y = (v) => m.t + ih - (v / max) * ih;
    el('path', { d: rows.map((r, i) => (i ? 'L' : 'M') + X(i) + ',' + Y(r.value)).join(''), class: 'line' }, svg);
    const labelEvery = Math.ceil(rows.length / Math.max(1, Math.floor(iw / 70)));
    rows.forEach((r, i) => {
      if (i % labelEvery === 0) el('text', { x: X(i), y: H - 8, 'text-anchor': 'middle', class: 'axis' }, svg).textContent = r.label;
    });
    el('line', { x1: m.l, x2: W - m.r, y1: m.t + ih, y2: m.t + ih, class: 'baseline' }, svg);
    const cross = el('line', { y1: m.t, y2: m.t + ih, class: 'crosshair', visibility: 'hidden' }, svg);
    const dot = el('circle', { r: 5, class: 'dot', visibility: 'hidden' }, svg);
    const hit = el('rect', { x: m.l, y: m.t, width: iw, height: ih, class: 'hit' }, svg);
    hit.addEventListener('mousemove', (e) => {
      const b = svg.getBoundingClientRect();
      const px = ((e.clientX - b.left) / b.width) * W;
      const i = Math.max(0, Math.min(rows.length - 1, Math.round(((px - m.l) / iw) * (rows.length - 1))));
      const r = rows[i];
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(r.value)); dot.setAttribute('visibility', 'visible');
      showTip(e, `<b>${esc(r.label)}</b><br>${fmt(r.value)} ${esc(opts.unit || '')}`);
    });
    hit.addEventListener('mouseleave', () => { hideTip(); cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
  }

  /** Weekday x hour heatmap. matrix[7][24] */
  const RAMP = ['#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#9dc8f7'];
  function heatmap(container, matrix, rowLabels, opts) {
    opts = opts || {};
    container.innerHTML = '';
    const W = container.clientWidth || 600;
    const m = { t: 4, r: 4, b: 22, l: 40 };
    const cw = (W - m.l - m.r) / 24;
    const ch = Math.min(28, Math.max(16, cw));
    const H = m.t + ch * 7 + m.b;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart' }, container);
    const max = Math.max(1, ...matrix.flat());
    matrix.forEach((row, d) => {
      el('text', { x: m.l - 6, y: m.t + d * ch + ch / 2 + 4, 'text-anchor': 'end', class: 'axis' }, svg).textContent = rowLabels[d].slice(0, 3);
      row.forEach((v, h) => {
        const fill = v === 0 ? 'var(--cell-empty)' : RAMP[Math.min(RAMP.length - 1, Math.floor((v / max) * (RAMP.length - 1) + 0.0001))];
        const c = el('rect', { x: m.l + h * cw + 1, y: m.t + d * ch + 1, width: cw - 2, height: ch - 2, rx: 3, fill, class: 'cell' }, svg);
        c.addEventListener('mousemove', (e) => showTip(e, `<b>${esc(rowLabels[d])} ${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59</b><br>${fmt(v)} ${esc(opts.unit || 'actions')}`));
        c.addEventListener('mouseleave', hideTip);
      });
    });
    for (let h = 0; h < 24; h += 3) {
      el('text', { x: m.l + h * cw + cw / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, svg).textContent = String(h).padStart(2, '0');
    }
  }

  /** Horizontal ranked bars (HTML). rows: [{name, count, sub?}] */
  function ranked(container, rows, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (!rows.length) { container.innerHTML = '<p class="empty">No data for this period.</p>'; return; }
    const max = Math.max(...rows.map((r) => r.count));
    rows.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = 'rank-row';
      row.innerHTML = `<span class="rank-n">${i + 1}</span><span class="rank-name">${esc(r.name)}</span>` +
        `<span class="rank-track"><span class="rank-bar" style="width:${Math.max(2, (r.count / max) * 100)}%"></span></span>` +
        `<span class="rank-v">${fmt(r.count)}</span>`;
      row.addEventListener('mousemove', (e) => showTip(e, `<b>${esc(r.name)}</b><br>${fmt(r.count)} ${esc(opts.unit || '')}${r.sub ? '<br>' + esc(r.sub) : ''}`));
      row.addEventListener('mouseleave', hideTip);
      container.appendChild(row);
    });
  }

  /** Simple table view for accessibility / exact numbers. */
  function table(container, headers, rows) {
    container.innerHTML = '<table class="data-table"><thead><tr>' + headers.map((h) => `<th>${esc(h)}</th>`).join('') +
      '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c) => `<td>${esc(typeof c === 'number' ? fmt(c) : c)}</td>`).join('') + '</tr>').join('') +
      '</tbody></table>';
  }

  global.Charts = { bars, line, heatmap, ranked, table, hideTip, esc, fmt };
})(window);
