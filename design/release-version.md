# Release versions — update explicit fields together

## Goal / problem

Keep build versions, update-check metadata, and the macOS cask template aligned.

## Design

`python3 tools/bump-version.py MAJOR.MINOR.PATCH` updates the three explicit
release fields. `--check` exits nonzero if any field differs from the requested
version. All field locations and input are validated before any files change.
The repository root is resolved from the script, not the working directory.

## Invariants

- CMake, `src/katexdown.json`, and the macOS cask template share one version.
- Git-derived Arch package versions and historical examples are not rewritten.
- The script never commits, tags, pushes, or publishes. Review and commit the
  release changes before pushing a matching `vMAJOR.MINOR.PATCH` tag.

## Test seams

Run with `--check` after an update. Repeating an update makes no content changes;
invalid versions and missing or ambiguous fields fail before writes.

## Where it lives

`tools/bump-version.py`; release commands in `README.md`.
