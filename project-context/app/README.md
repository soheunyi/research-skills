# Research Manager

An offline notebook with one infinite canvas per project and a read-only Project History sidebar. The map starts empty. Click anywhere to write a question, a fragment or an equation. Move and connect notes later.

## Run

Use Python 3.10+ and a modern desktop browser. The runtime has no pip or npm dependencies and makes no model calls.

```sh
python3 research_manager.py /path/to/your/project
```

The browser opens on a loopback address. Use Ctrl+C in the terminal to stop the server. Run the same command again to resume. Without a project argument the current directory is the project. Use `--no-browser` to print the address only, or `--port 8139` to request a specific port.

## Use the map

- Click blank space to write. The first click outside an active note finishes editing or clears selection. Press Escape to finish early. Double-click to edit again.
- Write Markdown, inline math like `$x^2$` and display math like `$$\\sum_i w_i = 1$$`. While editing, select text and drag it onto the canvas or use Cmd/Ctrl + Shift + Enter to split it off.
- Drag a note from anywhere on it to move it. While editing, dragging selects text, so use the **Move** tab above the note. Escape cancels a drag in progress.
- Hover over or select a note, then drag a side or corner to resize it. Text and math wrap to the width. The height you set is a minimum: a note always grows to fit its text. A single formula part that is wider than the note cannot wrap, so widen the note to see all of it. Drag the height below the text, or double-click a side or corner, to return to automatic size. From the keyboard, use Alt + Shift + arrow keys.
- Drag a round dot beside a note onto another note to connect them, or onto empty space to continue the thought. Hover over a connection to delete it.
- Drag a selection rectangle or Shift-click several notes. Use the group and ungroup buttons to move them together or separately. A second click on a group member selects it individually. Cmd/Ctrl + Z undoes edits for the current session.
- Use the tidy button beside the group buttons to shorten connections and keep them from running behind notes. It starts from your arrangement and moves a note only where that clearly helps. Groups move as one. Select several notes to move only those. One undo restores every position. A crowded map may keep some crossings.
- Scroll or Space-drag to pan, even while dragging a note. Pinch on a trackpad or use Ctrl + wheel to zoom. Use 1 to fit all notes and 0 to reset zoom. Below 40% zoom, only the selected note shows handles.
- Select a note and use the paperclip to store a project-relative file path. Dropping a file prefills its name. Browsers hide the original directory, so check the path before linking. Click the link to open the file externally. The app checks file types and confines file links to the project. Only open trusted files.

## History

History reads dated Markdown files in the project's `project-history/` folder. A shared directory or symlink works. The skill package itself is excluded. For a different source, pass `--history /path/to/project-history`.

Search by title, filename or body. Click a record to read it. Select a note to link it, or add the record to the canvas on its own. The refresh button picks up new records. A record's links to another project can be read in the source file but will not open through this app.

The supported frontmatter is deliberately small. Each optional field is shown here.

```yaml
---
date: 2026-12-24
significance: major
related:
  - 2026-12-20_first-comparison.md
---
```

The significance levels are major, standard and minor. Older entries appear under All and Standard without a badge. A file renamed with `[superseded]_` after the date still resolves from its previous name. The sidebar does not rewrite any records. Files larger than 2 MB, unreadable files and individual symlinks are skipped.

## Storage and privacy

By default each resolved project directory has a separate private local file under `~/.local/share/research-manager/<project-key>/map.md`. The help panel shows its exact location. Changing the project path changes the key. Export a copy before moving the project. To keep a portable map beside your work or reopen an export, pass a dedicated path with `--canvas /path/to/map.md`. Keep private maps out of public repositories.

Notes are Markdown with JSON metadata in HTML comments for positions, sizes, connections, file paths and the viewport. Preserve these comments when editing externally. Sizes are stored only for notes you have resized, so older maps open unchanged. The app checks revisions and uses a temporary file and atomic replacement on save. If another window has saved changes, export your edits before reloading. There is no automatic merge. The map limit is 12 MB.

The server binds to 127.0.0.1 and checks host and origin. Use on a trusted machine. Do not expose or forward the port. The app does not upload files or require Agent Manager. Desktop file handlers operate independently.

## Tests

```sh
python3 -m unittest discover -s tests -v
```

The layout has its own test, which needs only Node:

```sh
node --test tests/tidy.test.mjs
```

Optional browser integration test with Node and Playwright installed in the ignored build directory:

```sh
npm install --prefix build playwright@1.66.1
NODE_PATH="$PWD/build/node_modules" CHANNEL=chrome node tests/browser.cjs
```

The browser test drives a real pointer to cover moving, resizing, panning, zooming and editing. It uses temporary projects and a local Chrome installation. Omit CHANNEL if Playwright's Chromium is installed.

## Bundled dependencies

Local files in [web/vendor](web/vendor) include the corresponding licenses. Marked renders Markdown, DOMPurify sanitizes it, and KaTeX typesets math. The UI uses Inter and Lucide icons. Only WOFF2 fonts and the SVG symbols used by the interface are required. The KaTeX CSS omits legacy font formats.
