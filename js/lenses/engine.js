// Plugin-style modular lens loader & renderer for IndiaCiv.
// Contributors can add a new lens by dropping a JSON data file into data/lenses/ and registering one entry
// in data/lenses.json (geometry: "choropleth" | "points" | "lines" | "regions") without editing core rendering code.
import { css, parseHex, smoothstep } from "../color.js";
import { esc, int } from "../format.js";
import { drawIcon, hasIcon } from "../icons.js";
import { hexPath } from "../render/map.js";
import { stateIndex } from "../world.js";

const CAT_PALETTE = [
  "#e07a38", "#3b82b6", "#58a846", "#c84654", "#9162b8", "#d4a82a",
  "#269a94", "#c9689a", "#7ca33c", "#526bb8", "#b87a3d", "#328862",
  "#b54d84", "#4898c8", "#8f7a3e", "#d46a4a",
];

const cache = new Map(); // lens.dataFile -> Promise<raw>
const preparedCache = new WeakMap(); // world -> Map<lensId, preparedLens>

function resolveStateValueMap(w, statesMap) {
  const n = w.raw.states.length;
  const values = new Array(n).fill(null);
  let hasCategory = false;
  for (const [ref, entry] of Object.entries(statesMap || {})) {
    const si = stateIndex(w, ref);
    if (si < 0 || !entry || typeof entry !== "object") continue;
    if (entry.category != null) {
      hasCategory = true;
      values[si] = String(entry.category);
    } else if (Number.isFinite(entry.value)) {
      values[si] = entry.value;
    }
  }
  return { values, hasCategory };
}

function prepareChoropleth(w, lens, raw) {
  const { values, hasCategory } = resolveStateValueMap(w, raw.states);
  if (hasCategory || lens.scale === "categorical") {
    const counts = new Map();
    for (const v of values) if (v != null) counts.set(v, (counts.get(v) || 0) + 1);
    // Order categories by explicit raw.categories order if given, then frequency
    const ordered = [...counts.keys()].sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0) || a.localeCompare(b));
    const idxByCat = new Map(ordered.map((c, k) => [c, k]));
    const ramp = lens.ramp?.length >= ordered.length ? lens.ramp : ordered.map((_, k) => CAT_PALETTE[k % CAT_PALETTE.length]);
    const numeric = values.map((v) => (v == null ? null : idxByCat.get(v)));
    const cats = ordered.map((label, k) => ({
      id: label, label, value: k, color: ramp[k], count: counts.get(label) || 0,
    }));
    return {
      ...lens,
      notes: raw.notes || lens.notes || "",
      unit: raw.unit || lens.unit || "",
      scale: "categorical",
      domain: [0, Math.max(0, ordered.length - 1)],
      ramp,
      values: numeric,
      rawLabels: values,
      categories: cats,
      legendItems: cats,
    };
  }
  const nums = values.filter(Number.isFinite);
  const lo = nums.length ? Math.min(...nums) : 0;
  const hi = nums.length ? Math.max(...nums) : 1;
  return {
    ...lens,
    notes: raw.notes || lens.notes || "",
    unit: raw.unit || lens.unit || "",
    domain: lens.domain?.length === 2 ? lens.domain : [lo, hi > lo ? hi : lo + 1],
    values,
    legendItems: null,
  };
}

function pointTypeMeta(w, type, fallbackIdx) {
  const rt = w.resources?.typeById?.get(type);
  if (rt) return { id: type, label: rt.name, color: rt.color || CAT_PALETTE[fallbackIdx % CAT_PALETTE.length], icon: rt.icon || `r-${type}` };
  return {
    id: type,
    label: type ? type.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()) : "Site",
    color: CAT_PALETTE[fallbackIdx % CAT_PALETTE.length],
    icon: hasIcon(`r-${type}`) ? `r-${type}` : null,
  };
}

function preparePoints(w, lens, raw) {
  const proj = w.proj;
  const rawPts = Array.isArray(raw.points) ? raw.points : [];
  const catMap = new Map();
  let catIdx = 0;
  const points = [];
  for (const pt of rawPts) {
    if (!Number.isFinite(pt.lon) || !Number.isFinite(pt.lat) || !proj) continue;
    const [x, y] = proj.forward(pt.lon, pt.lat);
    const catKey = pt.type || pt.category || (pt.capacity ? "stadium" : "site");
    if (!catMap.has(catKey)) {
      const meta = pointTypeMeta(w, catKey, catIdx++);
      if (lens.id === "cricket_stadiums") {
        meta.label = "Cricket venue";
        meta.color = lens.ramp?.[1] || "#43a047";
        meta.icon = "w-monument";
      }
      catMap.set(catKey, meta);
    }
    const meta = catMap.get(catKey);
    meta.count = (meta.count || 0) + 1;
    const metric = pt.capacity ?? pt.value ?? null;
    points.push({ ...pt, x, y, catKey, meta, metric });
  }
  const metrics = points.map((p) => p.metric).filter(Number.isFinite);
  const maxM = metrics.length ? Math.max(...metrics) : 1;
  for (const p of points) p.norm = Number.isFinite(p.metric) ? Math.max(0.15, p.metric / maxM) : 0.6;
  return {
    ...lens,
    overlayOnly: true,
    notes: raw.notes || lens.notes || "",
    points,
    legendItems: [...catMap.values()],
  };
}

function prepareLines(w, lens, raw) {
  const proj = w.proj;
  const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
  const tierColors = {
    main: lens.ramp?.[0] || "#e2b23a",
    secondary: lens.ramp?.[1] || "#56c1e6",
  };
  const counts = new Map();
  const lines = [];
  for (const ln of rawLines) {
    if (!Array.isArray(ln.pts) || ln.pts.length < 2 || !proj) continue;
    const xy = ln.pts.map(([lon, lat]) => proj.forward(lon, lat));
    const tier = ln.tier === "secondary" ? "secondary" : "main";
    counts.set(tier, (counts.get(tier) || 0) + 1);
    const path = new Path2D();
    path.moveTo(xy[0][0], xy[0][1]);
    for (let k = 1; k < xy.length - 1; k++) {
      const mx = (xy[k][0] + xy[k + 1][0]) * 0.5, my = (xy[k][1] + xy[k + 1][1]) * 0.5;
      path.quadraticCurveTo(xy[k][0], xy[k][1], mx, my);
    }
    const last = xy[xy.length - 1];
    path.lineTo(last[0], last[1]);
    lines.push({ ...ln, xy, tier, color: tierColors[tier], path });
  }
  const legendItems = [
    { id: "main", label: "Primary Trunk Corridor", color: tierColors.main, count: counts.get("main") || 0 },
  ];
  if (counts.get("secondary")) {
    legendItems.push({ id: "secondary", label: "Secondary / Branch", color: tierColors.secondary, count: counts.get("secondary") });
  }
  return {
    ...lens,
    overlayOnly: true,
    notes: raw.notes || lens.notes || "",
    lines,
    legendItems,
  };
}

function prepareRegions(w, lens, raw) {
  const proj = w.proj;
  const rawRegs = Array.isArray(raw.regions) ? raw.regions : [];
  const regions = [];
  for (let idx = 0; idx < rawRegs.length; idx++) {
    const r = rawRegs[idx];
    const color = r.color || CAT_PALETTE[idx % CAT_PALETTE.length];
    const stateIds = new Set();
    for (const sc of r.stateCodes || []) {
      const si = stateIndex(w, sc);
      if (si >= 0) stateIds.add(si);
    }
    const cells = [];
    const owner = w.raw.owner;
    for (let i = 0; i < w.grid.size; i++) {
      if (!w.water[i] && owner[i] >= 0 && stateIds.has(owner[i])) cells.push(i);
    }
    let cx = null, cy = null;
    if (r.center && Number.isFinite(r.center.lon) && Number.isFinite(r.center.lat) && proj) {
      [cx, cy] = proj.forward(r.center.lon, r.center.lat);
    }
    regions.push({
      ...r,
      id: r.id || `reg-${idx}`,
      label: r.name,
      sub: r.period || "",
      color,
      rgb: parseHex(color),
      stateIds,
      cells,
      cx,
      cy,
    });
  }
  return {
    ...lens,
    overlayOnly: true,
    notes: raw.notes || lens.notes || "",
    regions,
    legendItems: regions.map((r) => ({ id: r.id, label: r.name, sub: r.period, color: r.color, count: r.stateIds.size })),
  };
}

const PREPARE_BY_GEOM = {
  choropleth: prepareChoropleth,
  points: preparePoints,
  lines: prepareLines,
  regions: prepareRegions,
};

/** Fetch & hydrate a modular lens definition for world `w`. Returns a hydrated lens object. */
export async function hydrateLens(w, lens) {
  if (!lens) return null;
  let byWorld = preparedCache.get(w);
  if (!byWorld) preparedCache.set(w, (byWorld = new Map()));
  if (byWorld.has(lens.id)) return byWorld.get(lens.id);

  let raw = null;
  if (lens.dataFile) {
    if (!cache.has(lens.dataFile)) {
      cache.set(
        lens.dataFile,
        fetch(lens.dataFile).then((r) => {
          if (!r.ok) throw new Error(`${r.status} loading ${lens.dataFile}`);
          return r.json();
        })
      );
    }
    raw = await cache.get(lens.dataFile);
  } else {
    raw = { states: {} };
  }
  const fn = PREPARE_BY_GEOM[lens.geometry || raw.geometry || "choropleth"] || prepareChoropleth;
  const prepared = fn(w, lens, raw);
  byWorld.set(lens.id, prepared);
  return prepared;
}

export function getCachedLens(w, lensId) {
  return preparedCache.get(w)?.get(lensId) || null;
}

// --- overlay drawing (points, lines, regions) in screen/world transform ---------------------------------------------

function drawPointsOverlay(ctx, cam, w, prepared, filterId, dpr = 1) {
  const pts = prepared.points || [];
  const Rpx = w.grid.R * cam.scale;
  const s = cam.scale;
  const rBase = Math.max(7.5, Math.min(13, 6 + Rpx * 0.45));
  const placed = [];
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Sort bigger first so major sites win tight clusters zooms
  const sorted = [...pts].sort((a, b) => (b.norm || 0) - (a.norm || 0));
  for (const pt of sorted) {
    if (filterId && pt.catKey !== filterId) continue;
    const [sx, sy] = cam.toScreen(pt.x, pt.y);
    if (sx < -30 || sy < -30 || sx > cam.w + 30 || sy > cam.h + 30) continue;
    const r = rBase * (0.85 + 0.35 * (pt.norm || 0.5));
    // Soft halo + clean medallion or colored pin
    ctx.beginPath();
    ctx.arc(sx, sy, r + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(10, 14, 22, 0.72)";
    ctx.fill();
    if (pt.meta.icon && hasIcon(pt.meta.icon) && r >= 8) {
      drawIcon(ctx, pt.meta.icon, sx, sy, r * 2, { bg: pt.meta.color, shadow: true });
    } else {
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = pt.meta.color;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#f2dfb4";
      ctx.stroke();
    }
    // Pin label on close zoom when non-overlapping
    if (Rpx >= 10 && pt.name) {
      ctx.font = "600 10px -apple-system, system-ui, sans-serif";
      const label = pt.name.length > 22 ? `${pt.name.slice(0, 20)}…` : pt.name;
      const tw = ctx.measureText(label).width + 10;
      const box = [sx - tw / 2, sy + r + 3, sx + tw / 2, sy + r + 17];
      if (!placed.some((p) => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3])) {
        placed.push(box);
        ctx.fillStyle = "rgba(12, 16, 24, 0.85)";
        ctx.fillRect(box[0], box[1], tw, 14);
        ctx.fillStyle = "#f3e5c2";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, sx, box[1] + 7);
      }
    }
  }
  void s;
  ctx.restore();
}

function drawLinesOverlay(ctx, cam, w, prepared, filterId) {
  const lines = prepared.lines || [];
  if (!lines.length) return;
  const s = cam.scale;
  const Rpx = w.grid.R * s;
  ctx.save();
  for (const ln of lines) {
    const dim = filterId && ln.tier !== filterId;
    ctx.globalAlpha = dim ? 0.2 : 0.94;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(12, 14, 20, 0.88)";
    ctx.lineWidth = (ln.tier === "main" ? 6.2 : 4.2) / s;
    ctx.stroke(ln.path);

    ctx.strokeStyle = ln.color;
    ctx.lineWidth = (ln.tier === "main" ? 3.2 : 2.1) / s;
    ctx.stroke(ln.path);

    if (Rpx >= 8) {
      ctx.strokeStyle = "rgba(255, 248, 224, 0.72)";
      ctx.lineWidth = 1.0 / s;
      ctx.setLineDash([6 / s, 8 / s]);
      ctx.stroke(ln.path);
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

function drawRegionsOverlay(ctx, cam, w, prepared, filterId, dpr = 1) {
  const regs = prepared.regions || [];
  if (!regs.length) return;
  const { grid } = w;
  const s = cam.scale;
  ctx.save();
  // Active focus first or all blended subtly
  const ordered = filterId ? regs.filter((r) => r.id === filterId) : regs;
  const active = ordered.length ? ordered : regs;
  for (const reg of active) {
    ctx.fillStyle = css(reg.rgb, active.length === 1 ? 0.56 : 0.34);
    for (const i of reg.cells) {
      hexPath(ctx, grid, i, 1.02);
      ctx.fill();
    }
  }
  // Labels for each active empire at centroid
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const placed = [];
  for (const reg of active) {
    if (reg.cx == null || reg.cy == null) continue;
    const [sx, sy] = cam.toScreen(reg.cx, reg.cy);
    if (sx < -120 || sy < -60 || sx > cam.w + 120 || sy > cam.h + 60) continue;
    ctx.font = "700 11px Georgia, serif";
    const title = reg.name.replace(" (core)", "");
    const w1 = ctx.measureText(title).width;
    ctx.font = "500 9.5px -apple-system, system-ui, sans-serif";
    const w2 = reg.period ? ctx.measureText(reg.period).width : 0;
    const bw = Math.max(w1, w2) + 18, bh = reg.period ? 32 : 20;
    let bx = sx - bw / 2, by = sy - bh / 2;
    const overlaps = () => placed.some((p) => bx < p[2] && p[0] < bx + bw && by < p[3] && p[1] < by + bh);
    if (overlaps()) by += bh + 6;
    if (overlaps()) continue;
    placed.push([bx, by, bx + bw, by + bh]);
    ctx.fillStyle = "rgba(12, 16, 22, 0.9)";
    ctx.fillRect(bx, by, bw, bh);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = reg.color;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f7ebd0";
    ctx.font = "700 11px Georgia, serif";
    ctx.fillText(title, sx, by + 10.5);
    if (reg.period) {
      ctx.fillStyle = "#c9b88a";
      ctx.font = "500 9.5px -apple-system, system-ui, sans-serif";
      ctx.fillText(reg.period, sx, by + 23);
    }
  }
  void s;
  ctx.restore();
}

export function drawLensOverlay(ctx, cam, w, prepared, filterId = null, dpr = 1) {
  if (!prepared || !prepared.overlayOnly) return;
  const g = prepared.geometry;
  if (g === "points") drawPointsOverlay(ctx, cam, w, prepared, filterId, dpr);
  else if (g === "lines") drawLinesOverlay(ctx, cam, w, prepared, filterId);
  else if (g === "regions") drawRegionsOverlay(ctx, cam, w, prepared, filterId, dpr);
}

// --- hit-testing for plugin overlays -------------------------------------------------------------------------------

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function hitLensOverlay(cam, w, prepared, sx, sy, filterId = null) {
  if (!prepared || !prepared.overlayOnly) return null;
  const g = prepared.geometry;
  if (g === "points") {
    const Rpx = w.grid.R * cam.scale;
    const rHit = Math.max(10, Math.min(16, 6 + Rpx * 0.45));
    let best = null, bestD = rHit;
    for (const pt of prepared.points || []) {
      if (filterId && pt.catKey !== filterId) continue;
      const [px, py] = cam.toScreen(pt.x, pt.y);
      const d = Math.hypot(px - sx, py - sy);
      if (d <= bestD) { best = pt; bestD = d; }
    }
    if (!best) return null;
    const lines = [`<b>${esc(best.name)}</b>`];
    const sub = [best.meta.label, best.city, best.stateCode].filter(Boolean).join(" · ");
    if (sub) lines.push(`<span class="muted">${esc(sub)}</span>`);
    if (best.capacity != null) lines.push(`Capacity: <b>${int(best.capacity)}</b> seats`);
    else if (best.value != null) lines.push(`Index / output: <b>${esc(best.value)}</b>`);
    return { html: lines.join("<br>"), x: best.x, y: best.y };
  }
  if (g === "lines") {
    const [wx, wy] = cam.toWorld(sx, sy);
    const tolKm = 10 / cam.scale;
    for (const ln of prepared.lines || []) {
      if (filterId && ln.tier !== filterId) continue;
      for (let k = 0; k < ln.xy.length - 1; k++) {
        if (distToSeg(wx, wy, ln.xy[k][0], ln.xy[k][1], ln.xy[k + 1][0], ln.xy[k + 1][1]) <= tolKm) {
          return {
            html: `<b>${esc(ln.name)}</b><br><span class="muted">Indian Railways · ${esc(ln.tier)} trunk corridor</span>`,
            x: wx,
            y: wy,
          };
        }
      }
    }
    return null;
  }
  if (g === "regions") {
    const [wx, wy] = cam.toWorld(sx, sy);
    const cell = w.grid.cellAt(wx, wy);
    if (cell < 0 || w.water[cell]) return null;
    const si = w.raw.owner[cell];
    if (si < 0) return null;
    const matches = (prepared.regions || []).filter((r) => (!filterId || r.id === filterId) && r.stateIds.has(si));
    if (!matches.length) return null;
    const stateName = w.raw.states[si]?.name || "";
    const list = matches.map((r) => `<b>${esc(r.name)}</b> (${esc(r.period)})`).join("<br>");
    return { html: `${list}<br><span class="muted">Modern state: ${esc(stateName)}</span>`, x: wx, y: wy };
  }
  return null;
}

export function formatLensValue(lens, val, rawLabel = null) {
  if (rawLabel != null) return String(rawLabel);
  if (val == null || !Number.isFinite(val)) return "–";
  if (lens.format === "usd") return `$${Math.round(val).toLocaleString("en-US")}`;
  if (lens.format === "pct") return `${val.toFixed(1)}%`;
  if (lens.scale === "categorical" && lens.categories?.[val]) return lens.categories[val].label;
  return `${Math.round(val).toLocaleString("en-US")}${lens.unit ? ` ${lens.unit}` : ""}`;
}
