// The Almanac for IndiaCiv: explains Indian metrics, all 28 States + 8 UTs, Terrain, Lenses, and Data Sources.
import { ZONE_META, ZONE_ORDER } from "../color.js";
import { resolveTables } from "../terrain.js";
import { esc } from "../format.js";
import { icon, glyph } from "./icon.js";

const COVER_ICON = { forest_deciduous: "l-forest", forest_evergreen: "l-forest", forest_mixed: "l-forest", cropland: "l-farmland", pasture: "l-farmland", urban: "l-developed" };

export function initPedia(data) {
  const modal = document.getElementById("pedia");
  const card = modal.querySelector(".modal-card");
  const nav = document.getElementById("pedia-nav");
  const body = document.getElementById("pedia-body");
  const srcObj = (id) => data.sources?.find((s) => s.id === id || s.title === id);
  let restoreFocus = null;

  const h2 = (ic, fb, text) => `<h2>${icon(ic, fb, { size: 24 })}<span>${esc(text)}</span></h2>`;

  const pages = {
    "About IndiaCiv": () => `
      ${h2("pedia", "📖", "About IndiaCiv")}
      <p><b>IndiaCiv</b> is an open-source, Civilization-style interactive strategy map of the Republic of India covering all
      <b>28 States and 8 Union Territories</b>—including <b>Andaman &amp; Nicobar Islands</b> and <b>Lakshadweep</b> in clearly labeled sea callout frames.</p>
      <h4>How It Works</h4>
      <p>The subcontinent is projected using an <b>India Albers Equal-Area Conic</b> projection (standard parallels 12.5°N &amp; 30.5°N, central meridian 82.5°E)
      and tessellated into <b>${data.world.grid.cols}×${data.world.grid.rows}</b> hexes (~${data.world.grid.radius * 2} km width).</p>
      <p><b>Hierarchical Cities (LOD):</b> At macro zoom, only 15 major Tier-1 metros and regional capitals appear so the map breathes cleanly.
      Zooming in dynamically reveals Tier-2 and Tier-3 cities using collision-free multi-anchor banners that never cover state labels.</p>
      <h4>Controls</h4>
      <p>Drag or WASD / arrow keys to pan · scroll, +/– or double-click to zoom · click any city or State/UT to inspect it ·
      <b>/</b> or <b>⌘K</b> to search · <b>L</b> to cycle lenses · <b>R</b> to toggle resources · <b>Esc</b> to close panels.</p>`,
    "Zone Legend & Tiers": () => `
      ${h2("y-culture", "🧭", "City Zones & Tiers")}
      <p>City population badges on the map are color-coded by <b>Indian geographical zone</b> so regional distribution is immediately legible:</p>
      <table>
        ${ZONE_ORDER.map((z) => {
          const m = ZONE_META[z];
          return `<tr><td class="nm"><span class="swatch" style="background:${esc(m.hex)}"></span><b>${esc(m.label)} India</b></td><td>Zone badge color for metros and capitals in ${esc(m.label)} States &amp; UTs.</td></tr>`;
        }).join("")}
      </table>
      <h4>Capital &amp; Tier Symbols</h4>
      <p><b>★ National Capital:</b> New Delhi · <b>◆ State / UT Capital:</b> Regional administrative seats ·
      <b>Tier 1:</b> 15 headline metros shown at 100% macro zoom · <b>Tier 2 &amp; 3:</b> revealed smoothly as you zoom in.</p>`,
    "States & UTs": () => `
      ${h2("terrain", "🗺️", "28 States & 8 Union Territories")}
      <p>Click any land hex to open that State or Union Territory's panel, including population, GSDP, per-capita income,
      adult literacy rate, urbanization, installed power capacity (GW), primary languages, key economic sectors, and rankings across all 36 units.</p>
      <table>
        ${(data.states || []).map((s) => `<tr><td class="nm"><b>${esc(s.name)}</b> (${esc(s.abbr)})</td><td>${s.type === "ut" ? "Union Territory" : "State"} · ${esc(ZONE_META[s.zone]?.label || s.zone)} · Capital: ${esc(s.capital || "–")}</td></tr>`).join("")}
      </table>`,
    Terrain: () => {
      const t = data.w?.tables || resolveTables(data.world.tables);
      const row = (x) => `<tr><td class="nm">${x.color ? `<span class="swatch" style="background:${esc(x.color)}"></span>` : ""}${
        COVER_ICON[x.key] ? icon(COVER_ICON[x.key], "", { size: 15 }) + " " : ""}<b>${esc(x.name)}</b></td><td>${esc(x.rule || "")}</td></tr>`;
      return `
      ${h2("terrain", "🗺️", "Indian Terrain & Physiography")}
      <p>Macro Terrain keeps hexes clean at country scale and smoothly fades in Himalayas alpine ridges, Thar Desert salt dunes,
      Deccan traps, Indo-Gangetic Plains cropland, ports, Golden Quadrilateral highways, Indian Railways corridors, and Wonders as you zoom in.</p>
      <h4>Land Cover</h4>
      <table>${t.cover.filter((x) => x.id > 0).map(row).join("")}</table>
      <h4>Relief</h4>
      <table>${t.relief.map(row).join("")}</table>`;
    },
    "Modular Lenses": () => `
      ${h2("layers", "▤", "Modular Lenses")}
      <p>Lenses in <b>IndiaCiv</b> use a plugin architecture (<code>data/lenses.json</code> + <code>data/lenses/*.json</code>) supporting choropleth maps, point pins, trunk corridors, and historic regions.</p>
      ${(data.lenses?.groups || []).map((g) => {
        const ls = (data.lenses?.lenses || []).filter((l) => l.group === g.id);
        if (!ls.length) return "";
        return `<h3 class="grp">${esc(g.name)}</h3>${ls.map((l) => `
          <div class="lens-entry"><div class="le-ic">${glyph(l, 22)}</div><div>
          <h4>${esc(l.name)}</h4><p>${esc(l.description)}<br>
          <span class="muted">Geometry: ${esc(l.geometry || "choropleth")} · Source: ${esc(srcObj(l.source)?.title || l.source || "Community data")}</span></p></div></div>`).join("")}`;
      }).join("")}`,
    Sources: () => `
      ${h2("pedia", "📖", "Data Sources")}
      <p>All metrics are curated from open government publications and open cartographic datasets:</p>
      ${(data.sources || []).map((s) => `
        <h4>${esc(s.title)}</h4>
        <p>${esc(s.description || "")}<br>
        <span class="muted">${esc(s.publisher || "")} · ${esc(s.vintage || "")}${s.homepage ? ` · <a href="${esc(s.homepage)}" target="_blank" rel="noopener">source link</a>` : ""}</span></p>`).join("")}`,
  };

  const show = (name) => {
    if (!pages[name]) name = "About IndiaCiv";
    body.innerHTML = pages[name]();
    body.scrollTop = 0;
    nav.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.page === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
  };
  nav.innerHTML = `<div class="hd">Almanac</div>` + Object.keys(pages).map((p) => `<button data-page="${esc(p)}">${esc(p)}</button>`).join("");
  nav.onclick = (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) show(b.dataset.page);
  };
  const close = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    if (restoreFocus && document.contains(restoreFocus)) restoreFocus.focus();
    restoreFocus = null;
  };
  modal.onclick = (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) close();
  };
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...card.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  return {
    open(page = "About IndiaCiv") {
      if (modal.hidden) restoreFocus = document.activeElement;
      show(page);
      modal.hidden = false;
      (nav.querySelector("button.active") || card.querySelector("[data-close]"))?.focus();
    },
    close,
    get isOpen() { return !modal.hidden; },
  };
}
