/**
 * Freeform notebook canvas. No outside dependencies. Load canvas.css alongside it.
 *
 * @typedef {{id:string,x:number,y:number,text:string,color:string,group:string|null,files:string[],history:string[],
 *   width?:number,height?:number}} Note
 *   Absent width means the default. Absent height fits the content; a stored height is a minimum,
 *   so text is never cut off.
 * @typedef {{from:string,to:string}} Edge  Directed; at most one edge per pair of notes.
 * @typedef {{notes:Note[],edges:Edge[],view:{x:number,y:number,zoom:number}}} CanvasState
 *   Screen position = note position * view.zoom + view.x / view.y.
 * @typedef {'files'|'history'} AttachmentKind
 * @typedef {{render(text:string):string,change():void,select(id:string|null):void,
 *   layout?():void,open(kind:AttachmentKind,value:string):void,pick(kind:AttachmentKind,id:string):void}} CanvasHooks
 */

import { route } from "./route.js";
import { tidy as arrange } from "./tidy.js";

const NOTE_WIDTH = 288;
const NOTE_HEIGHT = 72;
const MIN_WIDTH = 140;
const MIN_HEIGHT = 52;
const MAX_SIZE = 4000;
/** Below this zoom, only the selected note shows handles, so they never bury small notes. */
const FAR_ZOOM = 0.4;
/** Screen distance from a note to its toolbar. Leaves room for the connector and the grip. */
const TOOLBAR_GAP = 34;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;
const DRAG_THRESHOLD = 4;
const HISTORY_LIMIT = 200;
const GLIDE_MS = 320;
const COLORS = [
  ["", "White"],
  ["indigo", "Indigo"],
  ["sky", "Sky"],
  ["green", "Green"],
  ["amber", "Amber"],
  ["rose", "Rose"],
];
const SVG = "http://www.w3.org/2000/svg";

const ICONS = {
  edit: '<path d="M10.8 2.8l2.4 2.4M3 13l.6-3 7.8-7.8a1.2 1.2 0 011.7 0l.7.7a1.2 1.2 0 010 1.7L6 12.4z"/>',
  split:
    '<path d="M6.5 3H3v10h3.5M9.5 5H13v6H9.500M6.500 8h4M9 6.300L10.700 8 9 9.700"/>',
  files:
    '<path d="M9 2H4.500A1.500 1.500 0 003 3.500v9A1.500 1.500 0 004.500 14h7a1.500 1.500 0 001.500-1.500V6zM9 2v4h4"/>',
  history:
    '<path d="M2.500 8a5.500 5.500 0 105.500-5.500A6 6 0 003.500 4.700M3 2.200v2.800h2.800M8 5v3.300l2.200 1.300"/>',
  group:
    '<path d="M2.500 5V2.500H5M11 2.500h2.500V5M13.500 11v2.500H11M5 13.500H2.500V11"/><rect x="5.200" y="5.200" width="5.600" height="5.600" rx="1"/>',
  ungroup:
    '<rect x="2.500" y="2.500" width="5" height="5" rx="1"/><rect x="8.500" y="8.500" width="5" height="5" rx="1"/>',
  delete:
    '<path d="M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.5 8.500h6l.5-8.500M7 7v3.700M9 7v3.700"/>',
  close: '<path d="M4.500 4.500l7 7M11.500 4.500l-7 7"/>',
};

/** Live canvas per root, so calling createCanvas again replaces the old one. */
const instances = new WeakMap();

const icon = (name) =>
  `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[name]}</svg>`;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const baseName = (path) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const isBlank = (note) =>
  !note.text.trim() && !note.files.length && !note.history.length;
const isKind = (kind) => kind === "files" || kind === "history";

function el(tag, className, attributes = {}) {
  const node = document.createElement(tag);
  node.className = className;
  for (const [name, value] of Object.entries(attributes))
    node.setAttribute(name, value);
  return node;
}

function iconButton(className, name, label) {
  const button = el("button", className, {
    type: "button",
    "aria-label": label,
    title: label,
  });
  button.innerHTML = icon(name);
  return button;
}

/**
 * @param {HTMLElement} root
 * @param {CanvasState} state Mutated in place.
 * @param {CanvasHooks} hooks
 */
export function createCanvas(root, state, hooks) {
  instances.get(root)?.();
  const lifetime = new AbortController();
  const on = (target, type, handler, options = {}) =>
    target.addEventListener(type, handler, {
      signal: lifetime.signal,
      ...options,
    });

  state.notes ??= [];
  state.edges ??= [];
  state.view ??= { x: 0, y: 0, zoom: 1 };
  const view = state.view;
  view.x = Number.isFinite(view.x) ? view.x : 0;
  view.y = Number.isFinite(view.y) ? view.y : 0;
  view.zoom =
    Number.isFinite(view.zoom) && view.zoom > 0
      ? clamp(view.zoom, MIN_ZOOM, MAX_ZOOM)
      : 1;
  for (const note of state.notes) {
    note.text ??= "";
    note.color ??= "";
    note.group ??= null;
    note.files ??= [];
    note.history ??= [];
    for (const key of ["width", "height"])
      if (key in note && !(Number.isFinite(note[key]) && note[key] > 0))
        delete note[key];
  }

  // --- DOM -----------------------------------------------------------------

  const stage = el("div", "rc-stage", {
    tabindex: "0",
    role: "region",
    "aria-label": "Notebook canvas",
  });
  const world = el("div", "rc-world");
  const groupLayer = el("div", "rc-layer");
  const edgeLayer = document.createElementNS(SVG, "svg");
  edgeLayer.setAttribute("class", "rc-edges");
  edgeLayer.setAttribute("aria-hidden", "true");
  const previewLine = document.createElementNS(SVG, "path");
  previewLine.setAttribute("class", "rc-preview");
  edgeLayer.append(previewLine);
  const noteLayer = el("div", "rc-layer");
  const edgeButtons = el("div", "rc-layer");
  world.append(groupLayer, edgeLayer, noteLayer, edgeButtons);
  const marquee = el("div", "rc-marquee");
  marquee.hidden = true;

  const help = el("p", "rc-sr", { id: `rc-help-${newId()}` });
  help.textContent =
    "Press N for a new note. On a note, press Enter to edit, Space to select, C to connect. " +
    "With notes selected, use arrow keys to move them, Alt+Shift with arrow keys to resize them, " +
    "Delete to remove them, and period to reach the note controls.";
  stage.setAttribute("aria-describedby", help.id);
  const live = el("div", "rc-sr", { role: "status", "aria-live": "polite" });

  const toolbar = el("div", "rc-toolbar", {
    role: "group",
    "aria-label": "Note controls",
  });
  toolbar.hidden = true;
  const swatches = COLORS.map(([value, name]) => {
    const button = el("button", "rc-swatch", {
      type: "button",
      "aria-label": `${name} card`,
      title: name,
      "data-color": value,
    });
    on(button, "click", () => setColor(value));
    return button;
  });
  const tool = (name, label, action) => {
    const button = iconButton("rc-tool", name, label);
    on(button, "click", action);
    return button;
  };
  const tools = {
    edit: tool(
      "edit",
      "Edit note (Enter)",
      () => primary && startEdit(primary),
    ),
    split: tool(
      "split",
      "Split selected text into a new note (Ctrl or Cmd+Shift+Enter)",
      splitSelection,
    ),
    files: tool("files", "Attach a file", () => requestPick("files")),
    history: tool("history", "Attach project history", () =>
      requestPick("history"),
    ),
    group: tool("group", "Group (Ctrl or Cmd+G)", group),
    ungroup: tool("ungroup", "Ungroup (Ctrl or Cmd+Shift+G)", ungroup),
    delete: tool("delete", "Delete (Delete)", deleteSelection),
  };
  const swatchRow = el("div", "rc-swatches");
  swatchRow.append(...swatches);
  toolbar.append(swatchRow, ...Object.values(tools));

  stage.append(world, marquee, toolbar, help, live);
  root.append(stage);

  // --- State ---------------------------------------------------------------

  /** Rendered parts and measured size per note id. */
  const cards = new Map();
  const edgeViews = new Map();
  const groupViews = new Map();
  const selection = new Set();
  /** Blank notes that stay because the file or history picker is open for them. */
  const awaitingPick = new Set();
  let primary = null;
  let selectedEdge = null;
  let editing = null;
  let linking = null;
  let gesture = null;
  let clickCreates = false;
  /** Whether the latest press became a drag. Its click must not reach links or buttons. */
  let dragged = false;
  let spaceHeld = false;
  /** Focused note that Space selects on release, unless Space was held to pan. */
  let spaceToggle = null;
  /** While notes glide to new places: how far each is still drawn from where it belongs. */
  let glide = null;

  const serialize = () =>
    JSON.stringify({ notes: state.notes, edges: state.edges });
  let current = serialize();
  const past = [];
  const future = [];

  const getNote = (id) => state.notes.find((note) => note.id === id);
  const edgeKey = (edge) => `${edge.from}\n${edge.to}`;
  const box = (note) => {
    const card = cards.get(note.id);
    const offset = glide?.offsets.get(note.id);
    return {
      x: note.x + (offset?.x ?? 0),
      y: note.y + (offset?.y ?? 0),
      w: card?.w || NOTE_WIDTH,
      h: card?.h || NOTE_HEIGHT,
    };
  };
  const noteName = (note) => {
    const line = note.text.split("\n").find((text) => text.trim()) ?? "";
    return line.replace(/^[\s#>*+-]+/, "").slice(0, 80) || "Empty note";
  };
  const announce = (message) => {
    live.textContent = message;
  };

  function bounds(notes) {
    const boxes = notes.map(box);
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return {
      x,
      y,
      w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
      h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
    };
  }

  /** Record an undo step if the notebook differs from the last recorded one. */
  function commit() {
    const sizes = new Map();
    for (const note of state.notes)
      if (note.group) sizes.set(note.group, (sizes.get(note.group) ?? 0) + 1);
    for (const note of state.notes)
      if (note.group && sizes.get(note.group) < 2) note.group = null;
    const draft = editing && getNote(editing.id);
    if (draft && isBlank(draft)) {
      // Undo must never bring back an empty note. finishEdit records the outcome.
      sync();
      hooks.change();
      return;
    }
    const next = serialize();
    sync();
    if (next === current) {
      hooks.layout?.();
      return;
    }
    past.push(current);
    if (past.length > HISTORY_LIMIT) past.shift();
    future.length = 0;
    current = next;
    hooks.change();
  }

  function travel(from, to, message) {
    if (gesture) return;
    stopGlide();
    finishEdit();
    if (!from.length) return;
    to.push(current);
    current = from.pop();
    const saved = JSON.parse(current);
    state.notes.splice(0, Infinity, ...saved.notes);
    state.edges.splice(0, Infinity, ...saved.edges);
    stopLinking();
    selectedEdge = null;
    sync();
    select([...selection].filter(getNote), primary);
    hooks.change();
    announce(message);
  }
  const undo = () => travel(past, future, "Undone");
  const redo = () => travel(future, past, "Redone");

  // --- Rendering -----------------------------------------------------------

  const resizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const card = cards.get(target.dataset.noteId);
      if (card) measure(card);
    }
    drawLinks();
    placeToolbar();
  });

  function createCard(note) {
    const node = el("article", "rc-note", {
      tabindex: "0",
      "data-note-id": note.id,
    });
    const body = el("div", "rc-body");
    const chips = el("div", "rc-chips");
    const handles = ["right", "bottom", "left", "top"].map((side, index) => {
      const handle = el("button", "rc-handle", {
        type: "button",
        "data-side": side,
        title: "Drag or click to connect",
      });
      if (index) {
        handle.tabIndex = -1;
        handle.setAttribute("aria-hidden", "true");
      } else handle.setAttribute("aria-label", "Connect this note to another");
      return handle;
    });
    const edges = ["n", "e", "s", "w", "ne", "se", "sw", "nw"].map((edge) =>
      el("div", "rc-resize", {
        "data-resize": edge,
        title: "Drag to resize. Double-click for automatic size",
        "aria-hidden": "true",
      }),
    );
    const grip = el("div", "rc-grip", {
      title: "Drag to move",
      "aria-hidden": "true",
    });
    grip.innerHTML =
      '<svg viewBox="0 0 20 8"><path d="M4 2h.01M10 2h.01M16 2h.01M4 6h.01M10 6h.01M16 6h.01"/></svg><span>Move</span>';
    node.append(body, chips, ...edges, ...handles, grip);
    noteLayer.append(node);
    const card = { node, body, chips, text: null, attached: null, w: 0, h: 0 };
    cards.set(note.id, card);
    resizes.observe(node);
    return card;
  }

  /** Apply a note's stored size to its card, then measure what the content needs. */
  function applySize(note, card) {
    const { style } = card.node;
    style.width = note.width
      ? `${clamp(note.width, MIN_WIDTH, MAX_SIZE)}px`
      : "";
    style.minHeight = note.height
      ? `${clamp(note.height, MIN_HEIGHT, MAX_SIZE)}px`
      : "";
    if (editing?.id === note.id) growEditor();
    measure(card);
  }

  function measure(card) {
    [card.w, card.h] = [card.node.offsetWidth, card.node.offsetHeight];
  }

  /** Resize a note. A height at or below what the content needs means automatic height. */
  function setSize(note, width, height) {
    const card = cards.get(note.id);
    note.width = clamp(Math.round(width), MIN_WIDTH, MAX_SIZE);
    if (note.width === NOTE_WIDTH) delete note.width;
    delete note.height;
    applySize(note, card);
    if (height && Math.round(height) > card.h) {
      note.height = Math.min(Math.round(height), MAX_SIZE);
      applySize(note, card);
    }
  }

  function drawChips(note, card) {
    const attached = JSON.stringify([note.files, note.history]);
    if (attached === card.attached) return;
    card.attached = attached;
    card.chips.replaceChildren(
      ...["files", "history"].flatMap((kind) =>
        note[kind].map((value) => {
          const chip = el("span", "rc-chip", { "data-kind": kind });
          const label = kind === "files" ? "file" : "project history";
          const open = el("button", "rc-chip-open", {
            type: "button",
            title: value,
            "aria-label": `Open ${label} ${value}`,
          });
          open.innerHTML = icon(kind);
          const name = el("span", "rc-chip-name");
          name.textContent =
            kind === "history"
              ? baseName(value)
                  .replace(/^\d{4}-\d{2}-\d{2}_/, "")
                  .replace(/\.md$/, "")
                  .replaceAll("-", " ")
              : baseName(value);
          open.append(name);
          open.addEventListener("click", () => hooks.open(kind, value));
          const remove = iconButton(
            "rc-chip-remove",
            "close",
            `Remove ${label} ${value}`,
          );
          remove.addEventListener("click", () => detach(kind, value, note.id));
          chip.append(open, remove);
          return chip;
        }),
      ),
    );
  }

  function drawBody(note, card) {
    if (note.text === card.text) return;
    card.text = note.text;
    try {
      card.body.innerHTML = hooks.render(note.text);
    } catch (error) {
      console.error("Could not render note", error);
      card.body.textContent = note.text;
    }
    // A link must not replace the notebook page.
    for (const link of card.body.querySelectorAll(
      'a[href]:not([href^="#"]):not([target])',
    )) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }

  function sync() {
    const alive = new Set(state.notes.map((note) => note.id));
    for (const [id, card] of cards) {
      if (alive.has(id)) continue;
      resizes.unobserve(card.node);
      card.node.remove();
      cards.delete(id);
    }
    for (const note of state.notes) {
      const card = cards.get(note.id) ?? createCard(note);
      const isEditing = editing?.id === note.id;
      if (!isEditing) drawBody(note, card);
      drawChips(note, card);
      card.node.dataset.color = note.color;
      card.node.classList.toggle("is-editing", isEditing);
      card.node.classList.toggle("is-blank", !isEditing && isBlank(note));
      card.node.setAttribute("aria-label", `Note: ${noteName(note)}`);
      applySize(note, card);
    }
    placeNotes();
    paintSelection();
  }

  function placeNotes() {
    for (const note of state.notes) {
      const { style } = cards.get(note.id).node;
      const { x, y } = box(note);
      style.left = `${x}px`;
      style.top = `${y}px`;
    }
    drawLinks();
  }

  /** Draw notes moving from earlier positions to their stored ones, so the eye can follow them. */
  function glideFrom(origins) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const step = (now) => {
      const left = (1 - clamp((now - start) / GLIDE_MS, 0, 1)) ** 3;
      if (!left) return stopGlide();
      const offsets = new Map();
      for (const note of state.notes) {
        const from = origins.get(note.id);
        if (from)
          offsets.set(note.id, {
            x: (from.x - note.x) * left,
            y: (from.y - note.y) * left,
          });
      }
      glide = { offsets, frame: requestAnimationFrame(step) };
      placeNotes();
      placeToolbar();
    };
    step(start);
  }

  function stopGlide() {
    if (!glide) return;
    cancelAnimationFrame(glide.frame);
    glide = null;
    placeNotes();
    placeToolbar();
  }

  function createEdgeView(key) {
    const shape = document.createElementNS(SVG, "g");
    shape.setAttribute("class", "rc-edge");
    const [hit, line, arrow] = ["rc-hit", "rc-line", "rc-arrow"].map((name) => {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("class", name);
      shape.append(path);
      return path;
    });
    shape.dataset.edge = key;
    const remove = iconButton("rc-edge-delete", "close", "Delete connection");
    const heat = (hot) => {
      shape.classList.toggle("is-hot", hot);
      remove.classList.toggle("is-hot", hot);
    };
    hit.addEventListener("pointerenter", () => heat(true));
    hit.addEventListener(
      "pointerleave",
      (event) =>
        event.relatedTarget !== remove &&
        !remove.contains(event.relatedTarget) &&
        heat(false),
    );
    remove.addEventListener("pointerleave", () => heat(false));
    remove.addEventListener("focus", () => heat(true));
    remove.addEventListener("blur", () => heat(false));
    remove.addEventListener("click", () => deleteEdge(key));
    edgeLayer.append(shape);
    edgeButtons.append(remove);
    const parts = { shape, hit, line, arrow, remove };
    edgeViews.set(key, parts);
    return parts;
  }

  /** Edges and group frames, which both follow note positions and sizes. */
  function drawLinks() {
    const notes = new Map(state.notes.map((note) => [note.id, note]));
    const usedEdges = new Set();
    for (const edge of state.edges) {
      const from = notes.get(edge.from);
      const to = notes.get(edge.to);
      if (!from || !to || from === to) continue;
      const key = edgeKey(edge);
      usedEdges.add(key);
      const parts = edgeViews.get(key) ?? createEdgeView(key);
      const path = route(box(from), box(to));
      parts.hit.setAttribute("d", path.line);
      parts.line.setAttribute("d", path.line);
      parts.arrow.setAttribute("d", path.arrow);
      parts.shape.classList.toggle("is-selected", key === selectedEdge);
      parts.remove.classList.toggle("is-selected", key === selectedEdge);
      parts.remove.style.left = `${path.x}px`;
      parts.remove.style.top = `${path.y}px`;
      parts.remove.setAttribute(
        "aria-label",
        `Delete connection from ${noteName(from)} to ${noteName(to)}`,
      );
    }
    for (const [key, parts] of edgeViews) {
      if (usedEdges.has(key)) continue;
      parts.shape.remove();
      parts.remove.remove();
      edgeViews.delete(key);
    }

    const groups = new Map();
    for (const note of state.notes)
      if (note.group)
        groups.set(note.group, [...(groups.get(note.group) ?? []), note]);
    for (const [id, members] of groups) {
      let frame = groupViews.get(id);
      if (!frame) {
        frame = el("div", "rc-group", { "data-group": id });
        groupLayer.append(frame);
        groupViews.set(id, frame);
      }
      const area = bounds(members);
      Object.assign(frame.style, {
        left: `${area.x - 18}px`,
        top: `${area.y - 18}px`,
        width: `${area.w + 36}px`,
        height: `${area.h + 36}px`,
      });
      frame.classList.toggle(
        "is-selected",
        members.every((note) => selection.has(note.id)),
      );
    }
    for (const [id, frame] of groupViews) {
      if (groups.has(id)) continue;
      frame.remove();
      groupViews.delete(id);
    }
  }

  function paintSelection() {
    for (const [id, card] of cards) {
      card.node.classList.toggle("is-selected", selection.has(id));
      card.node.classList.toggle("is-primary", id === primary);
    }
    drawLinks();
    placeToolbar();
  }

  function placeToolbar() {
    const notes = state.notes.filter((note) => selection.has(note.id));
    // Appearing under a press would put the controls in the way of the drag.
    toolbar.hidden =
      !notes.length ||
      Boolean(linking) ||
      Boolean(gesture && (gesture.moved || !gesture.keepToolbar));
    if (toolbar.hidden) return;
    const single = notes.length === 1;
    const color = notes.every((note) => note.color === notes[0].color)
      ? notes[0].color
      : null;
    for (const swatch of swatches)
      swatch.setAttribute(
        "aria-pressed",
        String(swatch.dataset.color === color),
      );
    tools.edit.hidden = !single || Boolean(editing);
    tools.split.hidden = !editing;
    tools.split.disabled =
      !editing || editing.input.selectionStart === editing.input.selectionEnd;
    tools.files.hidden = !single;
    tools.history.hidden = !single;
    tools.group.hidden =
      single ||
      (Boolean(notes[0].group) &&
        notes.every((note) => note.group === notes[0].group));
    tools.ungroup.hidden = !notes.some((note) => note.group);
    const onScreen = ({ x, y, w, h }) => ({
      x: x * view.zoom + view.x,
      y: y * view.zoom + view.y,
      w: w * view.zoom,
      h: h * view.zoom,
    });
    const area = onScreen(bounds(notes));
    const [w, h] = [toolbar.offsetWidth, toolbar.offsetHeight];
    const margin = 8;
    const top = 68;
    const centered = area.x + area.w / 2 - w / 2;
    const boxes = state.notes.map((note) => ({
      ...onScreen(box(note)),
      // Covering the selected notes is far worse than covering a neighbor.
      weight: selection.has(note.id) ? 1000 : 1,
    }));
    let best = null;
    for (const [left, y] of [
      [centered, area.y - h - TOOLBAR_GAP],
      [centered, area.y + area.h + TOOLBAR_GAP],
      [area.x + area.w + TOOLBAR_GAP, area.y],
      [area.x - w - TOOLBAR_GAP, area.y],
    ]) {
      const spot = {
        x: clamp(
          left,
          margin,
          Math.max(margin, stage.clientWidth - w - margin),
        ),
        y: clamp(y, top, Math.max(top, stage.clientHeight - h - margin)),
        covered: 0,
      };
      for (const b of boxes)
        spot.covered +=
          b.weight *
          Math.max(0, Math.min(spot.x + w, b.x + b.w) - Math.max(spot.x, b.x)) *
          Math.max(0, Math.min(spot.y + h, b.y + b.h) - Math.max(spot.y, b.y));
      if (!best || spot.covered < best.covered) best = spot;
      if (!best.covered) break;
    }
    toolbar.style.left = `${best.x}px`;
    toolbar.style.top = `${best.y}px`;
  }

  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    world.style.setProperty("--rc-inverse", String(1 / view.zoom));
    stage.classList.toggle("is-far", view.zoom < FAR_ZOOM);
    let gap = 24 * view.zoom;
    while (gap < 14) gap *= 2;
    stage.style.backgroundSize = `${gap}px ${gap}px`;
    stage.style.backgroundPosition = `${view.x - gap / 2}px ${view.y - gap / 2}px`;
    placeToolbar();
  }

  function setView(x, y, zoom = view.zoom) {
    [view.x, view.y, view.zoom] = [x, y, zoom];
    applyView();
    hooks.change();
  }

  function zoomAt(
    factor,
    x = stage.clientWidth / 2,
    y = stage.clientHeight / 2,
  ) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const ratio = zoom / view.zoom;
    setView(x - (x - view.x) * ratio, y - (y - view.y) * ratio, zoom);
  }

  function fit() {
    if (!state.notes.length) return setView(0, 0, 1);
    const area = bounds(state.notes);
    const zoom = clamp(
      Math.min(
        (stage.clientWidth - 128) / area.w,
        (stage.clientHeight - 160) / area.h,
        1,
      ),
      MIN_ZOOM,
      MAX_ZOOM,
    );
    setView(
      stage.clientWidth / 2 - (area.x + area.w / 2) * zoom,
      stage.clientHeight / 2 - (area.y + area.h / 2) * zoom,
      zoom,
    );
  }

  function pointIn(event) {
    const rect = stage.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return { x, y, wx: (x - view.x) / view.zoom, wy: (y - view.y) / view.zoom };
  }

  // --- Selection -----------------------------------------------------------

  function select(ids, main) {
    const before = primary;
    selection.clear();
    for (const id of ids) selection.add(id);
    primary = selection.has(main) ? main : ([...selection].pop() ?? null);
    if (selection.size) selectedEdge = null;
    paintSelection();
    if (primary !== before) hooks.select(primary);
  }

  /** The note plus everything grouped with it. */
  function withGroup(id) {
    const groupId = getNote(id)?.group;
    return groupId
      ? state.notes
          .filter((note) => note.group === groupId)
          .map((note) => note.id)
      : [id];
  }

  function toggle(id) {
    const ids = withGroup(id);
    if (selection.has(id))
      select(
        [...selection].filter((other) => !ids.includes(other)),
        primary,
      );
    else select([...selection, ...ids], id);
    announce(`${selection.size} selected`);
  }

  // --- Editing -------------------------------------------------------------

  function createNote(x, y, text = "", extra = {}) {
    const note = {
      id: newId(),
      x: Math.round(x),
      y: Math.round(y),
      text,
      color: "",
      group: null,
      files: [],
      history: [],
      ...extra,
    };
    state.notes.push(note);
    return note;
  }

  /** Move a new note down until it no longer covers another one. */
  function avoidOverlap(note) {
    sync();
    for (let tries = 0; tries < state.notes.length; tries += 1) {
      const a = box(note);
      const hit = state.notes.find((other) => {
        const b = box(other);
        return (
          other !== note &&
          a.x < b.x + b.w + 16 &&
          b.x < a.x + a.w + 16 &&
          a.y < b.y + b.h + 16 &&
          b.y < a.y + a.h + 16
        );
      });
      if (!hit) break;
      note.y = Math.round(box(hit).y + box(hit).h + 24);
    }
  }

  function growEditor() {
    if (!editing) return;
    // Measure the text alone. Afterwards the field stretches to fill a taller note.
    const { style } = editing.input;
    style.flex = "none";
    style.height = "auto";
    style.height = `${editing.input.scrollHeight}px`;
    style.flex = "";
  }

  function startEdit(id) {
    if (editing?.id === id) return editing.input.focus({ preventScroll: true });
    finishEdit();
    const note = getNote(id);
    if (!note) return;
    stopLinking();
    const input = el("textarea", "rc-input", {
      "aria-label": "Note text, Markdown",
      placeholder: "Write something…",
      rows: "1",
      spellcheck: "true",
    });
    input.value = note.text;
    editing = { id, input };
    if (!cards.has(id)) sync();
    cards.get(id).body.after(input);
    input.addEventListener("input", () => {
      // An input method can still report text after the field has closed.
      if (editing?.input !== input) return;
      note.text = input.value;
      growEditor();
      hooks.change();
    });
    input.addEventListener("blur", () => {
      // Switching windows also fires blur, but keeps the field active.
      if (editing?.input === input && document.activeElement !== input)
        finishEdit();
    });
    select([id], id);
    sync();
    growEditor();
    if (!note.text) reveal(note);
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    hooks.layout?.();
  }

  /** Returns whether an edited note was kept. Blank notes are removed. */
  function finishEdit(refocus = false) {
    if (!editing) return false;
    const { id, input } = editing;
    editing = null;
    input.remove();
    const note = getNote(id);
    const keep = Boolean(note && (!isBlank(note) || awaitingPick.has(id)));
    if (note && !keep) {
      removeNotes([id]);
      hooks.change();
    }
    commit();
    if (refocus) (cards.get(id)?.node ?? stage).focus({ preventScroll: true });
    return keep;
  }

  function splitSelection(point) {
    if (!editing) return;
    const { id, input } = editing;
    const source = getNote(id);
    const moved = input.value
      .slice(input.selectionStart, input.selectionEnd)
      .trim();
    const before = input.value.slice(0, input.selectionStart);
    const after = input.value.slice(input.selectionEnd);
    if (!moved) return;
    if (!(before + after).trim())
      return announce("Leave some text in the original note to split it");
    const wholeLines =
      /(^|\n)[ \t]*$/.test(before) && /^[ \t]*(\n|$)/.test(after);
    source.text = wholeLines
      ? [before.trimEnd(), after.replace(/^\s*\n/, "").trimEnd()]
          .filter(Boolean)
          .join("\n\n")
      : (before + after).replace(/[ \t]+$/, "");
    if (!wholeLines && /[ \t]$/.test(before) && /^[ \t]/.test(after))
      source.text = before + after.trimStart();
    const note = createNote(
      point?.wx ?? source.x + box(source).w + 48,
      point?.wy ?? source.y,
      moved,
      { color: source.color, group: source.group },
    );
    avoidOverlap(note);
    finishEdit();
    select([note.id], note.id);
    cards.get(note.id).node.focus({ preventScroll: true });
    reveal(note);
    announce("Text moved to a new note");
  }

  function removeNotes(ids) {
    const gone = new Set(ids);
    state.notes.splice(
      0,
      Infinity,
      ...state.notes.filter((note) => !gone.has(note.id)),
    );
    state.edges.splice(
      0,
      Infinity,
      ...state.edges.filter(
        (edge) => !gone.has(edge.from) && !gone.has(edge.to),
      ),
    );
    for (const id of gone) awaitingPick.delete(id);
    select(
      [...selection].filter((id) => !gone.has(id)),
      primary,
    );
  }

  function deleteSelection() {
    if (selectedEdge) return deleteEdge(selectedEdge);
    if (!selection.size) return;
    if (editing) {
      const { input } = editing;
      editing = null;
      input.remove();
    }
    const count = selection.size;
    removeNotes([...selection]);
    commit();
    stage.focus({ preventScroll: true });
    announce(count === 1 ? "Note deleted" : `${count} notes deleted`);
  }

  function setColor(color) {
    for (const note of state.notes)
      if (selection.has(note.id)) note.color = color;
    commit();
  }

  function group() {
    finishEdit();
    if (selection.size < 2) return;
    const id = newId();
    for (const note of state.notes) if (selection.has(note.id)) note.group = id;
    commit();
    announce(`${selection.size} notes grouped`);
  }

  function ungroup() {
    finishEdit();
    for (const note of state.notes)
      if (selection.has(note.id)) note.group = null;
    commit();
    announce("Ungrouped");
  }

  /** Shorten and untangle connections. With several notes selected, moves only those. Returns how many moved. */
  function tidy() {
    if (gesture) return 0;
    stopGlide();
    stopLinking();
    finishEdit();
    const places = arrange(
      state.notes.map((note) => ({
        id: note.id,
        group: note.group,
        ...box(note),
      })),
      state.edges,
      selection.size > 1 ? selection : null,
    );
    const origins = new Map();
    for (const [id, { x, y }] of places) {
      const note = getNote(id);
      origins.set(id, { x: note.x, y: note.y });
      [note.x, note.y] = [x, y];
    }
    if (places.size) {
      commit();
      glideFrom(origins);
    }
    return places.size;
  }

  function add(text = "") {
    finishEdit();
    const x = (stage.clientWidth / 2 - view.x) / view.zoom - NOTE_WIDTH / 2;
    const y = (stage.clientHeight / 2 - view.y) / view.zoom - NOTE_HEIGHT / 2;
    const note = createNote(x, y, text);
    avoidOverlap(note);
    if (text.trim()) {
      commit();
      select([note.id], note.id);
    } else startEdit(note.id);
    reveal(note);
    return note.id;
  }

  /** Pan just enough to bring a note's top-left area into view. */
  function reveal(note) {
    const area = box(note);
    const x = area.x * view.zoom + view.x;
    const y = area.y * view.zoom + view.y;
    const right = Math.max(24, stage.clientWidth - area.w * view.zoom - 24);
    const bottom = Math.max(72, stage.clientHeight - area.h * view.zoom - 24);
    const [nx, ny] = [clamp(x, 24, right), clamp(y, 72, bottom)];
    if (nx !== x || ny !== y) setView(view.x + nx - x, view.y + ny - y);
  }

  function focus(id) {
    const note = getNote(id);
    if (!note) return;
    if (editing && editing.id !== id) finishEdit();
    if (!getNote(id)) return;
    const area = box(note);
    const zoom = view.zoom < 0.6 ? 1 : view.zoom;
    // Keep the start of a note taller than the view visible.
    const y = Math.max(
      72 - area.y * zoom,
      stage.clientHeight / 2 - (area.y + area.h / 2) * zoom,
    );
    select([id], id);
    setView(stage.clientWidth / 2 - (area.x + area.w / 2) * zoom, y, zoom);
    if (!editing) cards.get(id).node.focus({ preventScroll: true });
  }

  // --- Attachments ---------------------------------------------------------

  function requestPick(kind) {
    if (!primary) return;
    awaitingPick.add(primary);
    hooks.pick(kind, primary);
  }

  /** Without an id, uses the selected note, or a new one if none is selected. */
  function attach(kind, value, id = primary) {
    if (!isKind(kind) || typeof value !== "string" || !value) return;
    let note = getNote(id);
    if (!note) {
      if (id) return;
      const x = (stage.clientWidth / 2 - view.x) / view.zoom - NOTE_WIDTH / 2;
      const y = (stage.clientHeight / 2 - view.y) / view.zoom - NOTE_HEIGHT / 2;
      note = createNote(x, y);
      avoidOverlap(note);
      select([note.id], note.id);
      reveal(note);
    }
    awaitingPick.delete(note.id);
    if (!note[kind].includes(value)) note[kind].push(value);
    commit();
    announce(`${baseName(value)} attached`);
  }

  function detach(kind, value, id) {
    const note = getNote(id);
    if (!note) return;
    note[kind] = note[kind].filter((other) => other !== value);
    commit();
    if (editing?.id !== id) cards.get(id).node.focus({ preventScroll: true });
    announce(`${baseName(value)} removed`);
  }

  // --- Connections ---------------------------------------------------------

  function connect(from, to) {
    if (from === to || !getNote(from) || !getNote(to)) return;
    const exists = state.edges.some(
      (edge) =>
        (edge.from === from && edge.to === to) ||
        (edge.from === to && edge.to === from),
    );
    if (exists) return announce("These notes are already connected");
    state.edges.push({ from, to });
    commit();
    announce("Notes connected");
  }

  function deleteEdge(key) {
    state.edges.splice(
      0,
      Infinity,
      ...state.edges.filter((edge) => edgeKey(edge) !== key),
    );
    selectedEdge = null;
    commit();
    stage.focus({ preventScroll: true });
    announce("Connection deleted");
  }

  function startLinking(id) {
    finishEdit();
    if (!getNote(id)) return;
    linking = { from: id };
    stage.classList.add("is-linking");
    placeToolbar();
    announce("Choose a note to connect to. Press Escape to cancel.");
  }

  function stopLinking() {
    if (!linking) return;
    linking = null;
    stage.classList.remove("is-linking");
    previewLine.removeAttribute("d");
    markTarget(null);
    placeToolbar();
  }

  function markTarget(id) {
    for (const [other, card] of cards)
      card.node.classList.toggle("is-target", other === id);
  }

  function linkTarget(event) {
    const node = document.elementFromPoint(event.clientX, event.clientY);
    const id = stage.contains(node)
      ? node.closest("[data-note-id]")?.dataset.noteId
      : undefined;
    return id && id !== linking?.from ? id : null;
  }

  function trackLink(event) {
    const from = getNote(linking.from);
    if (!from) return stopLinking();
    const target = linkTarget(event);
    const point = pointIn(event);
    markTarget(target);
    previewLine.setAttribute(
      "d",
      route(
        box(from),
        target
          ? box(getNote(target))
          : { x: point.wx, y: point.wy, w: 1, h: 1 },
      ).line,
    );
  }

  // --- Pointer -------------------------------------------------------------

  // Moves and releases are heard on the window, so a fast drag that leaves the canvas or crosses
  // the app's floating controls before the pointer is captured still reaches its gesture.

  function begin(event, type, data = {}) {
    gesture = {
      type,
      pointer: event.pointerId,
      // The held button's bit in event.buttons. Auxiliary (1) is 4 there.
      button: event.button === 1 ? 4 : 1,
      start: pointIn(event),
      startX: event.clientX,
      startY: event.clientY,
      last: { clientX: event.clientX, clientY: event.clientY },
      moved: false,
      ...data,
    };
  }

  function beginMove(event, data = {}) {
    begin(event, "move", data);
    gesture.origins = state.notes
      .filter((note) => selection.has(note.id))
      .map((note) => ({ note, x: note.x, y: note.y }));
  }

  function beginResize(event, id, edge) {
    const note = getNote(id);
    const keepToolbar = selection.has(id) && !toolbar.hidden;
    if (editing?.id !== id) select([id], id);
    const { width, height } = note;
    begin(event, "resize", {
      note,
      edge,
      from: { ...box(note), width, height },
      keepToolbar,
    });
    placeToolbar();
    stage.style.setProperty(
      "--rc-cursor",
      getComputedStyle(event.target).cursor,
    );
  }

  on(
    window,
    "pointerdown",
    () => {
      stopGlide();
      dragged = false;
      spaceToggle = null;
    },
    { capture: true },
  );

  on(stage, "pointerdown", (event) => {
    const { target } = event;
    if (gesture) {
      if (event.pointerId !== gesture.pointer) return;
      // The release was never reported. Do not let it block this press.
      endGesture("interrupt");
    }
    clickCreates = false;
    if (toolbar.contains(target)) return;
    if (event.button === 1 || (event.button === 0 && spaceHeld)) {
      event.preventDefault();
      begin(event, "pan", { keepToolbar: true });
      return;
    }
    if (event.button !== 0 || target === editing?.input) return;

    const id = target.closest("[data-note-id]")?.dataset.noteId;
    const handle = target.closest(".rc-handle");
    const edge = target.closest("[data-resize]")?.dataset.resize;
    if (target.closest("button") && !handle && !linking) return;
    if (id && editing?.id === id && !handle) {
      // The note stays in editing. Its text is for selecting, so only the grip moves it.
      if (edge) beginResize(event, id, edge);
      else if (target.closest(".rc-grip")) {
        select([id], id);
        beginMove(event);
      }
      return;
    }
    const wasSelected = selection.has(id);
    const endedEdit = finishEdit();
    if (id && !getNote(id)) return;

    if (linking) {
      const { from } = linking;
      stopLinking();
      if (id) connect(from, id);
      return;
    }
    if (handle) {
      startLinking(id);
      begin(event, "link");
      return;
    }
    if (edge) return beginResize(event, id, edge);
    if (id) {
      const keepToolbar = wasSelected && !toolbar.hidden;
      if (event.shiftKey) {
        if (!wasSelected) toggle(id);
        beginMove(event, { deselect: wasSelected ? id : null, keepToolbar });
      } else {
        select(wasSelected ? [...selection] : withGroup(id), id);
        beginMove(event, { narrow: wasSelected ? id : null, keepToolbar });
      }
      placeToolbar();
      return;
    }
    const frame = target.closest(".rc-group");
    if (frame) {
      const members = state.notes
        .filter((note) => note.group === frame.dataset.group)
        .map((note) => note.id);
      select(event.shiftKey ? [...selection, ...members] : members);
      beginMove(event);
      placeToolbar();
      return;
    }
    const line = target.closest(".rc-edge");
    if (line) {
      select([]);
      selectedEdge = line.dataset.edge;
      drawLinks();
      return;
    }
    // The first click away finishes or deselects; a click with nothing active writes.
    clickCreates =
      !endedEdit && !selection.size && !selectedEdge && !event.shiftKey;
    const kept = event.shiftKey ? [...selection] : [];
    selectedEdge = null;
    select(kept, primary);
    begin(event, event.pointerType === "touch" ? "pan" : "marquee", { kept });
  });

  /** Bring the current gesture to a pointer position, starting the drag once it is clearly one. */
  function track({ clientX, clientY }) {
    const { type, start, last } = gesture;
    if (!gesture.moved) {
      const distance = Math.hypot(
        clientX - gesture.startX,
        clientY - gesture.startY,
      );
      if (distance < DRAG_THRESHOLD) return;
      gesture.moved = dragged = true;
      clickCreates = false;
      stage.dataset.gesture = type;
      // Capture only once dragging, so plain clicks still reach links.
      try {
        stage.setPointerCapture(gesture.pointer);
      } catch {
        // The pointer is already up. The window listeners finish the gesture.
      }
      placeToolbar();
    }
    gesture.last = { clientX, clientY };
    const point = pointIn(gesture.last);
    if (type === "pan")
      setView(view.x + clientX - last.clientX, view.y + clientY - last.clientY);
    else if (type === "link") trackLink(gesture.last);
    else if (type === "move") {
      for (const { note, x, y } of gesture.origins) {
        note.x = Math.round(x + point.wx - start.wx);
        note.y = Math.round(y + point.wy - start.wy);
      }
      placeNotes();
    } else if (type === "resize") {
      resizeTo(point.wx - start.wx, point.wy - start.wy);
    } else {
      const [x1, x2] = [start.wx, point.wx].sort((a, b) => a - b);
      const [y1, y2] = [start.wy, point.wy].sort((a, b) => a - b);
      Object.assign(marquee.style, {
        left: `${x1 * view.zoom + view.x}px`,
        top: `${y1 * view.zoom + view.y}px`,
        width: `${(x2 - x1) * view.zoom}px`,
        height: `${(y2 - y1) * view.zoom}px`,
      });
      marquee.hidden = false;
      const hits = state.notes.filter((note) => {
        const b = box(note);
        return b.x < x2 && b.x + b.w > x1 && b.y < y2 && b.y + b.h > y1;
      });
      select(
        [...gesture.kept, ...hits.flatMap((note) => withGroup(note.id))],
        primary,
      );
    }
  }

  /** Resize from the dragged edge or corner. The opposite side stays where it is. */
  function resizeTo(dx, dy) {
    const { note, edge, from } = gesture;
    const [north, west] = [edge.includes("n"), edge.includes("w")];
    const vertical = north || edge.includes("s");
    setSize(
      note,
      west ? from.w - dx : edge.includes("e") ? from.w + dx : from.w,
      // Clamp here: zero would read as "no height given".
      vertical ? Math.max(1, from.h + (north ? -dy : dy)) : from.height,
    );
    const { w, h } = box(note);
    note.x = west ? Math.round(from.x + from.w - w) : from.x;
    note.y = north ? Math.round(from.y + from.h - h) : from.y;
    placeNotes();
  }

  /** Keep a dragged object under a resting pointer while the view moves beneath it. */
  function followView() {
    if (gesture?.moved) track(gesture.last);
  }

  /**
   * @param {'release'|'interrupt'|'revert'} how An interrupted drag keeps what is on screen,
   *   where undo can reach it. Reverting restores what was there before the press.
   */
  function endGesture(how) {
    if (!gesture) return;
    const ended = gesture;
    const { type, moved } = ended;
    gesture = null;
    delete stage.dataset.gesture;
    marquee.hidden = true;
    if (how !== "release") clickCreates = false;
    if (how === "revert") {
      if (type === "move")
        for (const { note, x, y } of ended.origins) [note.x, note.y] = [x, y];
      else if (type === "resize") {
        const { note, from } = ended;
        [note.x, note.y] = [from.x, from.y];
        for (const key of ["width", "height"])
          if (from[key] === undefined) delete note[key];
          else note[key] = from[key];
        applySize(note, cards.get(note.id));
      } else if (type === "marquee") select(ended.kept);
      placeNotes();
    } else if (type === "move" || type === "resize") {
      if (moved) commit();
      else if (how === "release") {
        if (ended.narrow) select([ended.narrow], ended.narrow);
        else if (ended.deselect) toggle(ended.deselect);
      }
    }
    if (type === "link" && (moved || how !== "release")) {
      const { from } = linking ?? {};
      const { clientX, clientY } = ended.last;
      const target = linkTarget(ended.last);
      const overStage = document.elementFromPoint(clientX, clientY) === stage;
      stopLinking();
      if (from && how === "release") {
        if (target) connect(from, target);
        else if (overStage) {
          const point = pointIn(ended.last);
          const note = createNote(point.wx, point.wy - 20);
          state.edges.push({ from, to: note.id });
          startEdit(note.id);
        }
      }
    }
    placeToolbar();
  }

  on(window, "pointermove", (event) => {
    if (!gesture) {
      if (linking) trackLink(event);
      return;
    }
    if (event.pointerId !== gesture.pointer) return;
    // The button came up where the page could not see it, such as over a native menu.
    if (event.pointerType === "mouse" && !(event.buttons & gesture.button))
      return endGesture("interrupt");
    track(event);
  });
  on(window, "pointerup", (event) => {
    if (event.pointerId !== gesture?.pointer) return;
    // A flick can be released beyond the last reported move.
    track(event);
    endGesture("release");
  });
  on(window, "pointercancel", (event) => {
    if (event.pointerId === gesture?.pointer) endGesture("interrupt");
  });
  // Ctrl-click on a Mac opens a menu that swallows the release.
  on(stage, "contextmenu", () => {
    if (!gesture?.moved) endGesture("interrupt");
  });
  on(
    window,
    "click",
    (event) => {
      if (!dragged || !event.detail) return;
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true },
  );

  on(stage, "click", (event) => {
    if (event.target.closest(".rc-handle") && event.detail === 0) {
      startLinking(event.target.closest("[data-note-id]").dataset.noteId);
      cards.get(linking?.from)?.node.focus({ preventScroll: true });
      return;
    }
    if (!clickCreates || event.target !== stage) return;
    clickCreates = false;
    const point = pointIn(event);
    startEdit(createNote(point.wx - 17, point.wy - 25).id);
  });

  on(stage, "dblclick", (event) => {
    if (dragged || event.target.closest("button, a, textarea, .rc-grip"))
      return;
    const id = event.target.closest("[data-note-id]")?.dataset.noteId;
    if (event.target.closest("[data-resize]")) {
      setSize(getNote(id), NOTE_WIDTH);
      commit();
      announce("Automatic size");
      return;
    }
    if (id) return startEdit(id);
    const frame = event.target.closest(".rc-group");
    if (!frame) return;
    const point = pointIn(event);
    startEdit(
      createNote(point.wx - 17, point.wy - 25, "", {
        group: frame.dataset.group,
      }).id,
    );
  });

  // Controls belonging to the note being edited must not end the edit.
  on(stage, "mousedown", (event) => {
    const { target } = event;
    if (event.button === 1 || gesture?.type === "pan") event.preventDefault();
    if (editing) {
      if (
        target !== editing.input &&
        (toolbar.contains(target) ||
          cards.get(editing.id).node.contains(target))
      )
        event.preventDefault();
    } else if (gesture?.type === "move" || gesture?.type === "resize") {
      // Focus by hand: the browser would scroll a partly visible note under the pointer.
      event.preventDefault();
      (target.closest("[data-note-id]") ?? stage).focus({
        preventScroll: true,
      });
    }
  });
  on(
    stage,
    "dragstart",
    (event) => event.target !== editing?.input && event.preventDefault(),
  );

  let draggedText = null;
  on(stage, "dragstart", (event) => {
    if (!editing || event.target !== editing.input) return;
    const { input, id } = editing;
    draggedText = { id, start: input.selectionStart, end: input.selectionEnd };
    event.dataTransfer.effectAllowed = "copy";
  });
  on(stage, "dragend", () => {
    draggedText = null;
  });
  on(stage, "drop", (event) => {
    if (
      !draggedText ||
      draggedText.id !== editing?.id ||
      event.target !== stage
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    editing.input.setSelectionRange(draggedText.start, draggedText.end);
    draggedText = null;
    splitSelection(pointIn(event));
  });
  function wheel(event) {
    event.preventDefault();
    const unit =
      event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? stage.clientHeight
          : 1;
    let [dx, dy] = [event.deltaX * unit, event.deltaY * unit];
    if (event.ctrlKey || event.metaKey) {
      const point = pointIn(event);
      zoomAt(Math.exp(-clamp(dy, -24, 24) * 0.01), point.x, point.y);
    } else {
      if (event.shiftKey && !dx) [dx, dy] = [dy, 0];
      setView(view.x - dx, view.y - dy);
    }
    followView();
  }
  on(stage, "wheel", wheel, { passive: false });

  // Safari reports trackpad pinches as gesture events instead of ctrl+wheel.
  let pinch = 1;
  on(stage, "gesturestart", (event) => {
    event.preventDefault();
    pinch = 1;
  });
  on(stage, "gesturechange", (event) => {
    event.preventDefault();
    const point = pointIn(event);
    zoomAt(event.scale / pinch, point.x, point.y);
    pinch = event.scale;
    followView();
  });

  // The browser scrolls to reveal a caret or a tabbed note. Turn that into a pan.
  on(stage, "scroll", () => {
    const { scrollLeft, scrollTop } = stage;
    if (!scrollLeft && !scrollTop) return;
    stage.scrollLeft = 0;
    stage.scrollTop = 0;
    setView(view.x - scrollLeft, view.y - scrollTop);
  });

  on(document, "selectionchange", () => editing && placeToolbar());

  // --- Keyboard ------------------------------------------------------------

  /** Letter shortcuts also work while a non-Latin layout such as Korean is active. */
  const isLetter = (event, letter) =>
    event.key.toLowerCase() === letter ||
    (event.key.charCodeAt(0) > 127 &&
      event.code === `Key${letter.toUpperCase()}`);

  function editorKey(event) {
    if (event.isComposing || event.keyCode === 229) return;
    const command = event.metaKey || event.ctrlKey;
    if (
      event.key === "Escape" ||
      (event.key === "Enter" && command && !event.shiftKey)
    ) {
      event.preventDefault();
      event.stopPropagation();
      finishEdit(true);
    } else if (event.key === "Enter" && command) {
      event.preventDefault();
      splitSelection();
    }
  }

  function commandKey(event) {
    if (isLetter(event, "z")) event.shiftKey ? redo() : undo();
    else if (isLetter(event, "y")) redo();
    else if (isLetter(event, "g")) event.shiftKey ? ungroup() : group();
    else if (isLetter(event, "a")) {
      select(
        state.notes.map((note) => note.id),
        primary,
      );
      announce(`${selection.size} selected`);
    } else return false;
    return true;
  }

  function plainKey(event) {
    const focused =
      document.activeElement?.closest("[data-note-id]")?.dataset.noteId ?? null;
    const arrow = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (arrow) {
      if (selection.size) {
        const step = event.shiftKey ? 50 : 10;
        for (const note of state.notes) {
          if (!selection.has(note.id)) continue;
          note.x += arrow[0] * step;
          note.y += arrow[1] * step;
        }
        commit();
      } else setView(view.x - arrow[0] * 60, view.y - arrow[1] * 60);
    } else if (event.key === "Escape") {
      if (linking) stopLinking();
      else if (toolbar.contains(document.activeElement))
        cards.get(primary)?.node.focus({ preventScroll: true });
      else {
        selectedEdge = null;
        select([]);
      }
    } else if (event.key === "Delete" || event.key === "Backspace")
      deleteSelection();
    else if (event.key === "Enter") {
      const id = focused ?? primary;
      if (!id) return false;
      if (linking) {
        const { from } = linking;
        if (id === from) return true;
        stopLinking();
        connect(from, id);
      } else startEdit(id);
    } else if (event.key === " ") {
      if (!event.repeat) spaceToggle = focused;
      spaceHeld = true;
      stage.classList.add("is-panning");
    } else if (event.key === ".") {
      if (toolbar.hidden) return false;
      swatches[0].focus({ preventScroll: true });
    } else if (event.key === "+" || event.key === "=") zoomAt(1.2);
    else if (event.key === "-" || event.key === "_") zoomAt(1 / 1.2);
    else if (event.key === "0") zoomAt(1 / view.zoom);
    else if (event.key === "1") fit();
    else if (isLetter(event, "n")) add();
    else if (isLetter(event, "c")) {
      if (!(focused ?? primary)) return false;
      startLinking(focused ?? primary);
    } else return false;
    return true;
  }

  /** Grow or shrink the selected notes from the keyboard. */
  function resizeKey(event) {
    const [x, y] =
      {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[event.key] ?? [];
    if (x === undefined || !selection.size) return;
    event.preventDefault();
    for (const note of state.notes) {
      if (!selection.has(note.id)) continue;
      const { w, h } = box(note);
      setSize(note, w + x * 20, y ? h + y * 20 : note.height);
    }
    commit();
  }

  on(window, "keydown", (event) => {
    if (event.defaultPrevented) return;
    stopGlide();
    if (gesture && event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      endGesture("revert");
      return;
    }
    const target =
      event.target instanceof Element ? event.target : document.body;
    if (target === editing?.input) return editorKey(event);
    if (target.closest("input, textarea, select") || target.isContentEditable)
      return;
    // Other parts of the app keep their own keys; an unfocused page belongs to the canvas.
    if (!stage.contains(target)) {
      if (target !== document.body && target !== document.documentElement)
        return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
    }
    if (event.isComposing || event.keyCode === 229 || gesture) return;
    if (event.altKey) {
      if (event.shiftKey && !event.metaKey && !event.ctrlKey) resizeKey(event);
      return;
    }
    if (
      (event.key === "Enter" || event.key === " ") &&
      target.closest("button, a")
    )
      return;
    const handled =
      event.metaKey || event.ctrlKey ? commandKey(event) : plainKey(event);
    if (handled) event.preventDefault();
  });

  function releaseSpace() {
    spaceHeld = false;
    stage.classList.remove("is-panning");
  }
  on(window, "keyup", (event) => {
    if (event.key !== " ") return;
    if (spaceToggle && getNote(spaceToggle)) toggle(spaceToggle);
    spaceToggle = null;
    releaseSpace();
  });
  on(window, "blur", () => {
    spaceToggle = null;
    releaseSpace();
    endGesture("interrupt");
  });

  // --- Start ---------------------------------------------------------------

  const stageSize = new ResizeObserver(placeToolbar);
  stageSize.observe(stage);
  instances.set(root, () => {
    stopGlide();
    finishEdit();
    lifetime.abort();

    resizes.disconnect();
    stageSize.disconnect();
    stage.remove();
  });
  applyView();
  sync();

  return {
    add,
    fit,
    zoom: (factor) => zoomAt(factor),
    group,
    ungroup,
    tidy,
    undo,
    redo,
    focus,
    attach,
    /** Pan or zoom for wheel events over controls that float above the canvas. */
    wheel,
    /** Id of a new note that has no content yet, so it can be left out of saved files. */
    draft() {
      const note = editing && getNote(editing.id);
      return note && isBlank(note) ? note.id : null;
    },
    cancelPick(id) {
      if (!awaitingPick.delete(id)) return;
      const n = getNote(id);
      if (n && isBlank(n) && editing?.id !== id) {
        removeNotes([id]);
        commit();
      }
    },
    selected: () => primary,
  };
}
