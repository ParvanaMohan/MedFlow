/* data.js — deterministic simulated supply-chain network (no network calls). */
(function (g) {
  'use strict';
  const MSI = (g.MSI = g.MSI || {});

  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const HISTORY_DAYS = 60;
  const CV = 0.2; // day-to-day noise
  const WEEKDAY = [0.85, 1.08, 1.05, 1.02, 1.0, 1.0, 0.95]; // Sun..Sat demand shape

  const facilities = [
    { id: 'A', name: 'Facility A', place: 'Community Health Centre', lat: 10.0, lng: 76.3, coldChain: false },
    { id: 'B', name: 'Facility B', place: 'District Hospital', lat: 10.12, lng: 76.42, coldChain: true },
    { id: 'C', name: 'Facility C', place: 'Taluk Hospital', lat: 9.9, lng: 76.25, coldChain: true },
    { id: 'D', name: 'Facility D', place: 'Primary Health Centre', lat: 10.25, lng: 76.2, coldChain: false },
    { id: 'E', name: 'Facility E', place: 'Medical College Pharmacy', lat: 9.95, lng: 76.55, coldChain: true },
  ];

  const medicines = [
    { id: 'X', code: 'Medicine X', name: 'Amoxicillin 500 mg', unit: 'packs', leadDays: 5, unitCost: 42, criticality: 3, coldChain: false, pack: 10, aliases: ['amoxicillin', 'med x'] },
    { id: 'Y', code: 'Medicine Y', name: 'Metformin 500 mg', unit: 'packs', leadDays: 4, unitCost: 18, criticality: 2, coldChain: false, pack: 10, aliases: ['metformin', 'med y'] },
    { id: 'Z', code: 'Medicine Z', name: 'ORS sachets', unit: 'sachets', leadDays: 3, unitCost: 8, criticality: 3, coldChain: false, pack: 25, aliases: ['ors', 'oral rehydration', 'med z'] },
    { id: 'INS', code: 'Insulin', name: 'Insulin glargine', unit: 'vials', leadDays: 7, unitCost: 640, criticality: 4, coldChain: true, pack: 5, aliases: ['insulin', 'glargine'] },
    { id: 'OXY', code: 'Oxytocin', name: 'Oxytocin 10 IU inj', unit: 'ampoules', leadDays: 6, unitCost: 55, criticality: 4, coldChain: true, pack: 10, aliases: ['oxytocin'] },
    { id: 'SAL', code: 'Salbutamol', name: 'Salbutamol inhaler', unit: 'inhalers', leadDays: 5, unitCost: 95, criticality: 3, coldChain: false, pack: 5, aliases: ['salbutamol', 'inhaler'] },
    { id: 'CEF', code: 'Ceftriaxone', name: 'Ceftriaxone 1 g inj', unit: 'vials', leadDays: 5, unitCost: 38, criticality: 3, coldChain: false, pack: 10, aliases: ['ceftriaxone'] },
    { id: 'PCM', code: 'Paracetamol', name: 'Paracetamol 500 mg', unit: 'strips', leadDays: 3, unitCost: 5, criticality: 2, coldChain: false, pack: 100, aliases: ['paracetamol'] },
  ];

  // inventory[medicine][facility] = { d: current daily demand, t: demand change over last 4 weeks,
  //                                   b: batches as [quantity, days until expiry] }
  const inventory = {
    // Reference scenario from the brief: A/B/C × X/Y/Z = 5/100/20, 80/10/15, 20/15/120
    X: { A: { d: 1.3, t: 0.35, b: [[5, 200]] }, B: { d: 2.0, t: -0.05, b: [[60, 22], [40, 240]] }, C: { d: 1.0, t: 0, b: [[20, 150]] },
         D: { d: 1.8, t: 0.12, b: [[14, 120]] }, E: { d: 3.5, t: 0.02, b: [[30, 35], [30, 300]] } },
    Y: { A: { d: 1.2, t: -0.1, b: [[60, 40], [20, 300]] }, B: { d: 2.5, t: 0.25, b: [[10, 180]] }, C: { d: 1.5, t: 0.05, b: [[15, 160]] },
         D: { d: 2.0, t: 0, b: [[40, 200]] }, E: { d: 3.0, t: 0.03, b: [[55, 250]] } },
    Z: { A: { d: 4, t: 0.3, b: [[20, 300]] }, B: { d: 3, t: 0.15, b: [[15, 260]] }, C: { d: 3.5, t: -0.1, b: [[90, 20], [30, 200]] },
         D: { d: 2, t: 0, b: [[30, 240]] }, E: { d: 5, t: 0.1, b: [[45, 280]] } },
    INS: { B: { d: 1.1, t: 0.1, b: [[12, 150]] }, C: { d: 0.6, t: 0, b: [[20, 25], [10, 200]] }, E: { d: 1.8, t: 0.05, b: [[25, 180]] } },
    OXY: { B: { d: 3, t: 0.05, b: [[40, 140]] }, C: { d: 1.0, t: 0, b: [[30, 28], [25, 200]] }, E: { d: 2.2, t: 0.2, b: [[8, 120]] } },
    SAL: { A: { d: 0.9, t: 0, b: [[18, 150]] }, B: { d: 1.4, t: 0.2, b: [[6, 200]] }, C: { d: 0.7, t: -0.05, b: [[35, 220]] },
           D: { d: 0.5, t: 0, b: [[10, 160]] }, E: { d: 1.6, t: 0.1, b: [[22, 210]] } },
    CEF: { A: { d: 6, t: 0.05, b: [[110, 120]] }, B: { d: 9, t: 0, b: [[120, 30], [80, 180]] }, C: { d: 5, t: 0.1, b: [[25, 160]] },
           D: { d: 4.5, t: 0, b: [[60, 170]] }, E: { d: 10, t: 0.08, b: [[140, 200]] } },
    PCM: { A: { d: 40, t: 0.03, b: [[500, 260]] }, B: { d: 55, t: 0, b: [[900, 15], [300, 300]] }, C: { d: 30, t: 0.2, b: [[150, 240]] },
           D: { d: 25, t: 0, b: [[300, 200]] }, E: { d: 60, t: 0.05, b: [[700, 270]] } },
  };

  // Purchase orders already in transit: eta = days from today.
  const onOrder = [
    { fid: 'C', mid: 'CEF', qty: 60, eta: 3 },
    { fid: 'E', mid: 'OXY', qty: 20, eta: 9 },
    { fid: 'D', mid: 'PCM', qty: 300, eta: 4 },
  ];

  /* ---- seeded PRNG so the demo is identical on every machine ---- */
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(rnd) {
    const u1 = Math.max(rnd(), 1e-9), u2 = rnd();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }

  /** 60 days of consumption ending yesterday. Level drifts by `trend` per 28 days and ends at `d`. */
  function makeHistory(key, d, trend) {
    const rnd = mulberry32(hashSeed(key));
    const todayWd = today.getUTCDay();
    const out = [];
    for (let k = 0; k < HISTORY_DAYS; k++) {
      const i = k - (HISTORY_DAYS - 1); // 0 = yesterday
      const level = Math.max(0.3 * d, d * (1 + (trend * i) / 28));
      const wd = (((todayWd - (HISTORY_DAYS - k)) % 7) + 7) % 7;
      out.push(Math.round(Math.max(0, level * WEEKDAY[wd] * (1 + CV * gauss(rnd))) * 10) / 10);
    }
    return out;
  }

  const pairs = [];
  Object.keys(inventory).forEach((mid) =>
    Object.keys(inventory[mid]).forEach((fid) => {
      const e = inventory[mid][fid];
      pairs.push({
        mid, fid,
        batches: e.b.map(([qty, days]) => ({ qty, days })),
        history: makeHistory(mid + fid, e.d, e.t),
      });
    })
  );

  MSI.data = { today, facilities, medicines, pairs, onOrder };
})(window);
