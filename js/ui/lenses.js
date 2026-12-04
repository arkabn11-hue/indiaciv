// Lens dock & collapsible legend for IndiaCiv: handles both base Terrain Legend (zone color badges,
// capital/tier markers) and modular plugin lenses (choropleth histograms, categorical filters, points/lines/regions).
import { ZONE_META, ZONE_ORDER, rampColor, parseHex } from "../color.js";
import { compact, esc } from "../format.js";
import { hydrateLens } from "../lenses/engine.js";
import { lensScale } from "../world.js";
import { icon, glyph } from "./icon.js";

export { glyph };

const intish = (v) =>
  Number.isInteger(v) || Math.abs(v) >= 10 ? compact(v) : Math.abs(v) < 1 ? String(+v.toPrecision(1)) : v.toFixed(1);

export function formatLensValue(lens, v) {
  if (v == null || !Number.isFinite(v)) return "no data";
  switch (lens.format) {
    case "category": return lens.categories?.[Math.round(v)]?.label ?? lens.categories?.[Math.round(v)]?.name ?? "no data";
    case "usd": return "$" + compact(v);
    case "pct": return (v > 1.5 ? v : v * 100).toFixed(1) + "%";
    case "int": return intish(v) + (lens.unit?.startsWith("people") ? " /km²" : lens.unit ? " " + lens.unit : "");
    case "float": return (v < 10 ? v.toFixed(1) : compact(v)) + (lens.unit ? " " + lens.unit : "");
  }
  if (lens.unit?.includes("$") || lens.unit?.includes("USD")) return "$" + compact(v);
  return (v < 10 ? v.toFixed(1) : compact(v)) + (lens.unit ? " " + lens.unit : "");
}

export function formatLensTick(lens, t, k = -1) {
  const raw = lensValueAt(lens, t);
  const v = lens.format === "int" && Number.isFinite(raw) ? Math.round(raw) : raw;
  const short = (lens.format === "int" || lens.format === "float") && lens.unit && lens.unit.length > 6
    && !(lens.format === "int" && lens.unit.startsWith("people")) ? { ...lens, unit: null } : lens;
  let s = formatLensValue(short, v);
  const zero = Number.isFinite(v) && Math.abs(v) < 1e-9;
  if (zero) s = s.replace(/^(\$?)0\.0+(?!\d)/, (_, d) => d + "0");
  if (k === 0 && !zero) s = "≤ " + s;
  else if (k === 4) s = "≥ " + s;
  return s;
}

export function lensValueAt(lens, t) {
  const [d0, d1] = lens.domain || [0, 1];
  if (lens.scale === "log" && d0 > 0 && d1 > 0) return Math.exp(Math.log(d0) + t * (Math.log(d1) - Math.log(d0)));
  return d0 + t * (d1 - d0);
}

const TERRAIN = { id: null, icon: "terrain", emoji: "🗺️", name: "Terrain" };
const RECENT_KEY = "indiaciv.recentLenses";
const COLLAPSE_KEY = "indiaciv.legendCollapsed";
const DEFAULT_RECENT = ["density", "gdp", "resources_map"];
const BINS = 40;
const HOVER_HALF = 0.08;
const QUANT = 80;

const loadJson = (key, fb) => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v != null ? v : fb;
  } catch {
    return fb;
  }
};
const saveJson = (key, v) => {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
};

export function initLensDock(opts) {
  const { lenses: lensFile, w } = opts;
  const lenses = lensFile?.lenses || [];
  const sources = opts.sources || [];
  const byId = new Map(lenses.map((l) => [l.id, l]));
  const quick = document.getElementById("lens-quick");
  const moreBtn = document.getElementById("btn-lenses");
  const picker = document.getElementById("lens-picker");
  const legend = document.getElementById("legend");
  let active = null;
  let band = null;
  let overlayFilter = null;
  let collapsed = !!loadJson(COLLAPSE_KEY, false);
  const rawRecent = loadJson(RECENT_KEY, null);
  let recent = (Array.isArray(rawRecent) ? rawRecent : DEFAULT_RECENT).filter((id) => byId.has(id));
  for (const l of lenses) if (recent.length < 3 && !recent.includes(l.id)) recent.push(l.id);
  recent = recent.slice(0, 3);
  let restoreFocus = null;
  const histCache = new Map();

  const rampStops = (l) => (l.ramp?.length
    ? l.scale === "categorical"
      ? l.ramp.map((c, k, a) => `${esc(c)} ${(k / a.length) * 100}% ${((k + 1) / a.length) * 100}%`).join(",")
      : l.ramp.map(esc).join(",")
    : "#5b7c42,#a8a05a,#c48844");

  const isActive = (l) => (l.id ?? null) === (active?.id ?? null);
  const quickBtn = (l) =>
    `<button class="lens-btn ${isActive(l) ? "active" : ""}" data-id="${esc(l.id ?? "")}" aria-pressed="${isActive(l)}"
      title="${esc(l.name)}">${glyph(l, 15)}<span>${esc(l.name)}</span></button>`;

  function renderQuick() {
    const row = [TERRAIN, ...recent.map((id) => byId.get(id)).filter(Boolean)];
    quick.innerHTML = row.map(quickBtn).join("");
    const inRow = !active || recent.includes(active.id);
    moreBtn.classList.toggle("active", !inRow);
    moreBtn.innerHTML = `${icon("layers", "▤", { size: 15 })}<span>${inRow ? "Lenses" : esc(active.name)}</span><span class="caret" aria-hidden="true">▾</span>`;
    moreBtn.title = "All lenses (L cycles)";
    moreBtn.hidden = !lenses.length;
  }

  function renderPicker() {
    const groups = [...(lensFile?.groups || [])];
    const known = new Set(groups.map((g) => g.id));
    if (lenses.some((l) => !known.has(l.group))) groups.push({ id: "__other", name: "Other" });
    const tile = (l) => `<button class="lp-tile ${isActive(l) ? "active" : ""}" data-id="${esc(l.id ?? "")}" aria-pressed="${isActive(l)}"
        title="${esc(l.description || l.name)}">
        <span class="lp-ic">${glyph(l, 20)}</span><span class="lp-nm">${esc(l.name)}</span>
        ${l.id == null ? `<i class="lp-ramp terrain"></i>` : `<i class="lp-ramp" style="background:linear-gradient(90deg, ${rampStops(l)})"></i>`}
      </button>`;
    const sec = (g, items) => !items.length ? "" : `<section class="lp-group"><h4>${icon(g.icon || `g-${g.id}`, "", { size: 14 })}${esc(g.name)}</h4>
        <div class="lp-tiles">${items.map(tile).join("")}</div></section>`;
    picker.innerHTML = `<div class="lp-head"><span>Choose a lens</span><button class="icon-btn lp-close" aria-label="Close lens picker">${icon("close", "✕", { size: 12 })}</button></div>
      <div class="lp-body">
      ${sec({ id: "base", name: "Base map", icon: "terrain" }, [TERRAIN])}
      ${groups.map((g) => sec(g, lenses.filter((l) => (g.id === "__other" ? !known.has(l.group) : l.group === g.id)))).join("")}
      </div>`;
  }

  async function pick(id, fromPicker) {
    const base = id ? byId.get(id) || null : null;
    if (!base) {
      overlayFilter = null;
      opts.onPick(null);
      return;
    }
    if (fromPicker && !recent.includes(base.id)) {
      recent = [base.id, ...recent].slice(0, 3);
      saveJson(RECENT_KEY, recent);
    }
    try {
      const hydrated = await hydrateLens(w, base);
      overlayFilter = null;
      opts.onPick(hydrated);
    } catch (err) {
      console.error("Failed to load lens data", err);
    }
  }

  quick.onclick = (e) => {
    const b = e.target.closest("button[data-id]");
    if (b) pick(b.dataset.id, false);
  };
  picker.onclick = (e) => {
    if (e.target.closest(".lp-close")) return closePicker();
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    pick(b.dataset.id, true);
    closePicker();
  };
  moreBtn.onclick = () => (picker.hidden ? openPicker() : closePicker());
  document.addEventListener("pointerdown", (e) => {
    if (!picker.hidden && !picker.contains(e.target) && !moreBtn.contains(e.target)) closePicker(false);
  });

  function openPicker() {
    renderPicker();
    restoreFocus = document.activeElement;
    picker.hidden = false;
    legend.classList.add("behind");
    moreBtn.setAttribute("aria-expanded", "true");
    (picker.querySelector(".lp-tile.active") || picker.querySelector(".lp-tile"))?.focus();
  }
  function closePicker(restore = true) {
    if (picker.hidden) return;
    picker.hidden = true;
    legend.classList.remove("behind");
    moreBtn.setAttribute("aria-expanded", "false");
    if (restore && restoreFocus && document.contains(restoreFocus)) restoreFocus.focus();
  }

  // ---- collapsible legend (active in Terrain AND Lens modes) -------------------------------------------------------
  function histogram(lens) {
    if (histCache.has(lens.id)) return histCache.get(lens.id);
    const counts = new Array(BINS).fill(0);
    const t = lensScale(lens);
    const owner = w.raw.owner;
    const isStateArr = lens.values.length === w.raw.states.length;
    let n = 0;
    for (let i = 0; i < w.grid.size; i++) {
      if (w.water[i] || owner[i] < 0) continue;
      const v = isStateArr ? lens.values[owner[i]] : lens.values[i];
      if (v == null || !Number.isFinite(v)) continue;
      const tv = t(v);
      if (!Number.isFinite(tv)) continue;
      counts[Math.max(0, Math.min(BINS - 1, Math.floor(tv * BINS)))]++;
      n++;
    }
    const h = { counts, n, max: Math.max(1, ...counts) };
    histCache.set(lens.id, h);
    return h;
  }

  function sourceLine(lens) {
    const src = sources.find((s) => s.id === lens.source);
    return esc(src ? src.title : (lens.source || lensFile?.vintage || ""));
  }

  function toggleCollapse() {
    collapsed = !collapsed;
    saveJson(COLLAPSE_KEY, collapsed);
    renderLegend();
    showBand();
  }

  function renderTerrainLegend() {
    const zoneSwatches = ZONE_ORDER.map((z) => {
      const m = ZONE_META[z];
      return `<span class="lg-zchip"><i style="background:${esc(m.hex)}"></i>${esc(m.label)}</span>`;
    }).join("");
    legend.hidden = false;
    legend.classList.toggle("collapsed", collapsed);
    legend.innerHTML = `
      <div class="lg-head">
        <span class="lg-ic">${glyph(TERRAIN, 16)}</span>
        <span class="title">Map Legend · Zones</span>
        <button class="icon-btn lg-collapse" aria-expanded="${!collapsed}" title="${collapsed ? "Expand legend" : "Collapse legend"}">${collapsed ? "▴" : "▾"}</button>
      </div>
      ${collapsed ? "" : `
        <div class="lg-section-lbl">City Badge Zone Colors</div>
        <div class="lg-zones">${zoneSwatches}</div>
        <div class="lg-symbols">
          <span><b>★</b> National Capital</span>
          <span><b>◆</b> State / UT Capital</span>
        </div>
        <div class="lg-hint">Macro shows 15 Tier-1 hubs · Zoom in for Tier 2/3, highways &amp; wonders</div>
      `}`;
    legend.querySelector(".lg-collapse").onclick = toggleCollapse;
  }

  function renderFilterableLegend(l) {
    const items = l.legendItems || l.categories || [];
    const isChoroCat = !l.overlayOnly && Array.isArray(l.categories);
    const sw = items.map((c, k) => `<button type="button" class="lg-cat" data-id="${esc(c.id ?? c.label)}" data-k="${k}" aria-pressed="false"
        title="${esc(c.label)}${c.sub ? ` (${esc(c.sub)})` : ""}${c.count ? ` · ${c.count}` : ""}">
        <i style="background:${esc(c.color || l.ramp?.[k] || "#888")}"></i><span>${esc(c.label)}</span></button>`).join("");
    legend.hidden = false;
    legend.classList.toggle("collapsed", collapsed);
    legend.innerHTML = `
      <div class="lg-head"><span class="lg-ic">${glyph(l, 16)}</span><span class="title">${esc(l.name)}</span>
        <button class="icon-btn lg-collapse" aria-expanded="${!collapsed}" title="${collapsed ? "Expand legend" : "Collapse legend"}">${collapsed ? "▴" : "▾"}</button>
        <button class="icon-btn lg-close" aria-label="Back to terrain" title="Back to terrain">${icon("close", "✕", { size: 11 })}</button></div>
      ${collapsed ? "" : `
        <div class="desc">${esc(l.description || l.unit || "")}</div>
        ${l.notes ? `<div class="lg-note">${esc(l.notes)}</div>` : ""}
        <div class="lg-cats" role="group" aria-label="${esc(l.name)} categories">${sw}</div>
        <div class="lg-meta"><span class="src">${sourceLine(l)}</span></div>
        <div class="lg-hint" aria-live="polite">Click an item to highlight only it</div>
      `}`;
    legend.querySelector(".lg-collapse").onclick = toggleCollapse;
    legend.querySelector(".lg-close").onclick = () => pick(null, false);
    const catsEl = legend.querySelector(".lg-cats");
    if (catsEl) {
      catsEl.onclick = (e) => {
        const b = e.target.closest(".lg-cat");
        if (!b) return;
        if (isChoroCat) {
          const nb = catBand(l, +b.dataset.k);
          setBand(same(nb, band) ? null : nb);
        } else {
          const cid = b.dataset.id;
          overlayFilter = overlayFilter === cid ? null : cid;
          showOverlayFilter();
          opts.onOverlayFilter?.(overlayFilter);
        }
      };
    }
  }

  function showOverlayFilter() {
    if (!active?.overlayOnly) return;
    const hint = legend.querySelector(".lg-hint");
    let chosenLabel = "";
    legend.querySelectorAll(".lg-cat").forEach((b) => {
      const on = overlayFilter != null && b.dataset.id === overlayFilter;
      if (on) chosenLabel = b.textContent.trim();
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    legend.querySelector(".lg-cats")?.classList.toggle("filtered", overlayFilter != null);
    if (hint) {
      hint.textContent = chosenLabel ? `Showing only ${chosenLabel}` : "Click an item to highlight only it";
      hint.classList.toggle("on", !!chosenLabel);
    }
  }

  const catBand = (l, k) => {
    const n = l.categories.length;
    if (n < 2) return [-Infinity, Infinity];
    const h = 0.5 / (n - 1);
    return [k === 0 ? -Infinity : k / (n - 1) - h, k === n - 1 ? Infinity : k / (n - 1) + h];
  };

  function showCategoricalBand() {
    const l = active;
    if (!l || l.overlayOnly) return showOverlayFilter();
    const hint = legend.querySelector(".lg-hint");
    let picked = -1;
    legend.querySelectorAll(".lg-cat").forEach((b) => {
      const on = !!band && same(catBand(l, +b.dataset.k), band);
      if (on) picked = +b.dataset.k;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    legend.querySelector(".lg-cats")?.classList.toggle("filtered", !!band);
    if (hint) {
      hint.textContent = picked >= 0 ? `Showing only ${l.categories[picked].label}` : "Click a category to highlight";
      hint.classList.toggle("on", picked >= 0);
    }
  }

  function renderLegend() {
    if (!active) return renderTerrainLegend();
    const l = active;
    if (l.overlayOnly || l.format === "category" || l.scale === "categorical") return renderFilterableLegend(l);
    const ticks = [0, 0.25, 0.5, 0.75, 1]
      .map((t, k) => `<span style="left:${t * 100}%;transform:translateX(-${t * 100}%)">${esc(formatLensTick(l, t, k))}</span>`)
      .join("");
    const hib = l.higher_is === "good" ? `<span class="hib good">▲ Higher is better</span>` : "";
    legend.hidden = false;
    legend.classList.toggle("collapsed", collapsed);
    legend.innerHTML = `
      <div class="lg-head"><span class="lg-ic">${glyph(l, 16)}</span><span class="title">${esc(l.name)}</span>
        <button class="icon-btn lg-collapse" aria-expanded="${!collapsed}" title="${collapsed ? "Expand legend" : "Collapse legend"}">${collapsed ? "▴" : "▾"}</button>
        <button class="icon-btn lg-close" aria-label="Back to terrain" title="Back to terrain">${icon("close", "✕", { size: 11 })}</button></div>
      ${collapsed ? "" : `
        <div class="desc">${esc(l.description || l.unit || "")}</div>
        ${l.notes ? `<div class="lg-note">${esc(l.notes)}</div>` : ""}
        <div class="lg-scale" role="slider" tabindex="0" aria-label="Filter ${esc(l.name)} range"
          aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
          <canvas class="lg-hist" aria-hidden="true"></canvas>
          <div class="ramp" style="background:linear-gradient(90deg, ${(l.ramp || []).map(esc).join(",")})"><div class="band-mark" hidden></div></div>
        </div>
        <div class="ticks">${ticks}</div>
        <div class="lg-meta">${hib}<span class="src">${sourceLine(l)}</span></div>
        <div class="lg-hint" aria-live="polite">Hover or drag the scale to isolate a range</div>
      `}`;
    legend.querySelector(".lg-collapse").onclick = toggleCollapse;
    legend.querySelector(".lg-close").onclick = () => pick(null, false);
    if (!collapsed) {
      wireScale(legend.querySelector(".lg-scale"));
      drawHist();
    }
  }

  function drawHist() {
    const cv = legend.querySelector(".lg-hist");
    if (!cv || !active || active.overlayOnly || collapsed) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = cv.clientWidth || 256, cssH = cv.clientHeight || 38;
    if (cv.width !== Math.round(cssW * dpr)) cv.width = Math.round(cssW * dpr);
    if (cv.height !== Math.round(cssH * dpr)) cv.height = Math.round(cssH * dpr);
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!active.ramp?.length) return;
    ctx.clearRect(0, 0, cssW, cssH);
    const h = histogram(active);
    const stops = active.ramp.map(parseHex);
    const bw = cssW / BINS;
    for (let b = 0; b < BINS; b++) {
      const c = h.counts[b];
      if (!c) continue;
      const tc = (b + 0.5) / BINS;
      const hh = Math.max(1.5, Math.sqrt(c / h.max) * (cssH - 2));
      const inBand = !band || (tc >= band[0] && tc <= band[1]);
      const [r, g, bl] = rampColor(stops, tc);
      ctx.fillStyle = `rgba(${r | 0},${g | 0},${bl | 0},${inBand ? 1 : 0.22})`;
      ctx.fillRect(b * bw + 0.5, cssH - hh, Math.max(1, bw - 1), hh);
    }
    ctx.fillStyle = "rgba(201,164,92,.45)";
    ctx.fillRect(0, cssH - 1, cssW, 1);
  }

  function showBand() {
    if (!active) return;
    if (active.overlayOnly || active.format === "category" || active.scale === "categorical") return showCategoricalBand();
    const mark = legend.querySelector(".band-mark");
    const hint = legend.querySelector(".lg-hint");
    const scale = legend.querySelector(".lg-scale");
    if (!mark) return;
    if (!band) {
      mark.hidden = true;
      if (hint) { hint.textContent = "Hover or drag the scale to isolate a range"; hint.classList.remove("on"); }
    } else {
      const a = Math.max(0, band[0]), b = Math.min(1, band[1]);
      mark.hidden = false;
      mark.style.left = a * 100 + "%";
      mark.style.width = Math.max(0.5, (b - a) * 100) + "%";
      const lo = band[0] <= 0 ? "≤ " + formatLensValue(active, lensValueAt(active, b)) : null;
      const hi = band[1] >= 1 ? "≥ " + formatLensValue(active, lensValueAt(active, a)) : null;
      const txt = band[0] <= 0 && band[1] >= 1 ? "all values"
        : lo || hi || `${formatLensValue(active, lensValueAt(active, a))} – ${formatLensValue(active, lensValueAt(active, b))}`;
      if (hint) { hint.textContent = `Showing only ${txt}`; hint.classList.add("on"); }
      scale?.setAttribute("aria-valuenow", String(Math.round(((a + b) / 2) * 100)));
    }
    drawHist();
  }

  function normBand(t0, t1) {
    let a = Math.min(t0, t1), b = Math.max(t0, t1);
    a = Math.round(a * QUANT) / QUANT;
    b = Math.round(b * QUANT) / QUANT;
    if (b - a < 1 / QUANT) b = a + 1 / QUANT;
    return [a <= 0 ? -Infinity : a, b >= 1 ? Infinity : b];
  }
  const same = (p, q) => (p === q) || (p && q && p[0] === q[0] && p[1] === q[1]);
  function setBand(b) {
    if (same(b, band)) return;
    band = b;
    showBand();
    opts.onBand(b);
  }

  function wireScale(el) {
    if (!el) return;
    let dragFrom = null;
    let center = 0.5;
    const tAt = (e) => {
      const r = el.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      dragFrom = tAt(e);
      setBand(normBand(dragFrom - HOVER_HALF / 2, dragFrom + HOVER_HALF / 2));
    });
    el.addEventListener("pointermove", (e) => {
      const t = tAt(e);
      center = t;
      if (dragFrom != null) {
        if (Math.abs(t - dragFrom) > 0.01) setBand(normBand(dragFrom, t));
      } else if (e.pointerType === "mouse") {
        let a = t - HOVER_HALF, b = t + HOVER_HALF;
        if (b > 0.96) b = 1;
        if (a < 0.04) a = 0;
        setBand(normBand(a, b));
      }
    });
    const end = (e) => {
      if (dragFrom == null) return;
      const wasTap = Math.abs(tAt(e) - dragFrom) <= 0.01;
      dragFrom = null;
      if (e.pointerType !== "mouse" && wasTap) setBand(null);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", () => (dragFrom = null));
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse" && dragFrom == null) setBand(null);
    });
    el.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key];
      if (step) {
        e.preventDefault();
        center = Math.max(0, Math.min(1, center + step));
        setBand(normBand(center - HOVER_HALF, center + HOVER_HALF));
      } else if (e.key === "Escape" && band) {
        e.stopPropagation();
        setBand(null);
      }
    });
    el.addEventListener("blur", () => band && dragFrom == null && setBand(null));
  }

  window.addEventListener("resize", () => drawHist());

  return {
    render(lens, b = null) {
      active = lens;
      band = b;
      overlayFilter = null;
      renderQuick();
      if (!picker.hidden) renderPicker();
      renderLegend();
      showBand();
    },
    pickById(id) { return pick(id, false); },
    remember(id) {
      if (!byId.has(id) || recent.includes(id)) return;
      recent = [id, ...recent].slice(0, 3);
      saveJson(RECENT_KEY, recent);
      renderQuick();
    },
    openPicker,
    closePicker,
    clearBand() { setBand(null); },
    get pickerOpen() { return !picker.hidden; },
    get band() { return band; },
  };
}
