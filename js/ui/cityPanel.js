import { ZONE_META, css } from "../color.js";
import { esc } from "../format.js";
import { stateIndex } from "../world.js";
import { yieldGrid, popLine, growthSpan, zoneBadge, showPanel, hidePanel } from "./infoPanel.js";

export function openCityPanel(city, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const zColor = ZONE_META[city.zone]?.hex;
  const owner = city.cell != null ? w.raw.owner[city.cell] : -1;
  const col = zColor || css(w.stateColor[owner] || [190, 190, 190]);

  const stIdx = city.stateCode ? stateIndex(w, city.stateCode) : owner;
  const st = stIdx >= 0 ? w.raw.states[stIdx] : null;
  const stateChip = st && ctx.onState
    ? `<button class="chip" data-state="${stIdx}" title="Open ${esc(st.name)}">${esc(st.name)} (${esc(st.abbr)})</button>`
    : st ? `<span class="chip">${esc(st.name)}</span>` : "";

  const roleChip = city.isNationalCapital
    ? `<span class="chip">★ National Capital</span>`
    : city.isStateCapital
      ? `<span class="chip">◆ State/UT Capital</span>`
      : `<span class="chip">Tier ${city.tier || 2} City</span>`;

  const tags = Array.isArray(city.tags) && city.tags.length
    ? `<div class="chips">${city.tags.map((t) => `<span class="chip">${esc(String(t).replace(/_/g, " "))}</span>`).join("")}</div>`
    : "";

  const growth = growthSpan(city, n);

  showPanel({
    kind: "city",
    kindLabel: `Tier ${city.tier || 2} Urban Centre`,
    stripe: col,
    title: city.name,
    titleHtml: `${city.isNationalCapital ? `<span class="cap" title="National Capital">★</span> ` : city.isStateCapital ? `<span class="cap" title="State/UT Capital">◆</span> ` : ""}${esc(city.name)}`,
    sub: `${esc(city.full || "")}<div class="chips">${zoneBadge(city.zone)}${roleChip}${stateChip}</div>`,
    headExtra: popLine(city, growth),
    sections: [
      city.blurb && { title: "Overview", html: `<p class="muted" style="line-height:1.5;color:var(--ink)">${esc(city.blurb)}</p>${tags}` },
      city.yields && { title: "Civ Yields", html: `<div class="yield-grid">${yieldGrid(nation, city.yields)}</div>` },
    ],
    foot: `Sources: ${esc(nation.vintage || "Census of India · MoSPI · RBI")}.`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
    },
  });
}

export const closeCityPanel = hidePanel;
