#!/usr/bin/env node
// Renders the shaker across its parameter ranges and checks each result.
//
// A combination of settings may be rejected by an assertion in the model.
// Every combination that renders must give closed parts of the requested
// size whose threads clear when the lid is seated and engage when it is
// pulled.
//
// Usage: node tools/test.mjs

import { inspectStl, renderStl, run } from "./openscad.mjs";

const listing = await run(["/shaker.scad", "-o", "/params.json", "--export-format=param"], "/params.json");
const parameters = JSON.parse(new TextDecoder().decode(listing.data)).parameters.filter(
  (parameter) => parameter.name !== "part",
);

const cases = [{}, { grip: false }];
for (const { name, type, min, max } of parameters) {
  if (type === "number") cases.push({ [name]: min }, { [name]: max });
}
cases.push(
  { diameter: 20, length: 30, neck_height: 7, thread_pitch: 2 },
  { diameter: 20, wall: 1.2, hole_diameter: 0.5, hole_gap: 0.8 },
  { diameter: 120, length: 250, hole_diameter: 15, hole_gap: 10 },
  { diameter: 120, length: 250, wall: 4, thread_pitch: 6, neck_height: 30, clearance: 0.8 },
  { diameter: 120, hole_diameter: 0.5, hole_gap: 0.8, facets: 200 },
  { diameter: 120, facets: 32 },
  { diameter: 64, length: 173, hole_diameter: 3.3, wall: 2.7, thread_pitch: 3.5, neck_height: 13 },
);

const defaults = Object.fromEntries(parameters.map((parameter) => [parameter.name, parameter.initial]));
const near = (a, b) => Math.abs(a - b) < 0.01;

// Returns a list of problems, or the assertion message if the model
// rejected the settings.
async function check(overrides) {
  const settings = { ...defaults, ...overrides };
  const problems = [];
  const meshes = {};

  for (const part of ["body", "lid", "assembled"]) {
    const result = await renderStl("shaker.scad", { ...overrides, part });
    if (result.status !== 0) {
      const assertion = result.log.join("\n").match(/Assertion .* failed: "(.*)"/);
      if (assertion) return { rejected: assertion[1] };
      return { problems: [`${part}: ${result.log.filter((line) => /ERROR|WARNING/.test(line)).join(" ")}`] };
    }
    if (result.log.some((line) => line.includes("WARNING"))) problems.push(`${part}: warnings`);
    meshes[part] = inspectStl(result.data);
    if (meshes[part].openEdges) problems.push(`${part}: ${meshes[part].openEdges} open edges`);
    if (!(meshes[part].volume > 0)) problems.push(`${part}: volume ${meshes[part].volume}`);
  }

  const { min, max } = meshes.assembled;
  if (!near(max[2] - min[2], settings.length)) problems.push(`assembled height ${max[2] - min[2]}`);
  if (!near(max[0] - min[0], settings.diameter)) problems.push(`assembled width ${max[0] - min[0]}`);
  for (const part of ["body", "lid"]) {
    const width = meshes[part].max[0] - meshes[part].min[0];
    if (!near(width, settings.diameter)) problems.push(`${part} width ${width}`);
  }

  // fit.scad adds a 1 mm cube to the volume shared by the body and lid.
  const shared = async (lift) => {
    const result = await renderStl("fit.scad", { ...overrides, part: "none", lift });
    return result.status === 0 ? inspectStl(result.data).volume - 1 : NaN;
  };
  const seated = await shared(0);
  if (!(Math.abs(seated) < 1e-3)) problems.push(`seated lid overlaps the body by ${seated} mm3`);
  const pulled = await shared(settings.thread_pitch / 2);
  if (!(pulled > 0.1)) problems.push(`threads do not hold the lid (overlap ${pulled} mm3)`);

  return { problems };
}

let failures = 0;
for (const overrides of cases) {
  const name = JSON.stringify(overrides);
  const { rejected, problems } = await check(overrides);
  if (rejected) {
    console.log(`rejected ${name}: ${rejected}`);
  } else if (problems.length) {
    failures++;
    console.log(`FAILED   ${name}: ${problems.join("; ")}`);
  } else {
    console.log(`ok       ${name}`);
  }
}

if ("rejected" in (await check({}))) {
  failures++;
  console.log("FAILED   the default settings are rejected");
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
