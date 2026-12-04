// Static map layers for IndiaCiv map art with smooth zoom fade-in.
import { smoothstep } from "../../color.js";
import { esc } from "../../format.js";
import { drawRoads, drawRail, drawPort, drawAirport, ROAD_MIN_RPX } from "../../render/art/improvements.js";
import { drawProtected, drawWonder, drawPlaque } from "../../render/art/sites.js";
import { visibleSites, siteSize, hitSites } from "./model.js";

const inVp = (it, vp, padKm) => it.x > vp.x0 - padKm && it.x < vp.x1 + padKm && it.y > vp.y0 - padKm && it.y < vp.y1 + padKm;

function drawSites(ctx, vp, o, list, paint) {
  const s = vp.s;
  const pad = 90 / s;
  for (const it of list) {
    if (!inVp(it, vp, pad)) continue;
    const fade = smoothstep(it.minRpx, it.minRpx + 4.5, o.Rpx);
    if (fade <= 0.02) continue;
    const size = siteSize(it, o.Rpx) / s;
    ctx.globalAlpha = (it.dim ? 0.5 : 1) * fade;
    paint(it, size);
  }
  ctx.globalAlpha = 1;
}

export function makeLayers(model, on, { tips = {} } = {}) {
  const m = model;
  const moved = (it, html) => {
    if (!html || !it.nudged || typeof html !== "string") return html;
    const city = m.w.cityByCell.get(it.cell);
    const where = city ? `${esc(city.name)}'s hex` : "a city hex";
    return `${html}<br><span class="muted">Offset to adjacent hex to stay clear of ${where}.</span>`;
  };
  const ver = () => `v${m.version}`;
  const grid = () => m.w.grid;
  const lensAlpha = (o) => (o.lens ? 0.45 : 1);

  const roads = {
    id: "roads", z: 55, minRpx: ROAD_MIN_RPX,
    visible: () => !!on.roads && !!m.net,
    sig: ver,
    draw(ctx, vp, w, o) {
      ctx.globalAlpha = lensAlpha(o);
      drawRoads(ctx, m.net, vp, o);
      ctx.globalAlpha = 1;
    },
  };
  const rail = {
    id: "rail", z: 56, minRpx: ROAD_MIN_RPX,
    visible: () => !!on.rail && !!m.net,
    sig: ver,
    draw(ctx, vp, w, o) {
      ctx.globalAlpha = lensAlpha(o);
      drawRail(ctx, m.net, vp, o);
      ctx.globalAlpha = 1;
    },
  };
  const protectedLand = {
    id: "protected", z: 57, minRpx: 10.5,
    visible: () => !!on.wonders && m.parks.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      if (o.lens) return;
      drawProtected(ctx, m.parks, vp, o);
    },
  };
  const hubs = {
    id: "hubs", z: 65, minRpx: 11,
    visible: () => !!on.hubs && (m.ports.length > 0 || m.airports.length > 0),
    sig: ver,
    list: (Rpx) => visibleSites(m, "hubs", [...m.ports, ...m.airports], Rpx),
    draw(ctx, vp, w, o) {
      drawSites(ctx, vp, o, hubs.list(o.Rpx), (it, size) => {
        if (it.kind === "port") drawPort(ctx, it.x, it.y, size, { tier: it.tier, type: it.data.type || "coastal" });
        else drawAirport(ctx, it.x, it.y, size, { tier: it.tier });
      });
    },
    warm(ctx, vp, w, o) { hubs.draw(ctx, vp, w, o); },
    hit: (x, y, Rpx) => hitSites(hubs.list(Rpx), x, y, Rpx, grid()),
    tooltip: (it) => moved(it, (it.kind === "port" ? tips.port?.(it.data, m) : tips.airport?.(it.data, m)) ?? null),
  };
  const wonders = {
    id: "wonders", z: 67, minRpx: 10.5,
    visible: () => !!on.wonders && m.wonders.length > 0,
    sig: ver,
    list: (Rpx) => visibleSites(m, "wonders", m.wonders, Rpx),
    draw(ctx, vp, w, o) {
      drawSites(ctx, vp, o, wonders.list(o.Rpx), (it, size) => {
        drawWonder(ctx, it.wkind, it.x, it.y, size, { variant: it.variant, motif: it.motif, rank: it.data.rank });
      });
    },
    warm(ctx, vp, w, o) { wonders.draw(ctx, vp, w, o); },
    hit: (x, y, Rpx) => hitSites(wonders.list(Rpx), x, y, Rpx, grid()),
    tooltip: (it) => moved(it, tips.wonder?.(it.data, m) ?? null),
  };

  const plates = {
    id: "plates", z: 68, minRpx: 26,
    visible: () => !!on.wonders && m.wonders.length > 0,
    sig: () => `v${m.version}|${on.wonders ? 1 : 0}`,
    draw(ctx, vp, w, o) {
      const list = wonders.list(o.Rpx);
      if (list.length) plaques(ctx, vp, o, list);
    },
  };

  function bannerRects(o, vp) {
    const out = [];
    const floor = o.Rpx < 40 ? 1e5 : 0;
    const pad = 2 * m.w.grid.R;
    for (const [cell, city] of m.w.cityByCell) {
      if (!(city.population >= floor)) continue;
      const x = m.w.grid.cx(cell), y = m.w.grid.cy(cell);
      if (x < vp.x0 - pad || x > vp.x1 + pad || y < vp.y0 - pad || y > vp.y1 + pad) continue;
      const [sx, sy] = o.toScreen(x, y);
      const half = Math.min(110, 40 + String(city.name || "").length * 4);
      out.push([sx - half, sy - o.Rpx * 0.75 - 54, sx + half, sy - o.Rpx * 0.3]);
    }
    return out;
  }

  function plaques(ctx, vp, o, list) {
    o.screen();
    const placed = bannerRects(o, vp);
    const scale = Math.min(1.2, 0.85 + o.Rpx / 200);
    for (const it of list) {
      if (!inVp(it, vp, 0)) continue;
      const [sx, sy] = o.toScreen(it.x, it.y);
      const size = siteSize(it, o.Rpx);
      const text = it.data.short || it.data.name || "";
      if (!text) continue;
      const y = sy + size * 0.42;
      const box = drawPlaque(ctx, text, sx, y, { kind: it.wkind, scale, measureOnly: true });
      if (placed.some((p) => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3])) continue;
      placed.push(box);
      drawPlaque(ctx, text, sx, y, { kind: it.wkind, scale });
    }
    o.world();
  }

  return [roads, rail, protectedLand, hubs, wonders, plates];
}
