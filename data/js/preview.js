// Render glue for the Katexdown plugin.
// Exposes a small API the C++ side drives via runJavaScript():
//   __setMarkdown(text)      render markdown source
//   __applyVars(obj)         set CSS custom properties on <html>
//   __useHljsTheme(name)     enable one bundled hljs <style>, disable the rest
//   __setCodeCss(css)        inject a generated hljs theme (Application mode)
//   __setColorScheme(dark)   set color-scheme + data attribute on <html>
//   __setImageMode(mode)     image decode policy: 'eager' | 'auto' | 'saver'
//                            (see the image-mode section below)
//   __setImageDims(obj)      image boxes remembered from the page this one
//                            replaced (a maintenance recycle), keyed by src
//   __kdxRecycleState()      JSON "scroll position + image geometry" for the
//                            host to carry across a recycle
//   __setCodeCopy(on)        show/hide the copy button on every code block
//                            (see the code-copy section below)
//   __kdxSelectionText()     the current selection as structured plain text,
//                            for the host's Ctrl+C; "" when nothing is
//                            selected (see the selection-copy section below)
//   __scrollToFragment(frag) jump to the section a "#slug" fragment names
//   __serializedHtml()       outerHTML with the image machinery normalized
//                            away (real srcs, no lazy/placeholder state) —
//                            what export serializes

(function () {
  "use strict";

  function escapeHtml(s) {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  // Real-decode counter for the host's renderer-memory maintenance (see
  // previewwidget.cpp / idleTick): Chromium keeps a share of every image frame
  // this page ever decoded, and nothing in the page can make it give that
  // back — so the host polls __kdxDecodeStats() and charges its dead-memory
  // estimate per decode, making an image-heavy *reading* session recycle (fresh
  // renderer) like a text-heavy one.
  //
  // Only a decode the reader caused counts. A fresh page decodes its own set
  // by itself — the images around the position it was loaded at (the initial
  // load, or the scroll restore of a maintenance recycle) and, in "eager"
  // mode, the whole document — and the page a recycle loads reproduces exactly
  // that set. Charging it would keep the estimate over budget in every
  // generation and recycle the open preview in an endless loop (measured: a
  // fresh renderer every ~3 s for an idle six-photo document). So in the
  // image-managing modes a decode counts only once the reader has moved the
  // viewport since the current DOM was built, and in eager mode it never
  // counts: that mode decodes everything by itself, so its decodes are not
  // reader-caused either, and a recycle would just decode them again.
  //
  // "Since the current DOM was built" matters: rerender() rebuilds the image
  // DOM (every keystroke), so the images around the viewport decode again as a
  // consequence of the *page* re-rendering. rerender() therefore resets the
  // gate; without that, one scroll would leave it open for the rest of the
  // generation and every later render would re-charge its own decode set —
  // which a fresh page reproduces anyway, so the estimate stayed over budget
  // and the preview recycled itself on an idle, untouched document (see the
  // pitfall in design/lazyrender.md).
  var kdxUserMoved = false;
  (function () {
    var mark = function () {
      kdxUserMoved = true;
    };
    var events = ["wheel", "keydown", "touchstart", "touchmove", "pointerdown", "mousedown"];
    for (var i = 0; i < events.length; i++) {
      window.addEventListener(events[i], mark, { capture: true, passive: true });
    }
  })();
  var kdxDecodeCount = 0;
  var kdxDecodeBytes = 0;
  document.addEventListener(
    "load",
    function (e) {
      var t = e.target;
      if (!t || t.tagName !== "IMG" || t.naturalWidth <= 1) {
        return;
      }
      if (imgMode === "eager" || !kdxUserMoved) {
        return;
      }
      kdxDecodeCount += 1;
      kdxDecodeBytes += Math.min(t.naturalWidth * t.naturalHeight * 4, 8388608);
    },
    true
  );
  window.__kdxDecodeStats = function () {
    return kdxDecodeCount + ":" + kdxDecodeBytes;
  };

  // Optional Vim-style reading navigation. Qt claims these keys before Kate's
  // shortcut map; the page owns the actual scroll target so nested horizontal
  // containers and editable controls can be handled with DOM knowledge.
  var kdxReadingNavigation = false;
  var kdxHoveredTarget = null;
  var kdxNavigation = null;
  var kdxNavigationPending = [];
  window.__setReadingNavigation = function (enabled) {
    kdxReadingNavigation = !!enabled;
  };
  document.addEventListener(
    "mousemove",
    function (e) {
      kdxHoveredTarget = e.target;
    },
    true
  );
  function kdxEditableTarget(target) {
    return !!(
      target &&
      (target.isContentEditable ||
        (target.closest &&
          target.closest("input, textarea, select, button, [contenteditable='true']")))
    );
  }
  function kdxLiveTarget(target) {
    return !!(
      target &&
      target.ownerDocument === document &&
      target.isConnected &&
      document.documentElement.contains(target)
    );
  }
  function kdxHorizontalContainer(target) {
    if (!kdxLiveTarget(target)) {
      return null;
    }
    for (var el = target; el && el !== document.body; el = el.parentElement) {
      var style = window.getComputedStyle(el);
      if (
        el.scrollWidth > el.clientWidth &&
        (style.overflowX === "auto" ||
          style.overflowX === "scroll" ||
          style.overflowX === "overlay" ||
          el === document.documentElement)
      ) {
        return el;
      }
    }
    return null;
  }
  function kdxHorizontalScroll(delta) {
    if (!kdxLiveTarget(kdxHoveredTarget)) {
      kdxHoveredTarget = null;
    }
    var target = kdxHorizontalContainer(kdxHoveredTarget) ||
      kdxHorizontalContainer(document.activeElement);
    if (target) {
      target.scrollLeft += delta;
      return;
    }
    var root = document.scrollingElement || document.documentElement;
    if (root.scrollWidth > root.clientWidth) {
      window.scrollBy(delta, 0);
    }
  }
  function kdxRequestDirectional(key) {
    var host = ensureHostNavigation();
    var qtKey = key.toUpperCase().charCodeAt(0);
    if (host && typeof host.request === "function") {
      host.request(qtKey);
    } else {
      kdxNavigationPending.push(qtKey);
    }
  }
  document.addEventListener(
    "keydown",
    function (e) {
      if (
        !kdxReadingNavigation ||
        e.defaultPrevented ||
        e.metaKey ||
        e.altKey
      ) {
        return;
      }
      if (e.ctrlKey) {
        if (
          !kdxEditableTarget(e.target) &&
          (e.key === "h" || e.key === "j" || e.key === "k" || e.key === "l")
        ) {
          e.preventDefault();
          kdxRequestDirectional(e.key);
        }
        return;
      }
      if (kdxEditableTarget(e.target)) {
        return;
      }
      var delta;
      switch (e.key) {
        case "j":
          delta = 40;
          break;
        case "k":
          delta = -40;
          break;
        case "n":
          delta = Math.max(1, Math.floor(window.innerHeight * 0.85));
          break;
        case "p":
          delta = -Math.max(1, Math.floor(window.innerHeight * 0.85));
          break;
        case "h":
          kdxHorizontalScroll(-40);
          e.preventDefault();
          return;
        case "l":
          kdxHorizontalScroll(40);
          e.preventDefault();
          return;
        default:
          return;
      }
      e.preventDefault();
      window.scrollBy(0, delta);
    },
    true
  );

  // A code fence larger than this many characters is rendered as plain
  // escaped text instead of being tokenized by highlight.js. Tokenizing turns
  // every token into a <span>, so an oversized fence (a minified bundle or a
  // dump pasted wholesale — extremely rare) would otherwise build tens of
  // thousands of DOM elements for a single block, and re-tokenize on every
  // keystroke. Above the cap the block keeps its <pre> box and its text
  // (only the syntax colors are lost). Exposed on window so tests can build
  // a fence that crosses the threshold exactly.
  var kdxHljsMaxChars = 50000;
  window.kdxHljsMaxChars = kdxHljsMaxChars;

  var md = window.markdownit({
    html: true,
    linkify: true,
    typographer: false,
    breaks: false,
    highlight: function (str, lang) {
      var hljs = window.hljs;
      var body;
      if (!hljs || str.length > kdxHljsMaxChars) {
        // No highlighter on the page, or the fence is too large to tokenize:
        // escape it as-is so the block still renders inside its <pre> box
        // (only the syntax colors are lost, and no span DOM is built).
        body = escapeHtml(str);
      } else if (lang && hljs.getLanguage(lang)) {
        try {
          body = hljs.highlight(str, { language: lang, ignoreIllegals: true }).value;
        } catch (e) {
          body = escapeHtml(str);
        }
      } else {
        try {
          body = hljs.highlightAuto(str).value;
        } catch (e) {
          body = escapeHtml(str);
        }
      }
      return '<pre class="hljs"><code>' + body + "</code></pre>";
    },
  });

  md.use(taskLists);
  md.use(githubAlerts);

  // Image decode policy (driven from the C++ settings): the eager mode leaves
  // markdown-it's output alone so every image decodes at once (the classic
  // behavior); auto/saver give every image the native lazy-loading +
  // async-decoding attributes, and the image manager further below parks the
  // far off-screen ones on a placeholder so Chromium never decodes them.
  md.renderer.rules.heading_open = function (tokens, idx, options, env, self) {
    if (tokens[idx].map) {
      tokens[idx].attrSet("data-kdx-source-line", String(tokens[idx].map[0] + (env.sourceLineOffset || 0)));
    }
    return self.renderToken(tokens, idx, options);
  };

  var kdxDefaultImage = md.renderer.rules.image;
  md.renderer.rules.image = function (tokens, idx, options, env, self) {
    if (imgMode !== "eager") {
      tokens[idx].attrSet("loading", "lazy");
      tokens[idx].attrSet("decoding", "async");
    }
    return kdxDefaultImage(tokens, idx, options, env, self);
  };

  // Math (LaTeX): texmath.min.js defines a top-level `texmath` function when
  // inlined as a classic script. Both assets come from the data dir (see
  // tools/fetch-assets.py); without them `$` stays literal and nothing breaks.
  // KaTeX can emit every formula twice: the visible HTML rendering plus a
  // visually hidden MathML copy (for assistive tech, and for the LaTeX
  // annotation the selection walker reads). That hidden copy is a large share
  // of the DOM nodes per formula — for simple inline math more than half — and
  // the nodes are retained for the life of the document, which is exactly the
  // memory a formula-heavy document cannot use. Render HTML only and carry the
  // LaTeX source on the element instead: the visible result is identical,
  // `__kdxSelectionText()` still returns the exact LaTeX (from data-kdx-tex),
  // and `role="math"` + `aria-label` keep the formula available to assistive
  // tech. MathML's structured tree is the one thing lost; a LaTeX preview's
  // audience keeps the exact source either way.
  function escapeAttr(s) {
    return s
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  // markdown-it-texmath renders through `engine.renderToString(tex, opts)`;
  // this wrapper drops the MathML copy and stamps the source onto the root
  // `.katex` span (KaTeX's HTML output always opens with that exact tag, with
  // the display wrapper around it).
  var kdxKatexEngine = {
    renderToString: function (tex, options) {
      var opts = {};
      for (var k in options) {
        if (Object.prototype.hasOwnProperty.call(options, k)) {
          opts[k] = options[k];
        }
      }
      opts.output = "html";
      var html = window.katex.renderToString(tex, opts);
      var attrs = 'role="math" aria-label="' + escapeAttr(tex) + '" data-kdx-tex="' + escapeAttr(tex) + '"';
      return html.replace('<span class="katex"', '<span class="katex" ' + attrs);
    },
  };

  if (window.texmath && window.katex) {
    try {
      window.markdownitTeXMath = window.markdownitTeXMath || window.texmath;
      md.use(window.markdownitTeXMath, {
        engine: kdxKatexEngine,
        delimiters: "dollars",
        katexOptions: { throwOnError: false },
      });
    } catch (e) {
      // leave math disabled rather than breaking the whole preview
    }
  }

  // GitHub alerts: > [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION]
  function githubAlerts(md) {
    var ICONS = {
      note: '<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="fill:currentColor;margin-right:8px"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>',
      tip: '<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="fill:currentColor;margin-right:8px"><path d="M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z"/></svg>',
      important: '<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="fill:currentColor;margin-right:8px"><path d="M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>',
      warning: '<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="fill:currentColor;margin-right:8px"><path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>',
      caution: '<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="fill:currentColor;margin-right:8px"><path d="M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>',
    };
    var LABELS = { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" };
    var RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i;

    md.core.ruler.after("inline", "github-alerts", function (state) {
      var tokens = state.tokens;
      for (var i = 0; i < tokens.length; i++) {
        if (tokens[i].type !== "blockquote_open") {
          continue;
        }
        var para = tokens[i + 1];
        var inline = tokens[i + 2];
        if (!para || para.type !== "paragraph_open" || !inline || inline.type !== "inline") {
          continue;
        }
        var first = inline.children && inline.children[0];
        if (!first || first.type !== "text") {
          continue;
        }
        var m = RE.exec(first.content);
        if (!m) {
          continue;
        }
        var type = m[1].toLowerCase();

        tokens[i].tag = "div";
        tokens[i].attrSet("class", "markdown-alert markdown-alert-" + type);
        var depth = 0;
        for (var j = i; j < tokens.length; j++) {
          if (tokens[j].type === "blockquote_open") {
            depth++;
          } else if (tokens[j].type === "blockquote_close") {
            depth--;
            if (depth === 0) {
              tokens[j].tag = "div";
              break;
            }
          }
        }

        inline.children.shift(); // drop the [!TYPE] marker
        if (inline.children[0] && inline.children[0].type === "softbreak") {
          inline.children.shift();
        }

        var title = new state.Token("html_block", "", 0);
        title.block = true;
        title.content = '<p class="markdown-alert-title">' + ICONS[type] + LABELS[type] + "</p>";
        tokens.splice(i + 1, 0, title);
      }
    });
  }

  // GitHub-flavored task list checkboxes (adapted from markdown-it-task-lists).
  function taskLists(md) {
    md.core.ruler.after("inline", "github-task-lists", function (state) {
      var tokens = state.tokens;
      for (var i = 2; i < tokens.length; i++) {
        if (isTodoItem(tokens, i)) {
          todoify(tokens[i], state.Token);
          attrSet(tokens[i - 2], "class", "task-list-item");
          var p = parentList(tokens, i - 2);
          if (p >= 0) attrSet(tokens[p], "class", "contains-task-list");
        }
      }
    });
    function attrSet(token, name, value) {
      var idx = token.attrIndex(name);
      if (idx < 0) token.attrPush([name, value]);
      else token.attrs[idx][1] = value;
    }
    function parentList(tokens, index) {
      var target = tokens[index].level - 1;
      for (var i = index - 1; i >= 0; i--) {
        if (tokens[i].level === target) return i;
      }
      return -1;
    }
    function isTodoItem(tokens, i) {
      return (
        tokens[i].type === "inline" &&
        tokens[i - 1].type === "paragraph_open" &&
        tokens[i - 2].type === "list_item_open" &&
        /^\[[ xX]\] /.test(tokens[i].content)
      );
    }
    function todoify(token, Token) {
      var checked = /^\[[xX]\] /.test(token.content);
      var box = new Token("html_inline", "", 0);
      box.content =
        '<input class="task-list-item-checkbox"' +
        (checked ? ' checked=""' : "") +
        ' disabled="" type="checkbox"> ';
      token.children.unshift(box);
      token.children[1].content = token.children[1].content.replace(/^\[[ xX]\] /, "");
    }
  }

  var current = "";

  // Element count of the last rendered #content, reported to the host (see
  // __setMarkdown) as the page's honest DOM-weight measure. Markdown length
  // badly under-reports a formula- or code-heavy document: 700 formulas are a
  // few kB of source but ~100k DOM elements that the renderer keeps until a
  // reclaim.
  var kdxLastRenderElements = 0;

  // Leading YAML frontmatter (very first line "---" through a closing "---")
  // renders as a GitHub-style metadata table instead of an <hr> plus raw text.
  var FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?\n)?---[ \t]*(?:\r?\n|$)/;

  function frontMatterTable(src) {
    var m = FRONT_MATTER.exec(src);
    if (!m) {
      return null;
    }
    var data;
    try {
      data = window.jsyaml ? window.jsyaml.load(m[1] || "") : null;
    } catch (e) {
      return null;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return null;
    }
    var rows = "";
    Object.keys(data).forEach(function (key) {
      var v = data[key];
      var text = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      rows += "<tr><td>" + escapeHtml(key) + "</td><td>" + escapeHtml(text) + "</td></tr>";
    });
    if (!rows) {
      return null;
    }
    return { html: "<table>" + rows + "</table>\n", body: src.slice(m[0].length) };
  }

  function rerender() {
    var el = document.getElementById("content");
    if (!el) {
      return;
    }
    // #content is replaced below; a hovered descendant from the old tree must
    // not retain detached DOM or select a stale horizontal scroller.
    kdxHoveredTarget = null;
    var fm = frontMatterTable(current);
    var sourceLineOffset = fm ? current.slice(0, current.length - fm.body.length).split("\n").length - 1 : 0;
    el.innerHTML = (fm ? fm.html : "") + md.render(fm ? fm.body : current, { sourceLineOffset: sourceLineOffset });
    // A re-render rebuilds the image DOM, so the images it creates decode as a
    // consequence of the *page* re-rendering — not because the reader moved the
    // viewport. Reset the reader-moved gate here: without this, any scroll ever
    // performed in this page generation leaves the gate open, and every later
    // render (each keystroke) re-charges its own decode set against the
    // maintenance budget. A fresh page reproduces exactly that set, so charging
    // it reclaims nothing and keeps the estimate over budget — the recycle then
    // fires at the next idle moment for a document nobody is touching (see the
    // decode counter section). Decodes the reader causes by scrolling after
    // this render are charged normally.
    kdxUserMoved = false;
    applyRememberedDims();
    rebuildOutline();
    armImages();
    decorateCodeBlocks();
    kdxLastRenderElements = el.getElementsByTagName("*").length;
  }

  // Returns the element count of the DOM just built. The host's
  // runJavaScript callback reads it and charges it to the renderer-memory
  // estimate (previewwidget.cpp / noteRenderedDom), so the in-place forced GC
  // fires on the churn a formula-heavy document actually strands instead of
  // waiting for the estimate's time backstop. One round-trip, no new timer.
  window.__setMarkdown = function (text) {
    current = text;
    rerender();
    return String(kdxLastRenderElements);
  };

  // Test seam: the element count of the last render.
  window.__kdxRenderStats = function () {
    return String(kdxLastRenderElements);
  };

  window.__applyVars = function (vars) {
    var root = document.documentElement.style;
    for (var k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        root.setProperty(k, vars[k]);
      }
    }
  };

  window.__useHljsTheme = function (name) {
    var ids = ["hljs-gh", "hljs-ghd"];
    var keep = name === "github-dark" ? "hljs-ghd" : name === "github" ? "hljs-gh" : null;
    ids.forEach(function (id) {
      var e = document.getElementById(id);
      if (e) e.disabled = id !== keep;
    });
    var gen = document.getElementById("hljs-generated");
    if (gen) gen.textContent = ""; // bundled theme active, clear generated
  };

  window.__setCodeCss = function (css) {
    var ids = ["hljs-gh", "hljs-ghd"];
    ids.forEach(function (id) {
      var e = document.getElementById(id);
      if (e) e.disabled = true; // generated theme takes over
    });
    var gen = document.getElementById("hljs-generated");
    if (!gen) {
      gen = document.createElement("style");
      gen.id = "hljs-generated";
      document.head.appendChild(gen);
    }
    gen.textContent = css;
  };

  window.__setColorScheme = function (dark) {
    document.documentElement.setAttribute("data-pv-scheme", dark ? "dark" : "light");
    document.documentElement.style.setProperty("color-scheme", dark ? "dark" : "light");
  };

  // ---------------------------------------------------------------------
  // Image decode policy ("image memory mode"), mirroring Settings::ImageMode:
  //   "eager"  every image decodes as soon as it is in the document, no matter
  //            where it sits — the classic, heaviest behavior.
  //   "auto"   images carry loading="lazy" (decode as they approach the
  //            viewport). Once a document passes IMG_AUTO_ARM_AT images the
  //            far off-screen ones are additionally parked on a transparent
  //            placeholder; decoded renderer memory then stays proportional to
  //            the region around the viewport instead of the whole document.
  //   "saver"  the same machinery as auto, but always on and with a tighter
  //            keep zone (only images near the viewport ever decode, and each
  //            is released the moment it scrolls out of the zone).
  // Parking is a pure swap of the displayed resource and must never move the
  // layout: an image's real src is stashed in data-kdx and replaced with a
  // 1x1 transparent GIF, so Chromium has nothing left to decode — and the
  // decoded bitmap of an image that scrolled away is released. swapOut() only
  // parks an image whose layout box is known — it has decoded once (its
  // width/height/aspect-ratio were recorded, see recordDims) or the author
  // pinned both dimensions — so the box (and the document height) survives
  // the swap untouched. A lazy image that never decoded has no decoded memory
  // to free and no known box, so it is left alone until the browser loads it
  // near the viewport; its box appears then, exactly like on any
  // lazy-loading page, and from its first decode on it is parked the same
  // way. An IntersectionObserver whose root margin is the keep zone swaps the
  // real src back in as an image approaches the viewport and parks it again
  // once it has left. base.css adds height:auto for the modes that manage
  // images, so the recorded width/height/aspect-ratio scale like the real
  // image did (e.g. under max-width:100%).
  var imgMode = "auto";
  // Auto arms the parking machinery once a document passes this many images.
  var IMG_AUTO_ARM_AT = 12;
  // Keep-zone size as a multiple of the viewport height (per mode): images
  // within viewport +/- zone keep (or regain) their real src.
  var IMG_ZONE_FACTOR = { auto: 2.5, saver: 1.3 };
  var IMG_PLACEHOLDER =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  var imgObserver = null;
  var imgRearmTimer = null;

  function imgZonePx() {
    var f = imgMode === "saver" ? IMG_ZONE_FACTOR.saver : IMG_ZONE_FACTOR.auto;
    return Math.max(400, Math.round(window.innerHeight * f));
  }

  // Remember the image's box (from its first decode) so swapping the src to
  // the 1x1 placeholder does not collapse the layout. Author-pinned dimensions
  // are left alone (kdxSized "0"); otherwise the natural size is stored as
  // width/height attributes plus an explicit aspect ratio. The recording only
  // ever happens from a real decode (parked images ignore their load events),
  // so a parked image always has a known box when it is parked.
  function recordDims(img) {
    if ((img.dataset.kdxSized && img.dataset.kdxRemembered !== "1") || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
      return;
    }
    // Never mistake the 1x1 parking placeholder for the real image. Its load
    // event can arrive after swapIn() already restored the real src (the
    // placeholder finished decoding while the real fetch was still pending),
    // so "is parked" is not a reliable discriminator there — the decoded
    // 1x1 size is. A genuinely 1x1 image needs no box recorded anyway: its
    // box is 1x1 with or without width/height attributes.
    if (img.naturalWidth === 1 && img.naturalHeight === 1) {
      return;
    }
    // A box that came from the remembered map (see applyRememberedDims) is a
    // provisional guess for this page; the real decode is authoritative — the
    // file may have changed since the box was recorded — so it overwrites the
    // guess instead of being mistaken for author-pinned dimensions.
    var remembered = img.dataset.kdxRemembered === "1";
    if (remembered || (img.getAttribute("width") === null && img.getAttribute("height") === null)) {
      img.setAttribute("width", String(img.naturalWidth));
      img.setAttribute("height", String(img.naturalHeight));
      img.style.aspectRatio = img.naturalWidth + " / " + img.naturalHeight;
      img.dataset.kdxSized = "1";
      delete img.dataset.kdxRemembered;
    } else {
      img.dataset.kdxSized = "0";
    }
  }

  // Park an image: stash the real src and drop the 1x1 placeholder in
  // (freeing the decoded bitmap once it had one). Swapping the src must never
  // change the layout, so this only parks an image whose box is known: it has
  // decoded (naturalWidth > 0 — recordDims below fixes its size) or the
  // author pinned both width and height attributes. An image that never
  // decoded has no decoded memory to free and no known box — parking it
  // would collapse the document height below it, so it keeps its real src
  // and stays native-lazy instead.
  function swapOut(img) {
    var src = img.getAttribute("src");
    if (img.dataset.kdx || img.dataset.kdxSkip || img.dataset.kdxFailed || !src || src === IMG_PLACEHOLDER) {
      return;
    }
    if (img.naturalWidth <= 0 && !(img.hasAttribute("width") && img.hasAttribute("height"))) {
      return; // box unknown: parking would shift the document height
    }
    recordDims(img);
    img.dataset.kdx = src;
    img.removeAttribute("srcset");
    img.setAttribute("src", IMG_PLACEHOLDER);
  }

  // Bring an image back: restore the real src (the placeholder disappears; the
  // recorded box keeps the layout stable while it decodes again).
  function swapIn(img) {
    var real = img.dataset.kdx;
    if (!real) {
      return;
    }
    delete img.dataset.kdx;
    img.removeAttribute("src");
    img.setAttribute("src", real);
  }

  // ---------------------------------------------------------------------
  // Remembered image geometry (the maintenance recycle's page reload). A fresh
  // page knows nothing about image sizes — the markdown only carries the src —
  // so it lays the document out as if every image were zero-height. That is
  // why a recycle (a full reload) used to move the reader: the scroll position
  // is restored right after the fresh load, when the document is still much
  // shorter than the one it replaced, so the restore clamps to that shorter
  // height and the reader lands somewhere else (and then the layout grows
  // under them as the images decode). The host therefore captures the boxes
  // this page recorded (__kdxRecycleState) before discarding it and pushes
  // them back into the fresh page (__setImageDims); the fresh page lays out
  // exactly like the page it replaced, so the restore lands on the same
  // content. Author-pinned dimensions are never overwritten, and a set of
  // remembered dims is only a provisional box: the image's first real decode
  // on the fresh page corrects it (see recordDims).
  var rememberedDims = {};

  // The boxes known for this page, keyed by the image's real src (the parking
  // placeholder is never a key). srcset images are native-lazy only and stay
  // out of the machinery, so they are not remembered either.
  function imageGeometry() {
    var out = {};
    var imgs = document.querySelectorAll("#content img");
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.dataset.kdxSkip) {
        continue;
      }
      var src = img.dataset.kdx || img.getAttribute("src");
      if (!src || src === IMG_PLACEHOLDER) {
        continue;
      }
      // A real decode is the best source (eager mode never records boxes, and
      // it does not matter: every image there decoded by itself).
      if (img.naturalWidth > 1 && img.naturalHeight > 1) {
        out[src] = [img.naturalWidth, img.naturalHeight];
        continue;
      }
      // A parked image is on the placeholder, so only its recorded box is
      // left. "kdxSized 1" means the box was recorded from a real decode.
      if (img.dataset.kdxSized === "1") {
        var w = parseInt(img.getAttribute("width"), 10);
        var h = parseInt(img.getAttribute("height"), 10);
        if (w > 1 && h > 1) {
          out[src] = [w, h];
        }
      }
    }
    return out;
  }

  // Apply the remembered boxes to the freshly rendered DOM, before the layout
  // (and with it the restored scroll position) is decided.
  function applyRememberedDims() {
    var content = document.getElementById("content");
    if (!content) {
      return;
    }
    var imgs = content.querySelectorAll("img");
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.dataset.kdxSkip || img.hasAttribute("width") || img.hasAttribute("height")) {
        continue; // native-lazy only, or the author's own dimensions
      }
      var src = img.getAttribute("src");
      var d = src ? rememberedDims[src] : null;
      if (!d || !(d[0] > 1) || !(d[1] > 1)) {
        continue;
      }
      img.setAttribute("width", String(d[0]));
      img.setAttribute("height", String(d[1]));
      img.style.aspectRatio = d[0] + " / " + d[1];
      img.dataset.kdxSized = "1";
      img.dataset.kdxRemembered = "1";
      validateRememberedBox(img);
    }
  }

  // A remembered box is provisional: when the real resource decodes, the decode
  // is authoritative (the file may have changed since the box was recorded).
  // Managed images already validate through armImages/onImgLoad; this covers an
  // unmanaged one (few images, auto mode) as well. A parked image ignores the
  // placeholder's own 1x1 decode and keeps waiting for the real one. (A named
  // function per image, not a loop closure: the listener outlives the loop.)
  function validateRememberedBox(img) {
    img.addEventListener("load", function validateRemembered() {
      if (img.dataset.kdx) {
        return;
      }
      img.removeEventListener("load", validateRemembered);
      recordDims(img);
    });
  }

  // Host hook: the boxes this page knows, for the page that will replace it.
  window.__setImageDims = function (dims) {
    rememberedDims = dims && typeof dims === "object" ? dims : {};
  };

  // Host hook: everything the host must know before it discards this page for
  // a same-document recycle — where the reader was, and the geometry the fresh
  // page has to lay out with. Both are captured in one call on purpose: they
  // belong to one moment, and a runJavaScript callback cannot survive the
  // discard.
  window.__kdxRecycleState = function () {
    return JSON.stringify({ y: window.scrollY, dims: imageGeometry() });
  };

  function imgInZone(img) {
    var r = img.getBoundingClientRect();
    var z = imgZonePx();
    return r.bottom > -z && r.top < window.innerHeight + z;
  }

  function onImgLoad(e) {
    var img = e.target;
    // A load while the image is parked can only be the placeholder (the real
    // src is stashed in data-kdx until swapIn): there is nothing to record,
    // and the placeholder's 1x1 decode must never be mistaken for the image.
    if (img.dataset.kdx) {
      return;
    }
    recordDims(img);
    // A decode may finish after the image already scrolled out of the zone
    // (fast scrolling): release it right away instead of waiting for the
    // observer's next crossing.
    if (!imgInZone(img)) {
      swapOut(img);
    }
  }

  function onImgError(e) {
    // Leave failed images alone: no decode memory to save, and a broken-image
    // indicator is more honest than an empty placeholder. While the image is
    // parked, an error can only be an artifact of parking (the placeholder
    // never fails; an in-flight fetch of the real src may be aborted by the
    // swap) — not a verdict on the real src, which swapIn may still fetch
    // successfully from cache. Marking it failed here would strand the image
    // on the placeholder forever.
    if (e.target.dataset.kdx) {
      return;
    }
    e.target.dataset.kdxFailed = "1";
  }

  function handleImgIntersect(entries) {
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var img = entry.target;
      if (img.dataset.kdxSkip || img.dataset.kdxFailed) {
        continue;
      }
      if (entry.isIntersecting) {
        // Re-entered the keep zone: decode again.
        if (img.dataset.kdx) {
          swapIn(img);
        }
      } else if (!img.dataset.kdx) {
        // Left the keep zone: release the decoded bitmap.
        swapOut(img);
      }
    }
  }

  // (Re)apply the current mode to the rendered document. Called at the end of
  // every re-render, so it works on freshly built elements; also re-runs on
  // resize (the keep zone scales with the viewport).
  function armImages() {
    var content = document.getElementById("content");
    if (imgObserver) {
      imgObserver.disconnect();
      imgObserver = null;
    }
    if (!content) {
      return;
    }
    document.documentElement.setAttribute("data-pv-imgmode", imgMode);
    if (imgMode === "eager") {
      return; // eager mode never touches images
    }
    var imgs = content.querySelectorAll("img");
    var manage = imgMode === "saver" || imgs.length > IMG_AUTO_ARM_AT;
    var i;
    for (i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (!img.hasAttribute("loading")) {
        img.setAttribute("loading", "lazy");
      }
      if (!img.hasAttribute("decoding")) {
        img.setAttribute("decoding", "async");
      }
      if (img.dataset.kdxSkip) {
        continue;
      }
      if (img.hasAttribute("srcset")) {
        img.dataset.kdxSkip = "1"; // srcset stays native-lazy only
        continue;
      }
      if (!manage) {
        continue;
      }
      if (!img.dataset.kdxListen) {
        img.dataset.kdxListen = "1";
        img.addEventListener("load", onImgLoad);
        img.addEventListener("error", onImgError);
      }
      if (img.dataset.kdxFailed || img.dataset.kdx || !img.getAttribute("src")) {
        continue;
      }
      recordDims(img);
      if (!imgInZone(img)) {
        // Far off-screen: park it — swapOut refuses unless the box is known,
        // so an image that never decoded stays native-lazy instead of
        // collapsing the document height.
        swapOut(img);
      }
    }
    if (!manage) {
      return;
    }
    var zone = imgZonePx() + "px 0px " + imgZonePx() + "px 0px";
    imgObserver = new IntersectionObserver(handleImgIntersect, { rootMargin: zone });
    for (i = 0; i < imgs.length; i++) {
      var el = imgs[i];
      if (!el.dataset.kdxSkip && !el.dataset.kdxFailed) {
        imgObserver.observe(el);
      }
    }
  }

  function scheduleImgRearm() {
    if (imgMode === "eager" || imgRearmTimer) {
      return;
    }
    imgRearmTimer = setTimeout(function () {
      imgRearmTimer = null;
      armImages();
    }, 150);
  }
  window.addEventListener("resize", scheduleImgRearm);

  window.__setImageMode = function (mode) {
    var clean = mode === "eager" || mode === "saver" ? mode : "auto";
    document.documentElement.setAttribute("data-pv-imgmode", clean);
    if (imgMode === clean) {
      return;
    }
    imgMode = clean;
    rerender(); // re-applies the renderer rule and re-arms the images
  };

  // Export hook: the standalone HTML must always carry plain, eager images
  // (real srcs, no lazy/placeholder state, no recorded sizes), regardless of
  // the live page's image mode. Work on a detached clone so the live page is
  // untouched (nothing re-fetches or re-decodes).
  window.__serializedHtml = function () {
    var root = document.documentElement.cloneNode(true);
    var imgs = root.querySelectorAll("img");
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.dataset.kdx) {
        img.setAttribute("src", img.dataset.kdx);
      }
      if (img.dataset.kdxSrcset) {
        img.setAttribute("srcset", img.dataset.kdxSrcset);
      }
      if (img.dataset.kdxSized === "1") {
        img.removeAttribute("width");
        img.removeAttribute("height");
        img.style.removeProperty("aspect-ratio");
      }
      img.removeAttribute("loading");
      img.removeAttribute("decoding");
      img.removeAttribute("data-kdx");
      img.removeAttribute("data-kdx-srcset");
      img.removeAttribute("data-kdx-skip");
      img.removeAttribute("data-kdx-sized");
      img.removeAttribute("data-kdx-remembered");
      img.removeAttribute("data-kdx-failed");
      img.removeAttribute("data-kdx-listen");
    }
    var katexNodes = root.querySelectorAll(".katex");
    for (var k = 0; k < katexNodes.length; k++) {
      katexNodes[k].removeAttribute("data-kdx-tex");
    }
    root.removeAttribute("data-pv-imgmode");
    return root.outerHTML;
  };

  // ---------------------------------------------------------------------
  // Code-block copy button (on by default, driven by the plugin settings): a
  // small button in the corner of every <pre> copies the block's code to the
  // clipboard. The button is a real DOM node, so it is part of what
  // __serializedHtml() puts into an exported standalone .html — and the
  // exported file embeds this script, whose delegated click listener below is
  // what makes those serialized buttons work again. The flag is not
  // serialized: an export made with the button off simply contains none, and
  // this init intentionally does not decorate on load, so nothing re-adds
  // them there. Clicking copies through kdxWriteClipboard above (host bridge
  // first — the renderer's own clipboard writes need the document to hold
  // focus and, for the async API, clipboard permission, which is not given in
  // every session; the button must still copy, and Qt's clipboard always can).
  // ---------------------------------------------------------------------
  var codeCopyEnabled = true;

  // Host bridges (registered by PreviewWidget). An exported standalone .html
  // has no qt.webChannelTransport (and no registered objects), so clipboard
  // falls back to the browser APIs and directional requests simply do nothing.
  var kdxClipboard = null;
  var kdxClipboardRequested = false;
  var kdxChannel = null;
  var kdxChannelRequested = false;
  var kdxChannelCallbacks = [];

  function ensureHostChannel(ready) {
    if (kdxChannel) {
      ready(kdxChannel);
      return;
    }
    kdxChannelCallbacks.push(ready);
    if (!kdxChannelRequested && window.QWebChannel && window.qt && window.qt.webChannelTransport) {
      kdxChannelRequested = true;
      try {
        new QWebChannel(window.qt.webChannelTransport, function (channel) {
          kdxChannel = channel;
          var callbacks = kdxChannelCallbacks;
          kdxChannelCallbacks = [];
          callbacks.forEach(function (callback) {
            callback(channel);
          });
        });
      } catch (e) {
        kdxChannelRequested = false;
        kdxChannelCallbacks = [];
      }
    }
  }

  function ensureHostClipboard() {
    if (kdxClipboardRequested) {
      return kdxClipboard;
    }
    kdxClipboardRequested = true;
    ensureHostChannel(function (channel) {
      kdxClipboard = channel.objects.kdxClipboard || null;
    });
    return kdxClipboard;
  }

  function ensureHostNavigation() {
    ensureHostChannel(function (channel) {
      kdxNavigation = channel.objects.kdxNavigation || null;
      if (kdxNavigation && typeof kdxNavigation.request === "function") {
        var pending = kdxNavigationPending;
        kdxNavigationPending = [];
        pending.forEach(function (key) {
          kdxNavigation.request(key);
        });
      }
    });
    return kdxNavigation;
  }

  // The handshake is asynchronous, but it starts at page setup, long before a
  // user can click a button; this just makes sure it has started.
  ensureHostClipboard();

  // One writer for every copy path in the page (the code-block button, and —
  // through the host — Ctrl+C on a selection): the host bridge first, then the
  // browser APIs, then execCommand. Only the live preview has the bridge; an
  // exported standalone .html falls back to the browser APIs below.
  // done(ok) is optional and only the button's feedback needs it.
  function kdxWriteClipboard(text, done) {
    var host = ensureHostClipboard();
    if (host && typeof host.copy === "function") {
      host.copy(text);
      if (done) done(true);
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () {
          if (done) done(true);
        },
        function () {
          var ok = legacyCopyText(text);
          if (done) done(ok);
        }
      );
      return;
    }
    var ok = legacyCopyText(text);
    if (done) done(ok);
  }

  function decorateCodeBlocks() {
    var content = document.getElementById("content");
    if (!content) {
      return;
    }
    var pres = content.querySelectorAll("pre");
    for (var i = 0; i < pres.length; i++) {
      var pre = pres[i];
      var existing = pre.querySelector(".kdx-copy-btn");
      if (!codeCopyEnabled) {
        if (existing) {
          existing.parentNode.removeChild(existing);
        }
        continue;
      }
      if (existing) {
        continue;
      }
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "kdx-copy-btn";
      btn.textContent = "Copy";
      btn.setAttribute("aria-label", "Copy code to clipboard");
      btn.title = "Copy code to clipboard";
      pre.appendChild(btn);
    }
  }

  function legacyCopyText(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.left = "-1000px";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  function copyCodeBlock(btn) {
    var pre = btn.closest("pre");
    if (!pre) {
      return;
    }
    var code = pre.querySelector("code");
    var text = (code || pre).textContent;

    function feedback(ok) {
      btn.textContent = ok ? "Copied" : "Copy failed";
      btn.disabled = true;
      setTimeout(function () {
        btn.textContent = "Copy";
        btn.disabled = false;
      }, 1200);
    }

    kdxWriteClipboard(text, feedback);
  }

  document.addEventListener(
    "click",
    function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".kdx-copy-btn") : null;
      if (!btn || !codeCopyEnabled) {
        return;
      }
      copyCodeBlock(btn);
    },
    false
  );

  window.__setCodeCopy = function (enabled) {
    codeCopyEnabled = !!enabled;
    decorateCodeBlocks();
  };

  // ---------------------------------------------------------------------
  // Selection -> structured plain text. The host interrupts Ctrl+C /
  // Ctrl+Insert on the preview (its focus-proxy event filter, see
  // previewwidget.cpp), asks for __kdxSelectionText() and puts the result on
  // Qt's clipboard — the same reason the code button uses the bridge: the
  // renderer's own clipboard write is unreliable in embedded use. An exported
  // standalone .html keeps the browser's native Ctrl+C, which is fine there.
  //
  // The page does the text shaping because a selection is DOM, not layout:
  //   - block elements (paragraphs, headings, quotes, pre, lists, tables) are
  //     separated by a blank line; list items by a single line break; <br>
  //     is a line break
  //   - <pre> keeps its text verbatim (indentation and newlines)
  //   - <ul>/<ol> items get "- " / "N. " markers, indented two spaces per
  //     nesting level; a task-list checkbox becomes "[x] " / "[ ] "
  //   - a table becomes one line per row of "\t"-joined cells, cell-internal
  //     whitespace flattened to spaces
  //   - images are skipped; KaTeX contributes its LaTeX annotation once
  //   - interactive chrome (code copy button, outline control) is skipped
  // ---------------------------------------------------------------------
  var SELECT_SKIP = [
    ".kdx-copy-btn",
    "#kdx-outline-btn",
    "#kdx-outline-panel",
    "script",
    "style",
    "svg",
    "img",
    "video",
    "audio",
    // KaTeX's visible HTML copy would otherwise contribute the formula's
    // glyphs; the walker below reads the LaTeX source once instead. KaTeX no
    // longer builds a MathML copy (see kdxKatexEngine), but the class stays
    // skipped so an old/exported page still cannot contribute it twice.
    ".katex-html",
    ".katex-mathml",
  ].join(", ");
  var SELECT_BLOCK = {
    P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1,
    PRE: 1, TABLE: 1, UL: 1, OL: 1, DL: 1, DT: 1, DD: 1, FIGURE: 1,
    FIGCAPTION: 1, DETAILS: 1, SUMMARY: 1, SECTION: 1, ARTICLE: 1, HEADER: 1,
    FOOTER: 1, ASIDE: 1, MAIN: 1,
  };

  // Text of one text node, clipped to the selection when the node is a range
  // boundary. Boundary containers can be elements (a Range built with
  // selectNodeContents); those never match, so their whole text is taken.
  function selectedTextOf(range, node) {
    var start = node === range.startContainer ? range.startOffset : 0;
    var end = node === range.endContainer ? range.endOffset : node.data.length;
    return end > start ? node.data.slice(start, end) : "";
  }

  // Append s, first materializing any pending line breaks. The buffer is kept
  // as a plain string; "pending" is the minimum number of newlines before the
  // next content, so consecutive blocks cannot stack blank lines.
  function selPut(state, s) {
    if (state.pending) {
      selFlush(state);
    }
    if (!s) {
      return;
    }
    if (!state.pre) {
      // Inline text renders as one logical line: HTML source newlines and
      // runs of spaces collapse to a single space. A leading space is only
      // dropped mid-line (never at a line start, where it is list indent).
      s = s.replace(/\s+/g, " ");
      if (s === " " && (state.pending || !state.buf || state.buf.charAt(state.buf.length - 1) === "\n")) {
        // Whitespace between block-level siblings is source formatting, not
        // rendered text: it must not indent the next block.
        return;
      }
      if (state.buf && /[ \t]$/.test(state.buf)) {
        s = s.replace(/^[ \t]+/, "");
      }
    }
    state.buf += s;
  }

  // Append without any whitespace normalization or trimming: preformatted</
  // text (<pre>) and the generated table grid carry their own whitespace.
  function selPutRaw(state, s) {
    if (state.pending) {
      selFlush(state);
    }
    if (s) {
      state.buf += s;
    }
  }

  function selFlush(state) {
    if (state.buf) {
      state.buf = state.buf.replace(/[ \t]+$/, "");
      var have = 0;
      for (var i = state.buf.length - 1; i >= 0 && state.buf.charAt(i) === "\n"; i--) {
        have++;
      }
      while (have < state.pending) {
        state.buf += "\n";
        have++;
      }
    }
    state.pending = 0;
  }

  function selBreak(state, n) {
    if (n > state.pending) {
      state.pending = n;
    }
  }

  // One table row -> one "\t"-joined line. A cell is walked with a throwaway
  // state, then flattened: a newline inside a cell must not break the row.
  function selCellText(cell, range) {
    var state = { buf: "", pending: 0, pre: false };
    var list = { depth: 0, ordered: false, n: 0 };
    var children = cell.childNodes;
    for (var i = 0; i < children.length; i++) {
      selWalk(children[i], state, range, list);
    }
    return state.buf.replace(/[\t\n\r]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function selTable(table, state, range) {
    var lines = [];
    var rows = table.querySelectorAll("tr");
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!range.intersectsNode(row)) {
        continue;
      }
      var cells = [];
      for (var j = 0; j < row.children.length; j++) {
        var cell = row.children[j];
        if (range.intersectsNode(cell)) {
          cells.push(selCellText(cell, range));
        }
      }
      lines.push(cells.join("\t"));
    }
    selBreak(state, 1);
    selPutRaw(state, lines.join("\n"));
    selBreak(state, 1);
  }

  function selWalk(node, state, range, list) {
    if (!node || !range.intersectsNode(node)) {
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      selPut(state, selectedTextOf(range, node));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return;
    }

    var el = node;
    if (el.classList && el.classList.contains("katex")) {
      // The LaTeX source is the plain-text form of the formula. KaTeX renders
      // HTML-only now, so it lives in data-kdx-tex; the MathML annotation is
      // still read for a page that carries one. Inline math stays inline; the
      // .katex-display wrapper gets its block break below.
      var annotation = el.querySelector('annotation[encoding="application/x-tex"]');
      var source = annotation ? annotation.textContent : el.getAttribute("data-kdx-tex");
      selPut(state, source || "");
      return;
    }
    if (el.matches(SELECT_SKIP)) {
      return;
    }

    var tag = el.tagName;
    if (tag === "BR") {
      selBreak(state, 1);
      return;
    }
    if (tag === "INPUT") {
      if (el.type === "checkbox") {
        selPut(state, el.checked ? "[x] " : "[ ] ");
      }
      return;
    }
    if (tag === "PRE") {
      var wasPre = state.pre;
      state.pre = true;
      for (var p = 0; p < el.childNodes.length; p++) {
        selWalk(el.childNodes[p], state, range, list);
      }
      state.pre = wasPre;
      selBreak(state, 2);
      return;
    }
    if (tag === "TABLE") {
      selTable(el, state, range);
      selBreak(state, 2);
      return;
    }
    if (tag === "UL" || tag === "OL") {
      var nested = { depth: list.depth + 1, ordered: tag === "OL", n: 0 };
      for (var l = 0; l < el.children.length; l++) {
        selWalk(el.children[l], state, range, nested);
      }
      selBreak(state, 2);
      return;
    }
    if (tag === "LI") {
      selBreak(state, 1);
      var indent = "";
      for (var d = 1; d < list.depth; d++) {
        indent += "  ";
      }
      var marker;
      if (list.ordered) {
        list.n += 1;
        marker = list.n + ". ";
      } else {
        marker = "- ";
      }
      selPutRaw(state, indent + marker);
      for (var li = 0; li < el.childNodes.length; li++) {
        selWalk(el.childNodes[li], state, range, list);
      }
      selBreak(state, 1);
      return;
    }

    for (var c = 0; c < el.childNodes.length; c++) {
      selWalk(el.childNodes[c], state, range, list);
    }
    if (SELECT_BLOCK[tag] || (el.classList && el.classList.contains("katex-display"))) {
      selBreak(state, 2);
    }
  }

  // The current selection as plain text; "" when the selection is collapsed or
  // the page has none. Called by the host for Ctrl+C / Ctrl+Insert.
  window.__kdxSelectionText = function () {
    var selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return "";
    }
    var range = selection.getRangeAt(0);
    var root = range.commonAncestorContainer;
    if (root && root.nodeType === Node.TEXT_NODE) {
      root = root.parentNode;
    }
    if (!root) {
      return "";
    }
    var state = { buf: "", pending: 0, pre: false };
    selWalk(root, state, range, { depth: 0, ordered: false, n: 0 });
    var out = state.buf.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
    return out.replace(/^[ \t\n]+/, "").replace(/[ \t\n]+$/, "");
  };

  // ---------------------------------------------------------------------
  // Floating section outline: a round button pinned to the bottom-right of
  // the preview opens the list of headings (levels chosen in the config
  // page, H1-H5 by default); clicking an entry scrolls to that section.
  // ---------------------------------------------------------------------
  var DEFAULT_OUTLINE_LEVELS = [1, 2, 3, 4, 5];
  var outlineLevels = DEFAULT_OUTLINE_LEVELS.slice();
  var outlineBtn = null;
  var outlinePanel = null;
  var outlineList = null;
  // Null-prototype maps so a heading slug like "constructor" or "toString"
  // cannot collide with Object.prototype keys while counting duplicates.
  var outlineTakenIds = Object.create(null);

  function ensureOutlineUi() {
    if (outlineBtn) {
      return;
    }
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "kdx-outline-btn";
    btn.title = "Jump to section";
    btn.setAttribute("aria-label", "Jump to section");
    btn.setAttribute("aria-expanded", "false");
    btn.style.display = "none"; // only shown when the document has headings
    btn.innerHTML =
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm0 5a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm0 5a1 1 0 1 1 0-2 1 1 0 0 1 0 2ZM6 4.75A.75.75 0 0 1 6.75 4h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 6 4.75Zm0 5a.75.75 0 0 1 .75-.75h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 6 9.75Zm.75 4.25a.75.75 0 0 0 0 1.5h8.5a.75.75 0 0 0 0-1.5Z"/></svg>';

    var panel = document.createElement("div");
    panel.id = "kdx-outline-panel";
    panel.hidden = true;
    var list = document.createElement("ul");
    list.id = "kdx-outline-list";
    panel.appendChild(list);

    var root = document.body || document.documentElement;
    root.appendChild(btn);
    root.appendChild(panel);

    btn.addEventListener("click", function () {
      setOutlineOpen(panel.hidden);
    });
    // A click anywhere outside the control closes the panel again.
    document.addEventListener("click", function (e) {
      if (panel.hidden) {
        return;
      }
      if (panel.contains(e.target) || btn.contains(e.target)) {
        return;
      }
      setOutlineOpen(false);
    });

    outlineBtn = btn;
    outlinePanel = panel;
    outlineList = list;
  }

  function outlineHeadingText(el) {
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  // GitHub-style heading slug — the format markdown authors write fragment
  // links against ("[install](#installation)"). GitHub lowercases, drops
  // punctuation outright (an em dash vanishes, it does not become a dash)
  // while keeping letters, numbers, "_" and "-", and maps each space to one
  // hyphen without collapsing runs: "Chapter 2 — Getting Started" becomes
  // "chapter-2--getting-started". Unicode letters (e.g. Chinese headings)
  // stay; inline markup contributes its visible text ("*Notes*" -> "notes").
  function outlineSlug(text) {
    var slug = text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, "") // drop punctuation, keep words
      .trim();
    return slug.replace(/ /g, "-") || "section";
  }

  // Unique heading id, numbered like GitHub's: the first heading with a given
  // slug keeps it, the second becomes "<slug>-1", the third "<slug>-2", ...
  // The count starts past any id already in the document, so a heading with a
  // raw authored id (e.g. <h2 id="x">) never collides with one.
  function outlineUniqueId(text) {
    var base = outlineSlug(text);
    var n = outlineTakenIds[base] || (document.getElementById(base) ? 1 : 0);
    if (n === 0) {
      outlineTakenIds[base] = 1;
      return base;
    }
    var id;
    do {
      id = base + "-" + n;
      n += 1;
    } while (document.getElementById(id));
    outlineTakenIds[base] = n;
    return id;
  }

  function setOutlineOpen(open) {
    if (!outlinePanel) {
      return;
    }
    outlinePanel.hidden = !open;
    outlineBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  // (Re)start the flash animation on the heading we just landed on.
  function flashHeading(el) {
    el.classList.remove("kdx-outline-jumped");
    void el.offsetWidth;
    el.classList.add("kdx-outline-jumped");
  }

  function jumpToSection(el) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    flashHeading(el);
    setOutlineOpen(false);
  }

  function rebuildOutline() {
    ensureOutlineUi();
    // Null-prototype map: a heading slug must not collide with
    // Object.prototype keys while numbering duplicates (see the declaration).
    outlineTakenIds = Object.create(null);
    var content = document.getElementById("content");
    var items = [];
    if (content) {
      var headings = content.querySelectorAll("h1, h2, h3, h4, h5, h6");
      for (var i = 0; i < headings.length; i++) {
        var el = headings[i];
        var level = parseInt(el.tagName.charAt(1), 10);
        var text = outlineHeadingText(el);
        if (!text) {
          continue;
        }
        // Every heading carries an anchor id (kept when it already has one,
        // e.g. raw HTML) so fragment links resolve at any depth, independent
        // of which levels the outline lists; the list below filters after.
        if (!el.id) {
          el.id = outlineUniqueId(text);
        }
        if (outlineLevels.indexOf(level) < 0) {
          continue;
        }
        items.push({ el: el, level: level, text: text });
      }
    }

    outlineList.textContent = "";
    outlineBtn.style.display = items.length ? "" : "none";
    outlinePanel.hidden = true;
    if (!items.length) {
      return;
    }

    var minLevel = items[0].level;
    for (var j = 1; j < items.length; j++) {
      if (items[j].level < minLevel) {
        minLevel = items[j].level;
      }
    }
    for (var k = 0; k < items.length; k++) {
      (function (item) {
        var li = document.createElement("li");
        li.className = "kdx-outline-item";
        li.setAttribute("role", "button");
        li.setAttribute("tabindex", "0");
        li.setAttribute("data-level", String(item.level));
        li.style.paddingLeft = 8 + (item.level - minLevel) * 14 + "px";
        li.title = item.text;

        var lvl = document.createElement("span");
        lvl.className = "kdx-outline-lvl";
        lvl.textContent = "H" + item.level;
        var text = document.createElement("span");
        text.className = "kdx-outline-text";
        text.textContent = item.text;
        li.appendChild(lvl);
        li.appendChild(text);

        function activate() {
          jumpToSection(item.el);
        }
        var sourceLine = item.el.getAttribute("data-kdx-source-line");
        var sourceText = current;
        if (sourceLine !== null && window.qt && window.qt.webChannelTransport) {
          var sourceBtn = document.createElement("button");
          sourceBtn.type = "button";
          sourceBtn.className = "kdx-outline-source";
          sourceBtn.title = "Locate heading in editor";
          sourceBtn.setAttribute("aria-label", "Locate in editor: " + item.text);
          sourceBtn.textContent = "⌖";
          sourceBtn.addEventListener("click", function (e) {
            e.stopPropagation();
            ensureHostChannel(function (channel) {
              var bridge = channel.objects.kdxSourceNavigation;
              if (bridge) bridge.request(Number(sourceLine), sourceText);
            });
          });
          sourceBtn.addEventListener("keydown", function (e) { e.stopPropagation(); });
          li.appendChild(sourceBtn);
        }
        li.addEventListener("click", activate);
        li.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            activate();
          }
        });
        outlineList.appendChild(li);
      })(items[k]);
    }
  }

  // Which heading levels the outline lists (driven from the plugin settings).
  window.__setOutlineLevels = function (levels) {
    var clean = [];
    for (var i = 0; levels && i < levels.length; i++) {
      var lvl = Math.floor(Number(levels[i]));
      if (lvl >= 1 && lvl <= 6 && clean.indexOf(lvl) < 0) {
        clean.push(lvl);
      }
    }
    clean.sort(function (a, b) {
      return a - b;
    });
    outlineLevels = clean;
    rebuildOutline();
  };

  // ---------------------------------------------------------------------
  // Fragment links: scroll the preview to the section a "#slug" names.
  // ---------------------------------------------------------------------
  // A fragment reaches the page two ways: an in-page "<a href="#slug">"
  // click (the form markdown TOCs use), and — via the C++ side — a link to
  // another document ("../doc.md#slug") that was opened in the editor and
  // whose document the preview renders now. Both land here: the exact element
  // id first (a heading anchor we generated, or a raw HTML id), then a
  // tolerant heading match for slugs written against slightly different rules.
  window.__scrollToFragment = function (frag) {
    if (!frag) {
      return false;
    }
    var el = document.getElementById(frag) || headingForFragment(frag);
    if (!el) {
      return false;
    }
    el.scrollIntoView({ block: "start" }); // instant, like a native anchor
    flashHeading(el);
    return true;
  };

  // The heading a "#slug" fragment names when no element carries that exact
  // id. Comparison is case- and punctuation-insensitive (only letters and
  // digits count), so slugs produced by other markdown renderers still match;
  // repeated headings are told apart by GitHub's occurrence numbering
  // ("install", "install-1", "install-2", ...).
  function headingForFragment(frag) {
    var content = document.getElementById("content");
    if (!content) {
      return null;
    }
    var wanted = frag.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    // Null-prototype map: see the outlineTakenIds declaration.
    var seen = Object.create(null);
    var headings = content.querySelectorAll("h1, h2, h3, h4, h5, h6");
    for (var i = 0; i < headings.length; i++) {
      var text = outlineHeadingText(headings[i]);
      if (!text) {
        continue;
      }
      var base = outlineSlug(text);
      var n = (seen[base] = (seen[base] || 0) + 1);
      var id = n === 1 ? base : base + "-" + (n - 1);
      if (id.replace(/[^\p{L}\p{N}]+/gu, "") === wanted) {
        return headings[i];
      }
    }
    return null;
  }

  // In-page "#slug" clicks scroll natively when an element with that id
  // exists (Chromium's fragment navigation); only a click naming no element —
  // a heading the preview left id-less, or a foreign slug — is retried
  // through the tolerant match above. Document links ("doc.md#x") are never
  // touched here: the host opens them (see openLink).
  function onFragmentClick(e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a || e.defaultPrevented || e.button !== 0) {
      return;
    }
    var href = a.getAttribute("href");
    if (!href || href.charAt(0) !== "#") {
      return;
    }
    var frag = href.slice(1);
    if (!frag) {
      return; // "#": native scroll-to-top
    }
    try {
      frag = decodeURIComponent(frag);
    } catch (err) {
      // malformed escapes: keep the fragment as written
    }
    if (document.getElementById(frag)) {
      return; // native fragment navigation scrolls to it
    }
    if (window.__scrollToFragment(frag)) {
      e.preventDefault();
    }
  }

  // preview.js lives in <head>, so the document body does not exist yet at
  // parse time; build the control once the DOM is ready. This also makes a
  // standalone exported .html re-wire the control from the already-rendered
  // headings. The click listener needs no DOM and is attached right away.
  document.addEventListener("click", onFragmentClick, false);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      ensureOutlineUi();
      rebuildOutline();
    });
  } else {
    ensureOutlineUi();
    rebuildOutline();
  }
})();
