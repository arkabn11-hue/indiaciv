// Smart Minimap: auto-hides cleanly when zoomed all the way out (~100% home view) and fades in smoothly
// with an interactive drag-to-pan viewport rectangle when zoomed in (or toggled manually).
export class Minimap {
  constructor(canvas, world, camera, onJump) {
    this.canvas = canvas;
    this.wrap = canvas.closest("#minimap-wrap") || canvas.parentElement;
    this.w = world;
    this.cam = camera;
    this.forcedOpen = null; // null = auto (hide at home zoom, show when zoomed), true/false = manual override
    const W = 210;
    this.k = W / world.raw.width;
    this.cssW = W;
    this.cssH = Math.round(world.raw.height * this.k);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = this.cssW * dpr;
    canvas.height = this.cssH * dpr;
    canvas.style.width = this.cssW + "px";
    canvas.style.height = this.cssH + "px";
    this.dpr = dpr;
    this.base = document.createElement("canvas");
    this.base.width = canvas.width;
    this.base.height = canvas.height;
    this.isAutoHidden = true;

    let dragging = false;
    const jump = (e) => {
      const r = canvas.getBoundingClientRect();
      onJump((e.clientX - r.left) / this.k, (e.clientY - r.top) / this.k);
    };
    canvas.addEventListener("pointerdown", (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); jump(e); });
    canvas.addEventListener("pointermove", (e) => dragging && jump(e));
    canvas.addEventListener("pointerup", () => (dragging = false));
  }

  rebuild() {
    const g = this.w.grid;
    const ctx = this.base.getContext("2d");
    const k = this.k * this.dpr;
    ctx.fillStyle = "#0b243c";
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    const cw = g.W * k + 1, ch = g.H * k + 1;
    for (let i = 0; i < g.size; i++) {
      ctx.fillStyle = this.w.colors[i];
      ctx.fillRect((g.cx(i) - g.W / 2) * k, (g.cy(i) - g.H / 2) * k, cw, ch);
    }
    this.sig = "";
    this.draw();
  }

  /** Toggle manual show/hide override, or pass null to return to smart auto-hide mode. */
  setForced(val) {
    this.forcedOpen = val;
    this.updateVisibility();
  }

  updateVisibility() {
    const box = this.w.landBox;
    const v = this.cam.view();
    let isZoomedOut = false;
    if (box) {
      const lw = Math.max(1, box.x1 - box.x0);
      const lh = Math.max(1, box.y1 - box.y0);
      const visW = (Math.min(v.x1, box.x1) - Math.max(v.x0, box.x0)) / lw;
      const visH = (Math.min(v.y1, box.y1) - Math.max(v.y0, box.y0)) / lh;
      // If >= 86% of India's bounding box fits on screen, consider it home/full view
      isZoomedOut = visW >= 0.86 && visH >= 0.86;
    } else {
      isZoomedOut = this.cam.scale <= this.cam.fitScale * 1.15;
    }

    const visible = this.forcedOpen === null ? !isZoomedOut : this.forcedOpen;
    this.isAutoHidden = !visible;
    if (this.wrap) {
      this.wrap.classList.toggle("minimap-hidden", !visible);
      this.wrap.setAttribute("aria-hidden", String(!visible));
    }
    const btn = document.getElementById("btn-minimap");
    if (btn) btn.setAttribute("aria-expanded", String(visible));
  }

  draw() {
    this.updateVisibility();
    const v = this.cam.view();
    const sig = `${v.x0.toFixed(1)},${v.y0.toFixed(1)},${v.x1.toFixed(1)},${v.y1.toFixed(1)}`;
    if (sig === this.sig) return;
    this.sig = sig;
    const ctx = this.canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.base, 0, 0);
    const k = this.k * this.dpr;
    ctx.fillStyle = "rgba(255, 233, 168, 0.09)";
    ctx.fillRect(v.x0 * k, v.y0 * k, (v.x1 - v.x0) * k, (v.y1 - v.y0) * k);
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = 1.6 * this.dpr;
    ctx.strokeRect(v.x0 * k, v.y0 * k, (v.x1 - v.x0) * k, (v.y1 - v.y0) * k);
  }
}
