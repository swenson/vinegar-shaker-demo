// Shaker with a screw-on perforated lid.
// All dimensions are in millimetres.
//
// Both parts print without supports: the body stands on its base and the
// lid lies on its top face.

/* [Size] */

// Outer diameter of the body and lid
diameter = 40; // [20:1:120]

// Overall height with the lid screwed on
length = 80; // [30:1:250]

/* [Holes] */

// Diameter of each hole in the lid
hole_diameter = 2; // [0.5:0.1:15]

// Material left between neighbouring holes
hole_gap = 2; // [0.8:0.1:10]

/* [Walls and fit] */

// Thickness of the walls, base and lid top
wall = 2; // [1.2:0.1:4]

// Radial gap between the body and lid threads
clearance = 0.3; // [0.1:0.05:0.8]

// Distance between thread turns
thread_pitch = 3; // [2:0.5:6]

// Height of the threaded neck
neck_height = 10; // [7:1:30]

// Cut grip grooves into the side of the lid
grip = true;

/* [Output] */

// Part to generate
part = "both"; // [both:Body and lid, body:Body, lid:Lid, assembled:Assembled, section:Cross-section]

/* [Quality] */

// Facets around the circumference
facets = 96; // [32:8:200]

/* [Hidden] */

$fn = facets;

r_outer = diameter / 2;

// Thread: 45 degree flanks, so the depth is half the difference between the
// width at the root and at the crest.
thread_depth = 0.3 * thread_pitch;
thread_root_w = 0.75 * thread_pitch;
// Chamfer on the neck rim and the lid mouth, which lead the threads in.
lead_in = 0.4;
// Distance kept between the thread and each end of the neck and lid
// cavity. It keeps the thread clear of the lead-in chamfers.
thread_end_gap = lead_in + 0.2;

// Lid, modelled as printed: top face on z = 0, opening upward.
lid_top = wall;
lid_cavity = neck_height + 0.6;
lid_height = lid_top + lid_cavity;
r_lid_inner = r_outer - wall;

// Body, standing on z = 0.
body_height = length - lid_height;
r_body_inner = r_outer - wall;
r_neck_outer = r_lid_inner - clearance - thread_depth;
r_neck_inner = r_neck_outer - wall;
// The inside steps in to the neck with a 45 degree cone. Its top sits far
// enough below the shoulder to keep the wall thickness at the corner.
cone_top = body_height - (sqrt(2) - 1) * wall;
cone_bottom = cone_top - (r_body_inner - r_neck_inner);

// Holes: a centre hole surrounded by rings of 6, 12, 18, ... holes.
hole_pitch = hole_diameter + hole_gap;
hole_r_max = r_neck_inner - 1 - hole_diameter / 2;
hole_rings = floor(hole_r_max / hole_pitch);

assert(r_neck_inner >= 4,
       "The diameter is too small for this wall thickness and thread pitch.");
assert(cone_bottom >= wall + 2,
       "The length is too short for this diameter and neck height.");
assert(hole_r_max >= 0,
       "The hole diameter is too large for this diameter.");
assert(neck_height >= thread_pitch + thread_root_w + 2 * thread_end_gap,
       "The neck is too short for this thread pitch.");

// Helical ridge with a trapezoidal profile, centred on the z axis.
//
// r_wall is the radius of the surface the ridge sits on. A positive depth
// grows the ridge outward and a negative depth grows it inward. The ridge
// centre climbs from z_start to z_end and fades into the wall over the
// first and last `fade` degrees.
module thread_ridge(r_wall, depth, z_start, z_end, pitch, root_w, fade = 60) {
    embed = 0.3;
    dir = sign(depth);
    steps = ceil($fn * (z_end - z_start) / pitch);
    fade_steps = max(1, $fn * fade / 360);
    r_base = r_wall - dir * embed;

    function profile(i) =
        let (k = min(1, i / fade_steps, (steps - i) / fade_steps),
             // Height of the crest above the wall. Negative values are
             // buried in the wall.
             h = k * abs(depth) - (1 - k) * embed / 2,
             r_crest = r_wall + dir * h,
             crest_w = root_w - 2 * max(0, h),
             a = 360 * i / $fn,
             z = z_start + pitch * i / $fn)
        [for (p = [[r_base, -root_w / 2], [r_crest, -crest_w / 2],
                   [r_crest, crest_w / 2], [r_base, root_w / 2]])
            [p[0] * cos(a), p[0] * sin(a), z + p[1]]];

    points = [for (i = [0:steps]) each profile(i)];
    sides = [for (i = [0:steps - 1], j = [0:3])
        let (a = 4 * i + j, b = 4 * i + (j + 1) % 4)
        [a, b, b + 4, a + 4]];
    last = 4 * steps;
    faces = concat([[3, 2, 1, 0]], sides,
                   [[last, last + 1, last + 2, last + 3]]);

    polyhedron(points,
               dir > 0 ? faces : [for (f = faces) [f[3], f[2], f[1], f[0]]],
               convexity = 10);
}

module body() {
    edge = 0.6;
    top = body_height + neck_height;

    rotate_extrude()
        polygon([
            [0, 0],
            [r_outer - edge, 0],
            [r_outer, edge],
            [r_outer, body_height],
            [r_neck_outer, body_height],
            [r_neck_outer, top - lead_in],
            [r_neck_outer - lead_in, top],
            [r_neck_inner, top],
            [r_neck_inner, cone_top],
            [r_body_inner, cone_bottom],
            [r_body_inner, wall],
            [0, wall],
        ]);

    thread_ridge(r_neck_outer, thread_depth,
                 body_height + thread_root_w / 2 + thread_end_gap,
                 top - thread_root_w / 2 - thread_end_gap,
                 thread_pitch, thread_root_w);
}

// The holes are joined in 2D and cut as one extrusion, which is much faster
// than cutting thousands of cylinders.
module lid_holes() {
    facets = max(8, min(24, ceil(6 * hole_diameter)));

    translate([0, 0, -1])
        linear_extrude(lid_top + 2)
            for (ring = [0:hole_rings]) {
                count = max(1, 6 * ring);
                for (i = [0:count - 1])
                    rotate(360 * i / count)
                        translate([ring * hole_pitch, 0])
                            circle(d = hole_diameter, $fn = facets);
            }
}

module lid_grip() {
    groove_r = 1.2;
    groove_depth = min(0.5, wall / 4);
    count = max(8, round(PI * diameter / 6));

    for (i = [0:count - 1])
        rotate(360 * (i + 0.5) / count)
            translate([r_outer + groove_r - groove_depth, 0, 1.5])
                cylinder(r = groove_r, h = lid_height, $fn = 16);
}

module lid() {
    edge = 0.8;

    difference() {
        rotate_extrude()
            polygon([
                [0, 0],
                [r_outer - edge, 0],
                [r_outer, edge],
                [r_outer, lid_height],
                [r_lid_inner + lead_in, lid_height],
                [r_lid_inner, lid_height - lead_in],
                [r_lid_inner, lid_top],
                [0, lid_top],
            ]);
        lid_holes();
        if (grip)
            lid_grip();
    }

    // The thread is turned so that the lid, flipped over onto the body, lies
    // midway between the body's thread turns.
    phase = 360 * (0.5 - (lid_cavity - thread_root_w - 2 * thread_end_gap)
                   / thread_pitch);
    rotate(phase)
        thread_ridge(r_lid_inner, -thread_depth,
                     lid_top + thread_root_w / 2 + thread_end_gap,
                     lid_height - thread_root_w / 2 - thread_end_gap,
                     thread_pitch, thread_root_w);
}

// The lid as it sits when screwed down onto the body: flipped about the x
// axis and raised.
module seated_lid() {
    translate([0, 0, length])
        rotate([180, 0, 0])
            lid();
}

module assembled() {
    body();
    seated_lid();
}

if (part == "body") {
    body();
} else if (part == "lid") {
    lid();
} else if (part == "assembled") {
    assembled();
} else if (part == "section") {
    difference() {
        assembled();
        translate([-diameter, -2 * diameter, -1])
            cube([2 * diameter, 2 * diameter, length + 2]);
    }
} else if (part == "both") {
    body();
    translate([diameter + 10, 0, 0])
        lid();
}
