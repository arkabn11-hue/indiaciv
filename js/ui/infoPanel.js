// Shared building blocks for the city and state/UT inspector panels (#city-panel).
import { ZONE_META } from "../color.js";
import { compact, dollars, esc, int, money, pct, yieldValue } from "../format.js";
import { icon, glyph } from "./icon.js";

const panelEl = () => document.getElementById("city-panel");

export function zoneBadge(zone) {
  const z = ZONE_META[zone];
  if (!z) return "";
  return `<span class="chip zone-chip" style="border-color:${esc(z.hex)}"><i class="zdot" style="background:${esc(z.hex)}"></i>${esc(z.label)}</span>`;
}

export function yieldGrid(nation, yields, ranks = null, rankOf = 0) {
  return (nation.yields || [])
    .map((y) => {
      const v = yields?.[y.key];
      const r = ranks?.[y.key];
      const label = y.key === "gold" ? "GDP" : y.label;
      return `<div class="yield-tile" title="${esc(y.label)}: ${esc(y.description || "")}">
        <div class="ico" style="color:${esc(y.color)}">${glyph(y, 20)}</div>
        <div class="val" style="color:${esc(y.color)}">${yieldValue(y, v)}</div>
        <div class="lbl">${esc(label)}</div>
        ${r ? `<div class="rank" title="Rank across all ${rankOf} States & UTs">#${r} of ${rankOf}</div>` : ""}</div>`;
    })
    .join("");
}

export function statRow(ic, fallback, label, v, nv, fmt, higherIsGood) {
  let cmp = "";
  if (v != null && nv != null && nv !== 0) {
    const ratio = v / nv;
    const cls = Math.abs(ratio - 1) < 0.03 || higherIsGood == null ? "" : (higherIsGood ? ratio >= 1 : ratio <= 1) ? "good" : "bad";
    const arrow = Math.abs(ratio - 1) < 0.03 ? "≈" : ratio > 1 ? "▲" : "▼";
    cmp = `<span class="cmp ${cls}">${arrow} India ${fmt(nv)}</span>`;
  }
  return `<div class="stat-row"><span class="sl">${icon(ic, fallback, { size: 14 })}${esc(label)}</span><span><b>${fmt(v)}</b>${cmp}</span></div>`;
}

export function stateIndicators(st, n) {
  const rows = [];
  if (st.literacy_rate != null) {
    rows.push(statRow("l-degrees", "📚", "Literacy rate", st.literacy_rate, n?.literacy_rate, (x) => pct(x), true));
  }
  if (st.urbanization != null) {
    rows.push(statRow("l-developed", "🏙️", "Urbanization", st.urbanization, null, (x) => pct(x), null));
  }
  if (st.gdp_per_capita_usd != null) {
    const natPc = n?.gdp && n?.population ? n.gdp / n.population : null;
    rows.push(statRow("l-income", "💵", "GSDP per capita", st.gdp_per_capita_usd, natPc, dollars, true));
  }
  if (st.gsdp_usd != null) {
    rows.push(`<div class="stat-row"><span class="sl">${icon("y-gold", "💰", { size: 14 })}State GSDP</span><span><b>${money(st.gsdp_usd)}</b></span></div>`);
  }
  if (st.power_gw != null) {
    rows.push(`<div class="stat-row"><span class="sl">${icon("y-production", "⚡", { size: 14 })}Installed power</span><span><b>${compact(st.power_gw)} GW</b></span></div>`);
  }
  if (st.area_km2 != null) {
    rows.push(`<div class="stat-row"><span class="sl">${icon("terrain", "🗺️", { size: 14 })}Area</span><span><b>${int(st.area_km2)} km²</b></span></div>`);
  }
  return rows.join("");
}

export function growthSpan(o, n = null) {
  if (!Number.isFinite(o?.growth)) return "";
  const g = Math.abs(o.growth) > 1.5 ? o.growth / 100 : o.growth;
  const p = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%`;
  const nat = Number.isFinite(n?.growth) ? ` (India GDP ${p(n.growth)})` : "";
  const tip = `Estimated annual demographic / urban growth: ${p(g)}${nat}`;
  const cls = g >= 0 ? "good" : "bad";
  return ` · <span class="growth ${cls}" title="${esc(tip)}">${g >= 0 ? "▲" : "▼"} ${Math.abs(g * 100).toFixed(1)}%</span>`;
}

export const popLine = (o, extra = "") =>
  o?.population != null
    ? `<div class="cp-pop">${icon("pop", "👥", { size: 16 })} <b>${int(o.population)}</b> residents${extra}</div>`
    : "";

export function showPanel(spec) {
  const panel = panelEl();
  panel.dataset.kind = spec.kind;
  panel.setAttribute("aria-label", `${spec.kindLabel || (spec.kind === "state" ? "State" : "City")}: ${spec.title}`);
  panel.innerHTML = `
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="cp-head">
      <div class="stripe" style="background:${spec.stripe}"></div>
      <button class="icon-btn cp-close" aria-label="Close panel (Esc)" title="Close (Esc)">${icon("close", "✕", { size: 13 })}</button>
      <div class="cp-kind">${esc(spec.kindLabel || (spec.kind === "state" ? "State" : "City"))}</div>
      <h2 class="cp-name">${spec.titleHtml ?? esc(spec.title)}</h2>
      ${spec.sub ? `<div class="cp-full">${spec.sub}</div>` : ""}
      ${spec.headExtra || ""}
    </div>
    ${spec.sections.filter(Boolean).map((s) => `<section class="cp-section"><h3>${s.title}</h3>${s.html}</section>`).join("")}
    <div class="cp-foot">${spec.foot || ""} <a href="#" data-pedia>Almanac ›</a></div>`;
  panel.hidden = false;
  panel.scrollTop = 0;
  panel.classList.remove("dragging-sheet");
  panel.style.transform = "";
  document.body.classList.add("panel-open");
  panel.querySelector(".cp-close").onclick = spec.onClose;
  panel.querySelector("[data-pedia]").onclick = (e) => {
    e.preventDefault();
    spec.onPedia?.();
  };
  spec.wire?.(panel);
}

export function hidePanel() {
  const panel = panelEl();
  panel.hidden = true;
  panel.innerHTML = "";
  delete panel.dataset.kind;
  document.body.classList.remove("panel-open");
}

export function installSheetSwipe(onClose) {
  const panel = panelEl();
  let start = null;
  panel.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !matchMedia("(max-width: 700px)").matches) return;
    const fromHead = e.target.closest(".sheet-grip, .cp-head");
    if (!fromHead && panel.scrollTop > 0) return;
    if (e.target.closest("button, a, input")) return;
    start = { y: e.clientY, id: e.pointerId, dy: 0, head: !!fromHead };
  });
  panel.addEventListener("pointermove", (e) => {
    if (!start || e.pointerId !== start.id) return;
    start.dy = Math.max(0, e.clientY - start.y);
    if (start.dy > 6 && (start.head || panel.scrollTop <= 0)) {
      panel.classList.add("dragging-sheet");
      panel.style.transform = `translateY(${start.dy}px)`;
    }
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dy = start.dy;
    start = null;
    panel.classList.remove("dragging-sheet");
    panel.style.transform = "";
    if (dy > 80) onClose();
  };
  panel.addEventListener("pointerup", end);
  panel.addEventListener("pointercancel", end);
}
