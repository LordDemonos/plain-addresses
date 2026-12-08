import assert from "node:assert/strict";

import { checkHooks } from "../scripts/check-obsidian-links.mjs";

const editor = `
i.createDiv("markdown-source-view cm-s-obsidian mod-cm6");
n.addEventListener("click",this.onEditorClick.bind(this));
n.addEventListener("mousedown",this.onEditorClick.bind(this),{capture:!0});
`;

const token = `
triggerClickableToken(e,i){if(e.type==="external-link"||e.type==="external-ref-link"){window.open(r)}}
`;

const reading = `
onExternalLinkClick=function(e,t,n){e.preventDefault();window.open(n)}
`;

const css = `
.cm-s-obsidian span.cm-url { color: var(--link-external-color); text-decoration-line: var(--link-external-decoration); }
.markdown-source-view.mod-cm6 .cm-url .cm-underline { text-decoration-line: underline; }
`;

const passingJs = `${editor}${token}${reading}`;

function failureNames(appJs, appCss) {
	return checkHooks(appJs, appCss).failures.map((failure) => failure.name);
}

assert.deepEqual(failureNames(passingJs, css), []);

assert.deepEqual(
	failureNames(passingJs.replace(editor, editor.replace(/addEventListener\("mousedown"[\s\S]*$/, "")), css),
	["editor listeners"]
);

const tokenWithoutOpen = token.replace(/window\.open\(r\)/, "return r");
const tokenGap = `${editor}${tokenWithoutOpen}${"x".repeat(1600)}${reading}`;
assert.ok(failureNames(tokenGap, css).includes("triggerClickableToken"));
assert.ok(!failureNames(tokenGap, css).includes("onExternalLinkClick"));

assert.deepEqual(
	failureNames(passingJs, css.replace(".cm-underline", ".cm-link")),
	["cm-url and cm-underline"]
);

console.log("obsidian link checks passed");
