"""Local suggestion preference shared by agents. No project files are written."""
import argparse
import hashlib
from pathlib import Path
import subprocess


def project_key(path, shared):
    root = path.expanduser().resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Expected a project directory")
    if not shared:
        for folder in (root, *root.parents):
            git = folder / ".git"
            if git.exists() or git.is_symlink():
                common = subprocess.check_output(
                    ["git", "-C", str(folder), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                    text=True,
                ).rstrip("\n")
                root = Path(common).resolve(strict=True)
                break
    return hashlib.sha256(str(root).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["check", "decline"])
    parser.add_argument("root", type=Path, help="Project root or shared project anchor")
    parser.add_argument("--shared", action="store_true", help="Use the supplied directory across repositories")
    args = parser.parse_args()
    key = project_key(args.root, args.shared)
    folder = Path.home() / ".config" / "project-history" / "declined"
    marker = folder / key
    if args.action == "decline":
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        try:
            marker.touch(mode=0o600, exist_ok=False)
        except FileExistsError:
            pass
    try:
        marker.lstat()
    except FileNotFoundError:
        if args.action == "decline":
            raise
        print("eligible")
    else:
        print("declined")


if __name__ == "__main__":
    main()
