// Runs OpenSCAD command lines for the page.
//
// The first message is { wasm, source }: the compiled OpenSCAD module and
// the text of shaker.scad. Each later message is { id, args, output } and
// is answered with { id, status, log, data }, where data holds the bytes
// of the `output` file.

import OpenSCAD from "./vendor/openscad/openscad.js";

let wasm;
let source;

// Each run needs a fresh instance: main() can only be called once.
async function run(args, output) {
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
  openscad.FS.writeFile("/shaker.scad", source);

  let status;
  try {
    status = openscad.callMain(args);
  } catch (e) {
    log.push(String(e));
    status = 1;
  }
  const data = status === 0 ? openscad.FS.readFile(output).buffer : null;
  return { status, log, data };
}

self.onmessage = async ({ data: message }) => {
  if (message.wasm) {
    ({ wasm, source } = message);
    return;
  }
  let result;
  try {
    result = await run(message.args, message.output);
  } catch (e) {
    result = { status: 1, log: [String(e)], data: null };
  }
  self.postMessage({ id: message.id, ...result }, result.data ? [result.data] : []);
};
