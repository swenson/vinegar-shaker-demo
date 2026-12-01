// Volume shared by the body and the seated lid after lifting the lid by
// `lift`. Render with -D 'part="none"'.

include <shaker.scad>

lift = 0;

intersection() {
    body();
    translate([0, 0, lift])
        seated_lid();
}

// Keeps the result non-empty so it can be exported.
translate([0, 0, -10])
    cube(1);
