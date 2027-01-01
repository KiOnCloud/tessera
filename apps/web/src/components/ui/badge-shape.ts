type Shape = { lobes: number; depth: number };

const SHAPES: readonly Shape[] = [
  { lobes: 9, depth: 0.055 },
  { lobes: 8, depth: 0.1 },
  { lobes: 4, depth: 0.15 },
  { lobes: 5, depth: 0.065 },
  { lobes: 6, depth: 0.085 },
  { lobes: 12, depth: 0.045 },
  { lobes: 7, depth: 0.08 },
  { lobes: 10, depth: 0.06 },
];

const STEPS = 96;
const CENTRE = 50;
const REACH = 50;

export function badgePath(tone: number): string {
  const shape = SHAPES[(tone - 1) % SHAPES.length] ?? { lobes: 9, depth: 0.055 };
  const points = Array.from({ length: STEPS }, (_unused, step) => {
    const angle = (step / STEPS) * 2 * Math.PI - Math.PI / 2;
    const radius =
      (REACH * (1 + shape.depth * Math.cos(shape.lobes * (angle + Math.PI / 2)))) /
      (1 + shape.depth);
    const x = CENTRE + radius * Math.cos(angle);
    const y = CENTRE + radius * Math.sin(angle);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  return `M${points.join("L")}Z`;
}
