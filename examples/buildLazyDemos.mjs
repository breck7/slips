// Generates examples/<id>.js for lazy-loaded demos from examples/<id>.scroll (the source of truth).
// Run from the repo root: node buildLazyDemos.mjs
import fs from "node:fs";
const ids = ["bitcoin2009"];
for (const id of ids) {
  const text = fs.readFileSync(id + ".scroll", "utf8");
  const js = "// Generated from examples/" + id + ".scroll by buildLazyDemos.mjs. Do not edit; edit the .scroll and regenerate.\n" +
    "window.__SLIPS_LAZY_DEMOS = window.__SLIPS_LAZY_DEMOS || {};\n" +
    "window.__SLIPS_LAZY_DEMOS[" + JSON.stringify(id) + "] = " + JSON.stringify(text) + ";\n";
  fs.writeFileSync(id + ".js", js);
  console.log("wrote examples/" + id + ".js", js.length, "bytes");
}
