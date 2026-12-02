# Outline source navigation — explicit chapter-level return to the editor

## Goal / problem

Let readers scroll editor and preview independently, then return to a chapter
in the editor using the existing preview outline. No LSP, continuous scrolling
synchronization, extra toolbar, or setting is needed.

## Design

markdown-it heading tokens supply zero-based source lines. The heading renderer
stores these on the heading DOM; the existing outline reads them and adds a
small, separately clickable source button. Leading YAML frontmatter is removed
before Markdown parsing, so its consumed newline count is added to token lines.

A dedicated object on the existing WebChannel requests navigation. The host
uses the preview's bound document, activates its editor, places the cursor at
the heading, scrolls toward three source lines above it, and focuses the editor.
The preview does not scroll and the outline remains open.

## Invariants

- Ordinary outline clicks retain preview-only navigation.
- Source buttons do not bubble click or activation keys into row navigation.
- Duplicate heading text is irrelevant: positions come from tokens, not search.
- Raw HTML headings have no generated source mapping and no source button.
- Standalone exported HTML has no host transport and no source buttons.
- The request includes the rendered source snapshot; navigation is ignored if
  the bound document is gone or its text has changed. Never navigate a stale
  line in fresh text or fall back to an unrelated active document.
- Three lines of top context is best effort using native editor APIs, not a
  promise about visual rows under wrapping, folding, or file boundaries.

## Pitfalls

Frontmatter removal changes line numbers. Keep the offset based on consumed
newlines, not on the generated frontmatter table's size.

## Test seams

`renderfeaturestest::outlineLocatesSource` covers duplicate ATX/Setext headings,
frontmatter offsets, unsupported HTML headings, editor cursor navigation,
independent preview activation, and rejection of stale source snapshots.

## Where it lives

`data/js/preview.js`, `data/css/base.css`, `src/previewwidget.{h,cpp}`.
