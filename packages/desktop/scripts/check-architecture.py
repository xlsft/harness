#!/usr/bin/env python3
"""Check native desktop dependencies and shared GPUI control ownership offline."""
import json
from pathlib import Path
import re
import subprocess
import sys


# Each entry lists direct dependencies. Only the composition root can install features.
ALLOWED = {
    "wire": set(),
    "session": {"wire"},
    "transport": {"session", "wire"},
    "links": set(),
    "auth": set(),
    "platform": {"links", "auth"},
    "locales": set(),
    "intents": set(),
    "ui": {"locales"},
    "input": {"ui", "locales"},
    "workspace": {"session", "wire", "locales"},
    "actions": {"session", "wire", "locales"},
    "runtime": {"actions", "auth", "platform", "transport", "session", "wire", "workspace", "locales"},
    "markdown": {"ui", "locales"},
    "transcript": {"workspace", "session", "wire", "ui", "locales", "markdown"},
    "shell": {"intents", "workspace", "session", "wire", "transcript", "input", "ui", "locales", "actions", "links", "markdown"},
    "feature": {"intents", "workspace", "session", "wire", "ui", "input", "locales", "actions"},
    "smoke": {"platform", "auth", "session", "transport", "wire"},
    "app": {
        "auth", "links", "platform", "transport", "session", "wire", "workspace",
        "ui", "input", "transcript", "shell", "feature", "runtime", "actions", "locales",
    },
}
GPUI_OWNERS = {"intents", "app", "shell", "transcript", "ui", "input", "feature", "markdown"}

# Only declarations and low-level interaction builders count. Calling a shared
# control from multiple places (including domain-specific actions) is expected.
RUST_LITERAL = re.compile(
    r'//[^\n]*|/\*.*?\*/|\b[bc]?r(#*)".*?"\1|"(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)\'',
    re.DOTALL,
)
CONTROL = re.compile(
    r"\bstruct\s+(Button|IconButton|CopyButton|Tooltip|TextInput)\b"
    r"|\bfn\s+(button|icon_button|copy_button|icon|wordmark|keycap|primary_shortcut|tooltip"
    r"|list_row|list_action|folder_action|group_action)"
    r"\s*\((?!\s*&?\s*(?:mut\s+)?self\b)"
    r"|\bimpl\s+(?:gpui::)?(EntityInputHandler)\s+for\b"
)
POINTER_ACTION = re.compile(r"\.cursor_pointer\s*\(\s*\)\s*\.(?:hover|active|tab_index|on_click)\s*\(")


def check_theme(path, source):
    """Keep palette values out of component interfaces and persistent state."""
    if "Theme" not in source and "from_appearance" not in source:
        return
    names = {"Theme"}

    def import_aliases(match):
        names.update(re.findall(r"\bTheme\s+as\s+(\w+)", match[0]))
        return "\n" * match[0].count("\n")

    # Grouped imports also contain comma-separated names, like callback types.
    source = re.sub(r"\buse\s+[^;]+;", import_aliases, source)
    store = path == Path("crates/ui/src/theme.rs")
    if store:
        # The store itself owns one palette. Other UI definitions still follow the rule.
        source = re.sub(
            r"(\bstruct\s+ThemeStore\s*\{[^{}]*?\bpalette\s*:\s*)Theme\b",
            r"\1_", source, count=1,
        )
    palette = r"\b(?:" + "|".join(sorted(names)) + r")\b"
    forbidden = re.compile(
        # Named arguments and fields, tuple fields, generics and anonymous fn/Fn parameters.
        r"(?:(?<!:):(?!:)|[(,<\[])\s*"
        r"(?:pub(?:\s*\([^)]*\))?\s+)?"
        r"(?:&\s*(?:'\w+\s*)?(?:mut\s+)?|\*\s*(?:const|mut)\s+)*"
        r"(?:::\s*)?(?:(?:harness_ui|ui|crate|self|super|theme)\s*::\s*)*"
        r"(?P<value>" + palette + r")(?!\s*::)"
        r"|(?P<old>" + palette + r"\s*::\s*from_appearance\b)"
        r"|(?P<definition>\bfn\s+from_appearance\s*\()"
    )
    for match in forbidden.finditer(source):
        if match["definition"] and not store:
            continue
        if match["value"] and re.search(r"\blet\s+(?:mut\s+)?\w+\s*$", source[:match.start()]):
            continue
        line = source.count("\n", 0, match.start(match.lastgroup)) + 1
        yield f"{path}:{line} resolve Theme::current() at render time"


def rust_imports(tree):
    """Expand nested Rust use groups without treating aliases as module names."""
    parts = []
    groups = [0]
    for token in re.findall(r"\w+|[{},;]", re.sub(r"\bas\s+\w+", "", tree)):
        if token == "{":
            groups.append(len(parts))
        elif token in {",", "}", ";"}:
            if len(parts) > groups[-1]:
                yield tuple(parts)
            del parts[groups[-1]:]
            if token == "}":
                groups.pop()
        else:
            parts.append(token)


def check_panes(root, sources):
    """Allow local helpers and shared pane contracts, but keep peers behind PaneContext."""
    panes = root / "crates/shell/src/panes"
    names = {
        path.stem for path, source in sources.items()
        if path.parent == panes and path.name != "mod.rs" and re.search(r"\bfn\s+open\s*\(", source)
    }
    for path, source in sources.items():
        relative = path.relative_to(panes)
        name = Path(relative.parts[0]).stem
        if name not in names:
            continue
        depth = len(relative.parts) - int(path.name == "mod.rs")
        for statement in re.finditer(r"\buse\s+([^;]+;)", source):
            for imported in rust_imports(statement[1]):
                for prefix in (("crate", "panes"), ("super",) * depth):
                    if imported[:len(prefix)] != prefix or len(imported) <= len(prefix):
                        continue
                    target = imported[len(prefix)]
                    if target in names and target != name:
                        line = source.count("\n", 0, statement.start()) + 1
                        yield f"{path.relative_to(root)}:{line} reach {target} through PaneContext"


def check_sources(root, roles):
    """Check shared controls, theme ownership and imports between shell panes."""
    definitions = {}
    panes = {}
    for directory, role in sorted(roles.items()):
        if role not in GPUI_OWNERS:
            continue
        for path in sorted((directory / "src").rglob("*.rs")):
            source = RUST_LITERAL.sub(
                lambda match: "\n" * match[0].count("\n") + " ", path.read_text(encoding="utf-8")
            )
            yield from check_theme(path.relative_to(root), source)
            if role == "shell" and path.is_relative_to(directory / "src/panes"):
                panes[path] = source
            for match in CONTROL.finditer(source):
                name = match[match.lastindex]
                required = "input" if name in {"TextInput", "EntityInputHandler"} else "ui"
                line = source.count("\n", 0, match.start()) + 1
                site = f"{path.relative_to(root)}:{line}"
                if role != required:
                    yield f"{site} use {name} from crates/{required}"
                    continue
                key = "Button" if name == "IconButton" else name
                if key in definitions:
                    yield f"{site} duplicates {key} in {definitions[key]}"
                definitions[key] = site
            if role != "ui":
                for match in POINTER_ACTION.finditer(source):
                    line = source.count("\n", 0, match.start()) + 1
                    yield f"{path.relative_to(root)}:{line} use a shared button or list action from crates/ui"
    yield from check_panes(root, panes)


def owner(directory):
    """Resolve a workspace role by location, independently of package aliases."""
    if directory == Path("app"):
        return "app"
    if directory.parent == Path("features"):
        return "feature"
    if directory.parent == Path("crates") and directory.name not in {"app", "feature"}:
        return directory.name
    return None


def workspace_packages(root):
    """Index declared Cargo packages by directory, including inactive dependencies."""
    result = subprocess.run(
        ["cargo", "metadata", "--format-version", "1", "--no-deps", "--offline"],
        cwd=root, stdout=subprocess.PIPE, text=True, check=True,
    )
    return {
        Path(package["manifest_path"]).parent: package
        for package in json.loads(result.stdout)["packages"]
    }


def check(root):
    """Return all invalid desktop dependency edges, including inactive Cargo features."""
    packages = workspace_packages(root)
    roles = {directory: owner(directory.relative_to(root)) for directory in packages}
    problems = list(check_sources(root, roles))
    for directory, package in packages.items():
        manifest = directory.relative_to(root) / "Cargo.toml"
        role = roles[directory]
        if role not in ALLOWED:
            problems.append(f"{manifest} has no dependency policy")
            continue
        for dependency in package["dependencies"]:
            if dependency["kind"] == "dev":
                continue
            name = dependency["name"]
            if "path" in dependency:
                target = roles.get(Path(dependency["path"]).resolve())
                if role == "app" and target == "feature" and not dependency["optional"]:
                    problems.append(f"{manifest} must declare {name} as optional")
                    continue
                permitted = target in ALLOWED[role]
            elif role == "wire":
                permitted = name in {"prost", "prost-types"}
            elif name == "gpui" or name.startswith(("gpui-", "gpui_")):
                permitted = role in GPUI_OWNERS
            elif name in {"reqwest", "hyper", "tokio-tungstenite", "tonic"}:
                permitted = role == "transport"
            else:
                permitted = name != "tauri" and not name.startswith(("harness-", "tauri-"))
            if not permitted:
                problems.append(f"{manifest} cannot depend on {name}")
    return sorted(problems)


def main():
    try:
        problems = check(Path(__file__).resolve().parents[1])
    except subprocess.CalledProcessError as error:
        return error.returncode
    for problem in problems:
        print(problem, file=sys.stderr)
    return int(bool(problems))


if __name__ == "__main__":
    sys.exit(main())
