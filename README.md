# IndiaCiv

An open-source, *Civilization VI*-style interactive strategy map of the Republic of India covering all **28 States and 8 Union Territories**, built with vanilla ES modules, Canvas 2D pixel/vector art, zero framework dependencies, and human-readable JSON datasets.

> **Live Demo:** _[Add your deployed URL here — works on any static host such as GitHub Pages, Netlify, or Vercel]_

---

## Features

### 1. Complete Indian Cartography & Adaptive Hierarchy
- **All 28 States & 8 Union Territories:** Uses an **India Albers Equal-Area Conic** projection (`lat1 = 12.5°N`, `lat2 = 30.5°N`, `lon0 = 82.5°E`) across a 14,960-cell hex grid (18 km radius), including **Andaman & Nicobar Islands** and **Lakshadweep** in labeled sea callout frames at true coordinates.
- **Tiered Zoom LOD for Cities:**
  - *Macro Zoom (~100% view):* Displays only **15 headline Tier-1 metros & regional capitals** (New Delhi, Mumbai, Kolkata, Bengaluru, Chennai, Hyderabad, Ahmedabad, Pune, Jaipur, Lucknow, Patna, Kochi, Bhopal, Srinagar, Guwahati).
  - *Medium & Close Zoom:* Dynamically reveals Tier-2 and Tier-3 cities using prioritized multi-anchor AABB collision avoidance.
- **Smart Collision-Free Labels:** City banners adjust anchors (above / below / offset) and export exact screen rects so state & UT names never overlap city plates, fading gracefully inside dense city clusters.

### 2. Clear Metrics, Zone Legend & Indian Lenses
- **Sourced Top Bar Metrics:** National Population (`~1.45B`), Nominal GDP (`~$4.1T`), Power Capacity (`462 GW`), Foodgrain Output (`332M t`), Tech & R&D (`$254B`), UNESCO Heritage (`43 Sites`), and Adult Literacy (`77.7%`)—each with hover tooltips explaining metric, unit, and source, plus clickable State/UT & City leaderboards.
- **Zone Color Coding & Collapsible Legend:** City population badges are color-coded by Indian geographical zone (*North, Central, West, East, South, Northeast, Islands*), with ★ for the National Capital and ◆ for State/UT Capitals explained in a compact, collapsible Legend.
- **9 Modular Lenses:**
  - **Terrain** (Himalayas, Thar Desert, Rann of Kutch, Indo-Gangetic Plain, Deccan Traps, Western Ghats, Sundarbans)
  - **Population Density** · **GDP / Income** · **Resources** · **Languages** · **Monsoon & Climate** · **Literacy Rate** · **Railways** · **Ancient Empires** · **Cricket Stadiums**

### 3. Visual Polish & Zero-Dependency Architecture
- **Smooth LOD Transitions:** Micro-level terrain textures, crop fields, highways, rail corridors, ports, airports, and Indian wonders (Taj Mahal, ISRO Sriharikota, Statue of Unity, Kaziranga, Atal Tunnel, Chenab Bridge, etc.) remain hidden at macro view and fade smoothly in on zoom.
- **Smart Minimap:** Auto-hides at ~100% home view and fades in smoothly with an interactive viewport frame when zoomed in (or via `M` / toggle button).
- **Strict Data/Engine Separation:** Contribute cities, wonders, or custom map lenses strictly via `/data/` JSON files—zero core code edits needed.

---

## Quick Start

Requires **Node.js >= 20** (no `npm install` needed—zero external runtime dependencies):

```bash
# 1. Start the local static server
npm run dev
# Opens at http://127.0.0.1:8765

# 2. Validate all datasets against JSON schemas & geographic bounds
npm run validate-data

# 3. Run unit tests
npm test
```

*(Optional)* To regenerate `data/world.json` and simplified boundaries from Natural Earth GeoJSON caches in `data/geo/`:

```bash
python3 scripts/build-world.py --geo data/geo --no-fetch
```

---

## Keyboard & Mouse Controls

| Control | Action |
| :--- | :--- |
| **Drag / WASD / Arrow Keys** | Pan map |
| **Scroll / Double-click / `+` `–`** | Zoom in & out |
| **Click City / Land** | Open City or State/UT panel |
| **`/` or `⌘K` / `Ctrl+K`** | Search cities, states, UTs & wonders |
| **`L` / `Shift+L`** | Cycle map lenses |
| **`M`** | Toggle minimap manually |
| **`R`** | Toggle zoomed resource medallions |
| **`?`** | Open controls cheat-sheet |
| **`Esc`** | Close active dialog or selection |

---

## Project Structure

```
├── index.html                  # App shell & semantic landmarks
├── css/style.css               # Strategy-game bronze/parchment theme
├── data/
│   ├── world.json              # Pre-projected India Albers hex grid & sea insets
│   ├── states.json             # 28 States + 8 UTs (stats, capitals, boundaries)
│   ├── cities.json             # 55 cities with tier (1/2/3), zone & WGS84 coords
│   ├── wonders.json            # 23 cultural, natural, science & modern landmarks
│   ├── nation.json             # Sourced national top-bar metrics & yields
│   ├── resources.json          # Coalfields, IT hubs, textile belts, tea/spices, ports
│   ├── infrastructure.json     # Golden Quadrilateral highways, trunk rail, ports, airports
│   ├── lenses.json             # Modular lens registry
│   ├── lenses/*.json           # Individual plugin lens datasets (choropleth/points/lines/regions)
│   └── schemas/*.schema.json   # JSON schemas validated by `npm run validate-data`
├── js/
│   ├── geo.js, hex.js, world.js, color.js, format.js
│   ├── lenses/engine.js        # Generic plugin lens loader & overlay renderer
│   ├── render/                 # Hex terrain, cities, wonders, banners, labels, snapshots
│   ├── ext/layers/             # Zoom-gated map art layers & tooltips
│   └── ui/                     # Topbar, tooltips, collapsible legend, minimap, panels
├── scripts/
│   ├── dev-server.mjs          # Zero-dep local HTTP server
│   ├── validate-data.mjs       # Schema + coordinate bounds CI check
│   └── build-world.py          # Optional world.json generator from Natural Earth
└── tests/indiaciv.test.mjs     # Automated Node unit tests
```

---

## Data Sources

All national, state, city, and geographical figures are compiled from public institutional publications and open cartography:
- **Cartography & Coastlines:** Natural Earth (`1:10m` & `1:50m` Admin-1 / Rivers / Coastlines)
- **Demographics & Languages:** Office of the Registrar General & Census Commissioner, India · NSO / PLFS
- **Economic Output (GDP / GSDP):** Ministry of Statistics & Programme Implementation (MoSPI) · Reserve Bank of India (RBI)
- **Power & Resources:** Central Electricity Authority (CEA) · Ministry of Coal · NASSCOM · Tea & Spices Boards
- **Infrastructure & Space:** National Highways Authority of India (NHAI) · Indian Railways · Indian Ports Association (IPA) · Airports Authority of India (AAI) · ISRO · Archaeological Survey of India (ASI) · IMD

See `data/sources.json` or open the in-app **Almanac** for detailed references.

---

## License

MIT License — see [`LICENSE`](./LICENSE). Adapted cleanly from Andrej Karpathy's original `usaciv` architecture.
