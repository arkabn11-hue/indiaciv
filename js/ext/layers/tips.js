// Hover tooltips for IndiaCiv infrastructure and wonder layers (all fields escaped).
import { esc, compact } from "../../format.js";
import { WONDER_KINDS } from "../../render/art/sites.js";

const muted = (s) => `<span class="muted">${s}</span>`;
const HUB_NAME = { L: "Major Metro Hub", M: "International Hub", S: "Regional Airport" };

export const tips = {
  port(p, m) {
    const st = m.w.stateByCode?.get(p.stateCode)?.name || p.stateCode || "";
    const lines = [
      `<b>${esc(p.name)}</b> ${muted(esc(st))}`,
      `${p.kind === "major" ? "Major Port" : "Maritime Port"} · <b>${esc(p.cargo_mt ?? "–")}M tonnes/yr</b> cargo capacity`,
      muted("Source: Indian Ports Association (IPA) / Sagarmala."),
    ];
    return lines.join("<br>");
  },
  airport(a, m) {
    const st = m.w.stateByCode?.get(a.stateCode)?.name || a.stateCode || "";
    const place = [a.city, st].filter(Boolean).join(", ");
    const lines = [
      `<b>${esc(a.id)} · ${esc(a.name)}</b> ${muted(esc(place))}`,
      `${esc(HUB_NAME[a.hub] || "Airport")}${a.passengers_m != null ? ` · <b>${esc(a.passengers_m)}M</b> passengers/yr` : ""}`,
      muted("Source: Airports Authority of India (AAI)."),
    ];
    return lines.join("<br>");
  },
  wonder(x, m) {
    const k = WONDER_KINDS[x.kind]?.name || "Wonder";
    const st = m.w.stateByCode?.get(x.stateCode)?.name || x.stateCode || "";
    const lines = [
      `<b>${esc(x.name)}</b> ${muted(esc(st))}`,
      `${esc(k)}`,
    ];
    if (x.blurb) lines.push(esc(x.blurb));
    const mt = x.metrics || {};
    const stats = [];
    if (mt.era) stats.push(esc(mt.era));
    if (mt.height_m) stats.push(`${esc(mt.height_m)} m tall`);
    if (mt.length_km) stats.push(`${esc(mt.length_km)} km`);
    if (mt.altitude_m) stats.push(`${esc(mt.altitude_m)} m elevation`);
    if (mt.visitors) stats.push(`${compact(mt.visitors)} visitors/yr`);
    if (mt.year_built) stats.push(`Built ${esc(mt.year_built)}`);
    if (stats.length) lines.push(muted(stats.join(" · ")));
    return lines.join("<br>");
  },
};
