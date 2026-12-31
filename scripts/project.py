#!/usr/bin/env python3
"""Project status and health check. Standard library only.

  scripts/project.py status   show milestone, tasks, open questions, budget
  scripts/project.py check    exit 1 if a limit or the task structure is broken
"""
import json
import re
import subprocess
import sys
from fnmatch import fnmatch
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATUSES = {"todo", "done", "dropped"}
# Files that are loaded into, or written to steer, an agent.
INSTRUCTION_PATTERNS = [
    "CLAUDE.md", "*/CLAUDE.md", "AGENTS.md", "*/AGENTS.md",
    ".claude/*.md", "*/.claude/*.md", "docs/process.md",
]


def git(*args):
    result = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
    return result.stdout.strip() if result.returncode == 0 else ""


def repo_files():
    listed = git("ls-files", "--cached", "--others", "--exclude-standard").splitlines()
    return sorted({f for f in listed if (ROOT / f).is_file()})


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def words(path):
    return len(read(path).split())


def first_match(path, groups):
    return next((pattern for pattern in groups if fnmatch(path, pattern)), None)


def check_group_limits(files, groups, errors):
    counts = {}
    for f in files:
        pattern = first_match(f, groups)
        if pattern is None:
            continue
        counts[pattern] = counts.get(pattern, 0) + 1
        limit = groups[pattern]["words"]
        if words(f) > limit:
            errors.append(f"{f}: {words(f)} words, limit {limit}")
    for pattern, count in counts.items():
        limit = groups[pattern].get("files")
        if limit and count > limit:
            errors.append(f"{pattern}: {count} files, limit {limit}")


def check_limits(files, limits):
    errors = []
    instructions = [f for f in files if any(fnmatch(f, p) for p in INSTRUCTION_PATTERNS)]
    for f in instructions:
        if first_match(f, limits["instructions"]) is None:
            errors.append(f"{f}: instruction file outside the budget; merge it into an existing file")
        # Imports would load text that is not counted.
        if re.search(r"(^|\s)@[\w./~-]+\.\w+", read(f), re.M):
            errors.append(f"{f}: uses an @import, which bypasses the budget")
    check_group_limits(instructions, limits["instructions"], errors)
    check_group_limits(files, limits["documents"], errors)
    total = sum(words(f) for f in instructions)
    if total > limits["instructions_total"]:
        errors.append(f"instructions: {total} words in total, limit {limits['instructions_total']}")
    return errors, total


def load_tasks(files):
    tasks, errors = {}, []
    for f in files:
        if not fnmatch(f, "docs/tasks/*.md") or f.endswith("/TEMPLATE.md"):
            continue
        match = re.match(r"---\n(.*?)\n---\n(.*)", read(f), re.S)
        if not match:
            errors.append(f"{f}: missing header")
            continue
        task = {}
        for line in match[1].splitlines():
            key, _, value = line.partition(":")
            task[key.strip()] = value.strip()
        task["depends_on"] = re.findall(r"M\d+-\d+", task.get("depends_on", ""))
        task["body"] = match[2]
        if task.get("id") != Path(f).stem:
            errors.append(f"{f}: id must equal the file name")
        tasks[Path(f).stem] = task
    return tasks, errors


def check_tasks(tasks, files):
    errors = []
    roles = {Path(f).stem for f in files if fnmatch(f, ".claude/agents/*.md")}
    for task_id, task in tasks.items():
        if task.get("status") not in STATUSES:
            errors.append(f"{task_id}: status must be one of {', '.join(sorted(STATUSES))}")
        if task.get("role") not in roles:
            errors.append(f"{task_id}: no agent for role '{task.get('role')}'")
        for dep in task["depends_on"]:
            if dep not in tasks:
                errors.append(f"{task_id}: depends on unknown task {dep}")
        outcome = task["body"].partition("## Outcome")[2].strip()
        if task.get("status") == "done" and not outcome:
            errors.append(f"{task_id}: done, but Outcome is empty")
    return errors


def task_state(task, tasks, branches):
    if task.get("status") != "todo":
        return task.get("status", "invalid")
    if f"origin/task/{task.get('id')}" in branches:
        return "in progress"
    open_deps = [d for d in task["depends_on"] if tasks.get(d, {}).get("status") == "todo"]
    return f"waits for {', '.join(open_deps)}" if open_deps else "ready"


def unpinned_actions(text):
    """The actions that a workflow uses by a name that can move: not by a commit or a digest."""
    used = re.findall(r"^[ \t-]*uses:[ \t]*[\"']?([^\s\"'#]+)", text, re.M)
    return [name for name in used
            if not name.startswith("./")
            and not re.search(r"@([0-9a-f]{40}|sha256:[0-9a-f]{64})$", name)]


def check_actions(files):
    return [f"{path}: pin {name} to a commit"
            for path in files if fnmatch(path, ".github/workflows/*.y*ml")
            for name in unpinned_actions(read(path))]


def check():
    files = repo_files()
    limits = json.loads(read("scripts/limits.json"))
    errors, total = check_limits(files, limits)
    tasks, task_errors = load_tasks(files)
    errors += task_errors + check_tasks(tasks, files)
    errors += check_actions(files)
    return errors, total, limits["instructions_total"], tasks


def report(errors, total, limit):
    print(f"Instructions: {total} of {limit} words")
    if errors:
        print("CHECK FAILED:")
        for error in errors:
            print(f"  - {error}")
    else:
        print("Check: OK")


def status():
    errors, total, limit, tasks = check()
    roadmap = read("docs/roadmap.md")
    current = re.search(r"^Current: (M\d+)", roadmap, re.M)
    current = current[1] if current else "unknown"
    title = re.search(rf"^\| {current} \| ([^|]+) \|", roadmap, re.M)
    print(f"Milestone: {current} {title[1] if title else ''}\n\nTasks:")
    branches = git("branch", "-r", "--format=%(refname:short)").split()
    for task_id, task in sorted(tasks.items()):
        state = task_state(task, tasks, branches)
        print(f"  {task_id}  {state:<24} {task.get('role', ''):<10} {task.get('title', '')}")
    if not tasks:
        print("  none; the milestone needs to be split into tasks")
    print("\nOpen questions:")
    questions = re.findall(r"^## (Q\d+: .+)\n\n- Needed by: (.+)", read("docs/questions.md"), re.M)
    for question, needed in questions:
        print(f"  {question} (needed by {needed})")
    if not questions:
        print("  none")
    changed = git("log", "-1", "--format=%ad, %s", "--date=short", "--", "scripts/limits.json")
    print(f"\nLimits last changed: {changed or 'not committed'}")
    report(errors, total, limit)


def main():
    command = sys.argv[1] if len(sys.argv) == 2 else ""
    if command == "status":
        status()
    elif command == "check":
        errors, total, limit, _ = check()
        report(errors, total, limit)
        sys.exit(1 if errors else 0)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
