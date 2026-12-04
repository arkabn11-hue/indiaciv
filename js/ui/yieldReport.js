// Top-bar reports: click a national IndiaCiv metric for its definition, source, and State/UT + city leaderboards.
import { ZONE_META } from "../color.js";
import { compact, dollars, esc, formatMetric, int, money, pct } from "../format.js";
import { icon, glyph } from "./icon.js";

export const METRO_MIN = 250000;
const TOP = 10;

const LENS_FOR = {
  population: "density",
  gdp: "gdp",
  gold: "gdp",
  power: "resources_map",
  agriculture: "monsoon",
  food: "monsoon",
  science: "resources_map",
  culture: "ancient_empires",
  literacy: "literacy",
};

const fin = Number.isFinite;
const ratio = (a, b) => (fin(a) && fin(b) && b > 0 ? a / b : null);
export const signedPct = (g, d = 1) => {
  if (!fin(g)) return "–";
  const f = Math.abs(g) > 1.5 ? g / 100 : g;
  return `${f >= 0 ? "+" : "−"}${Math.abs(f * 100).toFixed(d)}%`;
};

export function count3(n) {
  if (!fin(n)) return "–";
  const a = Math.abs(n);
  const sig = (d, unit) => (n / d).toFixed(a / d >= 100 ? 0 : a / d >= 10 ? 1 : 2) + unit;
  if (a >= 1e12) return sig(1e12, "T");
  if (a >= 1e9) return sig(1e9, "B");
  if (a >= 1e6) return sig(1e6, "M");
  if (a >= 1e4) return sig(1e3, "K");
  return int(n);
}

export function fmtStat(def, v) {
  if (!fin(v)) return "–";
  if (def.format) return formatMetric({ ...def, value: v });
  if (def.unit === "usd") return money(v);
  if (def.unit === "rate" || def.format === "pct") return pct(v);
  return compact(v);
}

export function statDefs(nation) {
  const n = nation?.nation || {};
  const yieldByKey = new Map((nation?.yields || []).map((y) => [y.key, y]));
  if (Array.isArray(nation?.metrics) && nation.metrics.length) {
    return nation.metrics.map((m) => ({
      key: m.key,
      label: m.label,
      name: m.label,
      color: m.color || "#e8dcc0",
      iconId: m.icon || "pop",
      yield: yieldByKey.get(m.key) || null,
      emoji: "•",
      unit: m.unit || "",
      format: m.format || "compact",
      display: m.display || null,
      description: m.description || "",
      source: m.source || nation.vintage || "",
      value: m.value ?? null,
    }));
  }
  const yields = (nation?.yields || []).map((y) => ({
    key: y.key,
    label: y.label,
    name: y.key === "gold" ? `${y.label} (GDP)` : y.label,
    color: y.color,
    yield: y,
    unit: y.unit,
    format: y.unit === "usd" ? "usd" : "compact",
    description: y.description || "",
    source: nation?.vintage || "",
    value: y.key === "gold" ? n.gdp ?? n.yields?.gold ?? null : n.yields?.[y.key] ?? null,
  }));
  return [
    {
      key: "population", label: "Population", name: "Population", color: "#e8dcc0", iconId: "pop", emoji: "👥", unit: "residents",
      format: "compact", description: "Projected national population.", source: nation?.vintage || "", value: n.population ?? null,
    },
    ...yields,
  ];
}

function areas(states, cities) {
  const st = (Array.isArray(states) ? states : [])
    .map((o, i) => (o ? { kind: "state", ref: i, name: o.name || o.abbr || "?", sub: o.type === "ut" ? "UT" : "State", o } : null))
    .filter(Boolean);
  const metros = (Array.isArray(cities) ? cities : [])
    .filter(Boolean)
    .map((c) => ({
      kind: "city",
      ref: c.id,
      name: c.name,
      sub: [c.abbr, ZONE_META[c.zone]?.label].filter(Boolean).join(" · "),
      o: c,
    }));
  return { st, metros };
}

function rank(list, valueOf, { asc = false, min = 0, fmt = count3, exact = int, subOf = null } = {}) {
  return list
    .filter((r) => !min || (r.o.population ?? 0) >= min)
    .map((r) => ({ r, v: valueOf(r.o) }))
    .filter((x) => fin(x.v))
    .sort((a, b) => (asc ? a.v - b.v : b.v - a.v))
    .slice(0, TOP)
    .map(({ r, v }, i) => ({
      rank: i + 1,
      kind: r.kind,
      ref: r.ref,
      name: r.name,
      sub: subOf ? subOf(r.o) : r.sub,
      value: v,
      text: fmt(v),
      exact: exact ? exact(v) : "",
    }));
}

export function buildReport(key, { nation, states, cities, lenses } = {}) {
  const def = statDefs(nation).find((d) => d.key === key);
  if (!def) return null;
  const n = nation?.nation || {};
  const { st, metros } = areas(states, cities);
  const fmt = (v) => fmtStat(def, v);
  const rep = {
    key,
    def,
    total: def.value,
    totalText: def.display || fmt(def.value),
    context: [],
    definition: def.description,
    source: def.source,
    breakdown: null,
    boards: { note: "", statesNote: `Ranks all ${st.length} States & Union Territories.`, modes: [] },
    lens: null,
  };
  const lensId = LENS_FOR[key];
  const lens = lensId && Array.isArray(lenses) ? lenses.find((l) => l.id === lensId) : null;
  if (lens) rep.lens = { id: lens.id, name: lens.name || lens.id, unit: lens.unit || "" };

  if (key === "population") {
    const density = (o) => ratio(o.population, o.area_km2);
    rep.context.push(`${st.filter((r) => r.o.type !== "ut").length} States & ${st.filter((r) => r.o.type === "ut").length} Union Territories mapped`);
    rep.boards.modes = [
      { id: "abs", label: "Largest", states: rank(st, (o) => o.population), metros: rank(metros, (o) => o.population) },
      {
        id: "rel", label: "Density / Growth", hint: "States & UTs ranked by residents/km² · Cities by annual growth rate.",
        states: rank(st, density, { fmt: (v) => `${Math.round(v)} /km²`, exact: (v) => `${Math.round(v)} residents/km²` }),
        metros: rank(metros, (o) => o.growth, { fmt: signedPct, exact: (v) => signedPct(v, 2), min: METRO_MIN }),
      },
    ];
  } else if (key === "gdp" || key === "gold") {
    const gdpVal = (o) => o.gsdp_usd ?? o.gdp ?? o.yields?.gold ?? null;
    const perCap = (o) => o.gdp_per_capita_usd ?? ratio(gdpVal(o), o.population);
    const natPc = ratio(def.value, n.population);
    if (natPc) rep.context.push(`${money(natPc)} nominal GDP per person`);
    rep.boards.modes = [
      { id: "abs", label: "Total GSDP / Output", states: rank(st, gdpVal, { fmt: money, exact: dollars }), metros: rank(metros, (o) => o.yields?.gold, { fmt: compact }) },
      { id: "rel", label: "Per Capita", hint: "Nominal GSDP per resident across Indian States & UTs.", states: rank(st, perCap, { fmt: dollars, exact: dollars }), metros: rank(metros, (o) => o.yields?.gold, { fmt: compact }) },
    ];
  } else if (key === "power") {
    const gwVal = (o) => o.power_gw ?? o.yields?.production ?? null;
    rep.context.push("Non-fossil renewables (solar, wind, hydro, nuclear) represent ~46% of total capacity");
    rep.boards.modes = [
      { id: "abs", label: "Installed GW", states: rank(st, gwVal, { fmt: (v) => `${v.toFixed(1)} GW`, exact: (v) => `${v.toFixed(2)} GW` }), metros: rank(metros, (o) => o.yields?.production) },
      { id: "rel", label: "Industrial Index", states: rank(st, (o) => o.yields?.production), metros: rank(metros, (o) => o.yields?.production) },
    ];
  } else if (key === "literacy") {
    const lit = (o) => o.literacy_rate;
    const urb = (o) => o.urbanization;
    rep.boards.modes = [
      { id: "abs", label: "Literacy Rate", states: rank(st, lit, { fmt: (v) => pct(v, 1), exact: (v) => pct(v, 1) }), metros: rank(metros, (o) => o.yields?.science) },
      { id: "rel", label: "Urbanization", states: rank(st, urb, { fmt: (v) => pct(v, 1), exact: (v) => pct(v, 1) }), metros: rank(metros, (o) => o.yields?.science) },
    ];
  } else {
    const yKey = key === "agriculture" ? "food" : key;
    rep.boards.modes = [
      { id: "abs", label: "Leaders", states: rank(st, (o) => o.yields?.[yKey]), metros: rank(metros, (o) => o.yields?.[yKey]) },
    ];
  }
  return rep;
}

const defIcon = (def, size) => (def.yield ? glyph(def.yield, size) : icon(def.iconId, def.emoji || "•", { size }));

function boardHtml(rows) {
  if (!rows?.length) return `<p class="muted yr-empty">No city breakdown available for this national indicator.</p>`;
  const max = Math.max(0, ...rows.map((r) => Math.abs(r.value)));
  return `<ol class="yr-list">${rows
    .map((r) => {
      const w = max > 0 ? (Math.abs(r.value) / max) * 100 : 0;
      const tip = `Open ${r.name}${r.exact && r.exact !== r.text ? ` (${r.exact})` : ""}`;
      return `<li><button class="yr-row" data-kind="${r.kind}" data-ref="${esc(r.ref)}" title="${esc(tip)}">
        <span class="yr-rk">${r.rank}</span>
        <span class="yr-nm">${esc(r.name)}${r.sub ? ` <span class="muted">${esc(r.sub)}</span>` : ""}</span>
        <span class="yr-v">${esc(r.text)}</span>
        <span class="yr-track"><i style="width:${w.toFixed(1)}%"></i></span></button></li>`;
    })
    .join("")}</ol>`;
}

export function initYieldReports(opts) {
  const bar = document.getElementById("yields");
  const pop = document.getElementById("yield-report");
  const none = { open() { }, close() { }, toggle() { }, get isOpen() { return false; }, build: () => null };
  if (!bar || !pop) return none;
  const data = { nation: opts.nation, states: opts.states, cities: opts.cities, lenses: opts.lenses };
  const cityById = new Map((opts.cities || []).map((c) => [String(c.id), c]));
  const cache = new Map();
  const build = (key) => {
    if (!cache.has(key)) cache.set(key, buildReport(key, data));
    return cache.get(key);
  };
  let current = null;
  let tab = opts.states?.length ? "states" : "metros";
  let mode = "abs";

  const buttons = () => [...bar.querySelectorAll("[data-report]")];
  const isMobile = () => matchMedia("(max-width: 700px)").matches;

  function position() {
    if (!current) return;
    const top = document.getElementById("topbar")?.getBoundingClientRect().bottom ?? 40;
    pop.style.top = Math.round(top) + (isMobile() ? 0 : 6) + "px";
    if (isMobile()) { pop.style.left = ""; return; }
    const r = current.btn.getBoundingClientRect();
    const w = pop.offsetWidth || 440;
    pop.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left - 14))) + "px";
  }

  function render() {
    const { rep } = current;
    const def = rep.def;
    const modes = rep.boards.modes;
    if (!modes.some((m) => m.id === mode)) mode = modes[0]?.id || "abs";
    const m = modes.find((x) => x.id === mode);
    const hasStates = modes.some((x) => x.states.length), hasMetros = modes.some((x) => x.metros.length);
    if (tab === "states" && !hasStates && hasMetros) tab = "metros";
    pop.style.setProperty("--yc", def.color || "var(--gold-bright)");
    pop.innerHTML = `
      <div class="yr-head">
        <span class="yr-ic" style="color:${esc(def.color)}">${defIcon(def, 26)}</span>
        <div class="yr-titles"><div class="yr-kind">India National Report</div><h2 id="yr-title">${esc(def.name)}</h2></div>
        <button class="icon-btn yr-close" aria-label="Close report (Esc)" title="Close (Esc)">${icon("close", "✕", { size: 12 })}</button>
      </div>
      <div class="yr-total"><b style="color:${esc(def.color)}">${esc(rep.totalText)}</b>
        ${rep.context.length ? `<ul class="yr-ctx">${rep.context.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}</div>
      ${rep.definition ? `<p class="yr-def">${esc(rep.definition)}</p>` : ""}
      ${rep.source ? `<div class="yr-src">Source: ${esc(rep.source)}</div>` : ""}
      ${modes.length ? `<section class="yr-sec"><h3>Leaderboards</h3>
        <div class="yr-controls">
          <div class="yr-tabs" role="tablist" aria-label="Areas">
            <button role="tab" id="yr-tab-states" data-tab="states" aria-controls="yr-board" aria-selected="${tab === "states"}" tabindex="${tab === "states" ? 0 : -1}" ${hasStates ? "" : "disabled"}>States &amp; UTs</button>
            <button role="tab" id="yr-tab-metros" data-tab="metros" aria-controls="yr-board" aria-selected="${tab === "metros"}" tabindex="${tab === "metros" ? 0 : -1}" ${hasMetros ? "" : "disabled"}>Cities</button>
          </div>
          ${modes.length > 1 ? `<div class="yr-modes" role="group" aria-label="Ranking">${modes
          .map((x) => `<button data-mode="${x.id}" aria-pressed="${x.id === mode}">${esc(x.label)}</button>`).join("")}</div>` : ""}
        </div>
        <p class="yr-note yr-hint">${esc(hintText(m))}</p>
        <div id="yr-board" role="tabpanel" aria-labelledby="yr-tab-${tab}">${boardHtml(m?.[tab])}</div></section>` : ""}
      ${rep.lens ? `<div class="yr-foot"><p class="yr-note yr-lens-note">Explore spatially via ${esc(rep.lens.name)} lens.</p>
        <button class="btn yr-lens" data-lens="${esc(rep.lens.id)}">${icon("layers", "🗺️", { size: 14 })}Open ${esc(rep.lens.name)} lens</button></div>` : ""}`;
  }

  function hintText(m) {
    const parts = [m?.hint || ""];
    if (tab === "states" && current.rep.boards.statesNote) parts.push(current.rep.boards.statesNote);
    return parts.filter(Boolean).join(" ");
  }

  function renderBoard() {
    const m = current.rep.boards.modes.find((x) => x.id === mode);
    pop.querySelectorAll("[data-tab]").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    pop.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    const hint = pop.querySelector(".yr-hint");
    if (hint) hint.textContent = hintText(m);
    const board = pop.querySelector("#yr-board");
    if (board) {
      board.setAttribute("aria-labelledby", `yr-tab-${tab}`);
      board.innerHTML = boardHtml(m?.[tab]);
    }
  }

  function open(key, btn) {
    const rep = build(key);
    if (!rep) return;
    if (current && current.btn !== btn) current.btn.setAttribute("aria-expanded", "false");
    if (!current || current.key !== key) mode = "abs";
    current = { key, btn, rep };
    for (const b of buttons()) b.classList.toggle("open", b === btn);
    btn.setAttribute("aria-expanded", "true");
    pop.setAttribute("aria-labelledby", "yr-title");
    render();
    pop.hidden = false;
    pop.scrollTop = 0;
    position();
    btn.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    pop.focus({ preventScroll: true });
  }

  function close(restoreFocus = true) {
    if (!current) return;
    const { btn } = current;
    btn.setAttribute("aria-expanded", "false");
    btn.classList.remove("open");
    current = null;
    pop.hidden = true;
    pop.innerHTML = "";
    if (restoreFocus && document.contains(btn)) btn.focus();
  }

  bar.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-report]");
    if (!btn) return;
    if (current?.btn === btn) close();
    else open(btn.dataset.report, btn);
  });

  pop.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t || !current) return;
    if (t.classList.contains("yr-close")) return close();
    if (t.dataset.tab) { tab = t.dataset.tab; return renderBoard(); }
    if (t.dataset.mode) { mode = t.dataset.mode; return renderBoard(); }
    if (t.dataset.lens) { const id = t.dataset.lens; close(); return opts.onLens?.(id); }
    if (t.dataset.kind === "state") { close(false); return opts.onState?.(Number(t.dataset.ref)); }
    if (t.dataset.kind === "city") {
      const city = cityById.get(t.dataset.ref);
      if (!city) return close();
      close(false);
      return opts.onCity?.(city);
    }
  });

  document.addEventListener("pointerdown", (e) => {
    if (current && !pop.contains(e.target) && !e.target.closest?.("[data-report]")) close(false);
  });
  window.addEventListener("resize", position);
  bar.addEventListener("scroll", position, { passive: true });
  document.getElementById("topbar")?.addEventListener("scroll", position, { passive: true });

  return {
    open(key) {
      const btn = buttons().find((b) => b.dataset.report === key);
      if (btn) open(key, btn);
    },
    close,
    toggle(key) {
      if (current?.key === key) close();
      else this.open(key);
    },
    build,
    get isOpen() { return !!current; },
    get key() { return current?.key ?? null; },
  };
}
