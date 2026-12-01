# vinegar-shaker-demo

A parametric screw-top shaker for 3D printing, and a web page that customises
it and exports STL files in the browser.

The shaker is meant to be printed in an attractant filament, such as one
infused with vinegar, and set out as an insect lure.

- Model: [`docs/shaker.scad`](docs/shaker.scad)
- Generator: <https://swenson.github.io/vinegar-shaker-demo/>

## Model

The model is one OpenSCAD file with no library dependencies. It has two
parts, a body and a lid, joined by a screw thread. The lid top is perforated
with a centre hole and rings of 6, 12, 18, ... holes.

Both parts print without supports. The body stands on its base and the lid
lies on its top face.

| Parameter       | Default | Meaning                                      |
| --------------- | ------- | -------------------------------------------- |
| `diameter`      | 40      | Outer diameter of the body and lid           |
| `length`        | 80      | Overall height with the lid screwed on       |
| `hole_diameter` | 2       | Diameter of each hole in the lid             |
| `hole_gap`      | 2       | Material left between neighbouring holes     |
| `wall`          | 2       | Thickness of the walls, base and lid top     |
| `clearance`     | 0.3     | Radial gap between the body and lid threads  |
| `thread_pitch`  | 3       | Distance between thread turns                |
| `neck_height`   | 10      | Height of the threaded neck                  |
| `grip`          | true    | Cut grip grooves into the side of the lid    |
| `part`          | both    | `both`, `body`, `lid`, `assembled`, `section` |
| `facets`        | 96      | Facets around the circumference              |

Lengths are in millimetres. Settings that cannot be built, such as a hole
wider than the lid, fail an assertion with a message.

If the lid is too tight or too loose on your printer, change `clearance`.

## Generator

`docs/` is a static site with no build step. It runs OpenSCAD compiled to
WebAssembly in two web workers, one for the body and one for the lid, and
shows the results with three.js.

The form is built from the customiser comments in `shaker.scad`, which
OpenSCAD exports as JSON. To add a setting, declare it in the model.

Settings that differ from the defaults are kept in the address, so a design
can be shared as a link.

To run it locally:

```sh
python3 -m http.server -d docs
```

To publish it, set GitHub Pages to deploy from the `main` branch and the
`/docs` folder.

## Tools

The tools need Node 22 or later and use the same WebAssembly build as the
site, so OpenSCAD does not have to be installed.

```sh
# Render a part to STL.
node tools/render.mjs out/lid.stl part=lid diameter=50 hole_diameter=3

# Render the model across its parameter ranges and check the results.
node tools/test.mjs
```

The test checks that each part is a closed surface of the requested size,
that the seated lid does not overlap the body, and that the threads hold
the lid.

## Third-party code

- [`docs/vendor/openscad`](docs/vendor/openscad): OpenSCAD, GPL-2.0-or-later.
- [`docs/vendor/three`](docs/vendor/three): three.js, MIT.
