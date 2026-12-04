// Derived, render-ready IndiaCiv world built from data/world.json + cities + resources.
import { makeGrid, hash01 } from "./hex.js";
import { createMapProjection } from "./geo.js";
import { V1_TERRAIN, resolveTables, elevColor, OCEAN_DEEP } from "./terrain.js";
import { css, mix, shade, desaturate, rampColor, parseHex, STATE_PALETTE, zoneRGB } from "./color.js";

export const WATER = -1;
export const FOREIGN = -2;

const PCT_COVER = { forest: 3, crop: 7, pasture: 6, grass: 5, shrub: 4, wetland: 8, developed: 9 };

function ringSearch(grid, start, maxRings = 6) {
  const out = [{ ring: 0, cell: start }];
  const seen = new Set([start]);
  let frontier = [start];
  for (let ring = 1; ring <= maxRings; ring++) {
    const next = [];
    for (const c of frontier) {
      for (const n of grid.neighbours ? grid.neighbours(c) : hexNeighbours(grid, c)) {
        if (n >= 0 && !seen.has(n)) {
          seen.add(n);
          next.push(n);
          out.push({ ring, cell: n });
        }
      }
    }
    frontier = next;
  }
  return out;
}

function hexNeighbours(grid, i) {
  const out = [];
  for (let d = 0; d < 6; d++) {
    const n = grid.neighbour(i, d);
    if (n >= 0) out.push(n);
  }
  return out;
}

function snapToLandCell(grid, owner, x, y, preferredStateIdx, taken = null) {
  const c0 = grid.cellAt(x, y);
  const start = c0 >= 0 ? c0 : Math.min(grid.size - 1, Math.max(0, Math.round(y / grid.H) * grid.cols + Math.round(x / grid.W)));
  const candidates = ringSearch(grid, start, 8);
  let bestSameFree = -1, bestSameAny = -1, bestIndFree = -1, bestIndAny = -1;
  let dSameFree = Infinity, dSameAny = Infinity, dIndFree = Infinity, dIndAny = Infinity;
  for (const { cell } of candidates) {
    const o = owner[cell];
    if (!(o >= 0)) continue;
    const d = Math.hypot(grid.cx(cell) - x, grid.cy(cell) - y);
    const free = !taken || !taken.has(cell);
    if (o === preferredStateIdx) {
      if (free && d < dSameFree) { dSameFree = d; bestSameFree = cell; }
      if (d < dSameAny) { dSameAny = d; bestSameAny = cell; }
    }
    if (free && d < dIndFree) { dIndFree = d; bestIndFree = cell; }
    if (d < dIndAny) { dIndAny = d; bestIndAny = cell; }
  }
  if (bestSameFree >= 0) return bestSameFree;
  if (bestIndFree >= 0 && dIndFree < grid.R * 2.2) return bestIndFree;
  if (bestSameAny >= 0) return bestSameAny;
  return bestIndAny;
}

export function prepareWorld(world, cities, extras = {}) {
  const grid = makeGrid(world.grid);
  const n = grid.size;
  const { owner, elev } = world;
  const v2 = Array.isArray(world.water);
  const proj = world.projection ? createMapProjection(world.projection) : null;

  const water = v2 ? world.water : world.terrain.map((t) => V1_TERRAIN[t]?.water || 0);
  const relief = Array.isArray(world.relief) ? world.relief : (world.terrain || []).map((t) => V1_TERRAIN[t]?.relief || 0);
  const cover = Array.isArray(world.cover) ? world.cover : new Array(n).fill(0);
  const pct = world.pct && typeof world.pct === "object" ? world.pct : null;
  const tables = resolveTables(world.tables);

  // Hill-shading from northwest
  const shadeK = new Float32Array(n);
  const e = (j, fallback) => (j < 0 || water[j] ? fallback : elev[j]);
  for (let i = 0; i < n; i++) {
    if (water[i]) continue;
    const z = elev[i];
    const dzx = e(grid.neighbour(i, 0), z) - e(grid.neighbour(i, 3), z);
    const north = (e(grid.neighbour(i, 4), z) + e(grid.neighbour(i, 5), z)) / 2;
    const south = (e(grid.neighbour(i, 1), z) + e(grid.neighbour(i, 2), z)) / 2;
    const illum = dzx / (2 * grid.W) + (south - north) / (3 * grid.R);
    shadeK[i] = Math.max(-0.32, Math.min(0.32, illum * 0.03));
  }

  // State lookup helpers
  const stateByCode = new Map();
  const stateByAbbr = new Map();
  world.states.forEach((st, idx) => {
    if (st.code) stateByCode.set(st.code, idx);
    if (st.abbr) stateByAbbr.set(st.abbr, idx);
  });

  // State border colours: greedy graph colouring so neighbouring states differ
  const nStates = world.states.length;
  const adj = Array.from({ length: nStates }, () => new Set());
  for (let i = 0; i < n; i++) {
    if (owner[i] < 0) continue;
    for (let d = 0; d < 3; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && owner[j] >= 0 && owner[j] !== owner[i]) {
        adj[owner[i]].add(owner[j]);
        adj[owner[j]].add(owner[i]);
      }
    }
  }
  const stateColor = new Array(nStates);
  const order = [...Array(nStates).keys()].sort((a, b) => adj[b].size - adj[a].size);
  for (const s of order) {
    const used = new Set([...adj[s]].map((t) => stateColor[t]).filter(Boolean));
    let k = (s * 5) % STATE_PALETTE.length;
    for (let m = 0; m < STATE_PALETTE.length && used.has(STATE_PALETTE[k]); m++) k = (k + 1) % STATE_PALETTE.length;
    stateColor[s] = STATE_PALETTE[k];
  }

  // Border segments
  const bands = new Map();
  const stateLines = [], nationLines = [], coastLines = [];
  const INSET = 0.16;
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o < 0) continue;
    const cx = grid.cx(i), cy = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      const oj = j < 0 ? WATER : owner[j];
      if (oj === o) continue;
      const [ax, ay] = grid.corners[d];
      const [bx, by] = grid.corners[(d + 1) % 6];
      const seg = [cx + ax, cy + ay, cx + bx, cy + by];
      if (!bands.has(o)) bands.set(o, []);
      bands.get(o).push(...seg, cx + ax * (1 - INSET), cy + ay * (1 - INSET), cx + bx * (1 - INSET), cy + by * (1 - INSET));
      if (oj >= 0) { if (j > i) stateLines.push(...seg); }
      else if (oj === FOREIGN) nationLines.push(...seg);
      else coastLines.push(...seg);
    }
  }
  const foreignCoast = [];
  for (let i = 0; i < n; i++) {
    if (owner[i] !== FOREIGN) continue;
    const cx = grid.cx(i), cy = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0 || owner[j] !== WATER) continue;
      const [ax, ay] = grid.corners[d];
      const [bx, by] = grid.corners[(d + 1) % 6];
      foreignCoast.push(cx + ax, cy + ay, cx + bx, cy + by);
    }
  }

  // Project cities from WGS84 lat/lon → map km & unique hex cells
  const cityByCell = new Map();
  for (const c of cities || []) {
    if (proj && Number.isFinite(c.lon) && Number.isFinite(c.lat)) {
      const [x, y] = proj.forward(c.lon, c.lat);
      c.x = x;
      c.y = y;
    }
    const stIdx = stateByCode.get(c.stateCode) ?? stateByAbbr.get(c.abbr) ?? -1;
    if (c.cell == null && Number.isFinite(c.x) && Number.isFinite(c.y)) {
      c.cell = snapToLandCell(grid, owner, c.x, c.y, stIdx, cityByCell);
    }
    if (c.cell != null && c.cell >= 0 && !cityByCell.has(c.cell)) {
      cityByCell.set(c.cell, c);
    }
    c.states = c.states || (c.abbr ? [c.abbr] : []);
    c.zoneColor = zoneRGB(c.zone || world.states[stIdx]?.zone);
  }

  // Project island inset callout frames into map km
  const insets = (world.insets || []).map((ins) => {
    if (!proj || !ins.bbox_ll) return ins;
    const { lon0, lat0, lon1, lat1 } = ins.bbox_ll;
    const pts = [
      proj.forward(lon0, lat0),
      proj.forward(lon1, lat0),
      proj.forward(lon1, lat1),
      proj.forward(lon0, lat1),
    ];
    return {
      ...ins,
      x0: Math.min(...pts.map((p) => p[0])),
      x1: Math.max(...pts.map((p) => p[0])),
      y0: Math.min(...pts.map((p) => p[1])),
      y1: Math.max(...pts.map((p) => p[1])),
    };
  });

  const prepared = {
    raw: world, version: v2 ? 2 : 1, proj, grid, water, relief, cover, pct, tables, shadeK,
    stateColor, stateByCode, stateByAbbr, bands, stateLines, nationLines, coastLines, foreignCoast,
    cityByCell, insets, coverRGB: null, waterRGB: null, stateLabels: null,
    resources: null, terrainColors: null, colors: null, rgb: null, dim: null,
  };
  prepared.coverRGB = tables.cover.reduce((a, t) => ((a[t.id] = t.color ? parseHex(t.color) : null), a), []);
  prepared.waterRGB = tables.water.reduce((a, t) => ((a[t.id] = t.color ? parseHex(t.color) : null), a), []);
  prepared.terrainColors = terrainColors(prepared);
  prepared.stateLabels = computeStateLabels(prepared, cities || []);
  prepared.resources = prepareResources(extras.resources, prepared);
  return prepared;
}

export const isCapital = (city) => !!(city?.isNationalCapital || city?.capital);

// --- tile colours ---------------------------------------------------------------------------------------------

function landRGB(w, i) {
  const { elev } = w.raw;
  const cv = w.cover[i];
  let c = cv > 0 && w.coverRGB[cv] ? w.coverRGB[cv] : elevColor(elev[i]);
  if (cv > 0 && w.pct) {
    let tot = 0, r = 0, g = 0, b = 0;
    for (const [key, id] of Object.entries(PCT_COVER)) {
      const p = w.pct[key]?.[i] || 0;
      const col = w.coverRGB[id];
      if (!p || !col) continue;
      tot += p; r += col[0] * p; g += col[1] * p; b += col[2] * p;
    }
    if (tot > 0) c = mix(c, [r / tot, g / tot, b / tot], 0.3);
  }
  if (cv > 0) {
    const t = Math.max(0, Math.min(1, (elev[i] - 300) / 3600));
    c = mix(c, [176, 160, 128], t * 0.28);
  }
  const rel = w.relief[i];
  if (rel >= 2) c = mix(c, rel === 3 ? [216, 222, 228] : [132, 120, 106], rel === 3 ? 0.52 : 0.32);
  else if (rel === 1) c = shade(c, -0.05);
  return c;
}

function terrainRGB(w, i) {
  const { elev, owner } = w.raw;
  const wt = w.water[i];
  if (wt) {
    const base = w.waterRGB[wt] || w.waterRGB[1];
    if (wt === 1) return mix(base, OCEAN_DEEP, Math.min(1, Math.max(0, -elev[i] / 4000)));
    if (wt === 2) return shade(base, Math.max(-0.08, Math.min(0.06, (elev[i] + 100) / 1500)));
    return base;
  }
  let c = landRGB(w, i);
  c = shade(c, (hash01(i, 7) - 0.5) * 0.08 + w.shadeK[i]);
  if (owner[i] === FOREIGN) c = mix(shade(desaturate(c, 0.65), -0.32), [68, 80, 94], 0.28);
  return c;
}

export function terrainColors(w) {
  const rgb = [];
  for (let i = 0; i < w.grid.size; i++) rgb.push(terrainRGB(w, i));
  return rgb;
}

const NO_DATA = parseHex("#55534d");
const DIM_RGB = [36, 42, 52];

export function lensScale(lens) {
  const [d0, d1] = lens.domain || [0, 1];
  if (lens.scale === "log") {
    const safe0 = Math.max(1e-3, d0);
    const l0 = Math.log(safe0), l1 = Math.log(Math.max(safe0 * 1.1, d1));
    return (v) => (Math.log(Math.max(v, safe0)) - l0) / (l1 - l0);
  }
  const span = d1 - d0 || 1;
  return (v) => (v - d0) / span;
}

// Applies either terrain (lens = null) or an active choropleth/region lens.
// Overlay-only lenses (geometry: "points" | "lines") keep terrain subtly desaturated underneath so pins & routes pop!
export function applyLens(w, lens, band = null) {
  const n = w.grid.size;
  const rgb = new Array(n);
  const dim = new Uint8Array(n);
  if (!lens) {
    for (let i = 0; i < n; i++) rgb[i] = w.terrainColors[i];
  } else if (lens.overlayOnly) {
    const { owner } = w.raw;
    for (let i = 0; i < n; i++) {
      const base = w.terrainColors[i];
      if (owner[i] < 0) {
        rgb[i] = w.water[i] ? base : shade(desaturate(base, 0.75), -0.24);
      } else {
        rgb[i] = shade(desaturate(base, 0.42), -0.1);
      }
    }
  } else {
    const stops = (lens.ramp && lens.ramp.length >= 2 ? lens.ramp : ["#2d3b4e", "#e8c468"]).map(parseHex);
    const t = lensScale(lens);
    const { owner } = w.raw;
    const isStateVals = Array.isArray(lens.values) && lens.values.length === owner.reduce((m, o) => Math.max(m, o), -1) + 1
      || (Array.isArray(lens.values) && lens.values.length === w.raw.states.length && w.grid.size > w.raw.states.length);
    for (let i = 0; i < n; i++) {
      const base = w.terrainColors[i];
      if (owner[i] < 0) {
        rgb[i] = w.water[i] ? base : shade(desaturate(base, 0.7), -0.2);
        continue;
      }
      const v = lens.values ? (isStateVals ? lens.values[owner[i]] : lens.values[i]) : null;
      const tv = v == null ? null : t(v);
      let c = tv == null ? NO_DATA : rampColor(stops, tv);
      if (band && (tv == null || tv < band[0] || tv > band[1])) {
        c = mix(desaturate(c, 0.92), DIM_RGB, 0.66);
        dim[i] = 1;
      }
      rgb[i] = shade(c, w.shadeK[i] * 0.6);
    }
  }
  w.rgb = rgb;
  w.dim = band ? dim : null;
  w.colors = rgb.map((c) => css(c));
}

// --- state labels ---------------------------------------------------------------------------------------------

function computeStateLabels(w, cities) {
  const { grid } = w;
  const { owner, states } = w.raw;
  const n = grid.size;
  const dist = new Int16Array(n).fill(-1);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let i = 0; i < n; i++) {
    if (owner[i] < 0) continue;
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0 || owner[j] !== owner[i]) { dist[i] = 0; queue[qt++] = i; break; }
    }
  }
  while (qh < qt) {
    const i = queue[qh++];
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && dist[j] < 0 && owner[j] === owner[i]) { dist[j] = dist[i] + 1; queue[qt++] = j; }
    }
  }

  // Tier-1 city positions in km (prefer placing state label away from Tier-1 banner anchors)
  const tier1 = cities.filter((c) => c.tier === 1 && Number.isFinite(c.x) && Number.isFinite(c.y));

  const cxs = new Float64Array(states.length), cys = new Float64Array(states.length), cnt = new Int32Array(states.length);
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o < 0) continue;
    cxs[o] += grid.cx(i); cys[o] += grid.cy(i); cnt[o]++;
  }
  const best = new Int32Array(states.length).fill(-1);
  const score = (i) => {
    const o = owner[i];
    const x = grid.cx(i), y = grid.cy(i);
    let pen = 0;
    for (const c of tier1) {
      const d = Math.hypot(x - c.x, y - c.y);
      if (d < 90) pen += (90 - d) * 4000;
    }
    return dist[i] * 1e6 - Math.hypot(x - cxs[o] / Math.max(1, cnt[o]), y - cys[o] / Math.max(1, cnt[o])) - pen;
  };
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o < 0) continue;
    if (best[o] < 0 || score(i) > score(best[o])) best[o] = i;
  }

  const labels = [];
  const seen = new Uint8Array(n);
  for (let s = 0; s < states.length; s++) {
    const a = best[s];
    if (a < 0) continue;
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, m = 0;
    const part = [a];
    seen[a] = 1;
    for (let k = 0; k < part.length; k++) {
      const i = part[k];
      const x = grid.cx(i), y = grid.cy(i);
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; m++;
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j >= 0 && !seen[j] && owner[j] === s) { seen[j] = 1; part.push(j); }
      }
    }
    const mx = sx / m, my = sy / m;
    const vxx = sxx / m - mx * mx, vyy = syy / m - my * my, vxy = sxy / m - mx * my;
    const tr = vxx + vyy, det = vxx * vyy - vxy * vxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc, l2 = Math.max(tr / 2 - disc, 1);
    let angle = 0.5 * Math.atan2(2 * vxy, vxx - vyy);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    if (l1 / l2 < 1.65) angle = 0;
    const lim = (32 * Math.PI) / 180;
    angle = Math.max(-lim, Math.min(lim, angle));
    const across = (ang) => {
      const ux = Math.cos(ang), uy = Math.sin(ang);
      return 3.46 * Math.sqrt(Math.max(vxx * uy * uy - 2 * vxy * ux * uy + vyy * ux * ux, 0)) + grid.W;
    };
    const depth = (dist[a] + 0.7) * 2 * grid.H;
    const rawName = states[s].name;
    const display = rawName
      .replace("Andaman and Nicobar Islands", "Andaman & Nicobar")
      .replace("Dadra and Nagar Haveli and Daman and Diu", "DNH & DD")
      .replace("Jammu and Kashmir", "Jammu & Kashmir")
      .toUpperCase();
    const tries = [angle, 0, angle / 2].filter((t, k, arr) => arr.findIndex((u) => Math.abs(u - t) < 0.03) === k);
    const bestFit = (text) => {
      let pick = null;
      for (const ang of tries) {
        const f = fitAlong(w, s, a, ang, text, Math.min(0.62 * across(ang), 0.75 * depth, 120));
        const sc = f.size * (ang === angle ? 1.1 : 1);
        if (!pick || sc > pick.score) pick = { ...f, text, angle: ang, score: sc };
      }
      return pick;
    };
    let pick = bestFit(display);
    if (pick.size < 16 && states[s].abbr) {
      pick = bestFit(states[s].abbr);
      pick.size = Math.min(pick.size, 32);
    }
    labels.push({
      state: s,
      code: states[s].code,
      abbr: states[s].abbr,
      text: pick.text,
      x: pick.x,
      y: pick.y,
      angle: pick.angle,
      size: pick.size,
      depth: dist[a],
      cellCount: cnt[s],
    });
  }
  return labels;
}

export const LABEL_FONT = '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
export const LABEL_SPACING = 0.28;
let measureCtx = null;
function labelEm(text) {
  try {
    measureCtx ??= document.createElement("canvas").getContext("2d");
    measureCtx.font = `100px ${LABEL_FONT}`;
    let wsum = 0;
    for (const ch of text) wsum += measureCtx.measureText(ch).width;
    return wsum / 100 + LABEL_SPACING * (text.length - 1);
  } catch {
    return text.length * 1.02;
  }
}

function fitAlong(w, s, a, ang, text, cap) {
  const { grid } = w, owner = w.raw.owner;
  const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
  const em = labelEm(text);
  const step = grid.H * 0.25;
  const inside = (x, y) => {
    const i = grid.cellAt(x, y);
    return i >= 0 && owner[i] === s;
  };
  const run = (x, y, dir) => {
    let t = 0;
    while (t < 3500 && inside(x + ux * (t + step) * dir, y + uy * (t + step) * dir)) t += step;
    return t;
  };
  let x = grid.cx(a), y = grid.cy(a), size = cap;
  for (let it = 0; it < 4; it++) {
    const h = 0.36 * size;
    let lo = Infinity, hi = Infinity;
    for (const off of [0, -h, h]) {
      const px = x + nx * off, py = y + ny * off;
      if (!inside(px, py)) { if (off === 0) lo = hi = 0; continue; }
      lo = Math.min(lo, run(px, py, -1));
      hi = Math.min(hi, run(px, py, 1));
    }
    const len = lo + hi + grid.H * 0.6;
    const shift = (hi - lo) / 2;
    x += ux * shift; y += uy * shift;
    size = Math.min(cap, (0.9 * len) / em);
  }
  return { x, y, size };
}

// --- resources ------------------------------------------------------------------------------------------------

export const RESOURCE_CATEGORY_RANK = { tech: 0, energy: 1, mineral: 2, industry: 3, agriculture: 4, agri: 4, trade: 5 };

function prepareResources(res, w) {
  if (!res || !Array.isArray(res.items) || !Array.isArray(res.types)) return null;
  const { grid, proj, stateByCode } = w;
  const owner = w.raw.owner;
  const typeById = new Map(res.types.map((t, k) => [t.id, {
    ...t, rank: k, rgb: parseHex(t.color || "#c9a45c"), cat: RESOURCE_CATEGORY_RANK[t.category] ?? 6, max: 0,
  }]));
  for (const it of res.items) {
    if (proj && Number.isFinite(it.lon) && Number.isFinite(it.lat)) {
      const [x, y] = proj.forward(it.lon, it.lat);
      it.x = x;
      it.y = y;
      if (it.cell == null) {
        const stIdx = stateByCode.get(it.stateCode) ?? -1;
        it.cell = snapToLandCell(grid, owner, x, y, stIdx);
      }
    }
    const t = typeById.get(it.type);
    if (t && Number.isFinite(it.value) && it.value > t.max) t.max = it.value;
  }
  const norm = new Map();
  const byCell = new Map();
  for (const it of res.items) {
    if (it.cell == null || it.cell < 0 || !typeById.has(it.type)) continue;
    const t = typeById.get(it.type);
    norm.set(it, t.max > 0 && Number.isFinite(it.value) ? Math.max(0, it.value / t.max) : 0.5);
    if (!byCell.has(it.cell)) byCell.set(it.cell, []);
    byCell.get(it.cell).push(it);
  }
  const key = (it) => typeById.get(it.type);
  for (const list of byCell.values()) {
    list.sort((a, b) => key(a).cat - key(b).cat || norm.get(b) - norm.get(a) || key(a).rank - key(b).rank);
  }
  return { types: res.types, typeById, byCell, norm, count: res.items.length };
}

// --- state outlines (selection highlight) ----------------------------------------------------------------------

export function stateIndex(w, ref) {
  if (ref == null) return -1;
  const states = w.raw.states;
  if (typeof ref === "number") return ref >= 0 && ref < states.length ? ref : -1;
  if (typeof ref === "object") {
    if (Number.isInteger(ref.index)) return stateIndex(w, ref.index);
    ref = ref.code ?? ref.abbr ?? ref.fips ?? null;
    if (ref == null) return -1;
  }
  const s = String(ref).toUpperCase();
  return states.findIndex((st) => st.code?.toUpperCase() === s || st.abbr?.toUpperCase() === s || st.fips?.toUpperCase() === s);
}

export function stateOutline(w, s) {
  w.stateOutlines ??= new Map();
  let o = w.stateOutlines.get(s);
  if (o) return o;
  const { grid } = w;
  const owner = w.raw.owner;
  const key = (x, y) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const from = new Map();
  const edges = [];
  for (let i = 0; i < grid.size; i++) {
    if (owner[i] !== s) continue;
    const cx = grid.cx(i), cy = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && owner[j] === s) continue;
      const [ax, ay] = grid.corners[d], [bx, by] = grid.corners[(d + 1) % 6];
      const e = { ax: cx + ax, ay: cy + ay, bx: cx + bx, by: cy + by, used: false };
      edges.push(e);
      const k = key(e.ax, e.ay);
      if (!from.has(k)) from.set(k, []);
      from.get(k).push(e);
    }
  }
  const loops = [];
  for (const e0 of edges) {
    if (e0.used) continue;
    const pts = [e0.ax, e0.ay];
    let e = e0;
    while (e && !e.used) {
      e.used = true;
      pts.push(e.bx, e.by);
      e = (from.get(key(e.bx, e.by)) || []).find((n) => !n.used);
    }
    loops.push(pts);
  }
  const path = new Path2D();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of loops) {
    path.moveTo(p[0], p[1]);
    for (let k = 2; k < p.length; k += 2) {
      path.lineTo(p[k], p[k + 1]);
      x0 = Math.min(x0, p[k]); y0 = Math.min(y0, p[k + 1]); x1 = Math.max(x1, p[k]); y1 = Math.max(y1, p[k + 1]);
    }
    path.closePath();
  }
  o = { loops, path, bbox: { x0, y0, x1, y1 } };
  w.stateOutlines.set(s, o);
  return o;
}

export { css, snapToLandCell };
