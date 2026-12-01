#!/usr/bin/env node
// Renders the shaker to a binary STL.
//
// Usage: node tools/render.mjs OUT.stl [name=value ...]
// Example: node tools/render.mjs lid.stl part=lid diameter=50 hole_diameter=3

import { writeFile } from "node:fs/promises";
import { inspectStl, renderStl } from "./openscad.mjs";

const [outPath, ...assignments] = process.argv.slice(2);
if (!outPath) {
  console.error("usage: render.mjs OUT.stl [name=value ...]");
  process.exit(2);
}

const defines = {};
for (const assignment of assignments) {
  const eq = assignment.indexOf("=");
  const text = assignment.slice(eq + 1);
  const value = text === "true" ? true : text === "false" ? false : text;
  defines[assignment.slice(0, eq)] = text.trim() !== "" && !isNaN(text) ? Number(text) : value;
}

const result = await renderStl("shaker.scad", defines);
if (result.status !== 0) {
  console.error(result.log.join("\n"));
  process.exit(1);
}
await writeFile(outPath, result.data);

const info = inspectStl(result.data);
const size = info.max.map((v, i) => (v - info.min[i]).toFixed(2)).join(" x ");
console.log(`${outPath}: ${info.triangles} triangles, ${size} mm, ${(info.volume / 1000).toFixed(2)} cm3`);
