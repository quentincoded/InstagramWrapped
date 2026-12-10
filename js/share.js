/* Renders the Wrapped summary card to a 1080x1920 PNG (story format) with Canvas 2D. No dependencies. */
(function (global) {
  'use strict';

  const W = 1080, H = 1920, PAD = 96;
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  const fmt = (n) => Number(n).toLocaleString();

  function font(ctx, weight, size) { ctx.font = `${weight} ${size}px ${FONT}`; }

  function ellipsize(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  // Largest font size (<= max) at which text fits in maxW.
  function fitSize(ctx, text, weight, max, min, maxW) {
    for (let s = max; s > min; s -= 4) {
      font(ctx, weight, s);
      if (ctx.measureText(text).width <= maxW) return s;
    }
    return min;
  }

  function spaced(ctx, text, x, y, spacing) {
    // letter-spaced uppercase label
    if ('letterSpacing' in ctx) { ctx.letterSpacing = spacing + 'px'; ctx.fillText(text, x, y); ctx.letterSpacing = '0px'; return; }
    let cx = x;
    for (const ch of text) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
  }

  function background(ctx) {
    // linear 160deg: #fa7e1e -> #d62976 55% -> #962fbf
    const a = (160 - 90) * Math.PI / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const len = Math.abs(W * dx) + Math.abs(H * dy);
    const g = ctx.createLinearGradient(W / 2 - dx * len / 2, H / 2 - dy * len / 2, W / 2 + dx * len / 2, H / 2 + dy * len / 2);
    g.addColorStop(0, '#fa7e1e'); g.addColorStop(0.55, '#d62976'); g.addColorStop(1, '#962fbf');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const r = ctx.createRadialGradient(W * 0.2, H * 0.12, 0, W * 0.2, H * 0.12, W * 0.75);
    r.addColorStop(0, 'rgba(254,218,117,.95)'); r.addColorStop(1, 'rgba(254,218,117,0)');
    ctx.fillStyle = r; ctx.fillRect(0, 0, W, H);
  }

  /**
   * card: { who, period, persona, accounts: [str], chats: [str], stats: [[label, valueString]] }
   */
  function render(card) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.textBaseline = 'alphabetic';
    background(ctx);
    ctx.fillStyle = '#fff';
    const inner = W - PAD * 2;

    font(ctx, 800, 44);
    ctx.globalAlpha = 0.95;
    ctx.fillText('Instagram Wrapped', PAD, 190);
    ctx.globalAlpha = 0.85;
    font(ctx, 700, 36);
    spaced(ctx, (card.who + ' · ' + card.period).toUpperCase(), PAD, 360, 5);
    ctx.globalAlpha = 1;

    const size = fitSize(ctx, card.persona, 800, 120, 56, inner);
    font(ctx, 800, size);
    ctx.fillText(card.persona, PAD, 360 + 30 + size);

    // two columns
    const colW = (inner - 48) / 2;
    const cols = [['Top accounts', card.accounts], ['Top chats', card.chats]];
    const top = 640;
    cols.forEach(([title, items], i) => {
      const x = PAD + i * (colW + 48);
      ctx.globalAlpha = 0.8;
      font(ctx, 700, 32);
      spaced(ctx, title.toUpperCase(), x, top, 4);
      ctx.globalAlpha = 1;
      (items.length ? items : ['—']).slice(0, 5).forEach((name, k) => {
        const y = top + 80 + k * 76;
        font(ctx, 800, 44);
        ctx.globalAlpha = 0.65;
        ctx.fillText(String(k + 1), x, y);
        ctx.globalAlpha = 1;
        ctx.fillText(ellipsize(ctx, name, colW - 56), x + 52, y);
      });
    });

    // stats grid (2 columns x up to 3 rows)
    const gTop = 1180;
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.fillRect(PAD, gTop - 70, inner, 3);
    ctx.fillStyle = '#fff';
    card.stats.slice(0, 6).forEach(([label, value], i) => {
      const x = PAD + (i % 2) * (inner / 2);
      const y = gTop + Math.floor(i / 2) * 200 + 80;
      font(ctx, 900, fitSize(ctx, value, 900, 100, 48, inner / 2 - 24));
      ctx.fillText(value, x, y);
      font(ctx, 600, 36);
      ctx.globalAlpha = 0.88;
      ctx.fillText(label, x, y + 54);
      ctx.globalAlpha = 1;
    });

    font(ctx, 600, 28);
    ctx.globalAlpha = 0.75;
    ctx.fillText('Made locally from my Instagram data export', PAD, H - 90);
    ctx.globalAlpha = 1;
    return c;
  }

  function download(card, filename) {
    const c = render(card);
    c.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, 'image/png');
  }

  global.ShareCard = { render, download };
})(window);
