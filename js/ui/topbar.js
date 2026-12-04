import { esc, formatMetric } from "../format.js";
import { icon, glyph } from "./icon.js";
import { showHtmlTooltip, hideTooltip } from "./tooltip.js";
import { statDefs, fmtStat } from "./yieldReport.js";

// Render IndiaCiv national metrics in #yields with instant custom pointer tooltips and clickable reports.
export function renderTopbar(nation) {
  const defs = statDefs(nation);
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const items = defs.map((d) => {
    const ic = d.yield ? glyph(d.yield, 17) : icon(d.iconId, d.emoji || "•", { size: 17 });
    const value = d.display || fmtStat(d, d.value) || formatMetric(d);
    return `<button type="button" class="yield" data-report="${esc(d.key)}" aria-expanded="false" aria-haspopup="dialog" aria-controls="yield-report"
      aria-label="${esc(d.name)}: ${esc(value)}. Open report">
      <span class="ico" style="color:${esc(d.color)}">${ic}</span><span style="color:${esc(d.color)}">${esc(value)}</span><span class="caret" aria-hidden="true"></span></button>`;
  });
  const el = document.getElementById("yields");
  el.innerHTML = items.join("");

  // Custom hover tooltips on every single top-bar metric showing exact value, unit, explanation & source
  const tipHtml = (d) => {
    const val = d.display || fmtStat(d, d.value);
    const lines = [
      `<b>${esc(d.name)}</b> · <span style="color:${esc(d.color)}"><b>${esc(val)}</b></span>${d.unit ? ` <span class="muted">(${esc(d.unit)})</span>` : ""}`,
    ];
    if (d.description) lines.push(esc(d.description));
    if (d.source) lines.push(`<span class="muted">Source: ${esc(d.source)}</span>`);
    lines.push(`<span class="muted">Click for State/UT & city breakdown</span>`);
    return lines.join("<br>");
  };

  let activeTipBtn = null;
  el.addEventListener("pointermove", (e) => {
    const b = e.target.closest("button[data-report]");
    if (!b) {
      if (activeTipBtn) { activeTipBtn = null; hideTooltip(); }
      return;
    }
    const d = byKey.get(b.dataset.report);
    if (!d) return;
    activeTipBtn = b;
    showHtmlTooltip(e.clientX, e.clientY, tipHtml(d));
  });
  el.addEventListener("pointerleave", () => {
    if (activeTipBtn) { activeTipBtn = null; hideTooltip(); }
  });
  el.addEventListener("focusin", (e) => {
    const b = e.target.closest("button[data-report]");
    if (!b) return;
    const d = byKey.get(b.dataset.report);
    if (!d) return;
    const r = b.getBoundingClientRect();
    activeTipBtn = b;
    showHtmlTooltip(r.left, r.bottom + 4, tipHtml(d));
  });
  el.addEventListener("focusout", () => {
    if (activeTipBtn) { activeTipBtn = null; hideTooltip(); }
  });

  const check = () => el.classList.toggle("clipped", el.scrollWidth > el.clientWidth + 1);
  if (typeof ResizeObserver === "function") new ResizeObserver(check).observe(el);
  check();
  watchBarOverflow(document.getElementById("topbar"));
  document.getElementById("turn").innerHTML = `Turn <b>${esc(nation.year ?? 2025)}</b> · ${esc(nation.vintage || "")}`;
}

function watchBarOverflow(bar) {
  if (!bar || bar.dataset.overflowWatch) return;
  bar.dataset.overflowWatch = "1";
  let raf = 0;
  const update = () => {
    raf = 0;
    const max = bar.scrollWidth - bar.clientWidth;
    bar.classList.toggle("more-l", max > 1 && bar.scrollLeft > 1);
    bar.classList.toggle("more-r", max > 1 && bar.scrollLeft < max - 1);
  };
  const queue = () => { if (!raf) raf = requestAnimationFrame(update); };
  bar.addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(queue);
    ro.observe(bar);
    for (const child of bar.children) ro.observe(child);
  }
  if (typeof MutationObserver === "function") new MutationObserver(queue).observe(bar, { childList: true, subtree: true });
  queue();
}
