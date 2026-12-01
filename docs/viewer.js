// Three.js view of the body and lid.

import * as THREE from "three";
import { OrbitControls } from "./vendor/three/OrbitControls.js";

const CREASE_COS = Math.cos((35 * Math.PI) / 180);
// Space between the body and lid in the print layout.
export const PART_GAP = 10;

const COLORS = {
  body: { surface: 0xe2ab45, cut: 0xf6dfae },
  lid: { surface: 0xbd772d, cut: 0xe9bd8d },
};

// Builds a geometry with normals smoothed across edges flatter than the
// crease angle, so curved walls shade smoothly and corners stay sharp.
function buildGeometry(positions) {
  const triangles = positions.length / 9;
  const faceNormals = new Float32Array(triangles * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  // Triangle corners that share a position, as indices into `positions` / 3.
  const shared = new Map();

  for (let t = 0; t < triangles; t++) {
    a.fromArray(positions, 9 * t);
    b.fromArray(positions, 9 * t + 3).sub(a);
    c.fromArray(positions, 9 * t + 6).sub(a);
    // The cross product's length weights each face by its area.
    b.cross(c).toArray(faceNormals, 3 * t);

    for (let corner = 3 * t; corner < 3 * t + 3; corner++) {
      const key = `${positions[3 * corner]},${positions[3 * corner + 1]},${positions[3 * corner + 2]}`;
      const list = shared.get(key);
      if (list) list.push(corner);
      else shared.set(key, [corner]);
    }
  }

  const normals = new Float32Array(positions.length);
  const own = new THREE.Vector3();
  const other = new THREE.Vector3();
  const sum = new THREE.Vector3();
  for (const list of shared.values()) {
    for (const corner of list) {
      own.fromArray(faceNormals, 3 * Math.floor(corner / 3)).normalize();
      sum.set(0, 0, 0);
      for (const neighbour of list) {
        other.fromArray(faceNormals, 3 * Math.floor(neighbour / 3));
        const length = other.length();
        if (length > 0 && own.dot(other) / length >= CREASE_COS) sum.add(other);
      }
      sum.normalize().toArray(normals, 3 * corner);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return geometry;
}

// One printed part: the visible mesh, plus what is needed to draw a filled
// cross-section where the cut plane passes through it.
class Part {
  constructor(scene, colors, cutPlane, order) {
    this.cutPlane = cutPlane;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.material = new THREE.MeshStandardMaterial({
      color: colors.surface,
      roughness: 0.65,
      metalness: 0.0,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.renderOrder = 10;
    this.group.add(this.mesh);

    // Count back faces minus front faces per pixel in the stencil buffer.
    // The count is non-zero where the cut plane is inside the solid.
    this.stencils = [
      [THREE.BackSide, THREE.IncrementWrapStencilOp],
      [THREE.FrontSide, THREE.DecrementWrapStencilOp],
    ].map(([side, op]) => {
      const material = new THREE.MeshBasicMaterial({
        side,
        depthWrite: false,
        depthTest: false,
        colorWrite: false,
        stencilWrite: true,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilFail: op,
        stencilZFail: op,
        stencilZPass: op,
        clippingPlanes: [cutPlane],
      });
      const mesh = new THREE.Mesh(this.mesh.geometry, material);
      mesh.renderOrder = order;
      this.group.add(mesh);
      return mesh;
    });

    // The cross-section: a sheet on the cut plane, drawn where the count
    // is non-zero.
    this.cap = new THREE.Mesh(
      new THREE.PlaneGeometry(2000, 2000),
      new THREE.MeshBasicMaterial({
        color: colors.cut,
        stencilWrite: true,
        stencilRef: 0,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.ReplaceStencilOp,
        stencilZFail: THREE.ReplaceStencilOp,
        stencilZPass: THREE.ReplaceStencilOp,
      }),
    );
    this.cap.rotation.x = Math.PI / 2;
    this.cap.renderOrder = order + 0.5;
    this.cap.onAfterRender = (renderer) => renderer.clearStencil();
    scene.add(this.cap);

    this.setCut(false);
  }

  setPositions(positions) {
    const geometry = buildGeometry(positions);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    for (const stencil of this.stencils) stencil.geometry = geometry;
  }

  setCut(cut) {
    this.material.clippingPlanes = cut ? [this.cutPlane] : null;
    this.material.needsUpdate = true;
    for (const stencil of this.stencils) stencil.visible = cut;
    this.cap.visible = cut;
  }
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.mode = "print";
    this.size = null;
    this.framed = null;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true });
    this.renderer.localClippingEnabled = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(0.55, -1, 0.5);
    this.scene.add(this.camera);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-0.6, 1, 1.2);
    this.camera.add(key);

    // Keeps the half with y >= 0.
    const cutPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.body = new Part(this.scene, COLORS.body, cutPlane, 1);
    this.lid = new Part(this.scene, COLORS.lid, cutPlane, 2);

    this.grid = null;
    this.setGridColors(0x999999, 0xcccccc);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.addEventListener("change", () => this.render());

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  setGridColors(major, minor) {
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid.material.dispose();
    }
    // 10 mm squares on the print bed.
    this.grid = new THREE.GridHelper(400, 40, major, minor);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.z = -0.02;
    this.scene.add(this.grid);
    this.render();
  }

  // Shows new parts. `size` is { diameter, length } of the assembled shaker.
  setParts(bodyPositions, lidPositions, size) {
    this.body.setPositions(bodyPositions);
    this.lid.setPositions(lidPositions);
    this.size = size;
    this.layout();
  }

  setMode(mode) {
    this.mode = mode;
    this.framed = null;
    // Face the cut.
    if (mode === "cutaway") this.camera.position.copy(this.controls.target).add(new THREE.Vector3(0.3, -1, 0.25));
    this.layout();
  }

  resetView() {
    this.framed = null;
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(0.55, -1, 0.5));
    this.layout();
  }

  // Places the parts for the current mode and reframes the camera when the
  // overall size has changed.
  layout() {
    if (!this.size) return;
    const { diameter, length } = this.size;
    const print = this.mode === "print";
    const cut = this.mode === "cutaway";
    const offset = (diameter + PART_GAP) / 2;

    this.body.group.position.set(print ? -offset : 0, 0, 0);
    if (print) {
      this.lid.group.position.set(offset, 0, 0);
      this.lid.group.rotation.set(0, 0, 0);
    } else {
      // Flipped over onto the body, as seated_lid() does in shaker.scad.
      this.lid.group.position.set(0, 0, length);
      this.lid.group.rotation.set(Math.PI, 0, 0);
    }
    this.body.setCut(cut);
    this.lid.setCut(cut);

    this.scene.updateMatrixWorld();
    const box = new THREE.Box3().setFromObject(this.body.mesh).union(new THREE.Box3().setFromObject(this.lid.mesh));
    const key = this.mode + [...box.min.toArray(), ...box.max.toArray()].map((v) => v.toFixed(1)).join(",");
    if (key !== this.framed) {
      this.framed = key;
      this.frame(box);
    }
    this.render();
  }

  // Moves the camera along its current direction so the box fills the view.
  frame(box) {
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const fit = Math.min(halfFov, Math.atan(Math.tan(halfFov) * this.camera.aspect));
    const distance = (sphere.radius / Math.sin(fit)) * 1.2;

    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(direction, distance);
    this.camera.near = distance / 50;
    this.camera.far = distance * 50;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas.parentElement;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
