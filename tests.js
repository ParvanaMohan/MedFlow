/* tests.js — dependency-free test runner for the analytics engine and safety helpers. */
(function (g) {
  'use strict';
  const MSI = g.MSI, E = MSI.engine, U = MSI.ui, D = MSI.data;
  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });
  const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || 'eq'}: expected ${b}, got ${a}`); };
  const near = (a, b, tol, m) => { if (Math.abs(a - b) > tol) throw new Error(`${m || 'near'}: expected ${b} ± ${tol}, got ${a}`); };
  const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

  /* ---- math & primitives ---- */
  test('normCdf matches known values', () => { near(E.normCdf(0), 0.5, 1e-6); near(E.normCdf(1.96), 0.975, 1e-3); near(E.normCdf(-1.96), 0.025, 1e-3); });
  test('linreg recovers slope', () => near(E.linreg([1, 3, 5, 7, 9]).slope, 2, 1e-9));
  test('projectStock: 5 units at 1.25/day run out in 4 days', () => near(E.projectStock(Array(10).fill(1.25), 5, []).stockoutDays, 4, 1e-9));
  test('projectStock: inbound before stock-out prevents it', () => ok(!isFinite(E.projectStock(Array(20).fill(1), 5, [{ eta: 3, qty: 50 }]).stockoutDays)));
  test('FEFO waste: 60 units expiring in 22d at 2/day wastes 16', () => {
    const cum = E.cumulative(Array(60).fill(2));
    near(E.fefoWaste([{ qty: 60, days: 22 }, { qty: 40, days: 240 }], cum, 2).waste, 16, 1e-9);
  });
  test('riskLevel thresholds', () => { eq(E.riskLevel(3, 5, 0), 'critical'); eq(E.riskLevel(8, 5, 0), 'high'); eq(E.riskLevel(13, 5, 0), 'medium'); eq(E.riskLevel(30, 5, 0.01), 'low'); });
  test('forecast is non-negative and has horizon length', () => {
    const fc = E.buildForecast(D.pairs[0].history, D.today);
    eq(fc.f.length, E.HORIZON); ok(fc.f.every((v) => v >= 0 && isFinite(v)), 'bad forecast values');
  });

  /* ---- reference scenario ---- */
  const base = E.analyze(D, {});
  test('Scenario inventory matches the brief (A/B/C × X/Y/Z)', () => {
    const exp = { X: [5, 100, 20], Y: [80, 10, 15], Z: [20, 15, 120] };
    Object.keys(exp).forEach((m) => ['A', 'B', 'C'].forEach((f, i) => eq(base.byKey[`${m}@${f}`].stock, exp[m][i], `${m}@${f}`)));
  });
  test('Facility A is critical for Medicine X with ~4 days of cover', () => {
    const p = base.byKey['X@A'];
    eq(p.cur.level, 'critical'); ok(p.cur.stockoutDays > 3 && p.cur.stockoutDays < 5.2, 'stock-out days ' + p.cur.stockoutDays);
  });
  test('Facility B is a healthy donor of Medicine X with expiry risk', () => {
    const p = base.byKey['X@B'];
    eq(p.cur.level, 'low'); ok(p.cur.waste.waste > 5, 'expected waste on B');
  });
  test('Platform proposes B → A transfer of Medicine X', () => ok(base.transfers.some((t) => t.mid === 'X' && t.from.id === 'B' && t.to.id === 'A' && t.qty > 0)));
  test('Transfer rescues expiring stock at the donor', () => {
    const t = base.transfers.find((x) => x.mid === 'X' && x.from.id === 'B' && x.to.id === 'A');
    ok(t.impact.donorWasteAfter < t.impact.donorWasteBefore, 'waste should drop');
  });

  /* ---- invariants over every proposal ---- */
  test('Every transfer respects reserve, arrival time, distance and batch totals', () => {
    base.transfers.forEach((t) => {
      ok(t.impact.donorStockAfter + 1e-9 >= t.impact.donorRop, t.id + ' breaches donor reserve');
      ok(t.etaDays <= base.byKey[t.toKey].cur.stockoutDays, t.id + ' arrives too late');
      ok(t.km <= base.settings.maxKm, t.id + ' too far');
      eq(t.picks.reduce((s, x) => s + x.qty, 0), t.qty, t.id + ' batch sum');
      ok(t.qty >= 3, t.id + ' below minimum');
      ok(t.checks.every((c) => c.ok), t.id + ' has a failed check');
    });
  });
  test('No donor ever gives away more than its stock', () => {
    base.pairs.forEach((p) => ok(p.out.reduce((s, t) => s + t.qty, 0) <= p.stock, p.key));
  });
  test('Procurement quantities are positive multiples of pack size', () => base.procurement.forEach((r) => { ok(r.qty > 0); eq(r.qty % r.med.pack, 0, r.key); }));
  test('Plan never increases the number of high-risk lines', () => ok(base.kpis.atRiskAfter <= base.kpis.atRiskBefore));

  /* ---- scenario controls ---- */
  test('Analysis is deterministic', () => eq(JSON.stringify(E.analyze(D, {}).kpis), JSON.stringify(base.kpis)));
  test('Demand surge does not reduce risk', () => ok(E.analyze(D, { surge: 0.4 }).kpis.atRiskBefore >= base.kpis.atRiskBefore));
  test('Supplier delay lengthens lead time', () => eq(E.analyze(D, { delay: 3 }).byKey['X@A'].cur.L, base.byKey['X@A'].cur.L + 3));
  test('A tiny distance limit blocks all transfers', () => eq(E.analyze(D, { maxKm: 5 }).transfers.length, 0));

  /* ---- security & robustness ---- */
  test('CSV cells neutralise spreadsheet formulas and quote specials', () => {
    eq(U.csvCell('=HYPERLINK("x")').startsWith('"\'='), true); eq(U.csvCell('a,b'), '"a,b"'); eq(U.csvCell(null), '');
  });
  test('DOM builder escapes text and drops unsafe attributes', () => {
    const el = U.h('div', { onclick: 'alert(1)', style: 'x', href: 'javascript:1', text: '<img src=x onerror=alert(1)>' });
    eq(el.children.length, 0, 'no injected elements'); eq(el.hasAttribute('style'), false); eq(el.hasAttribute('href'), false); eq(el.hasAttribute('onclick'), false);
  });
  test('Analyst handles hostile or empty input safely', () => {
    ['<script>alert(1)</script>', '', null, 'x'.repeat(5000)].forEach((q) => { const a = E.answer(base, q); ok(typeof a.title === 'string' && Array.isArray(a.bullets) && a.bullets.length > 0); });
  });
  test('Analyst answers a Medicine X shortage question', () => ok(E.answer(base, 'Which facilities will run out of Medicine X?').bullets.some((b) => b.includes('Facility A'))));

  /* ---- runner ---- */
  const list = document.getElementById('results');
  let pass = 0;
  tests.forEach((t) => {
    let err = null;
    try { t.fn(); pass++; } catch (e) { err = e; }
    const li = document.createElement('li');
    li.textContent = (err ? '✗ ' : '✓ ') + t.name + (err ? ' — ' + err.message : '');
    li.className = err ? 'bad-t' : 'ok-t';
    list.appendChild(li);
  });
  document.getElementById('summary').textContent = `${pass}/${tests.length} checks passed`;
})(window);
