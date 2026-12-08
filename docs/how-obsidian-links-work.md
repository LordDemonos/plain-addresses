# How Obsidian 1.5.12 links bare addresses

Checked against the local Windows install only: `Obsidian.exe` file version 1.5.12.0. The plugin code is `resources/obsidian.asar`, `app.js` and `app.css`. Class names below were read from that build and then confirmed in a note. Do not assume they survive an upgrade.

Desktop only. Nothing here was checked on mobile.

## What is stored

Typing or pasting plain text stores the characters. `name@domain.com` and `https://example.com` are not rewritten into Markdown links. This plugin does not change the file either. It only changes how an open note is drawn and which clicks follow a link.

HTML paste is a separate path and is out of scope. In `clipboardManager.handleDataTransfer`, if the clipboard has `text/html` and the vault setting `autoConvertHtml` is on, Obsidian parses the HTML and runs it through its HTML-to-Markdown converter (`yb(...)`, Turndown is bundled). An HTML `<a href="mailto:...">` can become `[label](mailto:...)` in the file. A `text/uri-list` that differs from `text/plain` becomes `[plain](uri)`. There is no paste handler in this plugin.

## How a bare address becomes a link

```mermaid
flowchart TD
  fileText[Plain characters in the note]
  remarkEmail[remark gfm autolink module 4937]
  remarkUrl[url token in the same parser]
  readingA["Reading view: a.external-link"]
  editorToken[Editor syntax token whose type contains url]
  editorClick[markdown-source-view click listener]
  fileText --> remarkEmail
  fileText --> remarkUrl
  remarkEmail --> readingA
  remarkUrl --> readingA
  remarkEmail --> editorToken
  remarkUrl --> editorToken
  editorToken --> editorClick
```

### Reading view

The Markdown parser is the bundled remark-style parser in `app.js`.

- Bare email: module `4937` (`notInLink`, `options.gfm`). It scans a local part, requires `@` (code 64), requires a dot in the domain, and emits `{type:"link", url:"mailto:"+address, children: tokenize(address)}`.
- Angle-bracket autolinks: module `2768`. `<name@domain.com>` and `<https://...>` also become `link` nodes. `<mailto:...>` strips a leading `mailto:` before display, then the url is `mailto:` plus the address.
- A rehype-style transformer visits every `a` with no class and sets `className` to `external-link`, `target` `_blank`, `rel` `noopener`. If `href` is not equal to the first text child, it also sets `aria-label` to the href. Bare emails hit that branch because the visible text is `name@domain.com` and the href is `mailto:name@domain.com`. Labeled links such as `[write me](mailto:name@domain.com)` also get `aria-label`. `aria-label` does not tell them apart.
- Wikilinks are `a.internal-link`, not `a.external-link`.
- Activation is a delegated **click** (button 0 or 1) on `a.external-link`, then `onExternalLinkClick`: `preventDefault()`, then `window.open(href)`. For a bare email that href is already `mailto:...`. When the modifier is the boolean `true`, the target argument is `""`. When it is a string such as `"tab"`, that string is the target.

### Editor (Live Preview and Source mode)

`getClickableTokenAt` walks the line's syntax tree. A token whose type contains `url` becomes `{type:"external-link", text, start, end}`. If the token text passes `Ht`, `text` is rewritten to `mailto:` plus the address. Otherwise, if it has no scheme matched by `/^([a-z0-9+.-]+):/`, `text` is `https://` plus the token. `Ht` is `Rt.test`, and `Rt` is the email regex immediately above `function Ht` in `app.js`. `Bt` is a separate `new URL` check used by properties and menus, not by this editor token.

The visible link is not an `<a>` in Source mode. It is a highlight span. In Live Preview the same address is wrapped in an anchor widget whose `href` is `#`. The open still goes through `window.open` on the token text, not through that `href`.

`app.css`:

- `.cm-s-obsidian span.cm-url` sets `color: var(--link-external-color)` and `text-decoration-line: var(--link-external-decoration)`.
- `.markdown-source-view.mod-cm6 .cm-url .cm-underline` sets the underline and `cursor: var(--cursor-link)`.
- Hover variants use `--link-external-color-hover`. There is no separate dark-theme rule. Both themes go through those variables.

Live Preview link rendering (around the `hmd-barelink` check): a token with class `hmd-barelink` is not collapsed. Explicit link URL and formatting marks are hidden, and the label stays as `cm-link`. A click on a bare address lands on the `url` token. A click on `[label](url)` lands on the label.

Listeners are registered on `div.markdown-source-view.cm-s-obsidian.mod-cm6`, the parent of the CodeMirror view, not on `contentDOM`:

- `click` in the bubble phase: `onEditorClick`
- `mousedown` in the **capture** phase: the same `onEditorClick`

On desktop, `onEditorClick` only follows a link when the event is `click` and button 0, or `mousedown` and button 1. A left click does not open on `mousedown`.

Once inside that function, Source mode follows only when `Ww.isModEvent` is true (Ctrl or Cmd, or middle button). Live Preview follows a plain left click. The target must sit under `.cm-underline` and then `.cm-url` or `.cm-link` (or the node itself has `.external-link`). Then `triggerClickableToken(token, isModEvent)` runs and `preventDefault()` is called.

`triggerClickableToken` for `external-link` calls `window.open(token.text)`. Token text is `mailto:name@domain.com` or the http(s) URL. Modifier `true` uses target `"tab"`. Modifier `false` uses `window.open(url)` with one argument. For `internal-link` it waits 100ms, then calls `app.workspace.openLinkText`. A test that samples the open immediately will miss the wikilink.

Keyboard is not blocked by the click overlay, because the token still exists:

- `editor:follow-link`, Alt+Enter, calls `triggerClickableToken(token, false)`
- `editor:open-link-in-new-leaf`, Mod+Enter, passes `"tab"`
- Context menu on an `external-link` token still offers Open

Properties view is a different widget (`metadata-link` / `onClickEvent`) and is out of scope. Frontmatter in the note body is excluded by the syntax-node check. An email stored as a property can still open.

## What this install actually draws

Default dark theme. Body text computed to `rgb(218, 218, 218)` (`--text-normal` is `#dadada`). Link color computed to `rgb(166, 138, 249)`. Code computed to `rgb(179, 179, 179)`.

Email setting on, web setting off, unless a line says otherwise.

### Live Preview

Bare email, plain click does not open, caret still moves into the address:

```text
div.cm-line
  span.cm-url
    a.cm-underline          href="#"
      span.plain-addresses-plain
```

Color `rgb(218, 218, 218)`, `text-decoration-line: none`, `cursor: text`, on the span, the anchor, and the `span.cm-url`.

Bare `https://example.com` with the web setting off, and the same shape for `www.example.com`:

```text
div.cm-line
  span.cm-url
    a.cm-underline          href="#"
```

Color `rgb(166, 138, 249)`, underline, `cursor: pointer` on the anchor. Plain click calls `window.open`. The editor token for `www.example.com` is opened as `https://www.example.com/` because the token has no scheme and `getClickableTokenAt` prefixes `https://`.

`[write me](mailto:name@domain.com)` and `[label](https://example.com)`:

```text
div.cm-line
  span.cm-link
    a.cm-underline          href="#"
```

`[[Some note]]`:

```text
div.cm-line
  span.cm-hmd-internal-link
    a.cm-underline          href="#"
```

Plain click calls `workspace.openLinkText("Some note")` after 100ms. `@someone` is a text node directly in `div.cm-line`, body color, no link classes.

With the web setting on, bare `https://example.com` and `www.example.com` use the same nesting as the bare email: `span.plain-addresses-plain` inside `a.cm-underline` inside `span.cm-url`, body color, no underline, `cursor: text`. Plain click does not open them.

### Source mode

Bare email:

```text
div.cm-line
  span.cm-url
    span.plain-addresses-plain
```

Body color, no underline, `cursor: text`. There is no anchor. Plain click does not open. Ctrl-click calls `window.open("mailto:name@domain.com")`.

Bare `https://example.com` and `www.example.com` with the web setting off are `span.cm-url` directly in the line: link color, underline. Source mode does not follow a plain click. Ctrl-click does. That is Obsidian, not this plugin. With the web setting on, those spans contain `span.plain-addresses-plain` and use body color with no underline. Plain click and the overlay both leave them closed.

Other source tokens for the same address, left alone:

- Frontmatter value: `span.cm-hmd-frontmatter`
- The destination of `[write me](mailto:name@domain.com)`: `span.cm-string.cm-url`
- Inline code: `span.cm-inline-code`
- Fenced block: `span.cm-hmd-codeblock` inside `div.HyperMD-codeblock`

### Reading view

Bare email with the email setting on:

```text
p
  span.plain-addresses-plain
```

Body color, no decoration, `cursor: text`, no `href`. Plain click does not open. Ctrl-click calls `window.open` with the original `mailto:` href. That listener is on the span, because the anchor is gone. See the fix below.

With the email setting off, the same text is `a.external-link`, `href="mailto:name@domain.com"`, link color, underline, `cursor: pointer`.

Bare URL with the web setting off: `a.external-link`, `href` and text both `https://example.com`.

`www.example.com` with the web setting off: `a.external-link`, text `www.example.com`, `href="http://www.example.com"`. Reading view uses `http`, not the `https` prefix the editor token uses. With the web setting on, both become `span.plain-addresses-plain` and a plain click does not open them.

`[write me](mailto:name@domain.com)` and `[label](https://example.com)` stay `a.external-link`. `[[Some note]]` stays `a.internal-link` with `href="Some note"`.

Inline code and the fenced block stay `code`. The rendered YAML block stays `pre.frontmatter code`. The properties widget is separate and still linked:

```text
div.metadata-property
  div.metadata-property-value
    div.metadata-link
      div.metadata-link-inner.external-link
```

That widget is out of scope. An email in a property can still open.

## The fix

One shared range finder, two matchers, two settings. Persisted with `loadData` / `saveData`. Shown in a `PluginSettingTab`. No ribbon.

- `plainEmailAddresses`, default on. Bare addresses render as normal text. Ctrl or Cmd-click still opens them. Alt+Enter and the right-click Open menu still follow the address.
- `plainWebAddresses`, default off. Bare `http://`, `https://`, and `www.` addresses render as normal text. Labeled Markdown links and wikilinks stay links.

Email matcher: `\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b`. A dotted domain is required, so `@someone` does not match. This is the same shape module 4937 and `Ht` link.

Web matcher: `\b(?:https?:\/\/[^\s<>)\]]+|www\.[^\s<>)\]]+)`. `www.` is included because this build already makes `www.example.com` an `external-link`. `example.com` with no scheme and no `www.` is not a link here, and it is not matched.

Exclusions, both matchers:

- Syntax node name contains `code`, `frontmatter`, or `comment`.
- The match sits inside an explicit link on that line: `\[[^\]]+\]\(mailto:[^)]+\)`, `\[[^\]]+\]\(https?:\/\/[^)]+\)`, or a wikilink `\[[^\]]+\]\]`. The label of `[write me](mailto:...)` is not the address, so it stays a link.
- There is no file-wide set of labels. One labeled link whose label happens to be an address does not suppress other copies. A labeled link whose own label is exactly the address is unlinked in Reading view, because the visible text equals the address. That case is accepted.

Editor:

- `Decoration.mark` on those ranges, class `plain-addresses-plain`, only while the matching setting is on. Rebuilt when the doc, the viewport, or either setting changes.
- A capture-phase `click` listener on `document`. It runs before the bubble `click` on `.markdown-source-view`. If button is 0, Ctrl and Meta are both false, and the position is a suppressed range, it calls `preventDefault`, `stopPropagation`, and `stopImmediatePropagation`. Ctrl or Cmd returns immediately, so `onEditorClick` still sees `Ww.isModEvent` and `triggerClickableToken` still calls `window.open`.
- `mousedown` is not cancelled. On 1.5.12 a left click opens from `click`, not from `mousedown`. Cancelling `mousedown` also stops the caret from landing in the address. Middle-click is button 1 and is left alone.
- A CodeMirror `click` handler uses the same predicate, so a build that only listens on `contentDOM` is still covered. It does not listen for `mousedown`, for the same caret reason.
- `editor:follow-link` and the context menu are not unregistered.

Reading view, synchronous, no `cachedRead`:

- `registerMarkdownPostProcessor` queries `a.external-link` on the element it was given.
- Email setting on: replace the anchor when `href` starts with `mailto:` and the trimmed text equals the address after `mailto:` (decode URI, strip a `?query`). `[write me](mailto:name@domain.com)` fails that test and stays.
- Web setting on: replace when the protocol is `http:` or `https:` and the text is the href, or the href without the scheme. That second check is what catches `www.example.com` rendered as `http://www.example.com`.
- Replacement node: `span.plain-addresses-plain` with the same text. Removing the anchor removes the delegated click and the external-link icon. The span has its own click listener: a plain click does nothing, and Ctrl or Cmd-click calls `window.open(href)`.

Stylesheet, both themes, because the colors are variables:

- `.cm-url:has(.plain-addresses-plain)` and its `.cm-underline`, plus `.plain-addresses-plain` itself when the mark wraps the url span. `color: var(--text-normal) !important`, no text-decoration, no border, no box-shadow, `cursor: text !important`.
- The Live Preview nesting this build actually uses is the `:has()` form: the mark sits inside `a.cm-underline` inside `span.cm-url`. The wrapping form is kept in case a decoration lands outside that span.
- Reading-view span: `color: var(--text-normal)`, no decoration, `cursor: text`, no external-link background image.

Toggling a setting calls `previewMode.rerender(true)` and `editor.cm.dispatch({})` on every open `MarkdownView`. The view plugin compares both booleans. No restart.

## Checked on 1.5.12

Email on, web off, then web on, then email off with web on, then both off. Live Preview, Source mode, and Reading view.

- `name@domain.com` in a sentence uses body color and no underline while the email setting is on. Plain click does not open a mail client. Turning the setting off restores the mailto link without a restart.
- Ctrl-click still opens `mailto:name@domain.com`. In the editor that is Obsidian's `triggerClickableToken` with target `"tab"`. In Reading view it is the span listener, one-argument `window.open`.
- `[write me](mailto:name@domain.com)`, `[label](https://example.com)`, and `[[Some note]]` still open in every combination.
- With the web setting off, `https://example.com` and `www.example.com` still open. With it on, both use body color, no underline, and a plain click does not open them. The email setting does not change that, and the web setting does not change the email.
- Inline code, a fenced block, and the frontmatter line in the editor stay in their own classes and are not marked `plain-addresses-plain`.
- `@someone` is not marked and is not a link.
- In Source mode a plain click never opens a link, including labeled ones. Ctrl-click does. That matches `Ww.isModEvent`.

## When this breaks

- Addresses still look like links, click does nothing: `.cm-url` or `.cm-underline` was renamed, or the mark is no longer inside `.cm-url`. Look at `app.css` for `--link-external-color` and at the span classes in Live Preview. Point the stylesheet at the new class. On 1.5.12 the mark is inside `span.cm-url`, and in Live Preview there is an `a.cm-underline` between them. A child with `text-decoration: none` does not remove an ancestor underline, so the parent has to be restyled.
- Plain click still opens mail or the browser: the opener moved. On 1.5.12 it is `onEditorClick` on `.markdown-source-view` (`click` for the left button, capture `mousedown` for the middle button) and, in Reading view, `click` on `a.external-link` then `window.open`. Search `app.js` for `triggerClickableToken` and `onExternalLinkClick`. Move the capture listener to whatever fires first. If a later build follows a left click from `mousedown`, cancel that event too. Cancelling left `mousedown` on 1.5.12 was tried and reverted: the link does not open from that event, and `preventDefault` there keeps the caret out of the address.
- Reading view still shows an anchor: the post processor ran before the `a` existed, or the node is no longer `a.external-link`. Inspect the preview DOM. Replace whatever node has the `mailto:` or `http(s)` href. The properties widget is `div.metadata-link`, not `a.external-link`, and this plugin does not touch it.
- A bare address is not detected, or a labeled link is: the parser token no longer contains `url`, or the explicit-link regex no longer matches the source. Compare the line text with module 4937's shape and with `Ht`. If `www.` stops being a link, drop it from the web matcher. If a schemeless domain such as `example.com` starts being a link, add it only after checking both views.
- Ctrl-click stops working: the capture listener is cancelling modified clicks. It must return immediately when `ctrlKey` or `metaKey` is set. In Reading view the span listener is the only Ctrl-click path, because the anchor has been removed.

A daily GitHub Actions workflow, `.github/workflows/obsidian-link-watch.yml`, runs `scripts/check-obsidian-links.mjs` against the public Obsidian desktop archive. An issue labeled `obsidian-link-watch` means one of these hooks moved. The archive check does not prove a click still opens. The manual matrix above is the confirmation.

On the local Obsidian 1.15.1 install, with copy buttons on and the plain-text settings off, the Live Preview button for `name@domain.com` and for `https://example.com` is `button.plain-addresses-copy` on `div.cm-line`. It comes after `span.cm-url`, and its previous sibling is `img.cm-widgetBuffer`. It is not inside `span.cm-underline`. In this build that underline is a span. Clicking the button copies the visible text and does not open the address.

Middle-click is a separate document capture `mousedown`. It runs only for button 1, with Ctrl and Cmd up, and only when the point is inside a bare address whose plain-text setting is on. It then cancels the event. Left `mousedown` is left alone so the caret can still enter the address. `shouldTakePlainPaste` decides a paste. It returns false when the clipboard has files, when `text/plain` is empty, when both `text/html` and `text/uri-list` are empty, or when the plain text has no bare address. Otherwise the paste handler writes that whole plain string and drops the rest of the clipboard. A clipboard that is only `text/plain` is not intercepted.

A note can override each behavior with one checkbox property: `plain-addresses-plain-emails`, `plain-addresses-copy-emails`, `plain-addresses-plain-web`, `plain-addresses-copy-web`, `plain-addresses-copy-web-as-link`, or `plain-addresses-plain-paste`. A missing property uses the global setting. The command Plain Addresses: This note writes only the properties that differ. When Copy as a link is on, the web copy button and the Copy as link menu item write the visible address as `text/plain` and an anchor as `text/html`. The href is the address when it already starts with `http://` or `https://`. A `www.` address uses `https://` plus the visible address. The email copy still writes only the bare address. A mailto whose visible text is the address, or mailto: plus that address, is shown, copied, and pasted as the bare address when emails are plain, and a labeled link stays a link.

Copy email addresses and Copy web addresses copy the bare addresses in the note, or only those that overlap the selection, once each. Copy this email address and Copy this web address use the cursor. A success can show a notice such as Copied name@domain.com, or a count when several were copied. Double-click selects the whole bare address so Ctrl or Cmd+C can copy it. A single click still places the cursor.
