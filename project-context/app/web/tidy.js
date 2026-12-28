/**
 * Tidies a hand-made arrangement of notes instead of replacing it.
 *
 * Starting from where the notes are, it moves one note (or one group) at a time to the nearby place
 * that most improves the map, until no move helps enough. Every move has a price, so notes that are
 * not part of a problem stay put. There is no randomness: the same map always gives the same result,
 * and tidying again changes nothing, except on a map so large that the first run stopped early.
 */
import { route } from "./route.js";

/** Free space wanted around a note, and the frame drawn around a group. */
const GAP = 24;
const FRAME = 18;
/** Distance to a neighbor when a note is placed beside it, with room for an arrow in between. */
const BESIDE = 72;
/** Arrows up to this length are short enough. */
const SHORT = 140;
/** An arrow this close to an unrelated note reads as touching it. */
const CLEAR = 8;
/** A move must be worth this much, so notes never shift for a trifle. */
const WORTH_IT = 40;
const SEGMENTS = 14;
const STEP = 24;
const RINGS = [1, 2, 3, 4, 6, 8, 11, 15, 20];
const DIRECTIONS = 16;
/** A note is lined up with the notes it is connected to and this many of the nearest others. */
const NEAREST = 10;
/** Checks of a note or an arrow before stopping early, so a very large map cannot freeze the page. */
const MAX_WORK = 8e7;

/** What each flaw costs, in units of one pixel of arrow. */
const COST = {
  overlap: 1500,
  overlapDepth: 10,
  behind: 500,
  behindLength: 1,
  crossing: 200,
  length: 1,
  cramped: 4,
  move: 0.5,
  /** An arrow that led down should not lead up afterwards. Turns of up to about 45 degrees are free. */
  turned: 350,
  /** A straight edge shared with another note breaks ties between similar places. */
  aligned: -18,
};

function polyline(a, b) {
  const [p, q, r, s] = route(a, b).points;
  const points = [];
  let length = 0;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= SEGMENTS; i += 1) {
    const t = i / SEGMENTS;
    const u = 1 - t;
    const [k0, k1, k2, k3] = [
      u * u * u,
      3 * u * u * t,
      3 * u * t * t,
      t * t * t,
    ];
    const x = k0 * p[0] + k1 * q[0] + k2 * r[0] + k3 * s[0];
    const y = k0 * p[1] + k1 * q[1] + k2 * r[1] + k3 * s[1];
    if (i) length += Math.hypot(x - points[i - 1][0], y - points[i - 1][1]);
    points.push([x, y]);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { points, length, left, top, right, bottom };
}

/** Length of a line that runs behind a box. */
function hidden(line, box) {
  const [left, top] = [box.x - CLEAR, box.y - CLEAR];
  const [right, bottom] = [box.x + box.w + CLEAR, box.y + box.h + CLEAR];
  if (
    line.right <= left ||
    line.left >= right ||
    line.bottom <= top ||
    line.top >= bottom
  )
    return 0;
  let total = 0;
  for (let i = 1; i < line.points.length; i += 1) {
    const p = line.points[i - 1];
    const q = line.points[i];
    // Clip the segment to the box, one axis at a time.
    let from = 0;
    let to = 1;
    for (let axis = 0; axis < 2 && to > from; axis += 1) {
      const low = axis ? top : left;
      const high = axis ? bottom : right;
      const step = q[axis] - p[axis];
      if (step) {
        const t1 = (low - p[axis]) / step;
        const t2 = (high - p[axis]) / step;
        from = Math.max(from, Math.min(t1, t2));
        to = Math.min(to, Math.max(t1, t2));
      } else if (p[axis] <= low || p[axis] >= high) to = -1;
    }
    if (to > from) total += (to - from) * Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  return total;
}

function cross(a, b) {
  if (
    a.right < b.left ||
    b.right < a.left ||
    a.bottom < b.top ||
    b.bottom < a.top
  )
    return false;
  const side = (p, q, r) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (let i = 1; i < a.points.length; i += 1)
    for (let j = 1; j < b.points.length; j += 1) {
      const [p, q, r, s] = [
        a.points[i - 1],
        a.points[i],
        b.points[j - 1],
        b.points[j],
      ];
      if (
        side(p, q, r) * side(p, q, s) < 0 &&
        side(r, s, p) * side(r, s, q) < 0
      )
        return true;
    }
  return false;
}

function boundsOf(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}

/** Free space between two boxes along the axis that separates them. Negative when they overlap. */
const space = (a, b) =>
  Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h);

/** Direction from the center of one box to the center of another, as a unit vector. */
function heading(a, b) {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  const length = Math.hypot(dx, dy) || 1;
  return [dx / length, dy / length];
}

/**
 * @param {{id:string,x:number,y:number,w:number,h:number,group:string|null}[]} notes Measured sizes.
 * @param {{from:string,to:string}[]} edges
 * @param {Set<string>|null} only Move just these notes. The others are kept clear of.
 * @returns {Map<string,{x:number,y:number}>} New positions of the notes that move.
 */
export function tidy(notes, edges, only = null) {
  const boxes = notes.map(({ x, y, w, h }) => ({ x, y, w, h }));
  const index = new Map(notes.map((note, i) => [note.id, i]));

  // A group keeps its inner arrangement and moves as one, unless only part of it, or nothing else, is to move.
  const chosen = notes.filter((note) => !only || only.has(note.id));
  const inside =
    chosen.length > 0 &&
    chosen[0].group &&
    chosen.every((n) => n.group === chosen[0].group);
  const units = [];
  const byGroup = new Map();
  notes.forEach((note, i) => {
    const movable = !only || only.has(note.id);
    const whole =
      note.group &&
      !(only && inside) &&
      notes.every((n) => n.group !== note.group || !only || only.has(n.id));
    if (whole && byGroup.has(note.group))
      byGroup.get(note.group).members.push(i);
    else {
      const unit = { members: [i], movable, framed: Boolean(whole) };
      units.push(unit);
      if (whole) byGroup.set(note.group, unit);
    }
  });
  const unitOf = [];
  for (const [u, unit] of units.entries()) {
    for (const i of unit.members) unitOf[i] = u;
    const area = boundsOf(unit.members.map((i) => boxes[i]));
    const pad = unit.framed && unit.members.length > 1 ? FRAME : 0;
    unit.pad = pad;
    unit.box = {
      x: area.x - pad,
      y: area.y - pad,
      w: area.w + 2 * pad,
      h: area.h + 2 * pad,
    };
    unit.links = new Set();
  }

  const links = [];
  for (const { from, to } of edges) {
    const [a, b] = [index.get(from), index.get(to)];
    if (a === undefined || b === undefined || a === b) continue;
    const link = {
      a,
      b,
      line: polyline(boxes[a], boxes[b]),
      heading: heading(boxes[a], boxes[b]),
    };
    units[unitOf[a]].links.add(link);
    units[unitOf[b]].links.add(link);
    links.push(link);
  }

  let work = 0;
  let home = units.map(({ box }) => ({ x: box.x, y: box.y }));

  function shift(u, dx, dy) {
    const unit = units[u];
    unit.box.x += dx;
    unit.box.y += dy;
    for (const i of unit.members) {
      boxes[i].x += dx;
      boxes[i].y += dy;
    }
  }

  function redraw(moved) {
    for (const u of moved)
      for (const link of units[u].links)
        link.line = polyline(boxes[link.a], boxes[link.b]);
  }

  /** Everything the given units contribute to the flaws of the map. Stops once it exceeds the limit. */
  function cost(moved, limit = Infinity) {
    let total = 0;
    work += moved.length * units.length;
    for (const u of moved) {
      const { box } = units[u];
      total += COST.move * Math.hypot(box.x - home[u].x, box.y - home[u].y);
      let [column, row] = [false, false];
      for (let v = 0; v < units.length; v += 1) {
        const other = units[v];
        if (v === u || (moved.includes(v) && v < u)) continue;
        const free = space(box, other.box);
        if (free < GAP)
          total +=
            COST.overlap * (free < 0 ? 1 : 0.3) +
            COST.overlapDepth * (GAP - free);
        if (free < 400) {
          column ||=
            box.x === other.box.x ||
            box.x + box.w / 2 === other.box.x + other.box.w / 2;
          row ||=
            box.y === other.box.y ||
            box.y + box.h / 2 === other.box.y + other.box.h / 2;
        }
      }
      total += COST.aligned * (Number(column) + Number(row));
    }
    if (total > limit) return total;
    redraw(moved);
    const own = new Set(moved.flatMap((u) => [...units[u].links]));
    work += (own.size + moved.length) * (boxes.length + links.length);
    for (const link of own) {
      const { a, b, line } = link;
      total += COST.length * Math.max(0, line.length - SHORT);
      total += COST.cramped * Math.max(0, 2 * GAP - space(boxes[a], boxes[b]));
      const [hx, hy] = heading(boxes[a], boxes[b]);
      const same = hx * link.heading[0] + hy * link.heading[1];
      total += COST.turned * Math.max(0, 0.7 - same);
      for (let i = 0; i < boxes.length; i += 1) {
        if (i === a || i === b) continue;
        const behind = hidden(line, boxes[i]);
        if (behind) total += COST.behind + COST.behindLength * behind;
      }
      if (total > limit) return total;
    }
    for (const link of links) {
      if (own.has(link)) continue;
      for (const u of moved)
        for (const i of units[u].members) {
          const behind = hidden(link.line, boxes[i]);
          if (behind) total += COST.behind + COST.behindLength * behind;
        }
      for (const mine of own) {
        const shared =
          link.a === mine.a ||
          link.a === mine.b ||
          link.b === mine.a ||
          link.b === mine.b;
        if (!shared && cross(mine.line, link.line)) total += COST.crossing;
      }
      if (total > limit) return total;
    }
    return total;
  }

  /** Places worth trying: rings around the note, and spots beside or in line with other notes. */
  function places(u) {
    const { box, pad } = units[u];
    const spots = [[home[u].x, home[u].y]];
    for (const ring of RINGS)
      for (let k = 0; k < DIRECTIONS; k += 1) {
        const angle = (2 * Math.PI * k) / DIRECTIONS;
        spots.push([
          box.x + Math.round(ring * Math.cos(angle)) * STEP,
          box.y + Math.round(ring * Math.sin(angle)) * STEP,
        ]);
      }
    const linked = new Set(
      [...units[u].links].flatMap(({ a, b }) => [unitOf[a], unitOf[b]]),
    );
    linked.delete(u);
    const others = [...units.keys()]
      .filter((v) => v !== u && !linked.has(v))
      .sort((v, w) => space(box, units[v].box) - space(box, units[w].box));
    for (const v of [...linked, ...others.slice(0, NEAREST)]) {
      const other = units[v].box;
      const xs = [
        other.x,
        other.x + (other.w - box.w) / 2,
        other.x + other.w - box.w,
      ];
      const ys = [
        other.y,
        other.y + (other.h - box.h) / 2,
        other.y + other.h - box.h,
      ];
      for (const gap of [GAP + pad, BESIDE]) {
        for (const x of xs)
          spots.push([x, other.y - box.h - gap], [x, other.y + other.h + gap]);
        for (const y of ys)
          spots.push([other.x - box.w - gap, y], [other.x + other.w + gap, y]);
      }
      spots.push(
        [xs[0], box.y],
        [xs[1], box.y],
        [box.x, ys[0]],
        [box.x, ys[1]],
      );
    }
    return spots.map(([x, y]) => [Math.round(x), Math.round(y)]);
  }

  function move(u, [x, y]) {
    const { box } = units[u];
    shift(u, x - box.x, y - box.y);
  }

  /** The best place for one unit and how much the map gains, or null if it should stay. */
  function bestMove(u) {
    if (work > MAX_WORK) return null;
    const { box } = units[u];
    const start = [box.x, box.y];
    const now = cost([u]);
    let best = now - WORTH_IT;
    let target = null;
    for (const spot of places(u)) {
      move(u, spot);
      const value = cost([u], best);
      if (value < best) [best, target] = [value, spot];
    }
    move(u, start);
    redraw([u]);
    return target && { u, target, gain: now - best };
  }

  /** Try exchanging two units, keeping their centers. */
  function exchange(u, v) {
    const [a, b] = [units[u].box, units[v].box];
    const now = cost([u, v]);
    const dx = Math.round(b.x + b.w / 2 - a.x - a.w / 2);
    const dy = Math.round(b.y + b.h / 2 - a.y - a.h / 2);
    shift(u, dx, dy);
    shift(v, -dx, -dy);
    const limit = now - WORTH_IT;
    if (cost([u, v], limit) < limit) return true;
    shift(u, -dx, -dy);
    shift(v, dx, dy);
    redraw([u, v]);
    return false;
  }

  /** Whether an arrow of this unit runs behind a note or crosses another arrow. */
  const tangled = (u) =>
    [...units[u].links].some(
      ({ a, b, line }) =>
        boxes.some((box, i) => i !== a && i !== b && hidden(line, box)) ||
        links.some(
          (l) =>
            ![a, b].includes(l.a) &&
            ![a, b].includes(l.b) &&
            cross(line, l.line),
        ),
    );

  const movable = [...units.keys()].filter((u) => units[u].movable);

  /** Take the most useful move first, until there is none. Returns whether anything moved. */
  function settle() {
    let moved = false;
    for (;;) {
      const waiting = movable.map(bestMove).filter(Boolean);
      if (!waiting.length || work > MAX_WORK) return moved;
      while (waiting.length && work < MAX_WORK) {
        waiting.sort((a, b) => b.gain - a.gain);
        // Earlier moves may have changed what this one is worth.
        const next = bestMove(waiting.shift().u);
        if (!next) continue;
        if (waiting.length && next.gain < waiting[0].gain) {
          waiting.push(next);
          continue;
        }
        move(next.u, next.target);
        redraw([next.u]);
        moved = true;
      }
    }
  }

  function exchangeAny() {
    for (const u of movable) {
      if (work > MAX_WORK) return false;
      if (!tangled(u)) continue;
      for (const v of movable) if (v !== u && exchange(u, v)) return true;
    }
    return false;
  }

  // Later rounds start from the new places, so that running this again on the result finds nothing.
  for (let changed = true; changed && work < MAX_WORK;) {
    home = units.map(({ box }) => ({ x: box.x, y: box.y }));
    for (const link of links)
      link.heading = heading(boxes[link.a], boxes[link.b]);
    changed = settle();
    while (work < MAX_WORK && exchangeAny()) {
      changed = true;
      settle();
    }
  }

  const result = new Map();
  notes.forEach((note, i) => {
    const { x, y } = boxes[i];
    if (x !== note.x || y !== note.y) result.set(note.id, { x, y });
  });
  return result;
}
