import { clamp, ease, pose, type Vec } from "./folds.ts";

// Supersampled orthographic projection. The depth buffer resolves intersecting
// screen silhouettes (including the far wing when nearly edge-on).
function buffers(w: number, h: number) {
  return {
    zbuffer: new Float32Array(w * h),
    image: new ImageData(w, h),
    shadow: new Float32Array(w * h),
  };
}
// Reuse the two fixed raster sizes. Sign-in and inbox views never allocate
// the large preview buffers unless the player opens.
const rasters: Record<number, ReturnType<typeof buffers>> = {};
const { cos, sin } = Math;
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function normal(a: Vec, b: Vec, c: Vec) {
  const [x, y, z] = sub(b, a),
    [u, v, w] = sub(c, a);
  const n = [y * w - z * v, z * u - x * w, x * v - y * u];
  const len = Math.hypot(...n);
  return n.map((ch) => ch / len);
}
// Deterministic fibres in sheet coordinates. They travel with the paper.
const grain = new Float32Array(512 * 512);
let seed = 923;
function noise() {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return seed / 4294967296 - 0.5;
}
for (let y = 0; y < 512; y++) {
  let streak = 0;
  for (let x = 0; x < 512; x++) {
    streak = streak * 0.76 + noise() * 0.24;
    grain[y * 512 + x] = noise() * 0.063 + streak * 0.15;
  }
}

export function render(canvas: HTMLCanvasElement, dark: boolean, step: number, lift: number, bankAngle = 0, flex = 0) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: W, height: H } = canvas;
  const scale = W / 720,
    unit = 181 * scale;
  rasters[W] ??= buffers(W, H);
  const { zbuffer, image, shadow } = rasters[W];
  const pixels = image.data;
  pixels.fill(0);
  zbuffer.fill(-Infinity);
  shadow.fill(-Infinity);
  const turn = ease((step - 1.8) / 1.2);
  // As the spine rises, keep both faces in view until the wings open.
  const folded = ease((step - 2) / 0.5) * (1 - ease((step - 2.5) / 0.5));
  const roll =
    0.53 +
    0.42 * turn -
    0.21 * folded +
    0.035 * lift -
    0.45 * (1 - clamp(step)) -
    0.33 * clamp((step - 1) / 0.4) * (1 - clamp((step - 1.72) / 0.28)) -
    0.13 * ease((step - 0.48) / 0.3) * (1 - clamp((step - 0.85) / 0.15)) +
    0.22 * ease((step - 2.38) / 0.15) * (1 - ease((step - 2.53) / 0.47));
  const pitch = 0.63 + 0.28 * turn - 0.2 * (1 - ease(step)) + 0.12 * ease((step - 1.1) / 0.3) * (1 - ease((step - 1.68) / 0.32));
  const project = ([x, y, z]: Vec): Vec => {
    const dx = x - 1.2,
      dz = z - 0.18 * turn;
    const bank = -0.13 + 0.01 * turn + bankAngle;
    const dy = y * cos(bank) - dz * sin(bank);
    const height = dz * cos(bank) + y * sin(bank);
    const lateral = dx * sin(roll) + dy * cos(roll);
    return [
      W / 2 + 45 * scale * turn + (-dx * cos(roll) + dy * sin(roll)) * unit,
      H / 2 + (lateral * cos(pitch) - height * sin(pitch)) * unit - 9 * scale * lift,
      (lateral * sin(pitch) + height * cos(pitch)) * unit,
    ];
  };
  // First view from the light to find the occluders, then from the eye.
  const ridge = (n: number) => Math.max(0, 1 - Math.abs(n) * 14) ** 2;
  const mesh = pose(step, flex).map((face) => ({
    ...face,
    projected: face.vertices.map(project),
  }));
  for (const shadowPass of [true, false])
    for (const face of mesh) {
      const points = shadowPass ? face.projected.map(([x, y, z]): Vec => [x - 0.28 * z, y + 0.67 * z, z]) : face.projected;
      const [nx, ny, nz] = normal(points[0], points[1], points[2]);
      // Two-sided softbox, with a cooler shadow on the near face and spine.
      const light = (nx * 0.18 - ny * 0.82 + nz * 0.55) * Math.sign(nz);
      const back = face.side * nz > 0;
      const layerOffset = face.frontOrder * (back ? -0.002 : 0.002);
      const incidence = Math.abs(nx * 0.28 - ny * 0.67 + nz);
      const bias = 1.4 + 0.8 / Math.max(incidence, 0.015);
      const spread = ease((step - 2.5) / 0.4);
      const relief = back ? -0.062 * face.side * (1 - ease((step - 2) / 0.3)) : 0;
      const bounce = 0.235 * folded * Math.max(0, 0.62 - light);
      const shade =
        0.53 +
        0.45 * light +
        bounce -
        (back ? 0.18 : 0) +
        relief -
        (face.wing ? 0 : 0.26 * spread) -
        0.065 * (1 - turn) -
        0.105 * (1 - ease(step));
      const [A, B, C] = points,
        [ma, mb, mc] = face.material;
      const det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
      if (Math.abs(det) < 1e-7) continue;
      // Invert orthographic projection to recover a material coordinate for each pixel.
      const gradient = (axis: number) => {
        const b = mb[axis] - ma[axis],
          c = mc[axis] - ma[axis];
        return [(b * (C[1] - A[1]) - c * (B[1] - A[1])) / det, ((B[0] - A[0]) * c - (C[0] - A[0]) * b) / det];
      };
      const [ux, uy] = gradient(0),
        [vx, vy] = gradient(1);
      const corner = ease(step),
        nose = ease(step - 1),
        keel = ease((step - 2) * 2);
      const base = dark ? [72, 96, 144] : [35, 62, 119];
      const range = dark ? [188, 165, 119] : [225, 201, 147];
      const minY = Math.max(0, Math.ceil(Math.min(...points.map((v) => v[1]))));
      const maxY = Math.min(H - 1, Math.floor(Math.max(...points.map((v) => v[1]))));
      for (let y = minY; y <= maxY; y++) {
        let left = Infinity,
          right = -Infinity,
          z0 = 0,
          z1 = 0;
        for (let i = 0; i < points.length; i++) {
          const a = points[i],
            b = points[(i + 1) % points.length];
          if (a[1] > y === b[1] > y) continue;
          const t = (y - a[1]) / (b[1] - a[1]);
          const x = a[0] + t * (b[0] - a[0]),
            z = a[2] + t * (b[2] - a[2]);
          if (x < left) {
            left = x;
            z0 = z;
          }
          if (x > right) {
            right = x;
            z1 = z;
          }
        }
        if (right <= left) continue;
        const dz = (z1 - z0) / (right - left);
        const end = Math.min(W - 1, Math.floor(right));
        for (let x = Math.max(0, Math.ceil(left)); x <= end; x++) {
          const index = y * W + x;
          const depth = z0 + dz * (x - left) + layerOffset;
          if (shadowPass) {
            shadow[index] = Math.max(shadow[index], depth);
            continue;
          }
          if (depth < zbuffer[index]) continue;
          zbuffer[index] = depth;
          const sx = Math.round(x - 0.28 * depth),
            sy = Math.round(y + 0.67 * depth);
          let shadowAmount = 0;
          if (sx > 2 && sx < W - 3 && sy > 2 && sy < H - 3) {
            const k = sy * W + sx;
            const threshold = depth + 2 * bias;
            shadowAmount =
              0.036 *
              (ease((shadow[k] - threshold) / 14) +
                ease((shadow[k - 1] - threshold) / 14) +
                ease((shadow[k + 1] - threshold) / 14) +
                ease((shadow[k - W] - threshold) / 14) +
                ease((shadow[k + W] - threshold) / 14));
          }
          const u = ma[0] + (x - A[0]) * ux + (y - A[1]) * uy;
          const v = ma[1] + (x - A[0]) * vx + (y - A[1]) * vy;
          const tooth = grain[(((v * face.side * 238) & 511) << 9) + ((u * 238) & 511)];
          // Shallow compression and a catchlight on either side of each real crease.
          const a = Math.max(u, v),
            b = Math.min(u, v);
          const d = b - 0.41421356 * a;
          const lip = back ? 0.105 * corner * ridge(1 - v) : 0;
          const crease = lip + 0.17 * corner * ridge(u) + 0.14 * corner * ridge(u - v) + 0.086 * nose * ridge(d) + 0.14 * keel * ridge(v);
          const sheen = 0.06 * corner * ridge(u - v + 0.046) + 0.048 * nose * ridge(d + 0.04);
          const value = clamp(shade - shadowAmount - crease + sheen + tooth + (x / scale - 360) * 0.00037 - (y / scale - 280) * 0.00024);
          const i = index * 4;
          pixels[i] = base[0] + range[0] * value;
          pixels[i + 1] = base[1] + range[1] * value;
          pixels[i + 2] = base[2] + range[2] * value;
          pixels[i + 3] = 255;
        }
      }
    }
  ctx.putImageData(image, 0, 0);
}
