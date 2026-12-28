import { Marked } from "./vendor/marked.esm.js";
import { createCanvas } from "./canvas.js";

const $ = (id) => document.getElementById(id);
const node = (tag, text, cls) => {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
for (const el of document.querySelectorAll("[data-icon]")) {
  el.insertAdjacentHTML(
    "afterbegin",
    '<svg aria-hidden="true" class="ico"><use href="vendor/icons.svg#' +
      el.dataset.icon +
      '"></use></svg>',
  );
  if (el.title && !el.textContent.trim())
    el.setAttribute("aria-label", el.title);
}

const md = new Marked({ breaks: true, gfm: true });
// Protect TeX from Markdown formatting. Insert KaTeX only after sanitizing ordinary HTML.
const math = [];
md.use({
  extensions: [
    {
      name: "tex",
      level: "inline",
      start(src) {
        return src.indexOf("$");
      },
      tokenizer(src) {
        const m =
          /^(?:\$\$([\s\S]+?)\$\$|\$(?!\s)((?:\\.|[^$\n\\])+?)\$(?!\d))/.exec(
            src,
          );
        if (m)
          return {
            type: "tex",
            raw: m[0],
            formula: m[1] ?? m[2],
            display: m[1] !== undefined,
          };
      },
      renderer(t) {
        return '<span data-equation="' + (math.push(t) - 1) + '"></span>';
      },
    },
  ],
});
function render(text) {
  math.length = 0;
  const html = md.parse(text);
  const root = document.createElement("div");
  root.innerHTML = DOMPurify.sanitize(html, {
    ALLOWED_TAGS:
      "p em strong h1 h2 h3 h4 h5 h6 del blockquote pre code ul ol li a br hr span table thead tbody tr th td sub sup".split(
        " ",
      ),
    ALLOWED_ATTR: ["href", "data-equation"],
    ALLOW_DATA_ATTR: false,
  });
  for (const el of root.querySelectorAll("[data-equation]")) {
    const m = math[Number(el.dataset.equation)];
    if (m) {
      try {
        katex.render(m.formula, el, {
          trust: false,
          maxExpand: 500,
          maxSize: 10,
          throwOnError: false,
          displayMode: m.display,
        });
      } catch {
        el.textContent = m.raw;
      }
    }
  }
  for (const a of root.querySelectorAll("a")) {
    const path = a.getAttribute("href");
    a.removeAttribute("href");
    if (path) {
      a.dataset.path = path;
      a.title = path;
      a.tabIndex = 0;
    }
  }
  return root.innerHTML;
}

async function api(route, data = {}, keepalive = false) {
  const r = await fetch("/api/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Research-Manager": "1" },
    body: JSON.stringify(data),
    keepalive,
  });
  const result = await r.json();
  if (!r.ok) throw new Error(result.error || "Request failed");
  return result;
}
let messageTimer;
function toast(text) {
  $("notice").textContent = text;
  $("notice").hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => ($("notice").hidden = true), 3600);
}
const on = (id, fn) =>
  $(id).addEventListener("click", (e) =>
    Promise.resolve()
      .then(() => fn(e))
      .catch((err) => toast(err.message)),
  );
let state,
  revision,
  canvas,
  dirty = false,
  busy = false,
  timer,
  failed = false,
  records = [],
  level = "",
  current = null;
function status(label, cls = "") {
  $("saved").textContent = label;
  $("saved").className = cls;
}
/** The map to store. A note that is still empty is not part of it yet. */
function snapshot() {
  const draft = canvas?.draft();
  if (!draft) return state;
  return {
    ...state,
    notes: state.notes.filter((n) => n.id !== draft),
    edges: state.edges.filter((e) => e.from !== draft && e.to !== draft),
  };
}
async function save(leaving = false) {
  if (!dirty || busy || failed) return;
  dirty = false;
  busy = true;
  try {
    const map = snapshot();
    const result = await api(
      "save",
      { state: map, revision },
      leaving && JSON.stringify(map).length < 16000,
    );
    revision = result.revision;
    if (!dirty) status("Saved");
  } catch (err) {
    failed = true;
    dirty = true;
    status("Not saved", "failed");
    $("warning").hidden = false;
    $("warning").textContent = err.message + " ";
    const retry = node("button", "Retry");
    retry.onclick = () => {
      failed = false;
      $("warning").hidden = true;
      save();
    };
    $("warning").append(retry);
  } finally {
    busy = false;
    if (dirty && !failed) save();
  }
}
function refreshUI() {
  $("empty").hidden = state.notes.length > 0;
  $("percent").textContent = Math.round(state.view.zoom * 100) + "%";
  const n = state.notes.length,
    m = state.edges.length;
  $("stats").textContent = n
    ? n +
      " note" +
      (n === 1 ? "" : "s") +
      "  ·  " +
      m +
      " connection" +
      (m === 1 ? "" : "s")
    : "";
  updateAttach();
}
function changed() {
  refreshUI();
  dirty = true;
  if (!failed) status("Saving…", "pending");
  clearTimeout(timer);
  timer = setTimeout(save, 320);
}
window.addEventListener("beforeunload", (e) => {
  if (dirty || busy) {
    save(true);
    e.preventDefault();
    e.returnValue = true;
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) save(true);
});
function exportMap() {
  return api("export", { state: snapshot() }).then((data) => {
    const link = node("a", "");
    link.href = URL.createObjectURL(
      new Blob([data.markdown], { type: "text/markdown" }),
    );
    link.download = "map.md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  });
}

const historyName = (name) =>
  name.replace(/^(\d{4}-\d\d-\d\d_)\[superseded\]_/, "$1");
const sameRecord = (a, b) => historyName(a) === historyName(b);
function historyFor(name) {
  return (
    records.find((r) => r.name === name) ||
    records.find((r) => sameRecord(name, r.name))
  );
}
function badge(container, r) {
  if (r.superseded)
    container.append(node("span", "Superseded", "badge superseded"));
  if (r.significance)
    container.append(node("span", r.significance, "badge " + r.significance));
  if (state.notes.some((n) => n.history.some((h) => sameRecord(h, r.name))))
    container.append(node("span", "Linked", "badge linked"));
}
function showList() {
  current = null;
  $("browse").hidden = false;
  $("detail").hidden = true;
  const phrase = $("filter").value.normalize().toLowerCase().trim();
  const q = phrase.split(/\s+/);
  const list = $("list");
  list.replaceChildren();
  let last,
    found = 0;
  const rank = (r) =>
    r.title.toLowerCase().includes(phrase)
      ? 2
      : r.search.includes(phrase)
        ? 1
        : 0;
  const ordered = phrase
    ? [...records].sort((a, b) => rank(b) - rank(a))
    : records;
  for (const r of ordered) {
    if (level && (r.significance || "standard") !== level) continue;
    if (!q.every((word) => r.search.includes(word))) continue;
    if (last !== r.date) {
      list.append(node("h3", r.date));
      last = r.date;
    }
    const button = node("button", "", "record");
    badge(button, r);
    button.append(node("div", r.title));
    button.title = r.name;
    button.dataset.record = r.name;
    button.onclick = () => openRecord(r);
    list.append(button);
    found++;
  }
  $("count").textContent = found;
  if (
    !found &&
    level &&
    records.length &&
    !records.some((r) => r.significance)
  ) {
    list.append(
      node(
        "p",
        "These older records have no significance labels. Find them under All or Standard.",
        "hint",
      ),
    );
    return;
  }
  if (!found)
    list.append(
      node(
        "p",
        records.length
          ? "No matching records."
          : "No dated Markdown records in project-history/.",
        "hint",
      ),
    );
}
function linkedNote() {
  return (
    current &&
    state.notes.find((n) => n.history.some((h) => sameRecord(h, current.name)))
  );
}
function updateAttach() {
  if (!current || !canvas) return;
  const note = state.notes.find((n) => n.id === canvas.selected());
  const linked = note?.history.some((h) => sameRecord(h, current.name));
  // A disabled button drops the focus, which would hand the keys to the canvas.
  if (linked && document.activeElement === $("attach")) focusRecord();
  $("attach").disabled = !!linked;
  $("attach").textContent = linked
    ? "Linked to this note"
    : note
      ? "Link to selected note"
      : linkedNote()
        ? "Show linked note"
        : "Add to map";
}
/** With nothing focused, keys belong to the canvas: Backspace would delete the selected note. */
function focusRecord() {
  $("entry").focus({ preventScroll: true });
}
function openRecord(r) {
  showDetail(r);
  focusRecord();
}
function backToList() {
  const name = current?.name;
  showList();
  const row = [...$("list").querySelectorAll(".record")].find(
    (b) => b.dataset.record === name,
  );
  (row || $("sidebar")).focus();
}
function showDetail(r) {
  $("sidebar").hidden = false;
  $("history").setAttribute("aria-pressed", "true");
  current = r;
  $("browse").hidden = true;
  $("detail").hidden = false;
  const el = $("entry");
  if (el.contains(document.activeElement)) focusRecord();
  el.replaceChildren(node("small", r.date));
  badge(el, r);
  const content = node("div", "");
  content.innerHTML = render(r.body);
  el.append(content);
  for (const n of state.notes.filter((n) =>
    n.history.some((h) => sameRecord(h, r.name)),
  )) {
    const btn = node("button", "↗ " + (n.text.slice(0, 60) || "Linked note"));
    btn.onclick = () => canvas.focus(n.id);
    el.append(btn);
  }
  if (r.related.length) el.append(node("h3", "Related history"));
  for (const path of r.related) {
    const other = historyFor(path);
    const link = node("button", other?.title || path);
    link.disabled = !other;
    link.onclick = () => openRecord(other);
    el.append(link);
  }
  el.scrollTop = 0;
  updateAttach();
}
async function loadHistory() {
  const data = await api("history");
  records = data.records.map((r) => ({
    ...r,
    search: [r.name, r.title, r.body].join(" ").normalize().toLowerCase(),
  }));
  if (data.skipped.length)
    toast(data.skipped.length + " unreadable or oversized records skipped");
  const candidate = current && historyFor(current.name);
  if (candidate) showDetail(candidate);
  else showList();
}
async function toggleHistory(show) {
  $("sidebar").hidden = !show;
  $("history").setAttribute("aria-pressed", String(show));
  if (show) {
    showList();
    await loadHistory();
  } else {
    canvas.cancelPick(historyTarget);
    historyTarget = null;
  }
}
function external(kind, path) {
  return api("open", { kind, path }).catch((err) => toast(err.message));
}
async function openLink(kind, value) {
  if (kind === "history") {
    try {
      await loadHistory();
    } catch (error) {
      toast(error.message);
      return;
    }
    const r = historyFor(value);
    if (r) openRecord(r);
    else toast("Record unavailable: " + value);
  } else await external(kind, value);
}
function attach(kind, value, target) {
  if (target && !state.notes.some((n) => n.id === target))
    return toast("Select a note first.");
  canvas.attach(kind, value, target);
  if (current) showDetail(current);
  toast(kind === "history" ? "History linked" : "File linked");
}

let fileTarget = null,
  historyTarget = null;
$("picker").addEventListener("close", () => {
  canvas.cancelPick(fileTarget);
  fileTarget = null;
});
async function browse(path = "") {
  const { rows } = await api("files", { path });
  const list = $("file-list");
  list.replaceChildren();
  $("file-status").textContent = path || "Project folder";
  if (path) {
    const back = node("button", "← Parent folder");
    back.onclick = () => browse(path.split(/[\\/]/).slice(0, -1).join("/"));
    list.append(back);
  }
  for (const f of rows) {
    const item = node("button", (f.folder ? "▸  " : "") + f.name);
    item.onclick = () => {
      if (f.folder)
        browse(f.path).catch(
          (err) => ($("file-status").textContent = err.message),
        );
      else {
        $("file-path").value = f.path;
        $("path-form").requestSubmit();
      }
    };
    list.append(item);
  }
}
function chooseFile(target, prefill = "") {
  fileTarget = target;
  $("file-path").value = prefill;
  $("picker").showModal();
  browse().catch((err) => ($("file-status").textContent = err.message));
}
$("path-form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const target = fileTarget,
      name = $("file-path").value;
    const { path } = await api("check", { path: name });
    if (
      !$("picker").open ||
      target !== fileTarget ||
      name !== $("file-path").value
    )
      return;
    $("picker").close();
    attach("files", path, fileTarget);
  } catch (err) {
    $("file-status").textContent = err.message;
  }
};
function pick(kind, id) {
  if (kind === "files") chooseFile(id);
  else {
    historyTarget = id;
    toggleHistory(true)
      .then(() => $("filter").focus())
      .catch((err) => toast(err.message));
  }
}
$("surface").ondragover = (e) => {
  e.preventDefault();
};
$("surface").ondrop = (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file) return;
  // Browsers conceal absolute paths. Always confirm which project file to link.
  chooseFile(
    e.target.closest("[data-note-id]")?.dataset.noteId || canvas.selected(),
    file.name,
  );
};
function follow(e) {
  const a = e.target.closest("a[data-path]");
  if (!a) return;
  e.preventDefault();
  const path = a.dataset.path;
  if (/^[a-z]+:/i.test(path))
    return toast("External links are disabled in offline mode.");
  if ($("entry").contains(a) && historyFor(path))
    return showDetail(historyFor(path));
  const inHistory = $("entry").contains(a);
  try {
    external(
      inHistory ? "reference" : "files",
      decodeURIComponent(path.split("#")[0]),
    );
  } catch {
    toast("Invalid path");
  }
}
document.addEventListener("click", follow);
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("a[data-path]")) follow(e);
});
for (const b of document.querySelectorAll("[data-dismiss]"))
  b.onclick = () => b.closest("dialog").close();
on("history", () => toggleHistory($("sidebar").hidden));
on("close", () => toggleHistory(false));
on("refresh", loadHistory);
on("back", backToList);
on("source", () => external("history", current.name));
on("attach", () => {
  if (!canvas.selected() && linkedNote()) canvas.focus(linkedNote().id);
  else attach("history", current.name, canvas.selected());
});
on("export", exportMap);
on("help", () => $("tips").showModal());
on("add", () => canvas.add(""));
on("file", () => chooseFile(canvas.selected()));
for (const id of ["fit", "group", "ungroup", "undo", "redo"])
  on(id, () => canvas[id]());
on("tidy", () => {
  const moved = canvas.tidy();
  toast(
    moved
      ? "Moved " + moved + " note" + (moved === 1 ? "" : "s")
      : "Nothing to tidy",
  );
});
on("minus", () => canvas.zoom(1 / 1.2));
on("plus", () => canvas.zoom(1.2));
on("percent", () => canvas.zoom(1 / state.view.zoom));
// The toolbars float over the canvas. Scrolling on one still pans, and pinching must not zoom the page.
document.querySelector("main").addEventListener(
  "wheel",
  (e) => {
    if (canvas && !$("surface").contains(e.target)) canvas.wheel(e);
  },
  { passive: false },
);
// After a mouse click, hand the keyboard back to the canvas so Escape, undo and arrows keep working.
for (const bar of document.querySelectorAll(".floater"))
  bar.addEventListener("click", (e) => {
    if (e.detail) e.target.closest("button")?.blur();
  });
$("filter").oninput = showList;
for (const b of $("levels").children) {
  b.onclick = () => {
    level = b.dataset.level;
    for (const other of $("levels").children)
      other.classList.toggle("active", other === b);
    showList();
  };
}

async function start() {
  const data = await api("load");
  state = data.state;
  revision = data.revision;
  $("project").textContent = data.project;
  $("project").title = data.root;
  document.title = data.project + " · Research Manager";
  $("location").textContent = data.path;
  $("saved").title = data.path;
  $("gestures").textContent =
    "Scroll or Space-drag to pan. Pinch or Ctrl-scroll to zoom. Shift-click to select several. Drag selected text onto the canvas or press Cmd/Ctrl + Shift + Enter to split it.";
  $("sidebar").hidden = window.innerWidth < 950;
  $("history").setAttribute("aria-pressed", String(!$("sidebar").hidden));
  canvas = createCanvas($("surface"), state, {
    render,
    layout: refreshUI,
    change: changed,
    select: updateAttach,
    open: openLink,
    pick,
  });
  status("Saved");
  refreshUI();
  if (!$("sidebar").hidden) await loadHistory();
}
start().catch((err) => {
  $("warning").hidden = false;
  $("warning").textContent = err.message;
  if (!canvas) {
    status("Unavailable", "failed");
    document.querySelector(".workspace").inert = true;
  }
});
