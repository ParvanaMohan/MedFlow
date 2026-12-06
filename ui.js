/* ui.js — safe DOM builders (no innerHTML anywhere), formatting, SVG charts, CSV. */
(function (g) {
  'use strict';
  const MSI = (g.MSI = g.MSI || {});
  const U = (MSI.ui = {});
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const DAY = 86400000;

  // Allow-list of attributes: anything else (including inline handlers, href, style) is silently dropped.
  const SAFE_ATTR = /^(class|id|role|type|title|for|value|placeholder|min|max|step|name|tabindex|scope|colspan|disabled|checked|selected|maxlength|autocomplete|open|aria-[a-z]+|data-[a-z-]+|d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|viewBox|points|fill|stroke|text-anchor|dominant-baseline|transform|marker-end|orient|refX|refY|markerWidth|markerHeight)$/;

  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
  }
  function create(ns, tag, props, kids) {
    const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'text') el.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (SAFE_ATTR.test(k)) el.setAttribute(k, v === true ? '' : String(v));
    }
    append(el, kids);
    return el;
  }
  U.h = (tag, props, ...kids) => create(null, tag, props, kids);
  U.s = (tag, props, ...kids) => create(SVG_NS, tag, props, kids);
  const { h, s } = U;

  /* ------------------------------ formatting ------------------------------ */
  const nf = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
  const inrF = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const dF = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  U.num = (v) => nf.format(v);
  U.inr = (v) => inrF.format(v);
  U.days = (d) => (isFinite(d) ? (d < 10 ? d.toFixed(1) : String(Math.round(d))) + ' d' : MSI.engine.HORIZON + '+ d');
  U.date = (base, off) => dF.format(new Date(base.getTime() + off * DAY));
  U.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* --------------------------- CSV (injection-safe) --------------------------- */
  U.csvCell = function (v) {
    let t = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // neutralise spreadsheet formulas
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  U.csv = (rows) => rows.map((r) => r.map(U.csvCell).join(',')).join('\r\n');
  U.download = function (name, text) {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /* -------------------------------- charts -------------------------------- */
  let uid = 0;
  U.lineChart = function (o) {
    const W = o.width || 520, H = o.height || 230, m = { l: 40, r: 12, t: 14, b: 26 };
    const all = o.series.flatMap((x) => x.pts);
    const xs = all.map((p) => p[0]), xmin = Math.min(...xs), xmax = Math.max(...xs);
    let ymax = Math.max(...all.map((p) => p[1]), ...(o.hlines || []).map((l) => l.y), 1);
    if (o.band) ymax = Math.max(ymax, Math.max(...o.band.upper.map((p) => p[1])));
    ymax *= 1.1;
    const sx = (x) => m.l + ((x - xmin) / (xmax - xmin || 1)) * (W - m.l - m.r);
    const sy = (y) => H - m.b - (y / ymax) * (H - m.t - m.b);
    const P = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + sx(p[0]).toFixed(1) + ' ' + sy(p[1]).toFixed(1)).join('');
    const id = 'ch' + ++uid;
    const kids = [s('title', { id: id + 't' }, o.title), s('desc', { id: id + 'd' }, o.desc || o.title)];
    for (let i = 0; i <= 4; i++) {
      const y = (ymax * i) / 4;
      kids.push(s('line', { x1: m.l, x2: W - m.r, y1: sy(y), y2: sy(y), class: 'grid-line' }));
      kids.push(s('text', { x: m.l - 6, y: sy(y) + 4, 'text-anchor': 'end', class: 'axis-t' }, U.num(Math.round(y * 10) / 10)));
    }
    (o.xTicks || []).forEach((t) => kids.push(s('text', { x: sx(t.x), y: H - 8, 'text-anchor': 'middle', class: 'axis-t' }, t.label)));
    if (o.band) {
      const up = P(o.band.upper), lo = o.band.lower.slice().reverse().map((p) => 'L' + sx(p[0]).toFixed(1) + ' ' + sy(p[1]).toFixed(1)).join('');
      kids.push(s('path', { d: up + lo + 'Z', class: 'band' }));
    }
    (o.hlines || []).forEach((l) => {
      kids.push(s('line', { x1: m.l, x2: W - m.r, y1: sy(l.y), y2: sy(l.y), class: 'hline' }));
      kids.push(s('text', { x: W - m.r - 2, y: sy(l.y) - 4, 'text-anchor': 'end', class: 'hl-t' }, l.label));
    });
    (o.vlines || []).forEach((l) => {
      if (l.x < xmin || l.x > xmax) return;
      kids.push(s('line', { x1: sx(l.x), x2: sx(l.x), y1: m.t, y2: H - m.b, class: 'vline' }));
      kids.push(s('text', { x: sx(l.x) + 4, y: m.t + 10, class: 'vl-t' }, l.label));
    });
    o.series.forEach((x) => kids.push(s('path', { d: P(x.pts), class: 'line ' + x.cls, stroke: 'currentColor' === 0 ? null : null, 'data-s': x.name })));
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `${id}t ${id}d` }, ...kids);
    // dash styles applied after creation through the class-free SVG attribute allow-list
    o.series.forEach((x, i) => { if (x.dash) svg.querySelectorAll('path.line')[i].setAttribute('stroke-dasharray', x.dash); });
    return h('figure', { class: 'chart' }, svg,
      h('figcaption', null, ...o.series.map((x) => h('span', null, h('i', { class: 'sw ' + x.cls }), x.name)), o.band ? h('span', null, 'Shaded: 80% forecast band') : null));
  };

  /* ------------------------------ network map ------------------------------ */
  U.networkMap = function (an) {
    const RANK = MSI.engine.RISK, W = 620, H = 330, P = 52, R = 22, id = 'nm' + ++uid;
    const f = an.facilities, lat = f.map((x) => x.lat), lng = f.map((x) => x.lng);
    const la0 = Math.min(...lat), la1 = Math.max(...lat), ln0 = Math.min(...lng), ln1 = Math.max(...lng);
    const pos = {};
    f.forEach((x) => { pos[x.id] = { x: P + ((x.lng - ln0) / (ln1 - ln0 || 1)) * (W - 2 * P), y: H - P - ((x.lat - la0) / (la1 - la0 || 1)) * (H - 2 * P) }; });
    const edges = {};
    an.transfers.forEach((t) => {
      const k = t.from.id + '>' + t.to.id;
      const e = (edges[k] = edges[k] || { from: t.from.id, to: t.to.id, n: 0, units: 0 });
      e.n++; e.units += t.qty;
    });
    const kids = [
      s('title', { id: id + 't' }, 'Facility network and proposed transfers'),
      s('desc', { id: id + 'd' }, `${f.length} facilities; ${an.transfers.length} proposed transfers shown as arrows. Node outline shows the worst current risk.`),
      s('defs', null, s('marker', { id: id + 'a', markerWidth: '8', markerHeight: '8', refX: '6', refY: '4', orient: 'auto' }, s('path', { d: 'M0 0L8 4L0 8z', class: 'arrow' }))),
    ];
    Object.values(edges).forEach((e) => {
      const a = pos[e.from], b = pos[e.to], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
      kids.push(s('line', { x1: (a.x + ux * (R + 2)).toFixed(1), y1: (a.y + uy * (R + 2)).toFixed(1), x2: (b.x - ux * (R + 9)).toFixed(1), y2: (b.y - uy * (R + 9)).toFixed(1), class: 'edge', 'marker-end': `url(#${id}a)` }));
      kids.push(s('text', { x: ((a.x + b.x) / 2 - uy * 12).toFixed(1), y: ((a.y + b.y) / 2 + ux * 12).toFixed(1), 'text-anchor': 'middle', class: 'nm-e' }, `${e.units} u · ${e.n} item${e.n > 1 ? 's' : ''}`));
    });
    f.forEach((x) => {
      let w = 'low';
      an.pairs.forEach((p) => { if (p.fid === x.id && RANK[p.cur.level] > RANK[w]) w = p.cur.level; });
      const q = pos[x.id];
      kids.push(s('circle', { cx: q.x.toFixed(1), cy: q.y.toFixed(1), r: R, class: 'node lvl-' + w }));
      kids.push(s('text', { x: q.x.toFixed(1), y: (q.y + 5).toFixed(1), 'text-anchor': 'middle', class: 'nm-l' }, x.id));
      kids.push(s('text', { x: q.x.toFixed(1), y: (q.y + R + 15).toFixed(1), 'text-anchor': 'middle', class: 'nm-s' }, x.place));
    });
    return s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `${id}t ${id}d`, class: 'netmap' }, ...kids);
  };
})(window);
