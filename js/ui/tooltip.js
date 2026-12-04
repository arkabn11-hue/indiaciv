import { ZONE_META } from "../color.js";
import { esc, int, popShort, compact } from "../format.js";
import { formatLensValue } from "./lenses.js";
import { glyph } from "./icon.js";
import { FOREIGN } from "../world.js";

const el = () => document.getElementById("tooltip");
const nameOf = (table, id) => table.find((t) => t.id === id)?.name;

export function showCellTooltip(mx, my, w, i, lens, showResources = true) {
  const raw = w.raw;
  const lines = [];
  const city = w.cityByCell.get(i);
  if (city) {
    const zoneLabel = ZONE_META[city.zone]?.label || "";
    const cap = city.isNationalCapital ? "★ National Capital" : city.isStateCapital ? "◆ Capital" : `Tier ${city.tier || 2}`;
    lines.push(`<b>${esc(city.name)}</b> <span class="muted">· ${popShort(city.population)}${zoneLabel ? ` · ${esc(zoneLabel)}` : ""} · ${cap}</span>`);
  }

  const wt = w.water[i];
  if (wt) {
    const depth = raw.elev[i] < 0 ? ` <span class="muted">· ${int(-raw.elev[i])} m deep</span>` : "";
    lines.push(`<b>${esc(nameOf(w.tables.water, wt) || "Sea")}</b>${depth}`);
  } else {
    const cover = w.cover[i] > 0 ? nameOf(w.tables.cover, w.cover[i]) : null;
    const relief = w.relief[i] > 0 ? nameOf(w.tables.relief, w.relief[i]) : null;
    const terrain = [cover, relief].filter(Boolean).join(" · ") || (relief ?? "Land");
    lines.push(`<b>${esc(terrain)}</b> <span class="muted">· ${int(raw.elev[i])} m</span>`);
  }

  const o = raw.owner[i];
  if (o >= 0) {
    const st = raw.states[o];
    const kindTag = st.type === "ut" ? "Union Territory" : "State";
    lines.push(`${esc(st.name)} <span class="muted">(${kindTag})</span>`);
    if (lens && !lens.overlayOnly && lens.values) {
      const si = lens.values.length === raw.states.length ? o : i;
      const val = lens.values[si];
      const lbl = lens.rawLabels?.[si];
      lines.push(`${glyph(lens, 13)} ${esc(lens.name)}: <b>${esc(lbl ?? formatLensValue(lens, val))}</b>`);
    }
  } else if (o === FOREIGN) {
    lines.push(`<span class="muted">Beyond Indian borders (for context)</span>`);
  }

  const res = showResources && w.resources?.byCell.get(i);
  if (res) {
    for (const it of res.slice(0, 4)) {
      const t = w.resources.typeById.get(it.type);
      const num = it.value == null ? "" : Math.abs(it.value) < 1e6 ? int(it.value) : compact(it.value);
      const val = num ? ` · ${num}${t?.unit ? " " + esc(t.unit) : ""}` : "";
      const kind = it.name && it.name !== t?.name ? ` <span class="muted">· ${esc(t?.name || "")}${val}</span>` : `<span class="muted">${val}</span>`;
      lines.push(`<span style="color:${esc(t?.color || "#efe4c6")}">${glyph(t, 13)}</span> ${esc(it.name || t?.name || it.type)}${kind}`);
    }
    if (res.length > 4) lines.push(`<span class="muted">+${res.length - 4} more</span>`);
  }
  if (city) lines.push(`<span class="muted">Click to inspect city</span>`);
  else if (o >= 0) lines.push(`<span class="muted">Click to inspect ${esc(raw.states[o].name)}</span>`);
  show(mx, my, lines.join("<br>"));
}

export function showHtmlTooltip(mx, my, content) {
  if (content == null || content === "") return hideTooltip();
  const html = typeof content === "string" ? content : esc(content.text ?? "");
  show(mx, my, html);
}

export function showCityTooltip(mx, my, city) {
  const zone = ZONE_META[city.zone]?.label;
  const role = city.isNationalCapital ? "★ National Capital" : city.isStateCapital ? "◆ State/UT Capital" : `Tier ${city.tier || 2}`;
  show(mx, my, `<b>${esc(city.full || city.name)}</b><br><span class="muted">${popShort(city.population)} · ${esc(role)}${zone ? ` · ${esc(zone)}` : ""} · Click to open</span>`);
}

function show(mx, my, html) {
  const t = el();
  if (!t) return;
  t.innerHTML = html;
  t.hidden = false;
  const r = t.getBoundingClientRect();
  t.style.left = Math.max(4, Math.min(window.innerWidth - r.width - 8, mx + 14)) + "px";
  t.style.top = Math.max(4, Math.min(window.innerHeight - r.height - 8, my + 14)) + "px";
}

export function hideTooltip() {
  const t = el();
  if (t) t.hidden = true;
}
