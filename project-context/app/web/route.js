/**
 * @typedef {{x:number,y:number,w:number,h:number}} Box
 */

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Connector between two boxes, leaving from the sides that face each other. */
export function route(a, b) {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  const sideways = Math.abs(dx) / (a.w + b.w) >= Math.abs(dy) / (a.h + b.h);
  const nx = sideways ? Math.sign(dx) || 1 : 0;
  const ny = sideways ? 0 : Math.sign(dy) || 1;
  const x1 = a.x + a.w / 2 + (nx * a.w) / 2;
  const y1 = a.y + a.h / 2 + (ny * a.h) / 2;
  const x2 = b.x + b.w / 2 - nx * (b.w / 2 + 3);
  const y2 = b.y + b.h / 2 - ny * (b.h / 2 + 3);
  const bend = clamp(Math.hypot(x2 - x1, y2 - y1) * 0.4, 12, 140);
  const [c1x, c1y, c2x, c2y] = [
    x1 + nx * bend,
    y1 + ny * bend,
    x2 - nx * bend,
    y2 - ny * bend,
  ];
  const [bx, by] = [x2 - nx * 8, y2 - ny * 8];
  return {
    line: `M${x1} ${y1}C${c1x} ${c1y} ${c2x} ${c2y} ${bx} ${by}`,
    arrow: `M${x2} ${y2}L${bx - ny * 4.5} ${by - nx * 4.5}L${bx + ny * 4.5} ${by + nx * 4.5}Z`,
    points: [
      [x1, y1],
      [c1x, c1y],
      [c2x, c2y],
      [bx, by],
    ],
    x: (x1 + 3 * c1x + 3 * c2x + bx) / 8,
    y: (y1 + 3 * c1y + 3 * c2y + by) / 8,
  };
}
