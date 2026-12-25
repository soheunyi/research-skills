"""Inspect one Research Map without launching the app or writing project data."""

import argparse
import json
from pathlib import Path
import sys
import unicodedata

# Use the app's storage key and parser, including when invoked via a skill link.
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
from research_manager import Workspace  # noqa: E402


def normalized(text):
    return unicodedata.normalize("NFC", text).casefold()


def matches(notes, query):
    terms = normalized(query).split()
    if not terms:
        raise ValueError("Provide a nonempty search term")
    for note in notes:
        text = " ".join(note["text"].split())
        searchable = normalized(" ".join([text, *note["history"], *note["files"]]))
        if all(term in searchable for term in terms):
            yield {"id": note["id"], "preview": text[:180], "links": len(note["history"])}


def inspect(ws, query=None, note_id=None, limit=5):
    out = {
        "project": str(ws.root),
        "map": str(ws.canvas) if ws.canvas.is_file() else None,
        "history": str(ws.history)
        if ws.history.is_dir() and not (ws.history / "SKILL.md").exists()
        else None,
    }
    if query is None and note_id is None:
        return out
    if not out["map"]:
        raise ValueError("No saved map at the selected path")
    state = ws.load()["state"]
    out["role"] = "tentative_map_context"
    if query is not None:
        hits = list(matches(state["notes"], query))
        out["total"] = len(hits)
        out["matches"] = hits[:limit]
        return out
    note = next((n for n in state["notes"] if n["id"] == note_id), None)
    if note is None:
        raise ValueError("Note not found in the current saved map")
    out["note"] = {k: note[k] for k in ("id", "text", "history", "files")}
    out["edges"] = [
        {"from": e["from"], "to": e["to"]}
        for e in state["edges"]
        if note_id in (e["from"], e["to"])
    ]
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", help="Exact project directory used to open the map")
    parser.add_argument("--history", help="Explicitly shared history directory")
    parser.add_argument("--canvas", help="Explicit custom map path used by the app")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--search", help="Match all words in a note or its attachment names")
    mode.add_argument("--note", help="Return one note and its direct edge IDs")
    parser.add_argument("--limit", type=int, choices=range(1, 21), default=5)
    args = parser.parse_args()
    try:
        ws = Workspace(args.project, args.history, args.canvas)
        result = inspect(ws, args.search, args.note, args.limit)
    except (OSError, ValueError, TypeError, RuntimeError) as exc:
        parser.exit(1, f"Cannot inspect project context: {exc}\n")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
