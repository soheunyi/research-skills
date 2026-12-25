#!/usr/bin/env python3
"""A local, single-project canvas. Python 3.10+, standard library only."""

import argparse
from contextlib import contextmanager
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
from urllib.parse import unquote, urlsplit
import webbrowser

WEB = Path(__file__).resolve().parent / "web"
LIMIT = 12 * 1024 * 1024
HEADER = "# Research map\n\n"
MARK = "<!-- rm:"
OPENABLE = set(
    ".md .txt .tex .pdf .png .jpg .jpeg .gif .webp .csv .tsv .json .yaml .yml .py .r .ipynb .jl .js .ts .rs .cpp .sql .toml .log .bib .css .go .java .docx .pptx .xlsx .parquet".split()
)


class Conflict(Exception):
    pass


def require(condition, message="Invalid canvas data"):
    if not condition:
        raise ValueError(message)


def blank():
    return {"notes": [], "edges": [], "view": {"x": 0, "y": 0, "zoom": 1}}


def valid(state):
    require(isinstance(state, dict))
    notes, edges, view = state.get("notes"), state.get("edges"), state.get("view")
    require(
        isinstance(notes, list) and isinstance(edges, list) and isinstance(view, dict)
    )

    def numeric(v):
        return type(v) in (float, int) and abs(v) <= 1e10 and math.isfinite(v)

    require(all(numeric(view.get(k)) for k in ("x", "y", "zoom")) and view["zoom"] > 0)
    ids = set()
    for note in notes:
        require(isinstance(note, dict))
        key = note.get("id")
        require(isinstance(key, str) and key and key not in ids)
        ids.add(key)
        require(
            isinstance(note.get("text"), str)
            and numeric(note.get("x"))
            and numeric(note.get("y"))
        )
        require(
            isinstance(note.get("color"), str)
            and isinstance(note.get("group"), (str, type(None)))
        )
        # Optional. Maps from before notes could be resized have neither.
        for size in ("width", "height"):
            require(size not in note or (numeric(note[size]) and note[size] > 0))
        for kind in ("files", "history"):
            require(
                isinstance(note.get(kind), list)
                and all(isinstance(v, str) for v in note[kind])
            )
    for edge in edges:
        require(
            isinstance(edge, dict)
            and all(
                isinstance(edge.get(k), str) and edge[k] in ids for k in ("from", "to")
            )
        )
    return state


def metadata(value):
    data = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return MARK + data.replace("--", r"\u002d\u002d") + " -->\n"


def encode(state):
    valid(state)
    parts = [HEADER, metadata({k: v for k, v in state.items() if k != "notes"})]
    for note in state["notes"]:
        parts.append("\n" + metadata({k: v for k, v in note.items() if k != "text"}))
        # A literal reserved marker in the body must survive a round trip.
        parts.append(note["text"].replace("<!--", "<!---") + "\n")
    result = "".join(parts).encode()
    require(len(result) <= LIMIT, "Canvas exceeds the 12 MB limit")
    return result


def decode(raw):
    text = raw.decode("utf-8").replace("\r\n", "\n")
    require(
        text.startswith(HEADER + MARK),
        "Unrecognized map. Check the file before editing.",
    )
    blocks = text[len(HEADER) :].split(MARK)

    def read_block(block):
        meta, sep, body = block.partition(" -->\n")
        require(sep, "Incomplete map metadata")
        obj = json.loads(meta)
        require(isinstance(obj, dict))
        return obj, body

    state, extra = read_block(blocks[1])
    require(not extra.strip(), "Unexpected content before the first note")
    state["notes"] = []
    for i, block in enumerate(blocks[2:], 2):
        note, body = read_block(block)
        note["text"] = body.removesuffix(
            "\n\n" if i < len(blocks) - 1 else "\n"
        ).replace("<!---", "<!--")
        state["notes"].append(note)
    return valid(state)


def revision(data):
    return hashlib.sha256(data).hexdigest() if data is not None else "new"


@contextmanager
def locked(path):
    # Coordinate separate local server processes and tabs.
    with path.with_suffix(".md.lock").open("a+b") as handle:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX)
        yield


def read_record(file):
    raw = file.read_text(encoding="utf-8-sig")
    block = re.match(r"^---\n(.*?)\n---(?:\n|$)", raw, re.S)
    meta, body = (block[1], raw[block.end() :]) if block else ("", raw)

    def value(key):
        m = re.search(r"^" + key + r":[ \t]*(.+)$", meta, re.M)
        return m[1].strip(" '\"") if m else ""

    date = value("date") or file.name[:10]
    level = value("significance")
    heading = re.search(r"^#\s+(.+)$", body, re.M)
    related = []
    for line in meta.split("related:", 1)[1:]:
        for item in line.strip().splitlines():
            if not item.lstrip().startswith("- "):
                break
            related.append(item.strip()[2:].strip(" '\""))
    return dict(
        name=file.name,
        title=heading[1] if heading else file.stem[11:].replace("-", " "),
        body=body,
        date=date,
        related=related,
        significance=level if level in ("major", "standard", "minor") else "",
        superseded="[superseded]" in file.name,
    )


class Workspace:
    def __init__(self, root, history=None, canvas=None):
        self.root = Path(root).expanduser().resolve(strict=True)
        require(self.root.is_dir(), "Expected a project folder")
        self.history = (
            Path(history).expanduser() if history else self.root / "project-history"
        ).resolve()
        key = hashlib.sha256(os.fsencode(self.root)).hexdigest()[:16]
        self.canvas = (
            Path(canvas).expanduser().absolute()
            if canvas
            else Path.home() / ".local/share/research-manager" / key / "map.md"
        )
        require(
            self.canvas.suffix == ".md"
            and not self.canvas.resolve().is_relative_to(WEB)
            and not self.canvas.is_symlink()
            and not self.canvas.resolve().is_relative_to(self.history),
            "Choose a separate Markdown map file",
        )

    def read(self):
        if not self.canvas.exists():
            return None
        require(self.canvas.stat().st_size <= LIMIT, "Map is too large")
        return self.canvas.read_bytes()

    def load(self):
        data = self.read()
        return dict(
            state=blank() if data is None else decode(data),
            revision=revision(data),
            project=self.root.name,
            root=str(self.root),
            path=str(self.canvas),
        )

    def save(self, version, state):
        data = encode(state)
        parent = self.canvas.parent
        parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with locked(self.canvas):
            if version != revision(self.read()):
                raise Conflict(
                    "The map changed elsewhere. Export your edits before reloading."
                )
            with tempfile.NamedTemporaryFile(dir=parent, delete=False) as out:
                temp = Path(out.name)
                try:
                    out.write(data)
                    out.flush()
                    os.fsync(out.fileno())
                except BaseException:
                    out.close()
                    temp.unlink(missing_ok=True)
                    raise
            try:
                os.replace(temp, self.canvas)
            finally:
                temp.unlink(missing_ok=True)
        return dict(revision=revision(data))

    def records(self):
        rows, skipped = [], []
        if self.history.is_dir() and not (self.history / "SKILL.md").exists():
            for f in self.history.glob("*.md"):
                if not re.match(r"^\d{4}-\d\d-\d\d_", f.name):
                    continue
                try:
                    if (
                        f.is_symlink()
                        or not f.is_file()
                        or f.stat().st_size > 2_000_000
                    ):
                        skipped.append(f.name)
                    else:
                        rows.append(read_record(f))
                except (OSError, UnicodeError):
                    skipped.append(f.name)
        rows.sort(key=lambda x: (x["date"], x["name"]), reverse=True)
        return dict(records=rows, skipped=skipped)

    def resolve(self, name, kind="files"):
        require(
            isinstance(name, str) and name and "\0" not in name, "Enter a file path"
        )
        base = self.history if kind == "history" else self.root
        if kind == "history":
            require(Path(name).name == name and name.endswith(".md"))
        path = (
            (self.history if kind == "reference" else base) / Path(name).expanduser()
        ).resolve()
        require(path.is_relative_to(base), "Select a file inside this project")
        return path

    def files(self, directory):
        path = self.resolve(directory or ".")
        require(path.is_dir(), "Folder not found")
        rows = []
        for f in path.iterdir():
            if f.name.startswith(".") or f.is_symlink() or f == self.canvas:
                continue
            if f.is_dir() or (f.is_file() and f.suffix.lower() in OPENABLE):
                rows.append(
                    dict(
                        path=str(f.relative_to(self.root)),
                        name=f.name,
                        folder=f.is_dir(),
                    )
                )
        return dict(
            rows=sorted(rows, key=lambda x: (not x["folder"], x["name"].casefold()))
        )

    def file(self, name, kind):
        path = self.resolve(name, kind)
        require(path.is_file(), "File not found. Check the path.")
        require(
            path.suffix.lower() in OPENABLE,
            "This file type is not supported for opening",
        )
        return path

    def api(self, route, payload):
        if route == "/api/load":
            return self.load()
        if route == "/api/save":
            return self.save(payload.get("revision"), payload.get("state"))
        if route == "/api/export":
            return dict(markdown=encode(payload.get("state")).decode())
        if route == "/api/history":
            return self.records()
        if route == "/api/files":
            return self.files(payload.get("path"))
        if route in ("/api/check", "/api/open"):
            kind = payload.get("kind", "files")
            require(kind in ("files", "history", "reference"))
            path = self.file(payload.get("path"), kind)
            if route == "/api/open":
                if sys.platform == "darwin":
                    flags = (
                        ["-t"]
                        if path.suffix.lower() in (".py", ".js", ".r", ".jl", ".ts")
                        else []
                    )
                    subprocess.run(["open", *flags, str(path)], check=True)
                elif os.name == "nt":
                    if path.suffix.lower() in (".py", ".js", ".r", ".jl", ".ts"):
                        subprocess.Popen(["notepad.exe", str(path)])
                    else:
                        os.startfile(str(path))
                else:
                    subprocess.run(["xdg-open", str(path)], check=True)
            return dict(
                path=str(
                    path.relative_to(self.history if kind == "history" else self.root)
                )
            )
        raise ValueError("Unknown request")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, data, mime="application/json"):
        if isinstance(data, dict):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Type", mime)
        self.send_header(
            "Cache-Control", "no-store" if mime == "application/json" else "no-cache"
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.reply(403, {})
        name = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
        file = (WEB / name).resolve()
        if not file.is_relative_to(WEB) or not file.is_file():
            return self.reply(404, {})
        mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        if file.suffix == ".js":
            mime = "text/javascript"
        self.reply(200, file.read_bytes(), mime)

    def do_POST(self):
        if (
            self.headers.get("Host") != self.server.host
            or self.headers.get("Origin") != "http://" + self.server.host
            or self.headers.get("X-Research-Manager") != "1"
            or self.headers.get_content_type() != "application/json"
        ):
            return self.reply(403, {})
        try:
            length = int(self.headers.get("Content-Length", 0))
            require(0 < length <= LIMIT * 2, "Invalid request size")
            payload = json.loads(self.rfile.read(length))
            require(isinstance(payload, dict))
            self.reply(200, self.server.workspace.api(self.path, payload))
        except Conflict as e:
            self.reply(409, {"error": str(e)})
        except (ValueError, TypeError, RuntimeError, OverflowError) as e:
            self.reply(400, {"error": str(e)})
        except (OSError, subprocess.SubprocessError) as e:
            self.reply(500, {"error": str(e)})


def serve(workspace, port=0):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.workspace = workspace
    server.host = f"127.0.0.1:{server.server_port}"
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", nargs="?", default=".")
    parser.add_argument("--history", help="Read history from this folder")
    parser.add_argument(
        "--canvas", help="Use this dedicated map.md instead of private local storage"
    )
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    ws = Workspace(args.project, args.history, args.canvas)
    with serve(ws, args.port) as httpd:
        url = "http://" + httpd.host
        print(f"Research Manager · {url}\nMap · {ws.canvas}", flush=True)
        if not args.no_browser:
            threading.Timer(0.2, webbrowser.open, args=(url,)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
