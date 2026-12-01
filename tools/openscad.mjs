// Runs the vendored OpenSCAD WebAssembly build under Node.

import { readFile } from "node:fs/promises";
import { parseStl } from "../docs/stl.js";
import OpenSCAD from "../docs/vendor/openscad/openscad.js";

const root = new URL("../", import.meta.url);
const wasm = await WebAssembly.compile(await readFile(new URL("docs/vendor/openscad/openscad.wasm", root)));

// Files visible to OpenSCAD, by name in its file system root.
const sources = {
  "shaker.scad": await readFile(new URL("docs/shaker.scad", root)),
  "fit.scad": await readFile(new URL("tests/fit.scad", root)),
};

// Runs one OpenSCAD command line. `output` names the file to read back.
// Each run needs a fresh instance: main() can only be called once.
export async function run(args, output) {
  const log = [];
  const openscad = await OpenSCAD({
    noInitialRun: true,
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm));
      return {};
    },
    print: (line) => log.push(line),
    printErr: (line) => log.push(line),
  });
  for (const [name, data] of Object.entries(sources)) {
    openscad.FS.writeFile("/" + name, data);
  }

  let status;
  try {
    status = openscad.callMain(args);
  } catch (e) {
    log.push(String(e));
    status = 1;
  }
  return {
    status,
    log,
    data: status === 0 && output ? openscad.FS.readFile(output) : null,
  };
}

// Renders `file` to a binary STL with the given variable overrides.
export function renderStl(file, defines = {}) {
  const args = ["/" + file, "-o", "/out.stl", "--backend=manifold", "--export-format=binstl"];
  for (const [name, value] of Object.entries(defines)) {
    args.push("-D", `${name}=${JSON.stringify(value)}`);
  }
  return run(args, "/out.stl");
}

// Summarises a binary STL: triangle count, bounding box, enclosed volume
// and the number of edges that are not shared by exactly two triangles
// running in opposite directions. A closed, consistently oriented surface
// has none.
export function inspectStl(data) {
  const { count, positions, min, max, volume } = parseStl(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  );
  const edges = new Map();

  for (let t = 0; t < count; t++) {
    const keys = [0, 3, 6].map((i) => positions.subarray(9 * t + i, 9 * t + i + 3).join(","));
    for (let i = 0; i < 3; i++) {
      const from = keys[i];
      const to = keys[(i + 1) % 3];
      // A directed edge and its reverse cancel out.
      const [key, delta] = from < to ? [from + "|" + to, 1] : [to + "|" + from, -1];
      edges.set(key, (edges.get(key) ?? 0) + delta);
    }
  }

  let openEdges = 0;
  for (const balance of edges.values()) {
    if (balance !== 0) openEdges++;
  }
  return { triangles: count, min, max, volume, openEdges };
}
