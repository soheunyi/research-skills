/**
 * Freeform notebook canvas. No dependencies. Load canvas.css alongside it.
 *
 * @typedef {{id:string,x:number,y:number,text:string,color:string,group:string|null,files:string[],history:string[]}} Note
 * @typedef {{from:string,to:string}} Edge  Directed; at most one edge per pair of notes.
 * @typedef {{notes:Note[],edges:Edge[],view:{x:number,y:number,zoom:number}}} CanvasState
 *   Screen position = note position * view.zoom + view.x / view.y.
 * @typedef {'files'|'history'} AttachmentKind
 * @typedef {{render(text:string):string,change():void,select(id:string|null):void,
 *   layout?():void,open(kind:AttachmentKind,value:string):void,pick(kind:AttachmentKind,id:string):void}} CanvasHooks
 */

const NOTE_WIDTH = 288;
const NOTE_HEIGHT = 72;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;
const DRAG_THRESHOLD = 4;
const HISTORY_LIMIT = 200;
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

/** Connector between two boxes, leaving from the sides that face each other. */
function route(a, b) {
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
    x: (x1 + 3 * c1x + 3 * c2x + bx) / 8,
    y: (y1 + 3 * c1y + 3 * c2y + by) / 8,
  };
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
    "With notes selected, use arrow keys to move them, Delete to remove them, and period to reach the note controls.";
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
  let spaceHeld = false;

  const serialize = () =>
    JSON.stringify({ notes: state.notes, edges: state.edges });
  let current = serialize();
  const past = [];
  const future = [];

  const getNote = (id) => state.notes.find((note) => note.id === id);
  const edgeKey = (edge) => `${edge.from}\n${edge.to}`;
  const box = (note) => {
    const card = cards.get(note.id);
    return {
      x: note.x,
      y: note.y,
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
      if (card) [card.w, card.h] = [target.offsetWidth, target.offsetHeight];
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
    node.append(body, chips, ...handles);
    noteLayer.append(node);
    const card = { node, body, chips, text: null, attached: null, w: 0, h: 0 };
    cards.set(note.id, card);
    resizes.observe(node);
    return card;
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
      card.node.classList.toggle(
        "is-blank",
        !isEditing &&
          !note.text.trim() &&
          !note.history.length &&
          !note.files.length,
      );
      card.node.setAttribute("aria-label", `Note: ${noteName(note)}`);
      [card.w, card.h] = [card.node.offsetWidth, card.node.offsetHeight];
    }
    placeNotes();
    paintSelection();
  }

  function placeNotes() {
    for (const note of state.notes) {
      const { style } = cards.get(note.id).node;
      style.left = `${note.x}px`;
      style.top = `${note.y}px`;
    }
    drawLinks();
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
    toolbar.hidden =
      !notes.length || Boolean(linking) || Boolean(gesture?.moved);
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
    const area = bounds(notes);
    const margin = 8;
    const top = area.y * view.zoom + view.y - toolbar.offsetHeight - 14;
    const below = (area.y + area.h) * view.zoom + view.y + 14;
    const left =
      (area.x + area.w / 2) * view.zoom + view.x - toolbar.offsetWidth / 2;
    toolbar.style.left = `${clamp(left, margin, Math.max(margin, stage.clientWidth - toolbar.offsetWidth - margin))}px`;
    toolbar.style.top = `${clamp(top < 68 ? below : top, margin, Math.max(margin, stage.clientHeight - toolbar.offsetHeight - margin))}px`;
  }

  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    world.style.setProperty("--rc-inverse", String(1 / view.zoom));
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
    editing.input.style.height = "auto";
    editing.input.style.height = `${editing.input.scrollHeight}px`;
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
    const keep = Boolean(
      note &&
      (note.text.trim() ||
        note.files.length ||
        note.history.length ||
        awaitingPick.has(id)),
    );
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

  function begin(event, type, data = {}) {
    gesture = {
      type,
      pointer: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      start: pointIn(event),
      viewX: view.x,
      viewY: view.y,
      moved: false,
      ...data,
    };
  }

  function beginMove(event, data = {}) {
    const origins = state.notes
      .filter((note) => selection.has(note.id))
      .map((note) => ({ note, x: note.x, y: note.y }));
    begin(event, "move", { origins, ...data });
  }

  on(stage, "pointerdown", (event) => {
    const { target } = event;
    if (gesture || toolbar.contains(target)) return;
    clickCreates = false;
    if (event.button === 1 || (event.button === 0 && spaceHeld)) {
      event.preventDefault();
      begin(event, "pan");
      return;
    }
    if (event.button !== 0 || target === editing?.input) return;

    const id = target.closest("[data-note-id]")?.dataset.noteId;
    const handle = target.closest(".rc-handle");
    if (target.closest("button") && !handle && !linking) return;
    if (editing?.id === id && id && !handle) return;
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
    if (id) {
      if (event.shiftKey) {
        toggle(id);
        return;
      }
      const wasSelected = selection.has(id);
      if (wasSelected) select([...selection], id);
      else select(withGroup(id), id);
      beginMove(event, { narrow: wasSelected ? id : null });
      return;
    }
    const frame = target.closest(".rc-group");
    if (frame) {
      const members = state.notes
        .filter((note) => note.group === frame.dataset.group)
        .map((note) => note.id);
      select(event.shiftKey ? [...selection, ...members] : members);
      beginMove(event);
      return;
    }
    const edge = target.closest(".rc-edge");
    if (edge) {
      select([]);
      selectedEdge = edge.dataset.edge;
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

  on(stage, "pointermove", (event) => {
    if (!gesture) {
      if (linking) trackLink(event);
      return;
    }
    if (event.pointerId !== gesture.pointer) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      gesture.moved = true;
      clickCreates = false;
      // Capture only once dragging, so plain clicks still reach links.
      stage.setPointerCapture(event.pointerId);
      stage.dataset.gesture = gesture.type;
      placeToolbar();
    }
    if (gesture.type === "pan") setView(gesture.viewX + dx, gesture.viewY + dy);
    else if (gesture.type === "link") trackLink(event);
    else if (gesture.type === "move") {
      const point = pointIn(event);
      for (const { note, x, y } of gesture.origins) {
        note.x = Math.round(x + point.wx - gesture.start.wx);
        note.y = Math.round(y + point.wy - gesture.start.wy);
      }
      placeNotes();
    } else {
      const point = pointIn(event);
      const [x1, x2] = [gesture.start.wx, point.wx].sort((a, b) => a - b);
      const [y1, y2] = [gesture.start.wy, point.wy].sort((a, b) => a - b);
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
  });

  function endGesture(event) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const { type, moved, narrow } = gesture;
    const cancelled = event.type !== "pointerup";
    gesture = null;
    delete stage.dataset.gesture;
    marquee.hidden = true;
    if (type === "move") {
      if (moved) commit();
      else if (narrow && !cancelled) select([narrow], narrow);
    } else if (type === "link" && (moved || cancelled)) {
      const { from } = linking ?? {};
      const target = linkTarget(event);
      const overStage =
        document.elementFromPoint(event.clientX, event.clientY) === stage;
      stopLinking();
      if (from && !cancelled) {
        if (target) connect(from, target);
        else if (overStage) {
          const point = pointIn(event);
          const note = createNote(point.wx, point.wy - 20);
          state.edges.push({ from, to: note.id });
          startEdit(note.id);
        }
      }
    }
    placeToolbar();
  }
  on(stage, "pointerup", endGesture);
  on(stage, "pointercancel", endGesture);
  on(stage, "lostpointercapture", endGesture);
  // A press released outside before a drag began never reaches the stage.
  on(window, "pointerup", endGesture);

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
    if (event.target.closest("button, a, textarea")) return;
    const id = event.target.closest("[data-note-id]")?.dataset.noteId;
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
    if (event.button === 1) event.preventDefault();
    if (!editing || event.target === editing.input) return;
    if (
      toolbar.contains(event.target) ||
      cards.get(editing.id).node.contains(event.target)
    )
      event.preventDefault();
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
  on(
    stage,
    "wheel",
    (event) => {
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
        return;
      }
      if (event.shiftKey && !dx) [dx, dy] = [dy, 0];
      setView(view.x - dx, view.y - dy);
    },
    { passive: false },
  );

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
      if (!event.repeat && focused) toggle(focused);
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

  on(window, "keydown", (event) => {
    if (event.defaultPrevented) return;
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
    if (event.isComposing || event.altKey || gesture) return;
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
  on(window, "keyup", (event) => event.key === " " && releaseSpace());
  on(window, "blur", releaseSpace);

  // --- Start ---------------------------------------------------------------

  const stageSize = new ResizeObserver(placeToolbar);
  stageSize.observe(stage);
  instances.set(root, () => {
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
    undo,
    redo,
    focus,
    attach,
    cancelPick(id) {
      if (!awaitingPick.delete(id)) return;
      const n = getNote(id);
      if (
        n &&
        !n.text.trim() &&
        !n.history.length &&
        !n.files.length &&
        editing?.id !== id
      ) {
        removeNotes([id]);
        commit();
      }
    },
    selected: () => primary,
  };
}
