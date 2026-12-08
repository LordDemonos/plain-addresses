import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import path from "node:path";

const RELEASES = "https://api.github.com/repos/obsidianmd/obsidian-releases/releases";
const USER_AGENT = "plain-addresses-link-watch";

const EDITOR_WINDOW = 800;
const TOKEN_WINDOW = 1500;
const EXTERNAL_WINDOW = 800;

export function normalizeVersion(input) {
	const version = input.startsWith("v") ? input.slice(1) : input;
	if (!/^\d+\.\d+\.\d+$/.test(version)) {
		throw new Error(`Version must look like 1.15.1, got ${input}`);
	}
	return version;
}

export function parseAsar(buffer) {
	const pickleSize = buffer.readUInt32LE(4);
	const jsonSize = buffer.readUInt32LE(12);
	const header = JSON.parse(buffer.slice(16, 16 + jsonSize).toString("utf8"));
	const base = 8 + pickleSize;
	const appJs = readAsarFile(buffer, header, base, "app.js");
	const appCss = readAsarFile(buffer, header, base, "app.css");
	if (!appJs || !appCss) {
		throw new Error("Archive is missing app.js or app.css");
	}
	return { appJs, appCss };
}

export function checkHooks(appJs, appCss) {
	const passes = [];
	const notes = [];
	const failures = [];

	const editor = checkEditorListeners(appJs);
	record("editor listeners", editor, passes, failures);

	const token = checkTokenOpen(appJs);
	record("triggerClickableToken", token, passes, failures);

	const external = checkExternalClick(appJs);
	record("onExternalLinkClick", external, passes, failures);

	const css = checkCss(appCss);
	if (css.note) {
		notes.push(css.note);
	}
	record("cm-url and cm-underline", css, passes, failures);

	return { passes, notes, failures };
}

export function formatReport(version, result) {
	const lines = [`version: ${version}`];
	for (const name of result.passes) {
		lines.push(`pass: ${name}`);
	}
	for (const note of result.notes) {
		lines.push(`note: ${note}`);
	}
	for (const failure of result.failures) {
		lines.push(`fail: ${failure.name}`);
		lines.push(failure.excerpt);
	}
	return `${lines.join("\n")}\n`;
}

function record(name, check, passes, failures) {
	if (check.ok) {
		passes.push(name);
		return;
	}
	failures.push({ name, excerpt: excerpt(check.excerpt) });
}

function checkEditorListeners(appJs) {
	const pattern = /createDiv\(\s*["'][^"']*markdown-source-view[^"']*["']\s*\)/g;
	let match = pattern.exec(appJs);
	let fallback = "";
	while (match) {
		const slice = appJs.slice(match.index, match.index + EDITOR_WINDOW);
		fallback = slice;
		const calls = listenerCalls(slice);
		const click = calls.find(
			(call) =>
				call.type === "click" &&
				call.text.includes("onEditorClick") &&
				!/capture\s*:/.test(call.text)
		);
		const mousedown = calls.find(
			(call) =>
				call.type === "mousedown" &&
				call.text.includes("onEditorClick") &&
				/capture\s*:\s*(?:!0|true)/.test(call.text)
		);
		if (click && mousedown) {
			return { ok: true, excerpt: slice };
		}
		match = pattern.exec(appJs);
	}
	return { ok: false, excerpt: fallback || appJs.slice(0, EDITOR_WINDOW) };
}

function listenerCalls(slice) {
	const pattern = /addEventListener\(\s*["'](click|mousedown)["']/g;
	const calls = [];
	let match = pattern.exec(slice);
	while (match) {
		const next = slice.indexOf("addEventListener", match.index + 16);
		const end = next === -1 ? slice.length : next;
		calls.push({ type: match[1], text: slice.slice(match.index, end) });
		match = pattern.exec(slice);
	}
	return calls;
}

function checkTokenOpen(appJs) {
	return checkSlice(
		appJs,
		"triggerClickableToken",
		TOKEN_WINDOW,
		(slice) => {
			const linkAt = slice.indexOf("external-link");
			return linkAt !== -1 && slice.indexOf("window.open", linkAt) !== -1;
		}
	);
}

function checkExternalClick(appJs) {
	return checkSlice(
		appJs,
		"onExternalLinkClick",
		EXTERNAL_WINDOW,
		(slice) => slice.indexOf("window.open") !== -1
	);
}

function checkSlice(source, name, window, accept) {
	let at = source.indexOf(name);
	let fallback = "";
	while (at !== -1) {
		const slice = source.slice(at, at + name.length + window);
		fallback = slice;
		if (accept(slice)) {
			return { ok: true, excerpt: slice };
		}
		at = source.indexOf(name, at + name.length);
	}
	return { ok: false, excerpt: fallback || source.slice(0, window) };
}

function checkCss(css) {
	const hasUrl = css.includes(".cm-url");
	const hasUnderline = css.includes(".cm-underline");
	if (!hasUrl || !hasUnderline) {
		return { ok: false, excerpt: css.slice(0, 400) };
	}

	const hasColor = css.includes("--link-external-color");
	const hasDecoration = css.includes("--link-external-decoration");
	if (hasColor && hasDecoration) {
		return { ok: true, excerpt: "" };
	}

	if (cmUrlRulePaintsLink(css)) {
		return {
			ok: true,
			excerpt: "",
			note: "cm-url still sets a color and an underline, without the 1.5.12 link variables",
		};
	}

	return { ok: false, excerpt: cmUrlRule(css) || css.slice(0, 400) };
}

function cmUrlRulePaintsLink(css) {
	const body = cmUrlRule(css);
	return body.includes("color") && body.includes("text-decoration");
}

function cmUrlRule(css) {
	const at = css.indexOf(".cm-url");
	if (at === -1) {
		return "";
	}
	const open = css.indexOf("{", at);
	const close = open === -1 ? -1 : css.indexOf("}", open);
	if (open === -1 || close === -1) {
		return css.slice(at, at + 200);
	}
	return css.slice(at, close + 1);
}

function excerpt(text) {
	return text.replace(/\s+/g, " ").trim().slice(0, 240);
}

function readAsarFile(buffer, header, base, name) {
	const entry = findAsarFile(header, name, "");
	if (!entry) {
		return "";
	}
	const offset = base + Number(entry.offset);
	return buffer.slice(offset, offset + entry.size).toString("utf8");
}

function findAsarFile(node, name, nodePath) {
	if (node.files) {
		for (const [childName, child] of Object.entries(node.files)) {
			const found = findAsarFile(child, name, `${nodePath}/${childName}`);
			if (found) {
				return found;
			}
		}
		return null;
	}
	return nodePath.endsWith(`/${name}`) ? node : null;
}

async function fetchLatestVersion() {
	const response = await fetch(`${RELEASES}/latest`, { headers: requestHeaders() });
	if (!response.ok) {
		throw new Error(`Release lookup failed: ${response.status}`);
	}
	const payload = await response.json();
	return normalizeVersion(payload.tag_name);
}

async function downloadAsar(version) {
	const url = `https://github.com/obsidianmd/obsidian-releases/releases/download/v${version}/obsidian-${version}.asar.gz`;
	const response = await fetch(url, { headers: requestHeaders() });
	if (!response.ok) {
		throw new Error(`Archive download failed: ${response.status} ${url}`);
	}
	return Buffer.from(await response.arrayBuffer());
}

function requestHeaders() {
	return {
		"User-Agent": USER_AGENT,
		Accept: "application/vnd.github+json",
	};
}

function isDirectRun() {
	const entry = process.argv[1];
	if (!entry) {
		return false;
	}
	return path.resolve(entry) === fileURLToPath(import.meta.url);
}

async function main() {
	const version = process.argv[2] ? normalizeVersion(process.argv[2]) : await fetchLatestVersion();
	const gzip = await downloadAsar(version);
	const { appJs, appCss } = parseAsar(gunzipSync(gzip));
	const result = checkHooks(appJs, appCss);
	process.stdout.write(formatReport(version, result));
	process.exitCode = result.failures.length === 0 ? 0 : 1;
}

if (isDirectRun()) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 2;
	});
}
