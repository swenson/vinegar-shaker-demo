// Binary STL helpers.

const HEADER = 84;
const RECORD = 50;

// Reads a binary STL into a flat array of vertex coordinates, nine per
// triangle, with its bounding box and enclosed volume.
export function parseStl(buffer) {
  const view = new DataView(buffer);
  const count = view.getUint32(80, true);
  const positions = new Float32Array(count * 9);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let volume = 0;

  for (let t = 0; t < count; t++) {
    const base = HEADER + RECORD * t + 12;
    for (let i = 0; i < 9; i++) {
      const value = view.getFloat32(base + 4 * i, true);
      positions[9 * t + i] = value;
      if (value < min[i % 3]) min[i % 3] = value;
      if (value > max[i % 3]) max[i % 3] = value;
    }
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.subarray(9 * t, 9 * t + 9);
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return { count, positions, min, max, volume };
}

// Joins two binary STLs into one, moving the second along x by `shift`.
export function mergeStl(first, second, shift) {
  const a = new DataView(first);
  const b = new DataView(second);
  const countA = a.getUint32(80, true);
  const countB = b.getUint32(80, true);
  const out = new Uint8Array(HEADER + RECORD * (countA + countB));
  const view = new DataView(out.buffer);

  out.set(new Uint8Array(first, HEADER, RECORD * countA), HEADER);
  const startB = HEADER + RECORD * countA;
  out.set(new Uint8Array(second, HEADER, RECORD * countB), startB);
  view.setUint32(80, countA + countB, true);

  for (let t = 0; t < countB; t++) {
    for (let corner = 0; corner < 3; corner++) {
      const at = startB + RECORD * t + 12 + 12 * corner;
      view.setFloat32(at, view.getFloat32(at, true) + shift, true);
    }
  }
  return out.buffer;
}
