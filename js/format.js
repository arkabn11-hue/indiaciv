export function compact(n) {
  if (n == null || Number.isNaN(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(a >= 1e13 ? 1 : 2).replace(/\.0$/, "") + "T";
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e11 ? 0 : 1).replace(/\.0$/, "") + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e8 ? 0 : 1).replace(/\.0$/, "") + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
}

export const money = (n) => (n == null ? "–" : "$" + compact(n));
export const dollars = (n) => (n == null ? "–" : "$" + Math.round(n).toLocaleString("en-US"));
export const int = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
export const pct = (x, d = 1) => (x == null ? "–" : (x * 100).toFixed(d) + "%");

export function formatMetric(m) {
  if (!m) return "–";
  if (m.display) return m.display;
  const v = m.value;
  if (v == null || !Number.isFinite(v)) return "–";
  switch (m.format) {
    case "usd": return money(v);
    case "pct": return pct(v, 1);
    case "gw": return `${Math.round(v)} GW`;
    case "tonnes": return `${compact(v)} t`;
    case "int": return int(v);
    default: return compact(v);
  }
}

export function yieldValue(y, v) {
  if (v == null || !Number.isFinite(v)) return "–";
  return y?.unit === "usd" ? money(v) : compact(v);
}

export function popShort(n) {
  if (!Number.isFinite(n)) return "–";
  if (n >= 1e7) return Math.round(n / 1e6) + "M";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e4) return Math.round(n / 1e3) + "K";
  return Math.max(1, Math.round(n / 1e3)) + "K";
}

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
