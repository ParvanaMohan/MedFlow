/* engine.js — analytics core. Pure functions: no DOM access, easy to test. */
(function (g) {
  'use strict';
  const MSI = (g.MSI = g.MSI || {});
  const E = (MSI.engine = {});

  const HORIZON = 60, PHI = 0.9, MIN_TRANSFER = 3;
  const SPEED_KMH = 40, ROAD_FACTOR = 1.3, HANDLING_H = 0.5, COST_PER_KM = 18, HANDLING_COST = 150;
  const DAY_MS = 86400000;
  const RISK = { low: 0, medium: 1, high: 2, critical: 3 };
  E.HORIZON = HORIZON;
  E.RISK = RISK;
  E.DEFAULTS = { surge: 0, delay: 0, maxKm: 80, maxUnits: 500, z: 1.65, buffer: 7, review: 7, cycle: 14 };

  /* ------------------------------ helpers ------------------------------ */
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const mean = (a) => (a.length ? sum(a) / a.length : 0);
  const std = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(sum(a.map((v) => (v - m) ** 2)) / (a.length - 1)); };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const round1 = (v) => Math.round(v * 10) / 10;
  const indexBy = (arr, key = 'id') => arr.reduce((o, x) => { o[x[key]] = x; return o; }, {});
  const pct = (v) => Math.round(v * 100) + '%';
  const fmtDays = (d) => (isFinite(d) ? (d < 10 ? d.toFixed(1) : String(Math.round(d))) + ' days' : HORIZON + '+ days');
  const inrFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dateStr = (base, off) => dateFmt.format(new Date(base.getTime() + off * DAY_MS));
  E.math = { sum, mean, std, clamp };

  /** Standard normal CDF (Zelen & Severo approximation). */
  E.normCdf = function (x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp((-x * x) / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  };

  E.linreg = function (ys) {
    const n = ys.length, mx = (n - 1) / 2, my = mean(ys);
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { num += (i - mx) * (ys[i] - my); den += (i - mx) ** 2; }
    const slope = den ? num / den : 0;
    return { slope, intercept: my - slope * mx };
  };

  E.cumulative = function (f) { const c = [0]; for (const v of f) c.push(c[c.length - 1] + v); return c; };
  E.tailRate = function (cum) { const n = cum.length - 1; return n >= 14 ? (cum[n] - cum[n - 14]) / 14 : cum[n] / Math.max(1, n); };
  function cumAt(cum, d, tail) {
    const n = cum.length - 1;
    if (d <= 0) return 0;
    if (d >= n) return cum[n] + (d - n) * tail;
    const lo = Math.floor(d);
    return cum[lo] + (cum[lo + 1] - cum[lo]) * (d - lo);
  }

  /* ----------------------------- forecasting ----------------------------- */
  /**
   * Hybrid forecast: EWMA level blended with a 21-day regression, damped trend,
   * weekday seasonality (detrended ratios) and a residual-based uncertainty (sigma).
   * f[k] = expected demand on date (today + k).
   */
  E.buildForecast = function (history, today) {
    const n = history.length;
    let ew = mean(history.slice(0, 7));
    const resid = [];
    for (let i = 0; i < n; i++) {
      if (i >= n - 28) resid.push(history[i] - ew);
      ew = 0.25 * history[i] + 0.75 * ew;
    }
    const recent = history.slice(-21), lr = E.linreg(recent);
    const level = Math.max(0, 0.6 * ew + 0.4 * (lr.intercept + lr.slope * (recent.length - 1)));
    const slope = clamp(lr.slope, -0.04 * level, 0.04 * level);

    const todayWd = today.getUTCDay();
    const ratios = [[], [], [], [], [], [], []];
    for (let i = 0; i < n; i++) {
      const wd = (((todayWd - (n - i)) % 7) + 7) % 7;
      const ma = mean(history.slice(Math.max(0, i - 3), Math.min(n, i + 4)));
      if (ma > 0) ratios[wd].push(history[i] / ma);
    }
    let wdf = ratios.map((r) => (r.length ? mean(r) : 1));
    const wm = mean(wdf);
    wdf = wdf.map((v) => clamp(v / wm, 0.7, 1.3));

    const f = [];
    let damp = 0, pw = 1;
    for (let k = 0; k < HORIZON; k++) {
      pw *= PHI; damp += pw;
      f.push(Math.max(0, (level + slope * damp) * wdf[(todayWd + k) % 7]));
    }
    const sigma = Math.max(std(resid), 0.08 * level, 0.05);
    const prior = mean(history.slice(-28, -7));
    return { f, sigma, level, wdf, trendPct: prior > 0 ? mean(history.slice(-7)) / prior - 1 : 0, cv: level > 0 ? sigma / level : 0, meanNext14: mean(f.slice(0, 14)) };
  };

  E.scaleForecast = function (fc, k) {
    return Object.assign({}, fc, { f: fc.f.map((v) => v * k), sigma: fc.sigma * k, level: fc.level * k, meanNext14: fc.meanNext14 * k });
  };

  /** Day-by-day stock. proj is clamped at 0, raw is not (used to size shortfalls). */
  E.projectStock = function (f, stock, inbound) {
    const arr = new Map();
    inbound.forEach((i) => { const e = Math.max(0, Math.ceil(i.eta)); arr.set(e, (arr.get(e) || 0) + i.qty); });
    let cur = stock + (arr.get(0) || 0), raw = cur, stockoutDays = Infinity;
    const proj = [cur], rawArr = [raw];
    for (let k = 0; k < f.length; k++) {
      const d = f[k], a = arr.get(k + 1) || 0;
      if (stockoutDays === Infinity && d > 0 && cur - d <= 0) stockoutDays = k + cur / d;
      cur = Math.max(0, cur - d) + a;
      raw = raw - d + a;
      proj.push(cur); rawArr.push(raw);
    }
    return { proj, raw: rawArr, stockoutDays };
  };

  /** First-Expiry-First-Out simulation: how many units expire before forecast demand can consume them. */
  E.fefoWaste = function (batches, cum, tail) {
    const sorted = batches.slice().sort((a, b) => a.days - b.days);
    let consumed = 0, waste = 0;
    const per = sorted.map((b) => {
      const used = Math.min(b.qty, Math.max(0, cumAt(cum, b.days, tail) - consumed));
      consumed += used; waste += b.qty - used;
      return { qty: b.qty, days: b.days, consumed: used, waste: b.qty - used };
    });
    return { waste, per };
  };

  E.riskLevel = function (so, L, prob) {
    if (so <= L) return 'critical';
    if (so <= L + 4 || prob >= 0.35) return 'high';
    if (so <= L + 10 || prob >= 0.15) return 'medium';
    return 'low';
  };

  /** Full risk assessment of one stock line under a given stock / batches / inbound state. */
  E.assess = function (fc, stock, batches, inbound, med, st) {
    const L = med.leadDays + st.delay;
    const cum = E.cumulative(fc.f), tail = E.tailRate(cum);
    const sim = E.projectStock(fc.f, stock, inbound);
    const dL = cumAt(cum, L, tail);
    const sdL = Math.max(fc.sigma * Math.sqrt(L), 1e-6);
    const inL = sum(inbound.filter((i) => i.eta <= L).map((i) => i.qty));
    const prob = clamp(1 - E.normCdf((stock + inL - dL) / sdL), 0, 1);
    let minRaw = Infinity;
    for (let t = 0; t <= Math.min(L + st.buffer, HORIZON); t++) minRaw = Math.min(minRaw, sim.raw[t]);
    return {
      L, cum, tail, proj: sim.proj, stockoutDays: sim.stockoutDays, prob,
      rop: dL + st.z * sdL, shortfall: Math.max(0, -minRaw),
      level: E.riskLevel(sim.stockoutDays, L, prob),
      waste: E.fefoWaste(batches, cum, tail),
    };
  };

  /* ----------------------------- logistics ----------------------------- */
  function haversine(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function route(a, b) {
    const km = haversine(a, b) * ROAD_FACTOR, hours = km / SPEED_KMH + HANDLING_H;
    return { km, hours, etaDays: Math.max(1, Math.ceil(hours / 24)), cost: HANDLING_COST + km * COST_PER_KM };
  }

  /* ------------------------------ analysis ------------------------------ */
  const fcCache = new WeakMap();
  function baseForecast(p, today) {
    let f = fcCache.get(p);
    if (!f) { f = E.buildForecast(p.history, today); fcCache.set(p, f); }
    return f;
  }

  function buildPair(p, data, med, fac, st) {
    const fc = E.scaleForecast(baseForecast(p, data.today), 1 + st.surge);
    const batches = p.batches.map((b) => ({ qty: b.qty, days: b.days }));
    const stock = sum(batches.map((b) => b.qty));
    const inbound = data.onOrder.filter((o) => o.fid === p.fid && o.mid === p.mid).map((o) => ({ eta: o.eta, qty: o.qty }));
    const cur = E.assess(fc, stock, batches, inbound, med, st);
    const pair = { key: `${p.mid}@${p.fid}`, fid: p.fid, mid: p.mid, med, fac, history: p.history, fc, batches, stock, inbound, cur, in: [], out: [] };
    pair.need = cur.level !== 'low' ? Math.ceil(cur.shortfall) : 0;
    pair.donatable = cur.level === 'low' ? Math.max(0, Math.floor(stock - cur.rop)) : 0;
    pair.priority = RISK[cur.level] * 100 + med.criticality * 10 + Math.max(0, 30 - Math.min(30, cur.stockoutDays));
    pair.after = cur; pair.final = cur; pair.stockAfter = stock;
    return pair;
  }

  function blocker(d, r, rt, st) {
    if (r.med.coldChain && !(d.pair.fac.coldChain && r.fac.coldChain)) return 'cold-chain capability missing';
    if (rt.km > st.maxKm) return `${Math.round(rt.km)} km exceeds the ${st.maxKm} km transport limit`;
    if (rt.etaDays > r.cur.stockoutDays) return `ETA ${rt.etaDays} d is after the projected stock-out (${fmtDays(r.cur.stockoutDays)})`;
    return null;
  }
  function donorScore(d, r, rt, st) {
    const expiry = Math.min(1, d.pair.cur.waste.waste / Math.max(1, r.need)); // can this shipment rescue expiring stock?
    const prox = 1 - Math.min(1, rt.km / st.maxKm);
    const depth = Math.min(1, d.left / Math.max(1, r.need));
    return 0.5 * expiry + 0.3 * prox + 0.2 * depth;
  }
  /** Prefer near-expiry batches, but only what the recipient can consume before expiry (FEFO at recipient). */
  function pickBatches(d, qty, r, etaDays) {
    const rate = Math.max(r.fc.meanNext14, 0.01), picks = [];
    let allocated = 0, want = qty;
    for (const b of d.batches.filter((x) => x.left > 0).sort((a, b) => a.days - b.days)) {
      if (want <= 0) break;
      const usable = b.days - etaDays;
      if (usable <= 0) continue;
      const cap = Math.floor(rate * usable - r.stock - allocated);
      if (cap <= 0) continue;
      const q = Math.min(want, b.left, cap);
      picks.push({ batch: b, qty: q, days: b.days });
      allocated += q; want -= q;
    }
    return picks;
  }

  function planTransfers(pairs, st) {
    const proposals = [], unmet = [];
    [...new Set(pairs.map((p) => p.mid))].forEach((mid) => {
      const list = pairs.filter((p) => p.mid === mid);
      const donors = list.filter((p) => p.donatable > 0).map((p) => ({ pair: p, left: p.donatable, batches: p.batches.map((b) => ({ days: b.days, left: b.qty })) }));
      list.filter((p) => p.need > 0).sort((a, b) => b.priority - a.priority).forEach((r) => {
        if (r.need < MIN_TRANSFER) { unmet.push({ pair: r, qty: r.need, reason: 'below minimum transfer size; covered by procurement' }); return; }
        let remaining = r.need;
        const rejected = [], feasible = [];
        donors.forEach((d) => {
          if (d.left <= 0) return;
          const rt = route(d.pair.fac, r.fac), why = blocker(d, r, rt, st);
          if (why) rejected.push({ fac: d.pair.fac, reason: why });
          else feasible.push({ d, rt, score: donorScore(d, r, rt, st) });
        });
        feasible.sort((a, b) => b.score - a.score);
        for (const c of feasible) {
          if (remaining <= 0) break;
          const picks = pickBatches(c.d, Math.min(remaining, c.d.left, st.maxUnits), r, c.rt.etaDays);
          const qty = sum(picks.map((x) => x.qty));
          if (qty < MIN_TRANSFER) { rejected.push({ fac: c.d.pair.fac, reason: 'no batch can be consumed before expiry at the recipient' }); continue; }
          picks.forEach((x) => { x.batch.left -= x.qty; });
          c.d.left -= qty; remaining -= qty;
          proposals.push({
            id: `T-${mid}-${c.d.pair.fid}-${r.fid}-${qty}`, mid, med: r.med,
            from: c.d.pair.fac, to: r.fac, fromKey: c.d.pair.key, toKey: r.key, qty,
            picks: picks.map((x) => ({ qty: x.qty, days: x.days })),
            km: c.rt.km, hours: c.rt.hours, etaDays: c.rt.etaDays, cost: c.rt.cost,
            score: c.score, priority: r.priority, rejected,
          });
        }
        if (remaining > 0) unmet.push({ pair: r, qty: remaining, reason: rejected.length ? rejected.map((x) => `${x.fac.name}: ${x.reason}`).join('; ') : 'no donor with a safe surplus' });
      });
    });
    proposals.sort((a, b) => b.priority - a.priority);
    return { proposals, unmet };
  }

  function applyTransfers(pairs, plan, st) {
    const byKey = indexBy(pairs, 'key');
    plan.proposals.forEach((t) => { byKey[t.fromKey].out.push(t); byKey[t.toKey].in.push(t); });
    pairs.forEach((p) => {
      const batches = p.batches.map((b) => ({ qty: b.qty, days: b.days }));
      p.out.forEach((t) => t.picks.forEach((pk) => { const b = batches.find((x) => x.days === pk.days); if (b) b.qty -= pk.qty; }));
      const outQty = sum(p.out.map((t) => t.qty)), inQty = sum(p.in.map((t) => t.qty));
      p.in.forEach((t) => t.picks.forEach((pk) => batches.push({ qty: pk.qty, days: pk.days })));
      p.afterArgs = { stock: p.stock - outQty, batches, inbound: p.inbound.concat(p.in.map((t) => ({ eta: t.etaDays, qty: t.qty }))) };
      p.stockAfter = p.afterArgs.stock + inQty;
      p.after = p.in.length || p.out.length ? E.assess(p.fc, p.afterArgs.stock, batches, p.afterArgs.inbound, p.med, st) : p.cur;
    });
    plan.proposals.forEach((t) => {
      const r = byKey[t.toKey], d = byKey[t.fromKey];
      const donorStockAfter = d.afterArgs.stock;
      t.impact = {
        recipientBefore: r.cur.stockoutDays, recipientAfter: r.after.stockoutDays,
        donorWasteBefore: d.cur.waste.waste, donorWasteAfter: d.after.waste.waste,
        donorStockAfter, donorRop: d.cur.rop,
      };
      t.checks = [
        { ok: donorStockAfter + 1e-9 >= d.cur.rop, label: 'Donor keeps its reorder-point reserve', detail: `${Math.round(donorStockAfter)} units remain vs reserve ${Math.ceil(d.cur.rop)}` },
        { ok: t.etaDays <= r.cur.stockoutDays, label: 'Arrives before projected stock-out', detail: `ETA ${t.etaDays} d vs stock-out in ${fmtDays(r.cur.stockoutDays)}` },
        { ok: t.km <= st.maxKm, label: 'Within transport limit', detail: `${Math.round(t.km)} km ≤ ${st.maxKm} km` },
        { ok: !t.med.coldChain || (t.from.coldChain && t.to.coldChain), label: t.med.coldChain ? 'Cold-chain handled at both ends' : 'Storage compatible (ambient)', detail: t.med.coldChain ? 'Both sites have cold storage' : 'No special handling required' },
        { ok: true, label: 'Recipient can use it before expiry', detail: `earliest batch expires in ${Math.min(...t.picks.map((x) => x.days))} d; recipient demand ≈ ${round1(r.fc.meanNext14)}/day` },
      ];
    });
  }

  function planProcurement(pairs, st) {
    const rows = [];
    pairs.forEach((p) => {
      const a = p.after, L = a.L;
      const t = a.proj.findIndex((v) => v <= a.rop);
      p.final = a;
      if (t < 0 || t > st.review) return;
      const arrival = Math.min(a.proj.length - 1, t + L);
      const upTo = a.rop + st.cycle * p.fc.meanNext14;
      const qty = Math.ceil(Math.max(0, upTo - a.proj[arrival]) / p.med.pack) * p.med.pack;
      if (qty <= 0) return;
      p.final = E.assess(p.fc, p.afterArgs.stock, p.afterArgs.batches, p.afterArgs.inbound.concat([{ eta: t + L, qty }]), p.med, st);
      rows.push({
        key: p.key, pair: p, med: p.med, fac: p.fac, qty, orderDay: t, arrivalDay: t + L, cost: qty * p.med.unitCost,
        rop: a.rop, upTo, position: p.stockAfter, gapDays: Math.max(0, t + L - a.stockoutDays),
        urgency: t === 0 && RISK[p.cur.level] >= 2 ? 'expedite' : t === 0 ? 'now' : 'plan',
      });
    });
    return rows.sort((a, b) => b.pair.priority - a.pair.priority || a.orderDay - b.orderDay);
  }

  function summarize(an) {
    const P = an.pairs, risky = (lv) => RISK[lv] >= 2;
    const before = P.filter((p) => risky(p.cur.level)), after = P.filter((p) => risky(p.final.level));
    const wb = sum(P.map((p) => p.cur.waste.waste * p.med.unitCost)), wa = sum(P.map((p) => p.final.waste.waste * p.med.unitCost));
    return {
      atRiskBefore: before.length, atRiskAfter: after.length,
      prevented: before.filter((p) => !risky(p.final.level)).length,
      critical: P.filter((p) => p.cur.level === 'critical').length,
      unitsMoved: sum(an.transfers.map((t) => t.qty)), transportCost: sum(an.transfers.map((t) => t.cost)),
      wasteUnitsBefore: sum(P.map((p) => p.cur.waste.waste)),
      wasteValueBefore: wb, wasteValueAfter: wa, wasteAvoidedValue: Math.max(0, wb - wa),
      procurementSpend: sum(an.procurement.map((r) => r.cost)),
    };
  }

  /** Main entry point. */
  E.analyze = function (data, opts) {
    const st = Object.assign({}, E.DEFAULTS, opts);
    const meds = indexBy(data.medicines), facs = indexBy(data.facilities);
    const pairs = data.pairs.map((p) => buildPair(p, data, meds[p.mid], facs[p.fid], st));
    const plan = planTransfers(pairs, st);
    applyTransfers(pairs, plan, st);
    const procurement = planProcurement(pairs, st);
    const an = { settings: st, today: data.today, medicines: data.medicines, facilities: data.facilities, pairs, byKey: indexBy(pairs, 'key'), transfers: plan.proposals, unmet: plan.unmet, procurement };
    an.kpis = summarize(an);
    return an;
  };

  E.worstLevel = function (an, fid, which) {
    let w = 'low';
    an.pairs.forEach((p) => { if (p.fid === fid && RISK[p[which || 'cur'].level] > RISK[w]) w = p[which || 'cur'].level; });
    return w;
  };

  /* ------------------------- explainable AI layer ------------------------- */
  E.explain = function (an, p) {
    const st = an.settings, c = p.cur, L = c.L, so = c.stockoutDays, med = p.med;
    const peers = an.pairs.filter((q) => q.mid === p.mid && q.key !== p.key);
    const row = an.procurement.find((r) => r.key === p.key);
    const waste = c.waste.waste;
    let headline;
    if (c.level === 'low') {
      headline = `${p.fac.name} has ${fmtDays(so)} of ${med.name}: healthy${waste >= 1 ? `, but ~${Math.round(waste)} units are forecast to expire unused, so it is a redistribution candidate` : ''}.`;
    } else if (isFinite(so)) {
      headline = `${p.fac.name} is projected to run out of ${med.name} in ${fmtDays(so)} (${dateStr(an.today, Math.floor(so))}); ${so <= L ? `a new order placed today would arrive ${round1(L - so)} days too late` : `resupply takes ${L} days, leaving little margin`}.`;
    } else {
      headline = `${p.fac.name} faces a ${pct(c.prob)} chance of running out of ${med.name} before resupply (${L} days).`;
    }
    const drivers = [];
    drivers.push(`Stock ${Math.round(p.stock)} ${med.unit} vs forecast demand ${round1(p.fc.meanNext14)}/day gives ${fmtDays(so)} of cover; resupply lead time is ${L} days${st.delay ? ` (includes +${st.delay} d supplier delay)` : ''}.`);
    if (p.fc.trendPct >= 0.1) drivers.push(`Demand is rising: last 7 days are ${pct(p.fc.trendPct)} above the previous three weeks.`);
    else if (p.fc.trendPct <= -0.1) drivers.push(`Demand is falling: last 7 days are ${pct(-p.fc.trendPct)} below the previous three weeks.`);
    if (p.fc.cv >= 0.25) drivers.push(`High day-to-day variability (CV ${pct(p.fc.cv)}) widens the uncertainty band.`);
    if (c.level !== 'low') drivers.push(`${pct(c.prob)} probability of stock-out before an order placed today could arrive.`);
    if (p.inbound.length) {
      const i = p.inbound[0];
      drivers.push(`Inbound order of ${i.qty} units arrives in ${i.eta} d${isFinite(so) && i.eta > so ? ', which is too late to prevent the stock-out' : ''}.`);
    } else if (c.level !== 'low') drivers.push('No purchase order is currently in transit.');
    if (st.surge) drivers.push(`Scenario applied: demand surge of +${pct(st.surge)}.`);
    if (c.level !== 'low') {
      peers.filter((q) => q.donatable > 0).sort((a, b) => b.donatable - a.donatable).slice(0, 3).forEach((q) =>
        drivers.push(`${q.fac.name} holds ${Math.round(q.stock)} units (${fmtDays(q.cur.stockoutDays)} of cover${q.cur.waste.waste >= 1 ? `, ~${Math.round(q.cur.waste.waste)} at expiry risk` : ''}).`));
      const others = peers.filter((q) => q.cur.level !== 'low').map((q) => q.fac.name);
      if (others.length) drivers.push(`Also at risk for ${med.code}: ${others.join(', ')}.`);
    } else if (waste >= 1) {
      const b = c.waste.per.find((x) => x.waste >= 0.5);
      if (b) drivers.push(`Batch expiring in ${b.days} d: forecast demand consumes only ${Math.round(b.consumed)} of ${b.qty} units.`);
    }
    const actions = [];
    p.in.forEach((t) => actions.push(`Request ${t.qty} units from ${t.from.name}: ${Math.round(t.km)} km, arrives in ~${t.etaDays} d.`));
    p.out.forEach((t) => actions.push(`Release ${t.qty} units to ${t.to.name}, drawing from the batch expiring in ${t.picks[0].days} d (FEFO).`));
    if (row) actions.push(`Purchase ${row.qty} ${med.unit} ${row.orderDay === 0 ? 'now' : 'by ' + dateStr(an.today, row.orderDay)} (≈ ${inrFmt.format(row.cost)}).`);
    const u = an.unmet.find((x) => x.pair.key === p.key);
    if (u) actions.push(`${u.qty} units cannot be covered by transfer (${u.reason}); use purchase or emergency order.`);
    if (!actions.length) actions.push('No action needed. Keep dispensing first-expiry-first-out and monitor.');
    return { headline, drivers, actions };
  };

  E.rationale = function (an, t) {
    const r = an.byKey[t.toKey], d = an.byKey[t.fromKey], im = t.impact;
    return `${t.to.name} would run out of ${t.med.name} in ${fmtDays(im.recipientBefore)} (resupply takes ${r.cur.L} d). ${t.from.name} holds ${Math.round(d.stock)} units (${fmtDays(d.cur.stockoutDays)} of cover)` +
      `${im.donorWasteBefore >= 1 ? ` with ~${Math.round(im.donorWasteBefore)} units forecast to expire unused` : ''}. Shipping from the batch expiring in ${Math.min(...t.picks.map((x) => x.days))} d secures ${t.to.name} for ${fmtDays(im.recipientAfter)}` +
      `${im.donorWasteBefore >= 1 ? ` and cuts ${t.from.name}'s expiry waste from ${Math.round(im.donorWasteBefore)} to ${Math.round(im.donorWasteAfter)} units` : ''}.`;
  };

  E.briefing = function (an) {
    const k = an.kpis, out = [];
    out.push(`${k.critical} critical and ${k.atRiskBefore - k.critical} high-risk stock lines detected; ${k.atRiskAfter} remain after the recommended plan.`);
    const top = an.pairs.filter((p) => p.cur.level !== 'low').sort((a, b) => b.priority - a.priority)[0];
    if (top) out.push(E.explain(an, top).headline);
    out.push(`${an.transfers.length} transfer proposals move ${Math.round(k.unitsMoved)} units, avoiding ${inrFmt.format(k.wasteAvoidedValue)} of expiry waste (transport ≈ ${inrFmt.format(k.transportCost)}).`);
    out.push(`${an.procurement.length} purchase lines (≈ ${inrFmt.format(k.procurementSpend)}) cover the remaining demand, sized from lead time, trend and variability.`);
    return out;
  };

  /** Rule-based natural-language analyst. Input is length-limited and only matched, never executed or rendered as HTML. */
  E.answer = function (an, query) {
    const q = String(query == null ? '' : query).toLowerCase().slice(0, 200);
    const med = an.medicines.find((m) => q.includes(m.code.toLowerCase()) || m.aliases.some((a) => q.includes(a)));
    const fac = an.facilities.find((f) => new RegExp('\\bfacility ' + f.id.toLowerCase() + '\\b').test(q) || q.includes(f.place.toLowerCase()));
    const scope = an.pairs.filter((p) => (!med || p.mid === med.id) && (!fac || p.fid === fac.id));
    const has = (re) => re.test(q);
    const nm = (p) => `${p.fac.name} · ${p.med.code}`;
    const label = [med && med.name, fac && fac.name].filter(Boolean).join(' @ ') || 'the whole network';
    const none = ['Nothing matching in this scope; the network looks healthy here.'];
    let title, bullets, key = null;

    if (has(/\bwhy\b|explain|reason/) && med && fac && an.byKey[`${med.id}@${fac.id}`]) {
      const p = an.byKey[`${med.id}@${fac.id}`], ex = E.explain(an, p);
      title = `Why: ${nm(p)}`; bullets = [ex.headline].concat(ex.drivers, ex.actions); key = p.key;
    } else if (has(/expir|wast|shelf/)) {
      title = `Expiry exposure for ${label}`;
      bullets = scope.flatMap((p) => p.cur.waste.per.filter((b) => b.waste >= 0.5).map((b) => ({ p, b }))).sort((a, b) => b.b.waste * b.p.med.unitCost - a.b.waste * a.p.med.unitCost)
        .map(({ p, b }) => `${nm(p)}: ~${Math.round(b.waste)} of ${b.qty} units expire in ${b.days} d (${inrFmt.format(b.waste * p.med.unitCost)}).`);
    } else if (has(/transfer|redistribut|surplus|move|send|donor/)) {
      title = `Redistribution proposals for ${label}`;
      bullets = an.transfers.filter((t) => (!med || t.mid === med.id) && (!fac || t.from.id === fac.id || t.to.id === fac.id))
        .map((t) => `Move ${t.qty} × ${t.med.name}: ${t.from.name} → ${t.to.name} (${Math.round(t.km)} km, ETA ${t.etaDays} d).`);
    } else if (has(/order|procure|purchas|buy|replenish|reorder/)) {
      title = `Procurement plan for ${label}`;
      bullets = an.procurement.filter((r) => scope.includes(r.pair)).map((r) => `${nm(r.pair)}: order ${r.qty} ${r.med.unit} ${r.orderDay === 0 ? 'now' : 'by ' + dateStr(an.today, r.orderDay)} (≈ ${inrFmt.format(r.cost)}).`);
    } else if (has(/run out|shortage|stock.?out|risk|low|critical|days|cover|affect/)) {
      title = `Stock-out risk for ${label}`;
      bullets = scope.filter((p) => p.cur.level !== 'low').sort((a, b) => b.priority - a.priority)
        .map((p) => `${nm(p)}: ${p.cur.level.toUpperCase()}, out in ${fmtDays(p.cur.stockoutDays)}, lead time ${p.cur.L} d, ${pct(p.cur.prob)} stock-out probability.`);
    } else {
      title = 'Executive briefing';
      bullets = E.briefing(an).concat(['Try: "Which facilities will run out of Medicine X?", "What is expiring soon?", "Why is Facility A at risk for Medicine X?"']);
    }
    return { title, bullets: bullets.length ? bullets : none, key };
  };
})(window);
