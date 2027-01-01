import assert from "node:assert/strict";
import test from "node:test";
import { foldStep, panels, pose } from "../../src/popup/folds.ts";
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((c, i) => c - b[i]));
test("Every fold preserves sheet area and panel lengths, keeps shared edges attached and stays on its own side of the spine", () => {
  const flat = pose(0);
  const area = flat.reduce(
    (sum, { vertices: [a, b, c] }) => sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2,
    0,
  );
  assert.ok(Math.abs(area - 2 * (1 + Math.SQRT2)) < 1e-9);
  for (let frame = 0; frame <= 600; frame++) {
    const faces = pose(frame / 200);
    const joined = new Map<string, number[]>();
    faces.forEach(({ vertices, side }, index) => {
      const original = flat[index].vertices;
      vertices.forEach((v, i) => {
        const j = (i + 1) % 3;
        assert.ok(Math.abs(distance(v, vertices[j]) - distance(original[i], original[j])) < 1e-9);
        assert.ok(side * v[1] >= -1e-9);
        const key = original[i].map((n) => Math.round(n * 1e8)).join(",");
        const other = joined.get(key);
        if (other) assert.ok(distance(other, v) < 1e-9);
        joined.set(key, v);
      });
    });
  }
});

const subtract = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const dot = (p: number[], q: number[]) => p.reduce((sum, n, i) => sum + n * q[i], 0);
const cross = ([x, y, z]: number[], [a, b, c]: number[]) => [y * c - z * b, z * a - x * c, x * b - y * a];
// Strict segment/triangle intersection excludes contacting creases and flat layers.
function pierces(p: number[], q: number[], [a, b, c]: number[][]) {
  const edge = subtract(q, p),
    u = subtract(b, a),
    v = subtract(c, a);
  const h = cross(edge, v),
    det = dot(u, h);
  if (Math.abs(det) < 1e-8) return false;
  const s = subtract(p, a),
    r = cross(s, u);
  const x = dot(s, h) / det,
    y = dot(edge, r) / det,
    t = dot(v, r) / det;
  return Math.min(x, y, 1 - x - y, t, 1 - t) > 1e-7;
}
test("No panel edge passes through the interior of another panel while folding", () => {
  for (let frame = 0; frame <= 600; frame++) {
    const pieces = pose(frame / 200);
    for (const { vertices } of pieces) {
      for (const other of pieces) {
        if (vertices === other.vertices) continue;
        for (let i = 0; i < 3; i++) {
          assert.ok(!pierces(vertices[i], vertices[(i + 1) % 3], other.vertices), "crossing at frame " + frame);
        }
      }
    }
  }
});

test("A tucked corner stays behind its covering flap after the stack turns over", () => {
  for (const side of [-1, 1]) {
    for (const step of [1, 1.68, 1.73, 1.84, 2]) {
      const stack = pose(step).filter((face) => face.side === side);
      const order = (corner: boolean) => {
        const index = panels.findIndex(({ folds: [a, b, c] }) => a === corner && b && c);
        const {
          vertices: [a, b, c],
          frontOrder,
        } = stack[index];
        const normalZ = cross(subtract(b, a), subtract(c, a))[2];
        return Math.sign(normalZ) * side * frontOrder;
      };
      if (step === 1) assert.ok(order(true) > order(false));
      else assert.ok(order(true) < order(false), "exposed corner at " + step);
    }
  }
});

test("Each message advances a readable fold and only the last opens the wings", () => {
  for (let total = 1; total <= 100; total++) {
    let previous = 0;
    for (let n = total; n > 0; n--) {
      const step = foldStep(n, total);
      assert.ok(step > previous && step <= 2.5);
      for (const [a, b] of [
        [0.39, 0.84],
        [1.34, 1.74],
        [2.24, 2.37],
      ]) {
        assert.ok(step <= a || step >= b);
      }
      previous = step;
    }
    assert.equal(previous, 2.5);
    assert.equal(foldStep(0, total), 3);
  }
  assert.deepEqual(
    [3, 2, 1, 0].map((n) => foldStep(n, 3)),
    [1, 2, 2.5, 3],
  );
});
