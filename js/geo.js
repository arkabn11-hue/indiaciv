// India Albers equal-area conic + map-km projection (y down, origin top-left).
// Parameters are read from world.json `projection` so geography is data-driven.

const R_EARTH_KM = 6371.0088;

export function createAlbers({ lat1 = 12.5, lat2 = 30.5, lat0 = 22.0, lon0 = 82.5 } = {}) {
  const p1 = (lat1 * Math.PI) / 180, p2 = (lat2 * Math.PI) / 180, p0 = (lat0 * Math.PI) / 180;
  const n = (Math.sin(p1) + Math.sin(p2)) / 2;
  const c = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
  const rho0 = (R_EARTH_KM * Math.sqrt(c - 2 * n * Math.sin(p0))) / n;
  const lon0r = (lon0 * Math.PI) / 180;
  return {
    lat1, lat2, lat0, lon0, n, c, rho0,
    forward(lon, lat) {
      const rho = (R_EARTH_KM * Math.sqrt(c - 2 * n * Math.sin((lat * Math.PI) / 180))) / n;
      const theta = n * ((lon * Math.PI) / 180 - lon0r);
      return [rho * Math.sin(theta), rho0 - rho * Math.cos(theta)];
    },
    inverse(x, y) {
      const dy = rho0 - y;
      const rho = Math.hypot(x, dy);
      const theta = Math.atan2(x, dy);
      const s = (c - (rho * n / R_EARTH_KM) ** 2) / (2 * n);
      return [(lon0r + theta / n) * (180 / Math.PI), Math.asin(Math.max(-1, Math.min(1, s))) * (180 / Math.PI)];
    },
  };
}

/** Map km projection mirroring scripts/build-world.py MapProjection. */
export function createMapProjection(proj) {
  const albers = createAlbers(proj);
  const { min_x, max_y, margin = 180 } = proj;
  return {
    albers,
    min_x, max_y, margin,
    forward(lon, lat) {
      const [x, y] = albers.forward(lon, lat);
      return [x - min_x + margin, max_y - y + margin];
    },
    project(lon, lat) {
      return this.forward(lon, lat);
    },
    inverse(x, y) {
      return albers.inverse(x + min_x - margin, max_y + margin - y);
    },
  };
}

export function projectLonLat(proj, lon, lat) {
  return createMapProjection(proj).forward(lon, lat);
}
