/* app.js — controller and views. Every dynamic string goes through textContent (see ui.js). */
(function (g) {
  'use strict';
  const MSI = g.MSI, E = MSI.engine, U = MSI.ui, D = MSI.data, h = U.h;
  const $ = (sel) => document.querySelector(sel);

  const LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'OK' };
  const TABS = [
    { id: 'overview', label: 'Command Center' },
    { id: 'risk', label: 'Stock-out Intelligence' },
    { id: 'expiry', label: 'Expiry Intelligence' },
    { id: 'transfers', label: 'Redistribution' },
    { id: 'procurement', label: 'Procurement' },
    { id: 'analyst', label: 'AI Analyst' },
  ];
  const LS_DEC = 'msi.decisions.v1', LS_THEME = 'msi.theme';
  const APPROVER_RE = /^[\p{L}\p{N} .'-]{2,40}$/u;

  const state = {
    tab: 'overview', selected: null, focusId: null, notice: '',
    filters: { risk: 'all', med: 'all', fac: 'all' },
    settings: { surge: 0, delay: 0, maxKm: 80 },
    approver: '', query: '', answer: null, an: null, decisions: loadDecisions(),
  };

  /* ------------------------------ persistence ------------------------------ */
  function loadDecisions() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_DEC) || '{}'), out = {};
      Object.keys(raw).forEach((id) => {
        const v = raw[id];
        if (/^T-[A-Z]+-[A-Z]-[A-Z]-\d+$/.test(id) && v && (v.status === 'approved' || v.status === 'rejected'))
          out[id] = { status: v.status, by: String(v.by || '').slice(0, 40), at: Number(v.at) || 0 };
      });
      return out;
    } catch (e) { return {}; }
  }
  function saveDecisions() { try { localStorage.setItem(LS_DEC, JSON.stringify(state.decisions)); } catch (e) { /* storage unavailable */ } }
  const announce = (msg) => { $('#live').textContent = msg; };

  /* ------------------------------- components ------------------------------- */
  const badge = (lv) => h('span', { class: 'badge lvl-' + lv, text: LABEL[lv] });
  const pill = (t) => h('span', { class: 'pill', text: t });
  const td = (v, cls) => h('td', { class: cls || null }, v);
  const card = (title, ...kids) => h('section', { class: 'card' }, title ? h('h3', { text: title }) : null, ...kids);
  const titleRow = (t, sub) => h('div', { class: 'page-title' }, h('h2', { text: t }), sub ? h('p', { text: sub }) : null);
  const listBlock = (title, items) => h('div', { class: 'block' }, h('h4', { text: title }), h('ul', { class: 'bul' }, ...items.map((i) => h('li', { text: i }))));
  const table = (heads, rows, caption, foot) =>
    h('div', { class: 'table-wrap' }, h('table', null, h('caption', { class: 'sr-only', text: caption }),
      h('thead', null, h('tr', null, ...heads.map((t) => h('th', { scope: 'col', text: t })))), h('tbody', null, ...rows), foot || null));
  const kpi = (label, value, sub, tone) => h('div', { class: 'kpi ' + (tone || '') }, h('span', { class: 'kpi-label', text: label }), h('strong', { class: 'kpi-value', text: value }), h('span', { class: 'kpi-sub', text: sub }));
  const trendCell = (v) => td(`${v >= 0.05 ? '▲' : v <= -0.05 ? '▼' : '►'} ${Math.round(v * 100)}%`, 'num');
  function select(id, label, options, value, onChange) {
    return h('label', { for: id }, label, h('select', { id, onchange: (e) => { onChange(e.target.value); state.focusId = id; render(); } },
      ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
  }
  function openPair(key) { state.selected = key; setTab('risk'); state.focusId = 'detail'; render(); }

  /* ----------------------------- view: overview ----------------------------- */
  function viewOverview() {
    const an = state.an, k = an.kpis;
    const kpis = h('div', { class: 'kpis' },
      kpi('Critical / high stock lines', String(k.atRiskBefore), `${k.atRiskAfter} remain after AI plan`, 'crit'),
      kpi('Stock-outs prevented', String(k.prevented), 'lines moved to safe levels', 'ok'),
      kpi('Units redistributed', U.num(k.unitsMoved), `${an.transfers.length} transfer proposals`),
      kpi('Expiry waste avoided', U.inr(k.wasteAvoidedValue), `${U.inr(k.wasteValueBefore)} at risk today`),
      kpi('Procurement plan', U.inr(k.procurementSpend), `${an.procurement.length} purchase lines`));

    const heat = h('div', { class: 'table-wrap' }, h('table', { class: 'heatmap' }, h('caption', { class: 'sr-only', text: 'Days of cover by facility and medicine' }),
      h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Facility' }), ...an.medicines.map((m) => h('th', { scope: 'col', title: m.name, text: m.code })))),
      h('tbody', null, ...an.facilities.map((f) => h('tr', null, h('th', { scope: 'row' }, f.name, h('div', { class: 'muted', text: f.place })),
        ...an.medicines.map((m) => {
          const p = an.byKey[`${m.id}@${f.id}`];
          if (!p) return h('td', { class: 'heat-empty', title: 'Not stocked' }, '—');
          return h('td', null, h('button', {
            type: 'button', class: 'heat lvl-' + p.cur.level, onclick: () => openPair(p.key),
            'aria-label': `${f.name}, ${m.name}: ${U.days(p.cur.stockoutDays)} of cover, ${LABEL[p.cur.level]} risk. Open analysis.`,
          }, h('span', { class: 'heat-v', text: U.days(p.cur.stockoutDays) }), h('span', { class: 'heat-l', text: LABEL[p.cur.level] })));
        }))))));

    const top = an.pairs.filter((p) => p.cur.level !== 'low').sort((a, b) => b.priority - a.priority).slice(0, 6);
    const actions = h('ul', { class: 'clean' }, ...top.map((p) => h('li', null,
      h('div', null, badge(p.cur.level), ' ', h('strong', { text: `${p.fac.name} · ${p.med.code}` })),
      h('div', { class: 'muted', text: E.explain(an, p).headline }),
      h('button', { type: 'button', class: 'link', onclick: () => openPair(p.key) }, 'Analyse →'))));

    const hero = an.byKey['X@A'];
    const heroT = an.transfers.find((t) => t.mid === 'X' && t.to.id === 'A');
    const featured = hero ? h('section', { class: 'card callout', 'aria-labelledby': 'feat-h' },
      h('h3', { id: 'feat-h', text: 'Featured case: Medicine X (Amoxicillin)' }),
      h('p', { text: `Facility A has ${hero.stock} units; Facility B has ${an.byKey['X@B'].stock}; Facility C has ${an.byKey['X@C'].stock}.` }),
      h('ul', null, h('li', { text: E.explain(an, hero).headline }),
        heroT ? h('li', { text: E.rationale(an, heroT) }) : null),
      h('button', { type: 'button', class: 'btn btn-primary', onclick: () => setTab('transfers') }, 'Review transfer proposal')) : null;

    return [titleRow('Command Center', 'Network-wide view of predicted stock-outs, expiry waste and recommended actions'), kpis, featured,
      card('Days of cover heatmap (click a cell to analyse)', heat),
      h('div', { class: 'grid-2' }, card('Priority actions', actions), card('Network & proposed transfers', U.networkMap(an))),
      card('Executive briefing', h('ul', { class: 'bul' }, ...E.briefing(an).map((t) => h('li', { text: t }))))];
  }

  /* ------------------------------ view: risk ------------------------------ */
  function charts(p) {
    const hist = p.history.slice(-30).map((v, i) => [i - 30, v]), fp = p.fc.f.slice(0, 30).map((v, k) => [k, v]), sg = 1.28 * p.fc.sigma;
    const tick = (a) => a.map((x) => ({ x, label: String(x) }));
    const c1 = U.lineChart({
      title: 'Daily consumption: last 30 days and 30-day forecast', desc: `Forecast ${p.fc.meanNext14.toFixed(1)} per day over the next 14 days.`,
      series: [{ name: 'Actual consumption', pts: hist, cls: 's-hist' }, { name: 'AI forecast', pts: fp, cls: 's-fc' }],
      band: { upper: fp.map(([x, y]) => [x, y + sg]), lower: fp.map(([x, y]) => [x, Math.max(0, y - sg)]) },
      vlines: [{ x: 0, label: 'Today' }], xTicks: tick([-30, -20, -10, 0, 10, 20, 30]),
    });
    const n = 40;
    const c2 = U.lineChart({
      title: 'Projected stock on hand (units): do nothing vs AI plan', desc: `Do-nothing stock-out in ${U.days(p.cur.stockoutDays)}; with plan ${U.days(p.final.stockoutDays)}.`,
      series: [{ name: 'Do nothing', pts: p.cur.proj.slice(0, n + 1).map((v, i) => [i, v]), cls: 's-bad' }, { name: 'With AI plan', pts: p.final.proj.slice(0, n + 1).map((v, i) => [i, v]), cls: 's-good', dash: '6 4' }],
      hlines: [{ y: p.cur.rop, label: 'Reorder point' }], vlines: [{ x: p.cur.L, label: `Lead time ${p.cur.L} d` }], xTicks: tick([0, 10, 20, 30, 40]),
    });
    return [c1, c2];
  }
  function detail(p) {
    const ex = E.explain(state.an, p), [c1, c2] = charts(p);
    const batchRows = p.cur.waste.per.map((b) => h('tr', null, td(U.num(b.qty), 'num'), td(`${b.days} d (${U.date(D.today, b.days)})`), td(U.num(b.consumed), 'num'), td(U.num(b.waste), 'num')));
    return h('section', { class: 'card', id: 'detail', tabindex: '-1', 'aria-label': 'Selected stock line analysis' },
      h('div', { class: 'detail-head' }, h('h3', { text: `${p.fac.name} · ${p.med.code}: ${p.med.name}` }), badge(p.cur.level)),
      h('p', { class: 'headline', text: ex.headline }),
      h('div', { class: 'grid-2' }, listBlock('Why: AI drivers', ex.drivers), listBlock('Recommended actions', ex.actions)),
      h('div', { class: 'grid-2' }, c1, c2),
      h('h4', { text: 'Batches (first-expiry-first-out forecast)' }),
      table(['Units', 'Expires in', 'Forecast consumed', 'Forecast waste'], batchRows, 'Batch expiry forecast'));
  }
  function viewRisk() {
    const an = state.an, f = state.filters;
    const sorted = an.pairs.slice().sort((a, b) => b.priority - a.priority);
    if (!state.selected || !an.byKey[state.selected]) state.selected = sorted[0] && sorted[0].key;
    const rows = sorted.filter((p) => (f.risk === 'all' || p.cur.level === f.risk) && (f.med === 'all' || p.mid === f.med) && (f.fac === 'all' || p.fid === f.fac));
    const filters = h('div', { class: 'filters' },
      select('f-risk', 'Risk level', [['all', 'All'], ['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'OK']], f.risk, (v) => (f.risk = v)),
      select('f-med', 'Medicine', [['all', 'All']].concat(an.medicines.map((m) => [m.id, `${m.code} · ${m.name}`])), f.med, (v) => (f.med = v)),
      select('f-fac', 'Facility', [['all', 'All']].concat(an.facilities.map((x) => [x.id, x.name])), f.fac, (v) => (f.fac = v)));
    const body = rows.map((p) => {
      const c = p.cur;
      return h('tr', { class: p.key === state.selected ? 'is-selected' : null },
        h('th', { scope: 'row' }, h('button', { type: 'button', class: 'link', 'aria-pressed': String(p.key === state.selected), onclick: () => { state.selected = p.key; state.focusId = 'detail'; render(); } }, p.fac.name)),
        td(`${p.med.code} · ${p.med.name}`), td(U.num(p.stock), 'num'), td(U.num(p.fc.meanNext14), 'num'), td(U.days(c.stockoutDays), 'num'),
        td(isFinite(c.stockoutDays) ? U.date(an.today, Math.floor(c.stockoutDays)) : '—'), td(Math.round(c.prob * 100) + '%', 'num'), td(c.L + ' d', 'num'), td(badge(c.level)), trendCell(p.fc.trendPct));
    });
    return [titleRow('Stock-out Intelligence', 'Hybrid forecast (EWMA + regression + weekday seasonality) with probabilistic stock-out risk'),
      an.byKey[state.selected] ? detail(an.byKey[state.selected]) : null,
      card('All stock lines (sorted by priority)', filters,
        table(['Facility', 'Medicine', 'On hand', 'Demand/day', 'Cover', 'Stock-out', 'P(stock-out)', 'Lead', 'Risk', 'Trend'], body, 'Stock-out risk by facility and medicine'))];
  }

  /* ------------------------------ view: expiry ------------------------------ */
  function expiryAction(an, p, b) {
    if (b.waste < 0.5) return 'Dispense first-expiry-first-out; on track to be consumed.';
    if (an.transfers.some((t) => t.fromKey === p.key && t.picks.some((x) => x.days === b.days))) return 'Redistribute: see approved/pending transfer proposal.';
    if (b.days <= 14) return 'Escalate: push to prescribers now; arrange supplier return or donation.';
    if (b.days <= 45) return 'Request supplier near-expiry exchange; promote FEFO dispensing.';
    return 'Hold and monitor weekly; pause re-ordering of this line.';
  }
  function viewExpiry() {
    const an = state.an, k = an.kpis;
    const items = an.pairs.flatMap((p) => p.cur.waste.per.map((b) => ({ p, b }))).filter(({ b }) => b.waste >= 0.5 || b.days <= 45)
      .sort((x, y) => y.b.waste * y.p.med.unitCost - x.b.waste * x.p.med.unitCost || x.b.days - y.b.days);
    const rows = items.map(({ p, b }) => h('tr', null, h('th', { scope: 'row', text: p.fac.name }), td(`${p.med.code} · ${p.med.name}`), td(U.num(b.qty), 'num'),
      td(`${b.days} d (${U.date(an.today, b.days)})`), td(U.num(b.consumed), 'num'), td(U.num(b.waste), 'num'), td(U.inr(b.waste * p.med.unitCost), 'num'), td(expiryAction(an, p, b))));
    const buckets = [[0, 30, '0–30 d'], [31, 60, '31–60 d'], [61, 90, '61–90 d'], [91, 180, '91–180 d'], [181, 1e9, '180+ d']];
    const all = an.pairs.flatMap((p) => p.cur.waste.per);
    const maxQ = Math.max(...buckets.map(([a, z]) => all.filter((b) => b.days >= a && b.days <= z).reduce((s, b) => s + b.qty, 0)), 1);
    const bars = buckets.map(([a, z, lab]) => {
      const sel = all.filter((b) => b.days >= a && b.days <= z), q = sel.reduce((s, b) => s + b.qty, 0), w = sel.reduce((s, b) => s + b.waste, 0);
      const fill = h('i'), wb = h('b');
      fill.style.width = (q / maxQ) * 100 + '%'; wb.style.width = q ? (w / q) * 100 + '%' : '0%';
      const bar = h('div', { class: 'bar', role: 'img', 'aria-label': `${lab}: ${Math.round(q)} units, ${Math.round(w)} forecast to expire` }, fill);
      fill.appendChild(wb);
      return h('div', { class: 'bar-row' }, h('span', { text: lab }), bar, h('span', { class: 'muted', text: `${U.num(q)} units · ${U.num(w)} at risk` }));
    });
    return [titleRow('Expiry Intelligence', 'FEFO simulation: which units will expire before forecast demand can consume them'),
      h('div', { class: 'kpis' }, kpi('Units forecast to expire', U.num(k.wasteUnitsBefore), 'if no action is taken', 'crit'), kpi('Value at risk', U.inr(k.wasteValueBefore), 'at unit cost'),
        kpi('Rescued by plan', U.inr(k.wasteAvoidedValue), 'via redistribution', 'ok'), kpi('Remaining exposure', U.inr(k.wasteValueAfter), 'after plan')),
      card('Expiry profile (red = forecast waste)', h('div', { class: 'bars' }, ...bars)),
      card('Batches needing attention', table(['Facility', 'Medicine', 'Batch units', 'Expires', 'Forecast consumed', 'Forecast waste', 'Value at risk', 'Recommended action'], rows, 'Batches at expiry risk'))];
  }

  /* ---------------------------- view: transfers ---------------------------- */
  function decide(t, status) {
    const name = state.approver.trim();
    if (!APPROVER_RE.test(name)) { state.notice = 'Enter your name (2–40 letters, numbers, spaces, . \' -) as authorized approver before deciding.'; state.focusId = 'approver'; render(); return; }
    state.notice = '';
    state.decisions[t.id] = { status, by: name, at: Date.now() };
    saveDecisions(); announce(`Transfer ${t.id} ${status}`); state.focusId = 'card-' + t.id; render();
  }
  function undo(t) { delete state.decisions[t.id]; saveDecisions(); announce('Decision cleared'); state.focusId = 'card-' + t.id; render(); }

  function transferCard(an, t) {
    const dec = state.decisions[t.id], st = dec ? dec.status : 'pending', im = t.impact, final = an.byKey[t.toKey].final;
    return h('article', { class: 'proposal st-' + st, id: 'card-' + t.id, tabindex: '-1' },
      h('header', null, h('h4', { text: `${t.qty} × ${t.med.name}` }),
        h('span', { class: 'status st-' + st, text: dec ? `${dec.status === 'approved' ? 'Approved' : 'Rejected'} by ${dec.by}` : 'Awaiting approval' })),
      h('p', { class: 'route', text: `${t.from.name} (${t.from.place}) → ${t.to.name} (${t.to.place})` }),
      h('div', { class: 'pills' }, pill(`${Math.round(t.km)} km`), pill(`ETA ~${Math.max(1, Math.round(t.hours))} h`), pill(`Transport ≈ ${U.inr(t.cost)}`),
        ...t.picks.map((x) => pill(`${x.qty} units · expires in ${x.days} d`))),
      h('p', { text: E.rationale(an, t) }),
      h('div', { class: 'impact' },
        h('div', null, 'Recipient cover', h('strong', { text: `${U.days(im.recipientBefore)} → ${U.days(im.recipientAfter)}` })),
        h('div', null, 'Donor expiry waste', h('strong', { text: `${U.num(im.donorWasteBefore)} → ${U.num(im.donorWasteAfter)} units` })),
        h('div', null, 'Risk (with PO)', h('strong', { text: `${LABEL[an.byKey[t.toKey].cur.level]} → ${LABEL[final.level]}` }))),
      h('ul', { class: 'checks', 'aria-label': 'Constraint checks' }, ...t.checks.map((c) => h('li', null, h('span', { class: c.ok ? 'ok-t' : 'bad-t', 'aria-label': c.ok ? 'Passed' : 'Failed', text: c.ok ? '✓' : '✗' }), h('span', null, h('strong', { text: c.label + ': ' }), c.detail)))),
      t.rejected.length ? h('details', null, h('summary', { text: `Alternatives considered (${t.rejected.length})` }), h('ul', { class: 'bul' }, ...t.rejected.map((r) => h('li', { text: `${r.fac.name}: ${r.reason}` })))) : null,
      h('div', { class: 'actions' },
        dec ? h('button', { type: 'button', class: 'btn', onclick: () => undo(t) }, 'Undo decision')
          : [h('button', { type: 'button', class: 'btn btn-primary', onclick: () => decide(t, 'approved') }, 'Approve transfer'), h('button', { type: 'button', class: 'btn btn-danger', onclick: () => decide(t, 'rejected') }, 'Reject')]));
  }
  function exportTransfers() {
    const an = state.an;
    const rows = [['ID', 'Medicine', 'From', 'To', 'Quantity', 'Batches (units@days to expiry)', 'Distance km', 'Status', 'Decided by', 'Decided at']].concat(an.transfers.map((t) => {
      const d = state.decisions[t.id];
      return [t.id, t.med.name, t.from.name, t.to.name, t.qty, t.picks.map((x) => `${x.qty}@${x.days}d`).join(' | '), Math.round(t.km), d ? d.status : 'pending', d ? d.by : '', d ? new Date(d.at).toISOString() : ''];
    }));
    U.download('transfer-orders.csv', U.csv(rows)); announce('Transfer orders exported');
  }
  function viewTransfers() {
    const an = state.an;
    const approver = h('div', { class: 'card' }, h('div', { class: 'approver' },
      h('label', { for: 'approver' }, 'Authorized approver name', h('input', { type: 'text', id: 'approver', maxlength: '40', autocomplete: 'off', placeholder: 'e.g. Dr. A. Menon', value: state.approver, oninput: (e) => { state.approver = e.target.value; } })),
      h('button', { type: 'button', class: 'btn', onclick: exportTransfers }, 'Export transfer orders (CSV)')),
      state.notice ? h('p', { class: 'notice', role: 'alert', text: state.notice }) : null,
      h('p', { class: 'muted', text: 'The platform only generates proposals. Authorized personnel approve or reject each one; no physical action is taken.' }));
    const unmet = an.unmet.length ? card('Not covered by redistribution (handled by procurement)', h('ul', { class: 'bul' }, ...an.unmet.map((u) => h('li', { text: `${u.pair.fac.name} · ${u.pair.med.code}: ${u.qty} units short, ${u.reason}.` })))) : null;
    const audit = Object.keys(state.decisions).filter((id) => an.transfers.some((t) => t.id === id));
    return [titleRow('Smart Redistribution', 'Surplus donors matched to predicted shortages under expiry, distance, cold-chain and arrival-time constraints'), approver,
      h('div', { class: 'grid-2' }, card('Network map', U.networkMap(an)),
        card('How matching works', h('ul', { class: 'bul' },
          h('li', { text: 'Donors are only facilities at low risk, and they always keep their reorder-point reserve.' }),
          h('li', { text: 'Donor score = 50% expiry rescue + 30% proximity + 20% surplus depth.' }),
          h('li', { text: 'Near-expiry batches ship first, but only what the recipient can consume before expiry.' }),
          h('li', { text: 'Transfers are rejected if too far, too late, or lacking cold-chain. Try the distance slider.' })))),
      an.transfers.length ? h('div', { class: 'proposals' }, ...an.transfers.map((t) => transferCard(an, t))) : card(null, h('p', { text: 'No feasible transfers under current constraints. Increase the distance limit or rely on procurement.' })),
      unmet, audit.length ? card('Audit log (this browser)', h('ul', { class: 'bul' }, ...audit.map((id) => h('li', { text: `${id}: ${state.decisions[id].status} by ${state.decisions[id].by} at ${new Date(state.decisions[id].at).toLocaleString()}` })))) : null];
  }

  /* --------------------------- view: procurement --------------------------- */
  function viewProcurement() {
    const an = state.an, rows = an.procurement;
    const total = rows.reduce((s, r) => s + r.cost, 0);
    const body = rows.map((r) => h('tr', null, h('th', { scope: 'row', text: r.fac.name }), td(`${r.med.code} · ${r.med.name}`), td(U.num(r.position), 'num'), td(U.num(r.rop), 'num'), td(U.num(r.upTo), 'num'),
      td(`${U.num(r.qty)} ${r.med.unit}`, 'num'), td(r.orderDay === 0 ? 'Now' : U.date(an.today, r.orderDay)), td(U.date(an.today, r.arrivalDay)), td(U.inr(r.cost), 'num'),
      td(h('span', { class: 'badge lvl-' + (r.urgency === 'expedite' ? 'critical' : r.urgency === 'now' ? 'high' : 'low'), text: r.urgency === 'expedite' ? 'Expedite' : r.urgency === 'now' ? 'Order now' : 'Planned' })),
      td(r.gapDays > 0 ? `Bridge ${r.gapDays.toFixed(1)} d gap via transfer/emergency stock` : 'Delivery arrives in time')));
    const meds = an.medicines.map((m) => ({ m, rs: rows.filter((r) => r.med.id === m.id) })).filter((x) => x.rs.length);
    const consol = meds.map(({ m, rs }) => h('tr', null, h('th', { scope: 'row', text: m.name }), td(String(rs.length), 'num'), td(`${U.num(rs.reduce((s, r) => s + r.qty, 0))} ${m.unit}`, 'num'), td(U.inr(rs.reduce((s, r) => s + r.cost, 0)), 'num')));
    const exp = () => { U.download('procurement-plan.csv', U.csv([['Facility', 'Medicine', 'Quantity', 'Unit', 'Order by day offset', 'Arrival day offset', 'Estimated cost INR']].concat(rows.map((r) => [r.fac.name, r.med.name, r.qty, r.med.unit, r.orderDay, r.arrivalDay, Math.round(r.cost)])))); announce('Procurement plan exported'); };
    return [titleRow('Intelligent Procurement', 'Reorder point = lead-time demand + safety stock (95% service); order-up-to adds a 14-day cycle. Net of planned transfers and inbound orders.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: exp }, 'Export procurement plan (CSV)')),
      card('Recommended purchase orders', rows.length ? table(['Facility', 'Medicine', 'Position after transfers', 'Reorder point', 'Order-up-to', 'Order qty', 'Order by', 'Delivery', 'Est. cost', 'Urgency', 'Note'], body, 'Procurement recommendations',
        h('tfoot', null, h('tr', null, h('th', { scope: 'row', colspan: '8', text: 'Total' }), td(U.inr(total), 'num'), td(''), td('')))) : h('p', { text: 'No purchases needed in the review window.' })),
      meds.length ? card('Consolidate with suppliers (by medicine)', table(['Medicine', 'Facilities', 'Total quantity', 'Total cost'], consol, 'Consolidated orders by medicine')) : null];
  }

  /* ------------------------------ view: analyst ------------------------------ */
  function viewAnalyst() {
    const an = state.an;
    const ask = (q) => { state.query = q; state.answer = E.answer(an, q); state.focusId = 'answer'; render(); };
    const samples = ['Which facilities will run out of Medicine X?', 'What is expiring soon?', 'Why is Facility A at risk for Medicine X?', 'What should I order this week?', 'Which transfers do you recommend?'];
    const ans = state.answer || E.answer(an, '');
    return [titleRow('AI Analyst', 'Ask in plain language. Answers are generated from the same explainable engine; nothing is invented.'),
      card(null, h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); ask(new FormData(e.target).get('q')); } },
        h('label', { class: 'sr-only', for: 'q' }, 'Ask a question'), h('input', { type: 'text', id: 'q', name: 'q', maxlength: '200', autocomplete: 'off', placeholder: 'e.g. Which facilities will run out of Medicine X?', value: state.query }),
        h('button', { type: 'submit', class: 'btn btn-primary' }, 'Ask')),
        h('div', { class: 'chips' }, ...samples.map((q) => h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => ask(q) }, q)))),
      h('section', { class: 'card', id: 'answer', tabindex: '-1', 'aria-live': 'polite' }, h('h3', { text: ans.title }), h('ul', { class: 'bul' }, ...ans.bullets.map((b) => h('li', { text: b }))),
        ans.key ? h('button', { type: 'button', class: 'link', onclick: () => openPair(ans.key) }, 'Open full analysis →') : null)];
  }

  /* -------------------------------- plumbing -------------------------------- */
  const VIEWS = { overview: viewOverview, risk: viewRisk, expiry: viewExpiry, transfers: viewTransfers, procurement: viewProcurement, analyst: viewAnalyst };

  function render() {
    const an = state.an;
    $('#asof').textContent = `Data as of ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(D.today)} · ${an.pairs.length} stock lines · ${D.facilities.length} facilities`;
    $('#panel-' + state.tab).replaceChildren(...VIEWS[state.tab]().filter(Boolean));
    if (state.focusId) { const el = document.getElementById(state.focusId); if (el) el.focus(); state.focusId = null; }
  }
  function setTab(id) {
    state.tab = id;
    TABS.forEach((t) => { const b = $('#tab-' + t.id); b.setAttribute('aria-selected', String(t.id === id)); b.tabIndex = t.id === id ? 0 : -1; $('#panel-' + t.id).hidden = t.id !== id; });
    render();
  }
  function recompute() { state.an = E.analyze(D, state.settings); render(); }
  const recomputeSoon = U.debounce(recompute, 80);

  function buildTabs() {
    const nav = $('#tabs');
    TABS.forEach((t) => nav.appendChild(h('button', { type: 'button', role: 'tab', id: 'tab-' + t.id, 'aria-controls': 'panel-' + t.id, 'aria-selected': 'false', tabindex: '-1', onclick: () => setTab(t.id) }, t.label)));
    nav.addEventListener('keydown', (e) => {
      const i = TABS.findIndex((t) => t.id === state.tab);
      const next = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault(); setTab(TABS[next].id); $('#tab-' + TABS[next].id).focus();
    });
  }
  function bindControls() {
    const bind = (id, key, scale, fmt) => {
      const el = $('#' + id);
      el.addEventListener('input', () => {
        const v = Number(el.value);
        if (!Number.isFinite(v)) return;
        state.settings[key] = v * scale; $('#' + id + '-out').textContent = fmt(v); recomputeSoon();
      });
    };
    bind('surge', 'surge', 0.01, (v) => v + '%');
    bind('delay', 'delay', 1, (v) => v + (v === 1 ? ' day' : ' days'));
    bind('maxkm', 'maxKm', 1, (v) => v + ' km');
    $('#reset').addEventListener('click', () => {
      state.settings = { surge: 0, delay: 0, maxKm: 80 };
      [['surge', 0, '0%'], ['delay', 0, '0 days'], ['maxkm', 80, '80 km']].forEach(([id, v, t]) => { $('#' + id).value = v; $('#' + id + '-out').textContent = t; });
      announce('Simulator reset to baseline'); recompute();
    });
    const root = document.documentElement, btn = $('#theme');
    const applyTheme = (t) => { root.setAttribute('data-theme', t); btn.textContent = t === 'dark' ? 'Light mode' : 'Dark mode'; btn.setAttribute('aria-pressed', String(t === 'light')); };
    try { const saved = localStorage.getItem(LS_THEME); if (saved === 'light' || saved === 'dark') applyTheme(saved); } catch (e) { /* ignore */ }
    btn.addEventListener('click', () => {
      const t = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'; applyTheme(t);
      try { localStorage.setItem(LS_THEME, t); } catch (e) { /* ignore */ }
    });
  }

  function init() {
    try {
      buildTabs(); bindControls();
      state.an = E.analyze(D, state.settings);
      setTab('overview');
    } catch (err) {
      const box = h('p', { class: 'notice', role: 'alert', text: 'The dashboard failed to start. Please reload the page.' });
      $('#panel-overview').replaceChildren(box);
      console.error(err);
    }
  }
  init();
})(window);
