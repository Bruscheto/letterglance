// Half sheet in material coordinates. x runs from the nose to the trailing edge.
// The other half mirrors it about the spine. All axes meet at the nose.
export type Vec = [number, number, number];
const length = 1 + Math.SQRT2;
const creases = [Math.PI / 4, Math.PI / 8, Math.atan(0.35 / length)];
const EPS = 1e-9;
const { cos, sin, PI } = Math;
export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const ease = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n));

function rotate([x, y, z]: Vec, axis: number, angle: number): Vec {
  if (!angle) return [x, y, z];
  const u = cos(axis),
    v = sin(axis),
    a = x * u + y * v,
    b = y * u - x * v;
  const d = b * cos(angle) - z * sin(angle);
  return [a * u - d * v, a * v + d * u, b * sin(angle) + z * cos(angle)];
}

interface Panel {
  points: Vec[];
  folds: boolean[];
}
function partition(panel: Panel, axis: number) {
  // Locate the crease on ALL layers after the previous folds have closed.
  // Store every intersection back in the original material coordinates.
  const distance = (point: Vec) => {
    const [x, y] = panel.folds.reduce((v, folded, i) => (folded ? rotate(v, creases[i], PI) : v), point);
    const d = y * cos(axis) - x * sin(axis);
    return Math.abs(d) < EPS ? 0 : d;
  };
  const parts: Panel[] = [];
  for (const side of [-1, 1]) {
    const points: Vec[] = [];
    panel.points.forEach((p, i) => {
      const q = panel.points[(i + 1) % panel.points.length];
      const a = distance(p),
        b = distance(q);
      if (a * side >= 0) points.push(p);
      if (a * b < 0) {
        const t = a / (a - b);
        points.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), 0]);
      }
    });
    if (points.length > 2) parts.push({ points, folds: [...panel.folds, side === 1] });
  }
  return parts;
}

const sheet: Panel = {
  points: [
    [0, 0, 0],
    [length, 0, 0],
    [length, 1, 0],
    [0, 1, 0],
  ],
  folds: [],
};
export const panels = creases.reduce<Panel[]>((pieces, axis) => pieces.flatMap((piece) => partition(piece, axis)), [sheet]);

export function pose(step: number, flex = 0) {
  // Each corner closes before the next crease moves. Leave room at the
  // centreline for the folded layers. Open the wings around their moving hinges.

  const spine = 1.38 * ease((step - 2) / 0.5);

  return [-1, 1].flatMap((side) =>
    panels.map(({ points, folds: [a, b, c] }) => {
      const offset = side === 1 ? 0.14 : 0;
      const corner = PI * ease((step - offset) / 0.86);
      const tuck = PI * ease((step - 1 - offset) / 0.86);
      const spread = clamp((step - 2.5 - offset * 0.54) / 0.42);
      // A small, damped release at the wing hinge. The paper itself stays rigid.
      const release = clamp((step - 2.86) / 0.14);
      const wing = -(1.33 + flex + Math.sin(release * PI) * 0.029) * ease(spread);
      const vertices = points.map((p) => {
        let point = a ? rotate(p, creases[0], corner) : p;
        if (b) point = rotate(point, creases[1], tuck);
        if (c) point = rotate(point, creases[2], wing);
        const [x, y, z] = rotate(point, 0, spine);
        return [x, side * y, z] as Vec;
      });
      // When folded completely flat the former outer surface becomes the upper layer.
      const layer = b && tuck === PI ? (a ? 2 : 3) : a && corner === PI ? 1 : 0;
      // A folded stack seen from below has its layers in the opposite order.
      // Track parity of the closed folds separately from the current moving hinge.
      const reversed = (a && corner === PI) !== (b && tuck === PI);
      const frontOrder = reversed ? -layer : layer;
      return { vertices, side, frontOrder, wing: c, material: points };
    }),
  );
}

// Each interval is a set of readable resting poses. Travel through the gaps
// (edge-on flaps and crossing silhouettes) without parking the sheet there.
const rests = [
  [0, 0.18, 0.38],
  [0.205, 0.85, 1.105],
  [0.34, 1.105, 1.335],
  [0.54, 1.75, 2],
  [0.7, 2, 2.23],
  [0.9, 2.38, 2.5],
] as const;

export function foldStep(remaining: number, total: number) {
  if (remaining <= 0) return 3;
  if (remaining === 1) return 2.5;
  if (total <= 3) return remaining === 2 ? 2 : 1;
  // Leave the wing opening for the last message, even in a long round.
  const progress = clamp((total - remaining) / (total - 1));
  for (const [i, [start, from, to]] of rests.entries()) {
    const end = rests[i + 1]?.[0] ?? 1;
    if (progress <= end) return from + ((to - from) * (progress - start)) / (end - start);
  }
  return 2.5;
}
