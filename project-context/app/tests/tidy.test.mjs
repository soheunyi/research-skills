import test from "node:test";
import assert from "node:assert/strict";
import { tidy } from "../web/tidy.js";
import { route } from "../web/route.js";

const note = (id, x, y, h = 160, group = null) => ({
  id,
  x,
  y,
  w: 288,
  h,
  group,
});
const edge = (from, to) => ({ from, to });
const after = (notes, moved) =>
  notes.map((n) => ({ ...n, ...moved.get(n.id) }));

/** Pairs of an arrow and an unrelated note it runs behind. */
function behind(notes, edges) {
  const found = [];
  for (const { from, to } of edges) {
    const [a, b] = [from, to].map((id) => notes.find((n) => n.id === id));
    const [p, q, r, s] = route(a, b).points;
    for (const n of notes) {
      if (n === a || n === b) continue;
      for (let i = 0; i <= 200; i += 1) {
        const [t, u] = [i / 200, 1 - i / 200];
        const at = (k) =>
          u ** 3 * p[k] +
          3 * u * u * t * q[k] +
          3 * u * t * t * r[k] +
          t ** 3 * s[k];
        if (
          at(0) > n.x &&
          at(0) < n.x + n.w &&
          at(1) > n.y &&
          at(1) < n.y + n.h
        ) {
          found.push(`${from}-${to} behind ${n.id}`);
          break;
        }
      }
    }
  }
  return found;
}
const overlaps = (notes) =>
  notes.flatMap((a, i) =>
    notes
      .slice(i + 1)
      .filter(
        (b) =>
          a.x < b.x + b.w &&
          b.x < a.x + a.w &&
          a.y < b.y + b.h &&
          b.y < a.y + a.h,
      )
      .map((b) => `${a.id} on ${b.id}`),
  );

// One long arrow, from "start" to "far", runs behind two unrelated notes.
const crowded = [
  note("top", 290, 169, 144),
  note("left", 97, 384, 173),
  note("right", 417, 383, 192),
  note("start", 121, 604, 204),
  note("loose", 487, 647, 225),
  note("far", 805, 57, 291),
];
const crowdedEdges = [
  edge("top", "left"),
  edge("top", "right"),
  edge("start", "far"),
];

test("frees an arrow from behind notes by moving only what is needed", () => {
  assert.equal(behind(crowded, crowdedEdges).length, 2);
  const moved = tidy(crowded, crowdedEdges);
  const result = after(crowded, moved);
  assert.deepEqual(behind(result, crowdedEdges), []);
  assert.deepEqual(overlaps(result), []);
  assert.deepEqual([...moved.keys()], ["start"]);
});

test("gives the same result every time, and a second run changes nothing", () => {
  const moved = tidy(crowded, crowdedEdges);
  assert.deepEqual(tidy(crowded, crowdedEdges), moved);
  assert.equal(tidy(after(crowded, moved), crowdedEdges).size, 0);
});

test("leaves a clear map alone", () => {
  const notes = [note("a", 0, 0), note("b", 13, 250), note("c", 700, 41)];
  assert.equal(tidy(notes, [edge("a", "b")]).size, 0);
  assert.equal(tidy([], []).size, 0);
  assert.equal(tidy(notes, [edge("a", "gone")]).size, 0);
});

test("separates notes that cover each other", () => {
  const notes = [note("a", 0, 0), note("b", 40, 60)];
  assert.deepEqual(overlaps(after(notes, tidy(notes, []))), []);
});

test("moves only the chosen notes", () => {
  const moved = tidy(crowded, crowdedEdges, new Set(["far", "loose"]));
  for (const id of moved.keys()) assert.ok(["far", "loose"].includes(id), id);
});

test("moves a group as one, and rearranges inside it when only the group is chosen", () => {
  const notes = [
    note("a", 0, 0, 160, "g"),
    note("b", 330, 0, 160, "g"),
    note("wall", 0, 300),
    note("goal", 0, 1200),
  ];
  const edges = [edge("a", "goal")];
  const [a, b, wall] = after(notes, tidy(notes, edges));
  assert.deepEqual([b.x - a.x, b.y - a.y], [330, 0]);
  assert.deepEqual(
    behind([a, b, wall, notes[3]], edges).filter((s) => s.includes("wall")),
    [],
  );

  const stacked = [
    note("a", 0, 0, 160, "g"),
    note("b", 10, 20, 160, "g"),
    note("c", 900, 0),
  ];
  const moved = tidy(stacked, [], new Set(["a", "b"]));
  assert.deepEqual(overlaps(after(stacked, moved)), []);
});
