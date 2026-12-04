import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runValidation } from "../scripts/validate-data.mjs";
import { createAlbers, createMapProjection, projectLonLat } from "../js/geo.js";
import { ZONE_ORDER, ZONE_META, zoneRGB } from "../js/color.js";
import { compact, popShort, formatMetric } from "../js/format.js";
import { prepareWorld, applyLens, stateIndex } from "../js/world.js";
import { drawBanners } from "../js/render/banners.js";
import { drawStateLabels } from "../js/render/map.js";
import { Camera } from "../js/camera.js";
import { hydrateLens } from "../js/lenses/engine.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));

describe("IndiaCiv data schema & geography validation", () => {
  it("passes scripts/validate-data.mjs with zero errors", () => {
    const res = runValidation(path.join(ROOT, "data"));
    assert.equal(res.ok, true);
    assert.deepEqual(res.errors, []);
    assert.equal(res.stats.states, 28);
    assert.equal(res.stats.uts, 8);
    assert.ok(res.stats.cities >= 50);
    assert.ok(res.stats.wonders >= 20);
    assert.ok(res.stats.lenses >= 9);
  });

  it("assigns at least one hex cell to every State and Union Territory including island UTs", () => {
    const world = readJson("data/world.json");
    const states = readJson("data/states.json");
    assert.equal(world.states.length, 36);
    assert.equal(states.length, 36);
    const counts = new Array(36).fill(0);
    for (const o of world.owner) if (o >= 0) counts[o]++;
    world.states.forEach((st, i) => {
      assert.ok(counts[i] >= 1, `${st.name} (${st.abbr}) has 0 hex cells`);
    });
    assert.ok(Array.isArray(world.insets) && world.insets.length === 2);
    const insetIds = world.insets.map((x) => x.id).sort();
    assert.deepEqual(insetIds, ["andaman", "lakshadweep"]);
  });

  it("keeps Tier-1 macro cities focused (~15 headline metros & regional capitals)", () => {
    const cities = readJson("data/cities.json");
    const tier1 = cities.filter((c) => c.tier === 1);
    assert.equal(tier1.length, 15);
    const names = new Set(tier1.map((c) => c.name));
    for (const req of ["Delhi", "Mumbai", "Kolkata", "Bengaluru", "Chennai", "Guwahati", "Srinagar", "Kochi"]) {
      assert.ok(names.has(req), `Expected Tier-1 macro city ${req}`);
    }
  });
});

describe("India Albers Equal-Area Projection", () => {
  it("projects and inverse-projects Indian landmarks accurately", () => {
    const world = readJson("data/world.json");
    const proj = createMapProjection(world.projection);
    const samples = [
      { name: "Delhi", lon: 77.209, lat: 28.6139 },
      { name: "Mumbai", lon: 72.8777, lat: 19.076 },
      { name: "Guwahati", lon: 91.7362, lat: 26.1445 },
      { name: "Port Blair", lon: 92.7265, lat: 11.6234 },
      { name: "Kavaratti", lon: 72.6417, lat: 10.5667 },
    ];
    for (const p of samples) {
      const [x, y] = proj.forward(p.lon, p.lat);
      assert.ok(x >= 0 && x <= world.width, `${p.name} X=${x} out of map bounds`);
      assert.ok(y >= 0 && y <= world.height, `${p.name} Y=${y} out of map bounds`);
      const [lon2, lat2] = proj.inverse(x, y);
      assert.ok(Math.abs(lon2 - p.lon) < 1e-4, `${p.name} inverse lon mismatch`);
      assert.ok(Math.abs(lat2 - p.lat) < 1e-4, `${p.name} inverse lat mismatch`);
    }
    const albers = createAlbers();
    const [ax, ay] = albers.forward(82.5, 22.0);
    assert.ok(Math.abs(ax) < 1e-6 && Math.abs(ay) < 1e-6);
    const [px, py] = projectLonLat(world.projection, 77.209, 28.6139);
    assert.ok(Number.isFinite(px) && Number.isFinite(py));
  });
});

describe("Color zones, metrics formatting, and prepareWorld()", () => {
  it("defines distinct RGB colors for every Indian geographic zone", () => {
    assert.equal(ZONE_ORDER.length, 7);
    for (const z of ZONE_ORDER) {
      assert.ok(ZONE_META[z]?.hex && Array.isArray(ZONE_META[z]?.rgb));
      assert.equal(zoneRGB(z).length, 3);
    }
  });

  it("formats Indian national metrics & compact counts cleanly", () => {
    assert.equal(compact(254e9), "254B");
    assert.equal(popShort(21500000), "22M");
    assert.equal(formatMetric({ format: "compact", display: "1.45B", value: 1.45e9 }), "1.45B");
    assert.equal(formatMetric({ format: "usd", value: 4.1e12 }), "$4.10T");
    assert.equal(formatMetric({ format: "gw", value: 462 }), "462 GW");
    assert.equal(formatMetric({ format: "tonnes", value: 332e6 }), "332M t");
    assert.equal(formatMetric({ format: "pct", value: 0.777 }), "77.7%");
  });

  it("hydrates world, projects cities/resources/insets, and applies state & overlay lenses", () => {
    const world = readJson("data/world.json");
    const cities = readJson("data/cities.json");
    const resources = readJson("data/resources.json");
    const w = prepareWorld(world, cities, { resources });

    assert.equal(w.insets.length, 2);
    for (const ins of w.insets) {
      assert.ok(ins.x1 > ins.x0 && ins.y1 > ins.y0, `Invalid inset frame ${ins.id}`);
    }
    for (const c of cities) {
      assert.ok(Number.isInteger(c.cell) && c.cell >= 0 && c.cell < w.grid.size, `City ${c.name} unmapped`);
      assert.equal(c.zoneColor.length, 3);
    }
    assert.ok(stateIndex(w, "IN-DL") >= 0);
    assert.ok(stateIndex(w, "AN") >= 0);
    assert.ok(stateIndex(w, "LD") >= 0);

    // State-level choropleth lens assigns ramp RGB strings across land hexes
    const densityLens = {
      id: "density",
      scale: "log",
      domain: [20, 11000],
      ramp: ["#1b1035", "#f9b24a", "#fff3a8"],
      values: world.states.map((_, i) => 50 + i * 250),
    };
    applyLens(w, densityLens, null);
    assert.ok(w.colors.some((c) => typeof c === "string" && c.startsWith("rgb(")));

    // Verify states receive distinct colors rather than falling back to NO_DATA
    const dlCell = world.owner.indexOf(stateIndex(w, "IN-DL"));
    const arCell = world.owner.indexOf(stateIndex(w, "IN-AR"));
    assert.notEqual(w.colors[dlCell], "rgb(85,83,77)");
    assert.notEqual(w.colors[dlCell], w.colors[arCell]);

    // Overlay-only lens preserves base terrain & clears dim
    applyLens(w, { id: "railways", overlayOnly: true }, null);
    assert.equal(w.dim, null);
  });

  it("renders all 15 Tier-1 city banners cleanly at macro desktop zoom without overlapping boxes or state labels", () => {
    const prevPath2D = globalThis.Path2D;
    globalThis.Path2D = class Path2D { addPath() {} moveTo() {} lineTo() {} closePath() {} };
    try {
      const world = readJson("data/world.json");
      const cities = readJson("data/cities.json");
      const nation = readJson("data/nation.json");
      const w = prepareWorld(world, cities);
      const cam = new Camera(world.width, world.height);
      cam.resize(1440, 810);
      cam.fitScale = 0.21;
      cam.scale = 0.21;
      cam.x = world.width / 2;
      cam.y = world.height / 2;

      const drawnLabels = [];
      const baseCtx = {
        getTransform() { return null; },
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText(t) { return { width: String(t || "").length * 6.5 }; },
        fillText(t) { drawnLabels.push(t); },
      };
      const mockCtx = new Proxy(baseCtx, { get: (t, k) => (k in t ? t[k] : () => {}) });

      const hits = drawBanners(mockCtx, cam, w, { cities, nation, hoverCell: -1 }, nation.yields, nation);
      assert.equal(hits.length, 15, `Expected 15 macro Tier-1 banners, got ${hits.length}: ${hits.map((h) => h.city.name).join(", ")}`);

      // Verify no two returned hit rectangles intersect
      for (let i = 0; i < hits.length; i++) {
        for (let j = i + 1; j < hits.length; j++) {
          const a = hits[i], b = hits[j];
          const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
          assert.equal(overlap, false, `Banners overlap: ${a.city.name} and ${b.city.name}`);
        }
      }

      drawStateLabels(mockCtx, cam, w, hits.rects, {});
      assert.ok(drawnLabels.length >= 4, `Expected >= 4 visible state labels at macro view, got: ${drawnLabels.join(", ")}`);
    } finally {
      globalThis.Path2D = prevPath2D;
    }
  });

  it("hydrates all 9 plugin lenses (choropleth, points, lines, regions) via engine.js", async () => {
    const prevPath2D = globalThis.Path2D;
    const prevFetch = globalThis.fetch;
    globalThis.Path2D = class Path2D { moveTo() {} lineTo() {} quadraticCurveTo() {} closePath() {} };
    globalThis.fetch = async (url) => {
      const text = fs.readFileSync(path.join(ROOT, url), "utf8");
      return { ok: true, status: 200, json: async () => JSON.parse(text) };
    };
    try {
      const world = readJson("data/world.json");
      const cities = readJson("data/cities.json");
      const resources = readJson("data/resources.json");
      const lensesReg = readJson("data/lenses.json");
      const w = prepareWorld(world, cities, { resources });

      for (const lens of lensesReg.lenses) {
        const prepared = await hydrateLens(w, lens);
        assert.equal(prepared.id, lens.id);
        if (lens.geometry === "choropleth") {
          assert.equal(prepared.values.length, 36, `${lens.id} should cover 36 states/UTs`);
          applyLens(w, prepared, null);
        } else if (lens.geometry === "points") {
          assert.equal(prepared.overlayOnly, true);
          assert.ok(prepared.points.length > 0, `${lens.id} has 0 points`);
        } else if (lens.geometry === "lines") {
          assert.equal(prepared.overlayOnly, true);
          assert.ok(prepared.lines.length > 0, `${lens.id} has 0 lines`);
        } else if (lens.geometry === "regions") {
          assert.equal(prepared.overlayOnly, true);
          assert.ok(prepared.regions.length > 0, `${lens.id} has 0 regions`);
          assert.ok(prepared.regions.every((r) => r.cells.length > 0));
        }
      }
    } finally {
      globalThis.Path2D = prevPath2D;
      globalThis.fetch = prevFetch;
    }
  });
});
