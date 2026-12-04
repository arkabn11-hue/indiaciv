// Map-art placement model for IndiaCiv: projects WGS84 lat/lon ports, airports & wonders into hex space
// and assigns non-overlapping hex slots clear of city tiles and overlapping banners, with macro LOD gating.
import { prepareNetwork, portTier, airportTier } from "../../render/art/improvements.js";
import { prepareCellSet } from "../../render/art/sites.js";
import { metroSpill } from "../../render/art/city.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function wonderMotif(x) {
  if (x?.motif) return x.motif;
  if (x?.kind === "natural") return "rhino_wetland";
  if (x?.kind === "science") return "rocket_gantry";
  if (x?.kind === "modern") return "colossal_statue";
  if (x?.kind === "institution" || x?.kind === "university") return "brick_university";
  return null;
}

const ring = (r) => [90, 30, 150, 330, 210, 270].map((deg) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180), deg]);
const RING = ring(0.52), CITY_RING = ring(0.64);

// Macro zoom stays clean: microscopic wonders/ports/airports stay hidden below Rpx ~ 10.5 and smoothly fade in.
export const SITE_RULES = {
  port: {
    minRpx: (p) => (p.kind === "major" || (p.cargo_mt || 0) >= 60 ? 11 : 16),
    size: (tier, Rpx) => clamp(Rpx * [0.98, 0.84, 0.72][tier], 13, [64, 56, 48][tier]),
  },
  airport: {
    minRpx: (tier) => [11, 15, 22, 32, 32][tier],
    size: (tier, Rpx) => clamp(Rpx * [0.98, 0.84, 0.72, 0.62, 0.62][tier], 12, [60, 52, 44, 38, 38][tier]),
  },
  wonder: {
    minRpx: (x) => x?.minRpx ?? 10.5,
    size: (rank, Rpx) => clamp(Rpx * 1.25, rank <= 5 ? 16 : 14, 84),
  },
};

function projectSite(w, item) {
  if (Number.isInteger(item.cell) && item.cell >= 0 && item.cell < w.grid.size) return item;
  if (Number.isFinite(item.lon) && Number.isFinite(item.lat) && w.proj) {
    const [x, y] = w.proj.forward(item.lon, item.lat);
    const cell = w.grid.cellAt(x, y);
    if (cell >= 0 && cell < w.grid.size) return { ...item, x, y, cell };
  }
  return null;
}

export function createModel(w) {
  const m = {
    w, version: 0, data: {},
    net: null, ports: [], airports: [], wonders: [], parks: [],
    _vis: new Map(),
  };
  m.setData = (name, data) => {
    m.data[name] = data || null;
    if (name === "infrastructure") {
      m.net = data ? prepareNetwork(w, data) : null;
      m.ports = (data?.ports || []).map((p) => projectSite(w, p)).filter(Boolean).map((p, k) => {
        const cargo = p.cargo_mt ?? 0;
        const pNorm = { ...p, tons: p.tons ?? cargo * 1e6 };
        const tier = portTier(pNorm);
        return {
          kind: "port", data: p, cell: p.cell, tier, prio: 250 + k - cargo * 0.1,
          minRpx: SITE_RULES.port.minRpx(p), pref: waterAngle(w, p),
        };
      });
      m.airports = (data?.airports || []).map((a) => projectSite(w, a)).filter(Boolean).map((a, k) => {
        const pax = a.passengers_m ?? 0;
        const hub = a.hub || (pax >= 25 ? "L" : pax >= 10 ? "M" : "S");
        const tier = airportTier({ ...a, hub });
        return {
          kind: "airport", data: { ...a, hub }, cell: a.cell, tier,
          prio: 350 + tier * 100 + k - pax * 0.1, minRpx: SITE_RULES.airport.minRpx(tier), pref: towards(w, a, 30),
        };
      });
    } else if (name === "wonders") {
      m.wonders = (data?.wonders || []).map((x) => projectSite(w, x)).filter(Boolean).map((x, k) => ({
        kind: "wonder", data: x, cell: x.cell, wkind: x.kind || "landmark",
        prio: (x.rank || k + 1) * 4, minRpx: SITE_RULES.wonder.minRpx(x),
        pref: 90, variant: hashStr(x.id) % 3, motif: wonderMotif(x),
      }));
      m.parks = (data?.wonders || []).filter((x) => x.kind === "natural" && Array.isArray(x.cells) && x.cells.length > 1)
        .map((x) => ({ wonder: x, ...prepareCellSet(w, x.cells) }));
    }
    place(m);
    m._vis.clear();
    m.version++;
  };
  return m;
}

function hashStr(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function towards(w, it, def) {
  const { grid } = w;
  if (!Number.isFinite(it.x) || !Number.isFinite(it.y)) return def;
  const dx = it.x - grid.cx(it.cell), dy = it.y - grid.cy(it.cell);
  if (Math.hypot(dx, dy) < 0.2 * grid.R) return def;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

function waterAngle(w, p) {
  const a = towards(w, p, null);
  if (a != null) return a;
  for (let d = 0; d < 6; d++) {
    const j = w.grid.neighbour(p.cell, d);
    if (j >= 0 && w.water?.[j]) return d * 60;
  }
  return 90;
}

const angDist = (a, b) => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return Math.min(d, 360 - d);
};

const BANNER_POP = 2.5e5;
function blockedCells(w) {
  const out = new Set(w.cityByCell.keys());
  try { for (const c of metroSpill(w).keys()) out.add(c); } catch { /* ignore */ }
  for (const [cell, city] of w.cityByCell) {
    if (!(city.population >= BANNER_POP)) continue;
    for (const d of [4, 5]) {
      const j = w.grid.neighbour(cell, d);
      if (j >= 0) out.add(j);
    }
  }
  return out;
}

const WATER_OK = new Set(["coast", "arch_gateway", "coastal_memorial", "steel_arch_bridge", "mangrove_delta", "bridge", "dam"]);
function chooseCell(m, it, blocked, load) {
  const { grid } = m.w;
  if (!blocked.has(it.cell) && !m.w.water?.[it.cell]) return it.cell;
  if (!blocked.has(it.cell) && (it.kind === "port" || WATER_OK.has(it.motif))) return it.cell;
  const tx = Number.isFinite(it.data.x) ? it.data.x : grid.cx(it.cell);
  const ty = Number.isFinite(it.data.y) ? it.data.y : grid.cy(it.cell);
  const waterOk = it.kind === "port" || WATER_OK.has(it.motif);
  const ring1 = [];
  for (let d = 0; d < 6; d++) ring1.push(grid.neighbour(it.cell, d));
  const pick = (cand, extra) => {
    let best = -1, bestS = Infinity;
    for (const c of cand) {
      if (!(c >= 0) || blocked.has(c)) continue;
      if (m.w.water?.[c] && !waterOk) continue;
      const sc = Math.hypot(grid.cx(c) - tx, grid.cy(c) - ty) / grid.R + extra + (load.get(c) || 0) * 0.7 +
        (m.w.resources?.byCell?.get(c)?.length ? 0.3 : 0);
      if (sc < bestS) { bestS = sc; best = c; }
    }
    return best;
  };
  let best = pick(ring1, 0);
  if (best < 0) {
    const ring2 = new Set();
    for (const c of ring1) if (c >= 0) for (let d = 0; d < 6; d++) ring2.add(grid.neighbour(c, d));
    best = pick(ring2, 0.5);
  }
  return best >= 0 ? best : it.cell;
}

function place(m) {
  const { grid } = m.w;
  const R = grid.R;
  const all = [...m.wonders, ...m.ports, ...m.airports].sort((a, b) => a.prio - b.prio);
  const res = m.w.resources?.byCell;
  const blocked = blockedCells(m.w);
  const load = new Map();
  for (const it of all) {
    it.drawCell = chooseCell(m, it, blocked, load);
    it.nudged = it.drawCell !== it.cell;
    load.set(it.drawCell, (load.get(it.drawCell) || 0) + 1);
  }
  const taken = new Map();
  for (const it of all) {
    const cell = it.drawCell;
    const n = load.get(cell);
    const isCity = m.w.cityByCell.has(cell);
    it.k = Math.min(isCity ? 0.72 : 1, n >= 3 ? 0.6 : n === 2 ? 0.74 : 1);
    let t = taken.get(cell);
    if (!t) taken.set(cell, (t = new Set()));
    const centreFree = !isCity && !(res && res.get(cell)?.length) && !t.has(-1);
    let slot = -1;
    if (!centreFree) {
      const pref = it.nudged ? (Math.atan2(grid.cy(it.cell) - grid.cy(cell), grid.cx(it.cell) - grid.cx(cell)) * 180) / Math.PI : it.pref ?? 90;
      let best = -1, bestD = Infinity;
      RING.forEach(([, , deg], k) => {
        if (t.has(k)) return;
        const d = angDist(deg, pref) + k * 0.01;
        if (d < bestD) { bestD = d; best = k; }
      });
      slot = best >= 0 ? best : t.size % 6;
    }
    t.add(slot);
    const [ox, oy] = slot < 0 ? [0, 0] : (isCity ? CITY_RING : RING)[slot];
    it.x = grid.cx(cell) + ox * R;
    it.y = grid.cy(cell) + oy * R;
    it.slot = slot;
  }
}

export function siteSize(it, Rpx) {
  const k = Rpx >= 16 ? it.k ?? 1 : 1;
  if (it.kind === "port") return k * SITE_RULES.port.size(it.tier, Rpx);
  if (it.kind === "airport") return k * SITE_RULES.airport.size(it.tier, Rpx);
  return k * SITE_RULES.wonder.size(it.data.rank || 99, Rpx);
}

export function visibleSites(m, layerId, items, Rpx) {
  const b = Math.round(Rpx * 4) / 4;
  const key = `${layerId}|${b}`;
  let out = m._vis.get(key);
  if (out) return out;
  const s = b / m.w.grid.R;
  const cand = items.filter((it) => b >= it.minRpx).sort((p, q) => p.prio - q.prio);
  out = [];
  const kept = [];
  for (const it of cand) {
    const r = siteSize(it, b) / 2;
    const x = it.x * s, y = it.y * s;
    let ok = true;
    for (const [kx, ky, kr] of kept) {
      if ((kx - x) ** 2 + (ky - y) ** 2 < ((kr + r) * 0.62) ** 2) { ok = false; break; }
    }
    if (!ok) continue;
    kept.push([x, y, r]);
    out.push(it);
  }
  if (m._vis.size > 400) m._vis.clear();
  m._vis.set(key, out);
  return out;
}

export function hitSites(list, x, y, Rpx, grid) {
  const s = Rpx / grid.R;
  for (let k = list.length - 1; k >= 0; k--) {
    const it = list[k];
    const r = (siteSize(it, Rpx) / 2) * 0.85 / s;
    if ((it.x - x) ** 2 + (it.y - y) ** 2 <= r * r) return it;
  }
  return null;
}
