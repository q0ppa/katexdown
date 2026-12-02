<div align="center">

# Katexdown

Markdown preview for Kate, with KaTeX math, custom stylesheets, and HTML export.

[![License: GPL v3](https://shields.uwuclxdy.dev/badge/License-GPLv3-blue.svg)](LICENSE)
&nbsp;![KDE Frameworks 6](https://shields.uwuclxdy.dev/badge/KDE%20Frameworks-6-1d99f3?logo=kde&logoColor=white)
&nbsp;![Qt 6](https://shields.uwuclxdy.dev/badge/Qt-6-41cd52?logo=qt&logoColor=white)

</div>

The preview sits beside the editor and follows the active Markdown document.
It uses [github-markdown-css](https://github.com/sindresorhus/github-markdown-css)
by default, supports custom CSS, and works offline.

Katexdown is a fork of [katdown](https://github.com/uwuclxdy/katdown); both
plugins can be installed together.

## Screenshots

| GitHub style | Theme-matched style |
| :----------: | :-----------------: |
| ![GitHub style preview](assets/github_theme.png) | ![Theme-matched preview](assets/native_theme.png) |

## Installation

### Arch Linux

Build and install the repository's local package:

```bash
cd katexdown/aur
makepkg -f -si
```

Run makepkg as a normal user; pacman requests privileges to install dependencies
and the package. `-f` rebuilds instead of reusing an old package archive.

Enable **Katexdown** under Settings → Configure Kate → Plugins.

`aur/PKGBUILD` builds from the local Git repository and overlays your working
tree. It is not an AUR package, and this repository has no AUR publishing
workflow. An AUR recipe would need a separate package name and a remote source.

### Arch Linux testing package (Vim navigation)

The `testing/vim-navigation` branch provides a separate package built from
GitHub, not published on the AUR:

```bash
git clone --single-branch --branch testing/vim-navigation \
  https://github.com/FilthyS/katexdown.git katexdown-vim-testing
cd katexdown-vim-testing/aur/testing
makepkg -C -f -si
```

Run as a normal user. `-s` installs missing dependencies through pacman;
`-i` installs the package.

`katexdown-testing-git` replaces `katexdown-git`: both install the same plugin
and cannot coexist. Enable Vim-style reading keys in the plugin settings;
they are off by default.

Keep your previous package archive to roll back:

```bash
sudo pacman -U /path/to/previous/katexdown-git-*.pkg.tar.zst
```

Accept the conflict prompt to replace the testing package. To remove it without
installing a replacement:

```bash
sudo pacman -R katexdown-testing-git
```

Do not remove shared Qt/KF6 dependencies unless no other application needs them.

At publication, this branch passed all six headless CTest suites. Without the
optional KaTeX assets, its render-feature suite reported 21 passes and two
skips. Preview-to-editor native key handling still needed testing in a real
Kate window. One memory scroll/restore check reported `1200 → 0`; reruns and
the final full run passed.

### Build from source (Linux)

```bash
git clone <this-repo> katexdown
cd katexdown
cmake -B build -S . -DCMAKE_BUILD_TYPE=RelWithDebInfo -DCMAKE_INSTALL_PREFIX=/usr
cmake --build build
sudo cmake --install build
```

For a user-local install, replace the last command with:

```bash
cmake --install build --prefix ~/.local
printf 'QT_PLUGIN_PATH=%s/.local/lib/qt6/plugins\n' "$HOME" > ~/.config/environment.d/katexdown.conf
```

Enable **Katexdown** under Settings → Configure Kate → Plugins.

### Windows

Download `katexdown-<version>-windows-x86_64.exe` from the latest release,
run it, and approve the UAC prompt. The installer finds Kate or lets you select
its location.

Use Kate's [Windows installer](https://kate-editor.org/get-it/); the Microsoft
Store version does not support this plugin. The installer rejects incompatible
Qt versions rather than installing a plugin Kate cannot load.

Kate does not bundle Qt WebEngine on Windows, so the installer adds it beside
`kate.exe`. Writing there requires administrator approval.

Uninstall under Windows Settings → Apps → Katexdown.

#### Windows releases

Pushing a `vX.Y.Z` tag starts two GitHub Actions workflows:

- `release.yml` creates the release and checks that the tag matches the version
  in `CMakeLists.txt`.
- `windows.yml` builds, tests, and uploads the installer. It also supports manual
  runs; pull requests affecting build inputs get a compile-only check.

The Windows workflow:

1. Sets up [KDE Craft](https://community.kde.org/Craft) with MSVC 2022 on
   `windows-2022`, matching Kate's toolchain.
2. Fetches KTextEditor and Qt WebEngine from Craft's binary cache and builds
   the plugin with CMake.
3. Runs `packaging/windows/build-installer.ps1` to stage the payload and compile
   `katexdown.nsi`. `make-payload.ps1` defines the runtime file list; versions
   come from `CMakeLists.txt` and Craft's `Qt6Core.dll`.
4. Downloads the latest Kate from KDE's CDN, installs the plugin, runs the
   render test, and checks that uninstall leaves no plugin files behind.
5. Attaches the installer to the release.

To release, update the version, commit, and push the matching tag:

```bash
python3 tools/bump-version.py 0.4.2
# Review and commit the changes, then:
git tag v0.4.2
git push origin HEAD v0.4.2
```

The script updates CMake, plugin metadata (used by the update check), and the
macOS cask template. Use `--check` to verify without editing. Arch Git package
versions come from Git during packaging; historical version references stay
unchanged. The script does not commit, tag, or publish.

No local Windows build or Craft installation is needed.

The plugin requires Kate's Qt minor version to match its build. When Kate
updates Qt—typically once or twice a year—the latest-Kate verification fails.
Build a matching installer with a new tag or a manual workflow run.

Forks need GitHub Actions enabled but no secrets. A Windows run downloads a few
GB from files.kde.org and takes about one to two hours.

### macOS

Apple Silicon (arm64) and Homebrew are required; Homebrew does not provide
Intel macOS bottles for Qt WebEngine.

Install Kate and the build dependencies:

```bash
brew install --cask kate
brew install cmake ninja pkgconf qt qtwebengine gettext bison
```

Clone and build:

```bash
git clone https://github.com/q0ppa/katexdown.git
cd katexdown
packaging/macos/build-kf6.sh
packaging/macos/build-plugin.sh
```

The scripts select or install a Qt version matching Kate, then build KF6 and
the plugin against it.

Quit Kate and install:

```bash
./packaging/macos/install-macos.sh
```

The installer finds Kate in `/Applications` or `~/Applications`; use
`--kate <path>` for another location. It checks Qt compatibility, copies the
plugin into `Kate.app/Contents/PlugIns/kf6/ktexteditor/`, and adjusts its library
paths to use Kate's bundled Qt/KF6 where possible.

Kate ships without Qt WebEngine and uses hardened library validation. The
installer re-signs Kate ad-hoc with `katexdown.entitlements` to allow external
libraries and WebEngine's JIT.

Open Kate and enable **Katexdown** under Settings → Configure Kate → Plugins.

#### Qt compatibility

On macOS, the plugin must match Kate's exact Qt patch version: KF6 uses private
symbols such as `QtPrivate_6_11_1`. A mismatch can leave the plugin listed but
unable to stay enabled.

The build scripts read Kate's private ABI tag and look for matching Qt in this
order:

1. `--qt-prefix` or `KATEXDOWN_QT_PREFIX`.
2. `$KATEXDOWN_QT_ROOT/<version>/macos`.
3. Homebrew.

If none matches, they provision Qt with aqtinstall, including all available
modules except debug symbols. Required CMake components are detected from local
`find_package(Qt6 …)` calls. Each Qt version gets its own KF6 prefix:
`~/.local/katexdown-kf6-<version>`.

Print Kate's Qt version or resolve the matching installation without building:

```bash
./packaging/macos/provision-qt.sh --print-version
./packaging/macos/provision-qt.sh
```

To use your own matching Qt installation:

```bash
KATE_QT_VERSION=$(./packaging/macos/provision-qt.sh --print-version)
QT_PREFIX="$HOME/Qt/$KATE_QT_VERSION/macos"
KF6_PREFIX="$HOME/.local/katexdown-kf6-$KATE_QT_VERSION"

packaging/macos/build-kf6.sh    --qt-prefix "$QT_PREFIX" --prefix "$KF6_PREFIX"
packaging/macos/build-plugin.sh --qt-prefix "$QT_PREFIX" --kf6-prefix "$KF6_PREFIX"
./packaging/macos/install-macos.sh --plugin dist/katexdown-<version>-macos-arm64.so
```

An explicit Qt prefix is authoritative; the installer checks the resulting
plugin's ABI against Kate before installing.

#### Diagnostics, uninstall, and updates

Check compatibility without changing anything:

```bash
./packaging/macos/install-macos.sh --doctor
```

If enabling the plugin silently fails, run this check and rebuild with the
matching Qt version.

Uninstall the plugin:

```bash
./packaging/macos/install-macos.sh --uninstall
```

Restore an unmodified Kate bundle:

```bash
brew reinstall --cask kate
```

Updating Kate replaces its bundle. Re-run `install-macos.sh` afterward; rebuild
first if its Qt version has changed.

### Requirements

- Kate / KTextEditor 6 (KF6).
- Qt 6 with WebEngine.
- Python 3 to download optional KaTeX assets.

Arch build dependencies:

```bash
sudo pacman -S --needed base-devel cmake extra-cmake-modules \
    ktexteditor qt6-webengine kcoreaddons ki18n kconfig kxmlgui ksyntaxhighlighting
```

A console warning about `Qt::AA_ShareOpenGLContexts` may appear when WebEngine
starts inside Kate; it is harmless in practice.

## Usage

Open a Markdown file and press **Ctrl+Shift+M**, choose Tools → Katexdown, or
click the Katexdown toolbar button. If the toolbar is hidden, enable it under
Settings → Toolbars Shown → Main Toolbar.

The right-side preview follows the active Markdown document. Switching to a
non-Markdown document leaves the previous preview visible. Document links open
in the editor, and the preview follows the new document.

Toggle the panel from the sidebar or View → Show Preview. Panel visibility is
saved across sessions, except that lazy loading modes start closed.

The bottom-right button opens the section outline. Click a title to jump in
the preview, or its `⌖` button to locate the source in the editor without moving
the preview. Source navigation needs no LSP and supports Markdown headings,
not raw HTML heading tags. The outline lists H1–H5 by default.

Select preview text and press **Ctrl+C** to copy plain text. Paragraphs,
headings, list markers, code, and tab-separated table rows retain their
structure; images and preview controls are omitted. Copying math preserves
its LaTeX source.

Choose Tools → Export HTML… to save the rendered content, math, and all included
CSS as a standalone HTML file for sharing or printing.

## Loading & memory

The preview uses a separate web renderer process. **Preview loading** controls
when it starts and how long it stays alive:

| Mode | Starts | When the panel closes |
|------|--------|-----------------------|
| Lazy (default) | On first open | Freezes immediately; releases the page after about a minute. |
| Lazy + free on close | On first open | Destroys the web view; reopening takes a short time. |
| Eager | At Kate startup | Freezes until reopened; stays allocated until Kate exits. |

Lazy modes start with the panel closed and no preview renderer. The lightweight
panel shell remains available for the sidebar, View menu, and session restore.
All panel toggles follow the same loading rules.

During long sessions, Katexdown requests idle garbage collection to reclaim
memory left by re-rendering, without reloading or moving the page. Its estimate
uses rendered DOM size as well as source size, so large formula trees count
toward the budget. Measurements show hundreds of MB reclaimed in tens of
milliseconds.

Decoded image memory requires a page recreation. By default, this happens only
while the window is minimized. **Release image memory → Also when the preview
is idle** also permits a brief refresh when the visible preview is quiet and
unfocused. Both preserve scroll position and image layout.

Only images decoded through reader scrolling count toward this refresh budget;
images decoded by loading or editing would return after every reload anyway.
An image-heavy document left untouched therefore does not trigger repeated
refreshes. Document switches can also reclaim memory; switches within the same
folder normally render in place to avoid unnecessary reloads.

The **JS memory cap** defaults to 64 MB; use 0 to disable it. A low cap can slow
large or math-heavy documents, so raise it if needed. Changes require a Kate
restart. The cap limits V8 heap growth between idle collections; it is not a
limit on the renderer's total memory.

KaTeX, highlighting, and YAML parsing load only when needed. Adding content that
needs an unloaded engine triggers one page reload. Math uses HTML-only KaTeX
output to avoid a duplicate MathML tree.

**Image memory mode** controls decoding:

| Mode | Behavior |
|------|----------|
| Eager | Decodes every image immediately. |
| Auto (default) | Decodes near the viewport; releases off-screen images in documents with roughly a dozen or more images. |
| Memory-saver | Decodes only near the viewport and releases images as they leave the keep zone. |

A decoded image uses roughly width × height × 4 bytes. Released images retain
their recorded dimensions to keep scrolling stable. These policies affect only
the live preview; HTML exports use ordinary eager-loading images.

See [the lifecycle design](design/lazyrender.md) for implementation details.

## Math and custom stylesheets

KaTeX assets and relative stylesheet paths use the plugin's data directory.
Open it from the settings page with **Open data folder…**.

| OS | Data directory |
|----|----------------|
| Linux | `~/.config/katexdown` |
| Windows | `%APPDATA%\katexdown` (`AppData\Roaming\katexdown`) |
| macOS | `~/Library/Application Support/katexdown` |

Download KaTeX once from the repository:

```bash
python3 tools/fetch-assets.py
```

The script writes to the platform's default data directory. Assets remain
cached until manually updated. With them installed, `$...$` and `$$...$$`
render as math; without them, dollar signs remain literal. Rendering works
offline in either case.

For development, override the plugin's directory with `KATEXDOWN_DATA_DIR` and
pass the same path to the downloader:

```bash
python3 tools/fetch-assets.py SOME_DIR
```

Add, remove, and reorder custom stylesheets in settings. They load after the
built-in stylesheet, in listed order; later CSS can override earlier rules
and color variables. Relative paths use the data directory above.

Disable **Use the built-in GitHub stylesheet** to replace it entirely. Without
a custom stylesheet, this leaves the page unstyled apart from preview controls.

## Configuration

Open Settings → Configure Kate → Katexdown after enabling the plugin.

![Katexdown settings](assets/settings.png)

| Setting | Options and behavior |
|---------|----------------------|
| Style | GitHub palette or colors from the editor/system theme. Both use the same layout. |
| GitHub variant | Auto, Light, or Dark. Auto follows the system; applies only to GitHub style. |
| Load media previews from remote URLs | Off by default. Enables HTTP(S) images; document-relative images work regardless. |
| JS memory cap | 0–1024 MB; default 64, 0 disables it. Requires a restart. Explicit `--js-flags=…` in `QTWEBENGINE_CHROMIUM_FLAGS` overrides it. |
| Release image memory | Only when minimized (default), or also while the visible preview is idle and unfocused. Refreshes preserve content and scroll position. |
| Section outline | Select H1–H6; H1–H5 are enabled by default. Disable all to hide the outline. |
| Copy button on code blocks | On by default. Copies the block's contents; also appears in exported HTML when enabled. |
| Custom stylesheets | Loaded in listed order after the built-in style. Relative paths use the data directory. |

Change the shortcut under Settings → Configure Keyboard Shortcuts; search for
Katexdown.

<details>
<summary>How it works</summary>

The preview is a `QWebEngineView` in a Kate tool-view panel. `viewChanged`
selects the active Markdown document; debounced text changes update the page
through JavaScript. Bundled scripts, styles, and optional data-directory assets
are inlined into the HTML, so rendering needs no network access.

```mermaid
flowchart LR
    A["Active Markdown document"] -->|"viewChanged + textChanged (debounced)"| B["PreviewWidget"]
    B -->|"setHtml once"| C["QWebEngineView"]
    B -->|"runJavaScript()"| D["preview.js"]
    D --> E["markdown-it<br/>texmath · tasks · alerts · frontmatter"]
    D --> F["highlight.js"]
    H["data dir: KaTeX + custom CSS"] -->|"read at page build"| C
    G["Editor theme / GitHub palette"] -->|"CSS variables"| C
```

- `github-markdown-css` provides layout and typography; CSS variables replace
  its built-in colors.
- [markdown-it](https://github.com/markdown-it/markdown-it) parses Markdown,
  with plugins for task lists and GitHub alerts.
- [js-yaml](https://github.com/nodeca/js-yaml) turns leading YAML frontmatter
  into a metadata table.
- [markdown-it-texmath](https://github.com/goessner/markdown-it-texmath) and
  [KaTeX](https://katex.org/) render math when installed.
- [highlight.js](https://github.com/highlightjs/highlight.js) uses GitHub's
  light/dark themes or token colors from `KTextEditor::View::theme()`.

Highlighting differs from GitHub's server-side highlighter.
[starry-night](https://github.com/wooorm/starry-night), a port of GitHub's
highlighter, is a possible replacement if closer matching is needed.

</details>

## Development

Build and run without installing:

```bash
cmake -B build -S . -DCMAKE_BUILD_TYPE=Debug
cmake --build build -j"$(nproc)"
QT_PLUGIN_PATH="$PWD/build/bin" kate some-file.md
```

Set `KATEXDOWN_DATA_DIR="$PWD/runtime"` to keep optional assets in the repository.

Run the headless Chromium tests with isolated Kate configuration:

```bash
cmake -B build -S . -DCMAKE_BUILD_TYPE=RelWithDebInfo -DBUILD_TESTING=ON
cmake --build build
ctest --test-dir build --output-on-failure
```

| Path | Contents |
|------|----------|
| `src/plugin.*` | Plugin entry point and config registration |
| `src/pluginview.*` | Per-window actions and preview panel |
| `src/previewwidget.*` | Web view, rendering, and theme colors |
| `src/configpage.*` | Settings page |
| `src/settings.*` | Persistent settings |
| `src/katexdownpaths.h` | Platform data paths and development override |
| `tools/fetch-assets.py` | Optional KaTeX downloader |
| `data/` | Bundled HTML, CSS, JavaScript, and Qt resources |

## Credits

- [katdown](https://github.com/uwuclxdy/katdown), the original plugin
- [github-markdown-css](https://github.com/sindresorhus/github-markdown-css) by Sindre Sorhus
- [markdown-it](https://github.com/markdown-it/markdown-it)
- [markdown-it-texmath](https://github.com/goessner/markdown-it-texmath) (downloaded on demand)
- [KaTeX](https://katex.org/) (downloaded on demand)
- [highlight.js](https://github.com/highlightjs/highlight.js)
- [js-yaml](https://github.com/nodeca/js-yaml)

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
