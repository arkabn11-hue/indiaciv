#!/usr/bin/env node
/**
 * Zero-dependency data & schema validator for IndiaCiv (`npm run validate-data`).
 * Validates JSON schemas under data/schemas/ plus domain/geography integrity:
 *  - All 28 States + 8 UTs present and mapped to >= 1 hex in data/world.json
 *  - All cities, wonders, resources, infrastructure, and plugin lenses within India bounds
 *  - Unique IDs, consistent state codes, valid dataFile targets
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const SCHEMAS = path.join(DATA, "schemas");

const INDIA_BOUNDS = { latMin: 6.0, latMax: 38.0, lonMin: 67.0, lonMax: 98.5 };

function readJson(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function validateSchema(val, schema, loc = "$", errors = []) {
  if (!schema || typeof schema !== "object") return errors;
  if (schema.type) {
    const t = typeOf(val);
    const ok = schema.type === "integer"
      ? typeof val === "number" && Number.isInteger(val)
      : schema.type === "number"
        ? typeof val === "number" && Number.isFinite(val)
        : t === schema.type;
    if (!ok) {
      errors.push(`${loc}: expected ${schema.type}, got ${t}`);
      return errors;
    }
  }
  if (schema.enum && !schema.enum.includes(val)) {
    errors.push(`${loc}: value ${JSON.stringify(val)} not in enum [${schema.enum.join(", ")}]`);
  }
  if (typeof val === "string") {
    if (schema.minLength != null && val.length < schema.minLength) {
      errors.push(`${loc}: string shorter than minLength ${schema.minLength}`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(val)) {
      errors.push(`${loc}: "${val}" does not match pattern ${schema.pattern}`);
    }
  }
  if (typeof val === "number") {
    if (schema.minimum != null && val < schema.minimum) errors.push(`${loc}: ${val} < minimum ${schema.minimum}`);
    if (schema.maximum != null && val > schema.maximum) errors.push(`${loc}: ${val} > maximum ${schema.maximum}`);
  }
  if (Array.isArray(val)) {
    if (schema.minItems != null && val.length < schema.minItems) errors.push(`${loc}: array length ${val.length} < minItems ${schema.minItems}`);
    if (schema.maxItems != null && val.length > schema.maxItems) errors.push(`${loc}: array length ${val.length} > maxItems ${schema.maxItems}`);
    if (schema.items) {
      val.forEach((item, idx) => validateSchema(item, schema.items, `${loc}[${idx}]`, errors));
    }
  }
  if (val && typeof val === "object" && !Array.isArray(val)) {
    const props = schema.properties || {};
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!(req in val)) errors.push(`${loc}: missing required property "${req}"`);
      }
    }
    for (const [k, v] of Object.entries(val)) {
      if (k in props) {
        validateSchema(v, props[k], `${loc}.${k}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${loc}: unexpected property "${k}"`);
      }
    }
  }
  return errors;
}

function checkBounds(lat, lon, loc, errors) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    errors.push(`${loc}: non-finite coordinates (${lat}, ${lon})`);
    return;
  }
  if (lat < INDIA_BOUNDS.latMin || lat > INDIA_BOUNDS.latMax || lon < INDIA_BOUNDS.lonMin || lon > INDIA_BOUNDS.lonMax) {
    errors.push(`${loc}: coordinates (${lat}, ${lon}) outside India bounds [${INDIA_BOUNDS.latMin}..${INDIA_BOUNDS.latMax}, ${INDIA_BOUNDS.lonMin}..${INDIA_BOUNDS.lonMax}]`);
  }
}

export function runValidation(dataDir = DATA) {
  const errors = [];
  const schemasDir = path.join(dataDir, "schemas");
  const load = (rel) => readJson(path.join(dataDir, rel));

  // 1. Schema validations
  const checks = [
    ["states.json", "states.schema.json"],
    ["cities.json", "cities.schema.json"],
    ["wonders.json", "wonders.schema.json"],
    ["lenses.json", "lenses.schema.json"],
    ["nation.json", "nation.schema.json"],
  ];
  const loaded = {};
  for (const [file, schemaFile] of checks) {
    const fp = path.join(dataDir, file);
    if (!fs.existsSync(fp)) {
      errors.push(`Missing required data file: data/${file}`);
      continue;
    }
    try {
      const data = readJson(fp);
      loaded[file] = data;
      const schema = readJson(path.join(schemasDir, schemaFile));
      validateSchema(data, schema, file, errors);
    } catch (err) {
      errors.push(`${file}: invalid JSON (${err.message})`);
    }
  }

  // 2. States & UTs: 28 states + 8 UTs = 36
  const states = loaded["states.json"] || [];
  const stateByCode = new Map();
  const stateByAbbr = new Map();
  let stateCount = 0, utCount = 0;
  for (const s of states) {
    if (s.type === "state") stateCount++;
    else if (s.type === "ut") utCount++;
    if (stateByCode.has(s.code)) errors.push(`states.json: duplicate code ${s.code}`);
    if (stateByAbbr.has(s.abbr)) errors.push(`states.json: duplicate abbr ${s.abbr}`);
    stateByCode.set(s.code, s);
    stateByAbbr.set(s.abbr, s);
    if (s.capitalCoords) checkBounds(s.capitalCoords.lat, s.capitalCoords.lon, `states[${s.code}].capitalCoords`, errors);
  }
  if (stateCount !== 28 || utCount !== 8) {
    errors.push(`states.json: expected 28 states and 8 UTs, got ${stateCount} states and ${utCount} UTs`);
  }

  // 3. Cities cross-checks
  const cities = loaded["cities.json"] || [];
  const cityIds = new Set();
  const citiesByState = new Set();
  let nationalCapitals = 0;
  for (const c of cities) {
    if (cityIds.has(c.id)) errors.push(`cities.json: duplicate id "${c.id}"`);
    cityIds.add(c.id);
    const st = stateByCode.get(c.stateCode);
    if (!st) errors.push(`cities[${c.id}]: unknown stateCode "${c.stateCode}"`);
    else {
      if (st.abbr !== c.abbr) errors.push(`cities[${c.id}]: abbr "${c.abbr}" does not match state "${st.abbr}"`);
      if (st.zone !== c.zone) errors.push(`cities[${c.id}]: zone "${c.zone}" does not match state "${st.zone}"`);
      citiesByState.add(st.code);
    }
    if (c.isNationalCapital) nationalCapitals++;
    checkBounds(c.lat, c.lon, `cities[${c.id}]`, errors);
  }
  if (nationalCapitals < 1) errors.push("cities.json: at least one city must have isNationalCapital: true");
  // Every state/UT except Haryana (shares Chandigarh) should have at least one city
  for (const s of states) {
    if (!citiesByState.has(s.code) && s.code !== "IN-HR") {
      errors.push(`cities.json: no city mapped to ${s.code} (${s.name})`);
    }
  }

  // 4. Wonders cross-checks
  const wonders = loaded["wonders.json"]?.wonders || [];
  const wonderIds = new Set();
  for (const w of wonders) {
    if (wonderIds.has(w.id)) errors.push(`wonders.json: duplicate id "${w.id}"`);
    wonderIds.add(w.id);
    if (!stateByCode.has(w.stateCode)) errors.push(`wonders[${w.id}]: unknown stateCode "${w.stateCode}"`);
    checkBounds(w.lat, w.lon, `wonders[${w.id}]`, errors);
  }

  // 5. Lenses registry + modular plugin data files
  const lensReg = loaded["lenses.json"];
  if (lensReg) {
    const groupIds = new Set((lensReg.groups || []).map((g) => g.id));
    const lensIds = new Set();
    for (const l of lensReg.lenses || []) {
      if (lensIds.has(l.id)) errors.push(`lenses.json: duplicate lens id "${l.id}"`);
      lensIds.add(l.id);
      if (!groupIds.has(l.group)) errors.push(`lenses[${l.id}]: unknown group "${l.group}"`);
      const target = path.join(ROOT, l.dataFile);
      if (!fs.existsSync(target)) {
        errors.push(`lenses[${l.id}]: missing dataFile "${l.dataFile}"`);
        continue;
      }
      try {
        const ld = readJson(target);
        if (ld.states) {
          for (const abbr of stateByAbbr.keys()) {
            if (!(abbr in ld.states)) errors.push(`${l.dataFile}: missing state "${abbr}"`);
          }
        }
        if (Array.isArray(ld.points)) {
          ld.points.forEach((pt, idx) => {
            checkBounds(pt.lat, pt.lon, `${l.dataFile}.points[${idx}]`, errors);
            if (pt.stateCode && !stateByCode.has(pt.stateCode)) {
              errors.push(`${l.dataFile}.points[${idx}]: unknown stateCode "${pt.stateCode}"`);
            }
          });
        }
        if (Array.isArray(ld.lines)) {
          ld.lines.forEach((ln, idx) => {
            if (!Array.isArray(ln.pts) || ln.pts.length < 2) errors.push(`${l.dataFile}.lines[${idx}]: needs >= 2 pts`);
            else ln.pts.forEach(([lon, lat], k) => checkBounds(lat, lon, `${l.dataFile}.lines[${idx}].pts[${k}]`, errors));
          });
        }
        if (Array.isArray(ld.regions)) {
          ld.regions.forEach((rg, idx) => {
            if (!rg.color || !rg.name) errors.push(`${l.dataFile}.regions[${idx}]: missing name/color`);
            (rg.stateCodes || []).forEach((sc) => {
              if (!stateByCode.has(sc)) errors.push(`${l.dataFile}.regions[${idx}]: unknown stateCode "${sc}"`);
            });
          });
        }
      } catch (err) {
        errors.push(`${l.dataFile}: invalid JSON (${err.message})`);
      }
    }
  }

  // 6. World grid & owner completeness
  const worldPath = path.join(dataDir, "world.json");
  if (!fs.existsSync(worldPath)) {
    errors.push("Missing data/world.json (run `python3 scripts/build-world.py`)");
  } else {
    try {
      const world = readJson(worldPath);
      const n = (world.grid?.cols || 0) * (world.grid?.rows || 0);
      if (!(n > 0)) errors.push("world.json: invalid grid dimensions");
      if (!world.projection || !Number.isFinite(world.projection.min_x)) errors.push("world.json: missing projection metadata");
      if (!Array.isArray(world.states) || world.states.length !== 36) errors.push("world.json: expected 36 states/UTs");
      else {
        states.forEach((s, i) => {
          if (world.states[i]?.code !== s.code) errors.push(`world.json: states[${i}] code mismatch (${world.states[i]?.code} != ${s.code})`);
        });
      }
      for (const arr of ["owner", "elev", "water", "relief", "cover"]) {
        if (!Array.isArray(world[arr]) || world[arr].length !== n) {
          errors.push(`world.json: "${arr}" length mismatch (expected ${n})`);
        }
      }
      if (Array.isArray(world.owner)) {
        const counts = new Int32Array(36);
        for (const o of world.owner) if (o >= 0 && o < 36) counts[o]++;
        for (let i = 0; i < 36; i++) {
          if (counts[i] === 0) errors.push(`world.json: state index ${i} (${world.states?.[i]?.code}) has 0 owned hexes`);
        }
      }
    } catch (err) {
      errors.push(`world.json: invalid JSON (${err.message})`);
    }
  }

  // 7. Resources & infrastructure
  for (const extra of ["resources.json", "infrastructure.json", "sources.json"]) {
    const fp = path.join(dataDir, extra);
    if (!fs.existsSync(fp)) continue;
    try {
      const d = readJson(fp);
      if (extra === "resources.json") {
        const typeIds = new Set((d.types || []).map((t) => t.id));
        for (const it of d.items || []) {
          if (!typeIds.has(it.type)) errors.push(`resources[${it.id}]: unknown type "${it.type}"`);
          if (!stateByCode.has(it.stateCode)) errors.push(`resources[${it.id}]: unknown stateCode "${it.stateCode}"`);
          checkBounds(it.lat, it.lon, `resources[${it.id}]`, errors);
        }
      }
      if (extra === "infrastructure.json") {
        for (const p of [...(d.ports || []), ...(d.airports || [])]) {
          if (p.stateCode && !stateByCode.has(p.stateCode)) errors.push(`infrastructure[${p.id}]: unknown stateCode "${p.stateCode}"`);
          checkBounds(p.lat, p.lon, `infrastructure[${p.id}]`, errors);
        }
      }
    } catch (err) {
      errors.push(`${extra}: invalid JSON (${err.message})`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      states: stateCount,
      uts: utCount,
      cities: cities.length,
      wonders: wonders.length,
      lenses: lensReg?.lenses?.length || 0,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = runValidation();
  if (res.ok) {
    console.log(
      `PASS  IndiaCiv data valid (${res.stats.states} states + ${res.stats.uts} UTs, ` +
      `${res.stats.cities} cities, ${res.stats.wonders} wonders, ${res.stats.lenses} lenses)`
    );
    process.exit(0);
  } else {
    console.error(`FAIL  ${res.errors.length} validation error(s):`);
    for (const e of res.errors) console.error("  -", e);
    process.exit(1);
  }
}
