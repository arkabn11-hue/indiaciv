# Contributing to IndiaCiv

Thank you for helping improve **IndiaCiv**! Because data is completely separated from rendering logic under `/data/`, almost all data fixes, new cities, landmarks, and map lenses require **zero JavaScript code changes**.

Every pull request is verified with:

```bash
npm run validate-data
npm test
```

---

## 1. Adding or Editing a City

Open [`data/cities.json`](./data/cities.json) and add or update an entry matching `data/schemas/cities.schema.json`:

```json
{
  "id": "coimbatore",
  "name": "Coimbatore",
  "full": "Coimbatore, Tamil Nadu",
  "stateCode": "IN-TN",
  "abbr": "TN",
  "zone": "south",
  "tier": 2,
  "isNationalCapital": false,
  "isStateCapital": false,
  "lat": 11.0168,
  "lon": 76.9558,
  "population": 2200000,
  "growth": 0.022,
  "yields": { "food": 40, "production": 75, "gold": 68, "science": 65, "culture": 42 },
  "primaryYield": "production",
  "tags": ["textiles", "manufacturing"],
  "blurb": "Major textile, engineering and wet-grinder industrial hub in western Tamil Nadu."
}
```

### Guidelines for Cities
- **`tier`:**
  - Keep `tier: 1` strictly for headline macro anchors (~15 cities) so the default 100% zoom view stays clean.
  - Use `tier: 2` for state capitals and major million-plus metros revealed at medium zoom.
  - Use `tier: 3` for fast-growing emerging hubs revealed up close.
- **`zone`:** Must be one of `"north"`, `"central"`, `"west"`, `"east"`, `"south"`, `"northeast"`, or `"islands"` (controls banner badge color).
- **Coordinates:** Provide accurate WGS84 `lat` (`6.0..38.0`) and `lon` (`67.0..98.5`). No hex cell IDs are required—`js/world.js` projects `lat`/`lon` dynamically at startup.

---

## 2. Adding a Wonder or Landmark

Open [`data/wonders.json`](./data/wonders.json) and append a row matching `data/schemas/wonders.schema.json`:

```json
{
  "id": "konark-sun-temple",
  "name": "Konark Sun Temple",
  "short": "Konark Sun Temple",
  "kind": "landmark",
  "motif": "chariot_temple",
  "stateCode": "IN-OR",
  "lat": 19.8876,
  "lon": 86.0945,
  "minRpx": 11,
  "metrics": { "era": "13th century CE", "built_by": "Narasimhadeva I" },
  "blurb": "Monumental 24-wheel stone chariot temple dedicated to Surya."
}
```

### Guidelines for Wonders
- Keep `minRpx >= 10` so landmarks only appear as the user zooms into the region (never cluttering macro view).
- Reuse an existing motif from `js/render/art/sites.js` (`WONDER_MOTIFS`), such as `marble_dome_minarets`, `rocket_gantry`, `colossal_statue`, `gopuram`, `stupa`, `nagara_temple`, `red_sandstone_fort`, `rhino_wetland`, `mangrove_delta`, `mountain_tunnel`, or `steel_arch_bridge`.

---

## 3. Building a Plugin-Style Custom Lens (No Engine Code Required)

Contributing an entirely new overlay layer (for example, *Ports*, *Wildlife Sanctuaries*, *Metro Systems*, or *UNESCO Sites*) takes **two steps**:

### Step A — Create a data file in `data/lenses/<your_lens>.json`

Pick one of the four supported `geometry` formats:

1. **`points`** (pins, stadiums, monuments, energy hubs):
```json
{
  "id": "unesco_sites",
  "geometry": "points",
  "notes": "43 UNESCO World Heritage properties across India.",
  "points": [
    { "id": "ajanta", "name": "Ajanta Caves", "category": "cultural", "stateCode": "IN-MH", "lat": 20.5519, "lon": 75.7033, "value": 1983 }
  ]
}
```
2. **`lines`** (rail corridors, rivers, highways, expressways):
```json
{
  "id": "expressways",
  "geometry": "lines",
  "lines": [
    { "id": "dm-exp", "name": "Delhi–Mumbai Expressway", "tier": "main", "pts": [[77.21, 28.61], [72.88, 19.08]] }
  ]
}
```
3. **`regions`** (historical empires, agro-climatic belts):
```json
{
  "id": "empires",
  "geometry": "regions",
  "regions": [
    { "id": "vijayanagara", "name": "Vijayanagara Empire", "period": "1336–1646 CE", "color": "#2980b9", "stateCodes": ["IN-KA", "IN-AP", "IN-TN"], "center": { "lat": 15.33, "lon": 76.46 } }
  ]
}
```
4. **`choropleth`** (per-state/UT values or categories keyed by 2-letter abbr or `IN-XX`):
```json
{
  "id": "solar_share",
  "geometry": "choropleth",
  "unit": "%",
  "states": {
    "RJ": { "value": 48.2 },
    "GJ": { "value": 41.5 }
  }
}
```

### Step B — Register it in `data/lenses.json`

Add one object to the `"lenses"` array:

```json
{
  "id": "unesco_sites",
  "group": "culture",
  "name": "UNESCO Sites",
  "icon": "y-culture",
  "emoji": "🏛️",
  "unit": "sites",
  "format": "count",
  "scale": "linear",
  "ramp": ["#c9a45c", "#f2d27a"],
  "higher_is": "neutral",
  "geometry": "points",
  "dataFile": "data/lenses/unesco_sites.json",
  "source": "UNESCO World Heritage Centre",
  "description": "Cultural, natural and mixed World Heritage properties in India."
}
```

That's it! The modular lens engine (`js/lenses/engine.js`) will automatically project coordinates, populate the lens picker, draw the overlay & collapsible legend, and wire interactive tooltips.

---

## 4. Submitting a Pull Request

1. Fork the repository and create a branch (`git checkout -b data/add-cities`).
2. Make your edits in `data/`.
3. Verify schema validation & unit tests:
   ```bash
   npm run validate-data
   npm test
   ```
4. Test visually with `npm run dev` at macro zoom and close zoom to verify labels do not overlap.
5. Open a clear Pull Request citing primary sources for any updated statistics.
