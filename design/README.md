# Design docs

Design decisions in this codebase live in `design/` so that future work — by
humans or agents — can find *why* something works the way it does without
reverse-engineering it. Code answers *what*; these docs answer *why*, which
invariants a change must not break, and which pitfalls already cost us.

## Rules

- **One doc per major feature / design / pitfall.** A doc is focused: it covers
  one topic end to end, not everything in the file it happens to touch.
- **Write the doc when the design settles** (a feature lands, a design
  changes, or a bug turns out to be a pitfall worth recording). Do not wait for
  a cleanup pass — a fix that encodes an invariant is the best moment to write
  the pitfall down.
- **Update the doc when the design changes.** If a change alters an invariant,
  the doc is part of the change. Stale docs are worse than none; fix them in
  the same commit as the code.
- **Record invariants and pitfalls, not code.** No line-by-line API listing
  (it drifts). Structure roughly:

  ```markdown
  # <topic> — <one-line summary>

  ## Goal / problem
  ## Design (the mechanism, and why this shape)
  ## Invariants (rules a change must not break)
  ## Pitfalls (bugs/decisions that already cost time — and why they happened)
  ## Test seams (env hooks, and which test pins which invariant)
  ## Where it lives (files, in one or two lines)
  ```

- **AGENTS.md at the repo root** is the standing reminder for agent work; the
  PR template and CONTRIBUTING.md carry the same reminder for review time.

## Index

| Doc | Topic |
|-----|-------|
| [lazyrender.md](lazyrender.md) | Preview loading & renderer memory: page lifetime (freeze/discard), per-document engine gating (incl. KaTeX's HTML-only rendering), image decode modes, the parking machinery and the image geometry a reload is laid out with, plus the renderer-memory maintenance (a text + rendered-DOM estimate, an idle forced GC in place, and a discard+reload kept only for decoded images, by policy — minimized, or an idle visible preview with `IdleVisible`) that bounds a long-session renderer |
| [release-version.md](release-version.md) | Release version fields and the version-update script |
| [outline-source.md](outline-source.md) | Explicit outline-to-editor heading navigation using Markdown token source lines, without LSP or continuous synchronization |
| [fragments.md](fragments.md) | Fragment links: heading anchor ids (GitHub slug rules, every level), and how a clicked `doc.md#section` link makes the preview jump to that section |
| [print.md](print.md) | Export & print: interactive chrome (the floating outline control, the code-block copy button) is hidden by `@media print` in `base.css`, which the exported standalone .html embeds, so printed output is clean document content |
| [clipboard.md](clipboard.md) | Clipboard: copying from the preview — the renderer-independent Qt-clipboard transport, the code-block copy button, selection→structured plain text (block/list/table shaping, chrome exclusion), and the Qt shortcut-map key claim that lets Ctrl+C reach the preview at all |
| [aur-build.md](aur-build.md) | The `aur/PKGBUILD` build flow: the `git+file://` source plus the `prepare()` working-tree overlay, why the overlay must never copy `.git`, what debris a `makepkg` run leaves behind, and why there is no AUR publish workflow |
| [testing-package.md](testing-package.md) | The separate GitHub-branch testing package: clean makepkg source, Qt WebChannel dependency, package conflicts, rollback, and AUR publication boundary |
| [windows-install.md](windows-install.md) | Windows distribution: the WebEngine payload must sit next to `kate.exe` (import resolution), so the installer is a self-elevating NSIS exe; the Qt-minor guard, the single-authority file list, and how the CI verifies install/render/uninstall against a real Kate |
| [pane-width.md](pane-width.md) | Opt-in programmatic width for the preview pane: why the setting exists (non-interactive Kate splitter handles leave the pane at its 160 px minimum), how the plugin resolves and nudges KateMDI's private splitter, the session-restore re-apply, and why it is off by default |
| [reading-navigation.md](reading-navigation.md) | Opt-in Vim-style preview reading keys, DOM-aware nested horizontal scrolling, and geometry-based Ctrl pane focus |
| [macos-install.md](macos-install.md) | macOS distribution: minimal installer deploying the plugin into Kate, borrowing Qt WebEngine from Homebrew, and re-signing Kate ad-hoc with library validation disabled; self-diagnosing/self-installing Qt provisioning (detect Kate's exact private Qt ABI, scan the required Qt components, install a matching Qt via aqtinstall — no curated module list), local build recipe and invariants |
