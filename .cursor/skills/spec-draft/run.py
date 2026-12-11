#!/usr/bin/env python3
"""Mechanical checks for the spec-draft skill.

phase   — next Spec Kit skill from files on disk
tasks   — checklist shape of tasks.md
roadmap — set spec/slug on a planned roadmap item
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

TASK_RE = re.compile(r"^- \[[ x]\] T\d{3,}\b")
STORY_RE = re.compile(r"\[US\d+\]")
PATH_RE = re.compile(
    r"(?:[\w.@+-]+/)+[\w.@+-]+|(?<![\w./])[A-Za-z][\w.-]*\.[A-Za-z0-9]+"
)
FEATURE_DIR_RE = re.compile(r"^(\d+)-([a-z0-9]+(?:-[a-z0-9]+)*)$")
HEADING_RE = re.compile(r"^##\s+(.+)$")


def repo_root() -> Path:
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / ".specify").is_dir() and (parent / "roadmap.json").is_file():
            return parent
    print("repo root with .specify and roadmap.json not found", file=sys.stderr)
    raise SystemExit(1)


def feature_dir(root: Path) -> Path | None:
    pointer = root / ".specify" / "feature.json"
    if not pointer.is_file():
        return None
    try:
        data = json.loads(pointer.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        print(f"feature.json: {error}", file=sys.stderr)
        raise SystemExit(1) from error
    raw = data.get("feature_directory")
    if not isinstance(raw, str) or not raw.strip():
        return None
    path = Path(raw)
    if not path.is_absolute():
        path = root / path
    return path


def cmd_phase(root: Path) -> int:
    directory = feature_dir(root)
    if directory is None or not (directory / "spec.md").is_file():
        print("specify")
        return 0
    if not (directory / "plan.md").is_file():
        print("plan")
        return 0
    if not (directory / "tasks.md").is_file():
        print("tasks")
        return 0
    print("done")
    return 0


def story_section(heading: str) -> bool:
    folded = heading.casefold()
    return "user story" in folded


def cmd_tasks(path: Path) -> int:
    if not path.is_file():
        print(f"missing {path}", file=sys.stderr)
        return 1
    in_story = False
    seen = 0
    errors: list[str] = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        heading = HEADING_RE.match(line)
        if heading:
            in_story = story_section(heading.group(1))
            continue
        if not line.startswith("- ["):
            continue
        seen += 1
        if not TASK_RE.match(line):
            errors.append(f"{number}: task must match '- [ ] Tnnn'")
            continue
        if in_story and not STORY_RE.search(line):
            errors.append(f"{number}: user story task needs [USn]")
        if not PATH_RE.search(line):
            errors.append(f"{number}: task needs a file path")
    if seen == 0:
        errors.append("no tasks")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print(f"tasks={seen}")
    return 0


def parse_feature_name(spec_dir: Path) -> tuple[str, str]:
    name = spec_dir.name
    match = FEATURE_DIR_RE.match(name)
    if not match:
        print(
            f"directory name must be NNN-slug, got {name}",
            file=sys.stderr,
        )
        raise SystemExit(1)
    return f"{int(match.group(1)):03d}", match.group(2)


def load_roadmap(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        print(f"roadmap.json: {error}", file=sys.stderr)
        raise SystemExit(1) from error
    items = data.get("items")
    if not isinstance(items, list):
        print("roadmap.json has no items array", file=sys.stderr)
        raise SystemExit(1)
    return data


def cmd_roadmap(root: Path, spec_dir: Path, title: str) -> int:
    spec, slug = parse_feature_name(spec_dir)
    path = root / "roadmap.json"
    data = load_roadmap(path)
    items: list = data["items"]
    for item in items:
        if not isinstance(item, dict):
            continue
        if item.get("slug") != slug:
            continue
        if item.get("status") == "implemented":
            print(f"spec={spec} slug={slug} status=implemented")
            return 0
        item["spec"] = spec
        item["slug"] = slug
        path.write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"spec={spec} slug={slug} updated=yes")
        return 0
    new_item = {
        "title": title,
        "description": title,
        "status": "planned",
        "spec": spec,
        "slug": slug,
    }
    insert_at = next(
        (
            index
            for index, item in enumerate(items)
            if isinstance(item, dict) and item.get("status") != "planned"
        ),
        len(items),
    )
    items.insert(insert_at, new_item)
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"spec={spec} slug={slug} added=yes")
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="run.py")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("phase")

    tasks = sub.add_parser("tasks")
    tasks.add_argument("file", type=Path)

    roadmap = sub.add_parser("roadmap")
    roadmap.add_argument("directory", type=Path)
    roadmap.add_argument("--title", required=True)

    args = parser.parse_args(argv)
    root = repo_root()
    if args.command == "phase":
        return cmd_phase(root)
    if args.command == "tasks":
        return cmd_tasks(args.file)
    return cmd_roadmap(root, args.directory, args.title)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
