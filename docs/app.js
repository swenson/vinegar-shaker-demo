// Page logic: builds the parameter form from shaker.scad, renders the parts
// with OpenSCAD in web workers, and shows and downloads the results.

import { mergeStl, parseStl } from "./stl.js";
import { PART_GAP, Viewer } from "./viewer.js";

// Parameters the page sets itself.
const HIDDEN = new Set(["part"]);
// Number parameters that are not lengths.
const UNITLESS = new Set(["facets"]);
// Parameter groups that start expanded.
const OPEN_GROUPS = new Set(["Size", "Holes"]);
const RENDER_DELAY_MS = 100;

const form = document.getElementById("params");
const stage = document.getElementById("stage");
const statusLine = document.getElementById("status");
const errorLine = document.getElementById("error");
const downloadButtons = [...document.querySelectorAll("[data-download]")];

let viewer;
let engines;
let parameters;
// Current value of each parameter, by name.
let values;
// Functions that copy a value into its form controls, by parameter name.
const controls = new Map();
// The last successful render: { body, lid, values }.
let rendered = null;

// A worker that runs OpenSCAD command lines one at a time.
class Engine {
  constructor(wasm, source) {
    this.calls = new Map();
    this.nextId = 0;
    this.worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
    this.worker.onmessage = ({ data }) => {
      this.calls.get(data.id)(data);
      this.calls.delete(data.id);
    };
    this.worker.onerror = (event) => {
      for (const resolve of this.calls.values()) {
        resolve({ status: 1, log: [event.message || "The OpenSCAD worker failed."], data: null });
      }
      this.calls.clear();
    };
    this.worker.postMessage({ wasm, source });
  }

  run(args, output) {
    return new Promise((resolve) => {
      const id = this.nextId++;
      this.calls.set(id, resolve);
      this.worker.postMessage({ id, args, output });
    });
  }
}

function decimals(step) {
  const text = String(step);
  return text.includes(".") ? text.length - text.indexOf(".") - 1 : 0;
}

// Converts text or a control value to a valid value for a parameter, or
// null if it cannot be one.
function normalise(parameter, raw) {
  if (parameter.type === "number") {
    const number = Number(raw);
    if (raw === "" || !Number.isFinite(number)) return null;
    const { min = -Infinity, max = Infinity, step = 1 } = parameter;
    const clamped = Math.min(max, Math.max(min, number));
    return Number(clamped.toFixed(decimals(step)));
  }
  if (parameter.type === "boolean") {
    return raw === true || raw === "true";
  }
  if (parameter.options) {
    return parameter.options.some((option) => option.value === raw) ? raw : null;
  }
  return null;
}

function label(name) {
  const words = name.replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
}

function element(tag, properties = {}, children = []) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

function setValue(parameter, value) {
  values[parameter.name] = value;
  controls.get(parameter.name)(value);
  writeHash();
  scheduleRender();
}

function numberField(parameter) {
  const id = "p-" + parameter.name;
  const limits = { min: parameter.min, max: parameter.max, step: parameter.step };
  const number = element("input", { id, type: "number", inputMode: "decimal", ...limits });
  const range = element("input", { type: "range", ariaLabel: label(parameter.name), ...limits });
  const unit = UNITLESS.has(parameter.name) ? [] : [" mm"];

  controls.set(parameter.name, (value) => {
    range.value = value;
    // Leave the box alone while it is being typed in.
    if (document.activeElement !== number) number.value = value;
  });
  range.addEventListener("input", () => setValue(parameter, normalise(parameter, range.value)));
  number.addEventListener("input", () => {
    const value = normalise(parameter, number.value);
    // Out-of-range text is corrected when the box loses focus.
    if (value !== null && value === Number(number.value)) setValue(parameter, value);
  });
  number.addEventListener("change", () => {
    const value = normalise(parameter, number.value) ?? values[parameter.name];
    number.value = value;
    setValue(parameter, value);
  });

  return [
    element("label", { htmlFor: id, textContent: label(parameter.name) }),
    element("span", { className: "number" }, [number, ...unit]),
    range,
  ];
}

function checkboxField(parameter) {
  const id = "p-" + parameter.name;
  const box = element("input", { id, type: "checkbox" });
  controls.set(parameter.name, (value) => (box.checked = value));
  box.addEventListener("change", () => setValue(parameter, box.checked));
  return [element("label", { htmlFor: id, textContent: label(parameter.name) }), box];
}

function selectField(parameter) {
  const id = "p-" + parameter.name;
  const select = element(
    "select",
    { id },
    parameter.options.map((option) => element("option", { value: option.value, textContent: option.name })),
  );
  controls.set(parameter.name, (value) => (select.value = value));
  select.addEventListener("change", () => setValue(parameter, select.value));
  return [element("label", { htmlFor: id, textContent: label(parameter.name) }), select];
}

function buildForm() {
  const groups = new Map();
  for (const parameter of parameters) {
    const field =
      parameter.type === "number" ? numberField(parameter)
      : parameter.type === "boolean" ? checkboxField(parameter)
      : selectField(parameter);
    if (parameter.caption) field.push(element("p", { className: "hint", textContent: parameter.caption }));

    if (!groups.has(parameter.group)) {
      const group = element("details", { className: "group", open: OPEN_GROUPS.has(parameter.group) }, [
        element("summary", { textContent: parameter.group }),
      ]);
      groups.set(parameter.group, group);
      form.append(group);
    }
    groups.get(parameter.group).append(element("div", { className: "field" }, field));
  }
  form.addEventListener("submit", (event) => event.preventDefault());
}

function syncControls() {
  for (const parameter of parameters) controls.get(parameter.name)(values[parameter.name]);
}

// The address keeps the values that differ from the defaults, so that a
// design can be shared as a link.
function writeHash() {
  const changed = parameters
    .filter((parameter) => values[parameter.name] !== parameter.initial)
    .map((parameter) => `${parameter.name}=${encodeURIComponent(values[parameter.name])}`);
  history.replaceState(null, "", changed.length ? "#" + changed.join("&") : location.pathname + location.search);
}

function readHash() {
  const given = new URLSearchParams(location.hash.slice(1));
  for (const parameter of parameters) {
    const value = given.has(parameter.name) ? normalise(parameter, given.get(parameter.name)) : null;
    values[parameter.name] = value ?? parameter.initial;
  }
}

function literal(value) {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

function renderPart(engine, part, snapshot) {
  const args = ["/shaker.scad", "-o", "/out.stl", "--backend=manifold", "--export-format=binstl"];
  for (const [name, value] of Object.entries({ ...snapshot, part })) {
    args.push("-D", `${name}=${literal(value)}`);
  }
  return engine.run(args, "/out.stl");
}

// Picks the message to show for a failed run from OpenSCAD's output.
function failureMessage(log) {
  for (const line of log) {
    const assertion = line.match(/^ERROR: Assertion .* failed: "(.*)"/);
    if (assertion) return assertion[1];
  }
  const error = log.find((line) => line.startsWith("ERROR:"));
  return error ? error.slice(7) : "OpenSCAD could not build this shape.";
}

function describe(name, mesh) {
  const size = mesh.max.map((high, axis) => high - mesh.min[axis]);
  return `${name} ⌀${+size[0].toFixed(1)} × ${+size[2].toFixed(1)} mm`;
}

function showFailure(message) {
  errorLine.textContent = message;
  errorLine.hidden = false;
  statusLine.textContent = "The preview shows the last valid settings.";
  for (const button of downloadButtons) button.disabled = true;
}

function showResult(body, lid, snapshot, seconds) {
  const bodyMesh = parseStl(body);
  const lidMesh = parseStl(lid);
  viewer.setParts(bodyMesh.positions, lidMesh.positions, snapshot);
  rendered = { body, lid, values: snapshot };

  const volume = (bodyMesh.volume + lidMesh.volume) / 1000;
  statusLine.textContent =
    `${describe("Body", bodyMesh)} · ${describe("Lid", lidMesh)} · ` +
    `${volume.toFixed(1)} cm³ of material · ${seconds.toFixed(1)} s`;
  errorLine.hidden = true;
  for (const button of downloadButtons) button.disabled = false;
}

let renderTimer = null;
let renderWanted = false;
let rendering = false;

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, RENDER_DELAY_MS);
}

// Renders the current values. If they change during a run, the result is
// dropped and the run repeats.
async function render() {
  renderWanted = true;
  if (rendering) return;
  rendering = true;
  stage.setAttribute("aria-busy", "true");

  while (renderWanted) {
    renderWanted = false;
    const snapshot = { ...values };
    const start = performance.now();
    const [body, lid] = await Promise.all([
      renderPart(engines[0], "body", snapshot),
      renderPart(engines[1], "lid", snapshot),
    ]);
    if (renderWanted) continue;

    const failed = [body, lid].find((result) => result.status !== 0);
    if (failed) showFailure(failureMessage(failed.log));
    else showResult(body.data, lid.data, snapshot, (performance.now() - start) / 1000);
  }

  rendering = false;
  stage.removeAttribute("aria-busy");
}

function download(kind) {
  const { body, lid, values: used } = rendered;
  const data = kind === "body" ? body : kind === "lid" ? lid : mergeStl(body, lid, used.diameter + PART_GAP);
  const url = URL.createObjectURL(new Blob([data], { type: "model/stl" }));
  const link = element("a", {
    href: url,
    download: `shaker-${kind}-${used.diameter}x${used.length}-hole${used.hole_diameter}.stl`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function applyTheme() {
  const style = getComputedStyle(document.documentElement);
  viewer.setGridColors(style.getPropertyValue("--grid-major").trim(), style.getPropertyValue("--grid-minor").trim());
}

async function fetchOk(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response;
}

async function start() {
  viewer = new Viewer(document.getElementById("view"));
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

  const [wasm, source] = await Promise.all([
    WebAssembly.compileStreaming(fetchOk("vendor/openscad/openscad.wasm")),
    fetchOk("shaker.scad").then((response) => response.text()),
  ]);
  // Two workers, so the body and the lid render at the same time.
  engines = [new Engine(wasm, source), new Engine(wasm, source)];

  // OpenSCAD lists the customiser parameters declared in the model.
  const listing = await engines[0].run(["/shaker.scad", "-o", "/params.json", "--export-format=param"], "/params.json");
  if (listing.status !== 0) throw new Error(failureMessage(listing.log));
  parameters = JSON.parse(new TextDecoder().decode(listing.data)).parameters.filter(
    (parameter) => !HIDDEN.has(parameter.name),
  );

  values = {};
  buildForm();
  readHash();
  syncControls();

  window.addEventListener("hashchange", () => {
    readHash();
    syncControls();
    scheduleRender();
  });
  document.getElementById("reset").addEventListener("click", () => {
    for (const parameter of parameters) values[parameter.name] = parameter.initial;
    syncControls();
    writeHash();
    scheduleRender();
  });
  document.getElementById("reset-view").addEventListener("click", () => viewer.resetView());
  for (const radio of document.querySelectorAll('input[name="mode"]')) {
    radio.addEventListener("change", () => viewer.setMode(radio.value));
  }
  for (const button of downloadButtons) {
    button.addEventListener("click", () => download(button.dataset.download));
  }

  statusLine.textContent = "Rendering…";
  render();
}

start().catch((error) => {
  console.error(error);
  errorLine.textContent = `The generator could not start: ${error.message}`;
  errorLine.hidden = false;
  statusLine.textContent = "";
});
