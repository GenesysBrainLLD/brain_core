"""What a module of a Python project reaches in the project's folder, read from each file's import statements, those inside a function among
them, with nothing imported: `python -I reached.py <folder> <module>` prints one JSON object. `files`: the files, by their paths in the
folder. `outside`: the packages they import that are neither in the folder, nor Python's own, nor among the project's dependencies, each
with the files that import it. `project`: the project's table of pyproject.toml. A module loaded by a name made at run time (importlib) is
not seen, and a package lacks it: a suite run on the package says so only where one of its lessons loads it (packages.ts)."""

import ast
import json
import pathlib
import re
import sys
import tomllib


def file_of(folder, module):
    """The file of a module in the folder, or None: a package's is its __init__.py."""
    path = folder.joinpath(*module.split("."))
    return next((file for file in (path / "__init__.py", path.with_suffix(".py")) if file.is_file()), None)


def imported(module, file):
    """The names a file's imports may load, each dotted from the top: of `from a import b`, a and a.b, since b may be a module of a's."""
    within = module.split(".") if file.name == "__init__.py" else module.split(".")[:-1]
    for node in ast.walk(ast.parse(file.read_bytes(), str(file))):
        if isinstance(node, ast.Import):
            yield from (alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            base = ".".join([*(within[: len(within) - node.level + 1] if node.level else []), *([node.module] if node.module else [])])
            yield base
            yield from (f"{base}.{alias.name}" for alias in node.names)


def reached(folder, entry, dependencies):
    files, outside, left = {}, {}, [entry]
    while left:
        module = left.pop()
        top = module.split(".")[0]
        if file_of(folder, top) is None:
            continue
        # A module is loaded after every package it is in.
        for depth in range(1, module.count(".") + 2):
            within = ".".join(module.split(".")[:depth])
            file = file_of(folder, within)
            if file is None or within in files:
                continue
            files[within] = file
            for name in imported(within, file):
                other = name.split(".")[0]
                if file_of(folder, other) is not None:
                    left.append(name)
                elif other not in sys.stdlib_module_names and other not in dependencies:
                    outside.setdefault(other, set()).add(file)
    return files.values(), outside


def paths(folder, files):
    return sorted({file.relative_to(folder).as_posix() for file in files})


if __name__ == "__main__":
    folder, entry = pathlib.Path(sys.argv[1]).resolve(), sys.argv[2]
    project = tomllib.loads((folder / "pyproject.toml").read_text("utf-8"))["project"]
    dependencies = {re.match(r"[\w.-]+", dependency)[0].lower().replace("-", "_") for dependency in project.get("dependencies", [])}
    files, outside = reached(folder, entry, dependencies)
    json.dump({"files": paths(folder, files), "outside": {name: paths(folder, by) for name, by in sorted(outside.items())}, "project": project}, sys.stdout)
