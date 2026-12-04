// IndiaCiv map-art extension: national highways (Golden Quadrilateral), Indian Railways trunk lines,
// major ports & international airports, and Indian historical/natural/modern wonders.
import { createModel } from "./model.js";
import { makeLayers } from "./layers.js";
import { tips } from "./tips.js";

const TOGGLES = [
  { id: "roads", label: "Highways", icon: "t-road", def: true, title: "NHAI Golden Quadrilateral & arterial highways (fades in on zoom)", layers: ["roads"] },
  { id: "rail", label: "Railways", icon: "t-rail", def: true, title: "Indian Railways major trunk corridors (fades in on zoom)", layers: ["rail"] },
  { id: "hubs", label: "Ports & Airports", icon: "r-port", def: true, title: "Major seaports (IPA) and hub international airports (AAI)", layers: ["hubs"] },
  { id: "wonders", label: "Wonders", icon: "w-landmark", def: true, title: "Taj Mahal, ISRO Sriharikota, Statue of Unity & curated Indian landmarks (fades in on zoom)", layers: ["wonders", "protected", "plates"] },
];

export function install(app) {
  const model = createModel(app.w);
  const on = Object.fromEntries(TOGGLES.map((t) => [t.id, t.def]));
  const layers = makeLayers(model, on, { tips, app });
  for (const l of layers) app.registerStaticLayer(l);

  for (const t of TOGGLES) {
    app.ui.addMapToggle({
      id: t.id, label: t.label, icon: t.icon, title: t.title, default: t.def,
      get: () => on[t.id],
      set: (v) => {
        on[t.id] = !!v;
        app.requestDraw();
      },
    });
  }

  const apply = (name, data) => {
    model.setData(name, data);
    app.requestDraw();
  };
  for (const name of ["infrastructure", "wonders"]) {
    if (app.data[name] !== undefined) apply(name, app.data[name]);
    else app.loadData(name).then((d) => apply(name, d), (err) => console.warn(`map layers: ${name} failed to load`, err));
  }

  app.mapArt = { model, on, layers };
}
