import { css } from "../color.js";
import { esc, popShort } from "../format.js";
import { yieldGrid, stateIndicators, popLine, growthSpan, zoneBadge, showPanel } from "./infoPanel.js";

function computeStateRanks(states, key) {
  const vals = states.map((s, i) => ({ i, v: s.yields?.[key] ?? (key === "gold" ? s.gsdp_usd : null) })).filter((x) => Number.isFinite(x.v));
  vals.sort((a, b) => b.v - a.v);
  const rank = new Map();
  vals.forEach((x, k) => rank.set(x.i, k + 1));
  return rank;
}

export function openStatePanel(idx, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const geo = w.raw.states[idx] || {};
  const list = ctx.states || w.raw.states || [];
  const st = list[idx] || geo;
  const name = st.name || geo.name || "State";
  const abbr = st.abbr || geo.abbr || "";
  const code = st.code || geo.code || "";
  const count = list.length || 36;
  const isUT = st.type === "ut";

  // Build ranks across all 36 States & UTs
  const ranks = {};
  for (const y of nation.yields || []) {
    const rMap = computeStateRanks(list, y.key);
    if (rMap.has(idx)) ranks[y.key] = rMap.get(idx);
  }

  const cities = (ctx.cities || [])
    .filter((c) => c.stateCode === code || c.abbr === abbr || (c.states || []).includes(abbr))
    .slice(0, 12);

  const cityRows = cities.length
    ? `<div class="city-list">${cities
      .map((c) => {
        const badge = c.isNationalCapital ? "★ " : c.isStateCapital ? "◆ " : "";
        return `<button class="city-row" data-city="${esc(c.id)}" title="${esc(c.full || c.name)}">
            <span class="cr-name">${badge}${esc(c.name)} <span class="muted">· T${c.tier || 2}</span></span>
            <span class="cr-pop">${popShort(c.population)}</span><span class="cr-go" aria-hidden="true">›</span></button>`;
      })
      .join("")}</div>`
    : `<p class="muted">No cities mapped inside this ${isUT ? "Union Territory" : "State"}.</p>`;

  const langs = Array.isArray(st.primary_languages) && st.primary_languages.length
    ? `<div class="chips">${st.primary_languages.map((l) => `<span class="chip">${esc(l)}</span>`).join("")}</div>`
    : "";
  const sectors = Array.isArray(st.key_sectors) && st.key_sectors.length
    ? `<div class="chips">${st.key_sectors.map((s) => `<span class="chip">${esc(s)}</span>`).join("")}</div>`
    : "";

  const indHtml = stateIndicators(st, n);

  showPanel({
    kind: "state",
    kindLabel: isUT ? "Union Territory" : "State of India",
    stripe: css(w.stateColor[idx] || [190, 190, 190]),
    title: name,
    sub: `${esc(abbr)}${code ? ` · ${esc(code)}` : ""}${st.capital ? ` · Capital: ${esc(st.capital)}` : ""}<div class="chips">${zoneBadge(st.zone)}</div>`,
    headExtra: st.population != null ? popLine(st, growthSpan(st, n)) : "",
    sections: [
      st.yields && { title: `Yields · rank among ${count} States & UTs`, html: `<div class="yield-grid">${yieldGrid(nation, st.yields, ranks, count)}</div>` },
      indHtml && { title: "Socio-Economic Indicators", html: indHtml },
      (langs || sectors) && {
        title: "Languages & Key Sectors",
        html: `${langs ? `<div style="margin-bottom:6px"><span class="muted" style="font-size:11px">Languages</span>${langs}</div>` : ""}${sectors ? `<div><span class="muted" style="font-size:11px">Key sectors</span>${sectors}</div>` : ""}`,
      },
      { title: `Major Cities (${cities.length})`, html: cityRows },
    ],
    foot: `Source: ${esc(st.source || nation.vintage || "MoSPI · RBI · Census of India")}. Ranks include all 28 States + 8 UTs.`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-city]").forEach((b) => {
        b.onclick = () => {
          const c = ctx.cities.find((x) => x.id === b.dataset.city);
          if (c) ctx.onCity(c);
        };
      });
    },
  });
}
