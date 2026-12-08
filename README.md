# Plain Addresses

Plain Addresses shows email addresses as normal text in Live Preview, Source mode, and Reading view. Clicking one does not open mail. Ctrl or Cmd-click still does. A copy button can copy `name@domain.com`.

Bare web addresses can be treated the same way. That setting is off until you turn it on. A link you wrote with your own label stays a link. The note file is not rewritten.

Forked from [Plain Links Tools](https://github.com/soheidon/Plain-Links-Tools) by Sohei Ide. The license is MIT, copyright Sohei Ide, in [`LICENSE`](LICENSE).

## What it changes on screen

An address looks like the rest of the note: body color, no underline, and a text cursor. The characters in the file stay where they are. The plugin draws over them.

These are shown as the address, and a copy copies only `name@domain.com`:

- `name@domain.com`
- `mailto:name@domain.com`
- `<mailto:name@domain.com>`
- `mailto:name@domain.com?subject=Hi`
- `[name@domain.com](mailto:name@domain.com)`
- `[name@domain.com](mailto:name@domain.com?subject=Hi)`
- `[mailto:name@domain.com](mailto:name@domain.com)`
- `[name@domain.com](mailto:name%40domain.com)`

The last group is what Obsidian writes when a copied email link is pasted. The visible text of the link is the address, and the destination is `mailto:` plus that address. Plain Addresses hides the brackets and the destination and shows the address. Older notes that already contain that Markdown are covered. They do not have to be edited.

The match is case-sensitive. `[Name@Domain.com](mailto:name@domain.com)` stays a link because the label and the address differ.

With **Show as plain text** on for web addresses, the same kind of overlay applies to a bare `https://example.com`, `http://example.com`, or `www.example.com`.

## What stays a link

- `[write me](mailto:name@domain.com)`
- `[Jane Doe](mailto:jane@example.com)`
- `[label](https://example.com)`
- `[[Some note]]`
- an `@mention` such as `@someone`
- a domain with no scheme and no `www.`, such as `example.com`

In the editor, an address inside inline code, a fenced code block, a comment, or frontmatter is left in that formatting. Reading view follows the rendered link: if the visible text is the address, it becomes plain text there too.

A plain click and a middle click on a plain address do not open it. Ctrl or Cmd-click still opens the mailto or the web address. For an email, Alt+Enter and the right-click **Open** menu still open it.

## Copy

The copy button is off until you turn it on. It sits after the address. For an email it copies `name@domain.com`. For a web address it copies the address you see, unless **Copy as a link** is on.

**Copy as a link** applies to web addresses only, and only when that copy button is on. The clipboard then carries the address as plain text and an HTML link. Pasting into a mail message or a document can produce a link. Pasting into a plain text box pastes the address.

**Show what was copied** is on by default. One address shows `Copied name@domain.com`. Several show a count. When this is off, the copy button says `Copied to your clipboard`. A failed copy says `Copy failed.`

**Select the whole address** is on by default. Double-click an address to select all of it, then copy with Ctrl or Cmd+C. A single click still places the cursor.

Right-click an address for **Copy email address**, **Copy link**, or **Copy as link**, matching the address and the web setting.

Commands, from the command palette:

| Command | What it copies |
| --- | --- |
| Plain Addresses: Copy email addresses | Each email address in the note, once. If text is selected, only addresses that overlap the selection. |
| Plain Addresses: Copy web addresses | The same, for web addresses. |
| Plain Addresses: Copy this email address | The email address at the cursor. |
| Plain Addresses: Copy this web address | The web address at the cursor. |

Several addresses are copied as separate lines. Open a note first. If the cursor is not on an address, the command says so.

Copy has been checked in the desktop app. Mobile has not been tested.

## Paste

Showing emails as plain text also changes some new pastes. Pasting `mailto:name@domain.com` inserts `name@domain.com`. A labeled link such as `[Jane Doe](mailto:jane@example.com)` is pasted as you copied it. Pasting the Markdown `[name@domain.com](mailto:name@domain.com)` does not rewrite that line. It is shown as plain text by the overlay instead.

**Keep pasted addresses as plain text** is off by default. When it is on, a paste that came with HTML or a URI list, and whose plain text contains an address, is written as that plain text. Bold, lists, and other formatting in that paste are dropped. A paste that is only plain text is not taken over by this switch. A paste that includes files is left to Obsidian.

This switch does not edit text that is already in the note.

## Settings

Open Settings, then Community plugins, then Plain Addresses.

| Setting | Default | |
| --- | --- | --- |
| Emails: Show as plain text | On | `name@domain.com`, a `mailto:` token, and a mailto link whose label is that address. |
| Emails: Copy button | Off | Button after the address. Copies `name@domain.com`. |
| Web addresses: Show as plain text | Off | Bare `http://`, `https://`, and `www.` addresses. |
| Web addresses: Copy button | Off | Button after the web address. |
| Web addresses: Copy as a link | Off | Web copy includes an HTML link. Requires the web copy button. |
| Pasting: Keep pasted addresses as plain text | Off | Web-page pastes that contain an address are written as plain text. |
| Copying: Show what was copied | On | The notice names the address, or the count. |
| Copying: Select the whole address | On | Double-click selects the address. |

## One note

Run **Plain Addresses: This note** with a Markdown note open, or choose that item in the file menu. Each behavior can follow the global setting, or be on or off for that note. Saving writes properties:

- `plain-addresses-plain-emails`
- `plain-addresses-copy-emails`
- `plain-addresses-plain-web`
- `plain-addresses-copy-web`
- `plain-addresses-copy-web-as-link`
- `plain-addresses-plain-paste`

A missing property uses the global setting. **Show what was copied** and **Select the whole address** are global only.

Older notes may still have `nohyperlink-plain-emails` and the other `nohyperlink-*` names. Those are still read. Saving **This note** removes the old name and writes the `plain-addresses-*` property.

## Install

This plugin is not in the community directory yet. To use a local copy, build or take a release, then copy these three files into `VaultFolder/.obsidian/plugins/plain-addresses/`:

- `main.js`
- `manifest.json`
- `styles.css`

Enable Plain Addresses under Settings, Community plugins. Reload the plugin after you replace `main.js`.

## Build

```text
npm install
npm run build
```

`npm run build` typechecks `src/` and writes `main.js`. `npm run dev` rebuilds while you edit.

How Obsidian builds these links, and what to check when an app update breaks the overlay, is in [docs/how-obsidian-links-work.md](docs/how-obsidian-links-work.md).

A daily GitHub Action runs `scripts/check-obsidian-links.mjs` against the public Obsidian desktop archive. If a hook this overlay depends on has moved, it opens an issue labeled `obsidian-link-watch`. The same check can be run by hand from the Actions tab.
