export interface PlainAddressesSettings {
	plainEmailAddresses: boolean;
	plainWebAddresses: boolean;
	copyEmailButtons: boolean;
	copyWebButtons: boolean;
	copyWebAsLink: boolean;
	plainTextPaste: boolean;
	showCopyNotice: boolean;
	selectWholeAddress: boolean;
}

export const DEFAULT_SETTINGS: PlainAddressesSettings = {
	plainEmailAddresses: true,
	plainWebAddresses: false,
	copyEmailButtons: false,
	copyWebButtons: false,
	copyWebAsLink: false,
	plainTextPaste: false,
	showCopyNotice: true,
	selectWholeAddress: true,
};

export const NOTE_OVERRIDE_FIELDS = {
	"plain-addresses-plain-emails": "plainEmailAddresses",
	"plain-addresses-copy-emails": "copyEmailButtons",
	"plain-addresses-plain-web": "plainWebAddresses",
	"plain-addresses-copy-web": "copyWebButtons",
	"plain-addresses-copy-web-as-link": "copyWebAsLink",
	"plain-addresses-plain-paste": "plainTextPaste",
} as const satisfies Record<string, keyof PlainAddressesSettings>;

export const LEGACY_NOTE_KEYS = {
	"plain-addresses-plain-emails": "nohyperlink-plain-emails",
	"plain-addresses-copy-emails": "nohyperlink-copy-emails",
	"plain-addresses-plain-web": "nohyperlink-plain-web",
	"plain-addresses-copy-web": "nohyperlink-copy-web",
	"plain-addresses-copy-web-as-link": "nohyperlink-copy-web-as-link",
	"plain-addresses-plain-paste": "nohyperlink-plain-paste",
} as const satisfies Record<keyof typeof NOTE_OVERRIDE_FIELDS, string>;

export interface AddressKinds {
	email: boolean;
	web: boolean;
}

export interface SourceRange {
	from: number;
	to: number;
	addressFrom?: number;
	addressTo?: number;
}

const EMAIL_PATTERN = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const BARE_EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const MAILTO_TOKEN_PATTERN = /<?mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:\?[^\s<>)\]]*)?>?/gi;
const WEB_PATTERN = /\b(?:https?:\/\/[^\s<>)\]]+|www\.[^\s<>)\]]+)/g;
const EXPLICIT_MAILTO_PATTERN = /\[[^\]]+\]\(mailto:[^)]+\)/g;
const EXPLICIT_WEB_PATTERN = /\[[^\]]+\]\(https?:\/\/[^)]+\)/g;
const WIKILINK_PATTERN = /\[\[[^\]]+\]\]/g;

export function plainRangesInLine(
	lineText: string,
	lineFrom: number,
	settings: PlainAddressesSettings
): SourceRange[] {
	return addressRangesInLine(lineText, lineFrom, {
		email: settings.plainEmailAddresses,
		web: settings.plainWebAddresses,
	});
}

export function addressRangesInLine(
	lineText: string,
	lineFrom: number,
	which: AddressKinds
): SourceRange[] {
	const excluded = [
		...rangesFrom(lineText, lineFrom, EXPLICIT_MAILTO_PATTERN),
		...rangesFrom(lineText, lineFrom, EXPLICIT_WEB_PATTERN),
		...rangesFrom(lineText, lineFrom, WIKILINK_PATTERN),
	];
	const bareMarkdown = which.email ? bareMailtoMarkdownRanges(lineText, lineFrom) : [];
	const mailto = which.email
		? mailtoTokenRanges(lineText, lineFrom).filter((range) => !excluded.some((block) => contains(block, range)))
		: [];
	const found: SourceRange[] = [...bareMarkdown, ...mailto];

	if (which.email) {
		found.push(...rangesFrom(lineText, lineFrom, EMAIL_PATTERN).filter(
			(range) => !mailto.some((token) => contains(token, range))
		));
	}

	if (which.web) {
		found.push(...rangesFrom(lineText, lineFrom, WEB_PATTERN));
	}

	return mergeRanges(found.filter((range) => {
		if (bareMarkdown.some((bare) => bare.from === range.from && bare.to === range.to)) {
			return true;
		}
		return !excluded.some((block) => contains(block, range));
	}));
}

export function effectiveSettings(
	global: PlainAddressesSettings,
	frontmatter: unknown
): PlainAddressesSettings {
	const resolved: PlainAddressesSettings = { ...global };
	if (!frontmatter || typeof frontmatter !== "object") {
		return resolved;
	}

	const record = frontmatter as Record<string, unknown>;
	for (const [key, legacy] of Object.entries(LEGACY_NOTE_KEYS)) {
		const field = NOTE_OVERRIDE_FIELDS[key as keyof typeof NOTE_OVERRIDE_FIELDS];
		applyOverride(resolved, field, record[legacy]);
	}
	for (const [key, field] of Object.entries(NOTE_OVERRIDE_FIELDS)) {
		applyOverride(resolved, field, record[key]);
	}

	return resolved;
}

function applyOverride(
	resolved: PlainAddressesSettings,
	field: keyof PlainAddressesSettings,
	value: unknown
): void {
	if (typeof value === "boolean") {
		resolved[field] = value;
	}
}

export function webLinkClipboard(visible: string): { plain: string; href: string } {
	if (/^https?:\/\//i.test(visible)) {
		return { plain: visible, href: visible };
	}
	if (visible.startsWith("www.")) {
		return { plain: visible, href: `https://${visible}` };
	}
	return { plain: visible, href: visible };
}

export interface ListedRange {
	text: string;
	from: number;
	to: number;
}

export function listedAddresses(
	ranges: ListedRange[],
	selection: { from: number; to: number } | null
): string[] {
	const seen = new Set<string>();
	const listed: string[] = [];
	for (const range of ranges) {
		if (selection && (range.from >= selection.to || range.to <= selection.from)) {
			continue;
		}
		if (seen.has(range.text)) {
			continue;
		}
		seen.add(range.text);
		listed.push(range.text);
	}
	return listed;
}

export type AddressCopyKind = "email" | "web";

export function copyNotice(
	kind: AddressCopyKind,
	addresses: string[],
	showSuccess: boolean,
	scope: "cursor" | "list"
): string | null {
	if (addresses.length === 0) {
		if (scope === "cursor") {
			return kind === "email" ? "No email address here" : "No web address here";
		}
		return kind === "email" ? "No email addresses here" : "No web addresses here";
	}
	if (!showSuccess) {
		return null;
	}
	if (addresses.length === 1) {
		return `Copied ${addresses[0]}`;
	}
	const label = kind === "email" ? "email addresses" : "web addresses";
	return `Copied ${addresses.length} ${label}`;
}

export function webLinksClipboard(addresses: string[]): { plain: string; html: string } {
	const plain = addresses.join("\n");
	const html = addresses.map((address) => {
		const link = webLinkClipboard(address);
		return `<a href="${escapeHtml(link.href)}">${escapeHtml(link.plain)}</a>`;
	}).join("<br>");
	return { plain, html };
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

export function shouldTakePlainPaste(input: {
	fileCount: number;
	plain: string;
	html: string;
	uriList: string;
}): boolean {
	if (input.fileCount > 0 || input.plain.length === 0) {
		return false;
	}
	if (input.html.length === 0 && input.uriList.length === 0) {
		return false;
	}

	return addressRangesInLine(input.plain, 0, { email: true, web: true }).length > 0;
}

export function isBareMailto(href: string, text: string): boolean {
	const address = addressInMailtoHref(href);
	if (!address) {
		return false;
	}
	return visibleMailtoAddress(text) === address;
}

export function mailtoAddress(href: string, text: string): string | null {
	if (!isBareMailto(href, text)) {
		return null;
	}
	return addressInMailtoHref(href);
}

export function rewriteMailtoTokens(text: string): string {
	const excluded = [
		...rangesFrom(text, 0, EXPLICIT_MAILTO_PATTERN),
		...rangesFrom(text, 0, EXPLICIT_WEB_PATTERN),
		...rangesFrom(text, 0, WIKILINK_PATTERN),
	];
	const tokens = mailtoTokenRanges(text, 0).filter((range) => !excluded.some((block) => contains(block, range)));
	let result = text;
	for (let index = tokens.length - 1; index >= 0; index -= 1) {
		const token = tokens[index];
		if (token.addressFrom === undefined || token.addressTo === undefined) {
			continue;
		}
		const address = text.slice(token.addressFrom, token.addressTo);
		result = result.slice(0, token.from) + address + result.slice(token.to);
	}
	return result;
}

export function mailtoInsertion(input: {
	fileCount: number;
	plain: string;
	html: string;
	uriList: string;
	plainEmails: boolean;
}): string | null {
	if (!input.plainEmails || input.fileCount > 0 || !htmlAllowsMailtoRewrite(input.html)) {
		return null;
	}

	if (input.html.trim().length > 0 && !htmlIsWrapperAroundBareMailto(input.html)) {
		return null;
	}

	const rewritten = rewriteMailtoTokens(input.plain);
	if (rewritten !== input.plain) {
		return rewritten;
	}

	if (input.plain.length === 0) {
		const fromUri = soleMailtoAddress(input.uriList.trim());
		if (fromUri) {
			return fromUri;
		}
		const anchors = bareMailtoAnchors(input.html);
		if (anchors.length > 0) {
			return anchors.join("\n");
		}
		return null;
	}

	if (bareMailtoAnchors(input.html).length > 0) {
		return input.plain;
	}
	return null;
}

function addressInMailtoHref(href: string): string | null {
	if (!href.toLowerCase().startsWith("mailto:")) {
		return null;
	}
	const raw = href.slice("mailto:".length).split("?")[0];
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

function visibleMailtoAddress(text: string): string | null {
	const trimmed = text.trim();
	return soleMailtoAddress(trimmed) ?? (BARE_EMAIL_PATTERN.test(trimmed) ? trimmed : null);
}

function soleMailtoAddress(value: string): string | null {
	const ranges = mailtoTokenRanges(value, 0);
	const range = ranges[0];
	if (ranges.length !== 1 || !range || range.from !== 0 || range.to !== value.length) {
		return null;
	}
	if (range.addressFrom === undefined || range.addressTo === undefined) {
		return null;
	}
	return value.slice(range.addressFrom, range.addressTo);
}

export function isBareWeb(href: string, text: string): boolean {
	let url: URL;
	try {
		url = new URL(href);
	} catch {
		return false;
	}

	if (url.protocol !== "http:" && url.protocol !== "https:") {
		return false;
	}

	const visible = text.trim();
	if (visible === href) {
		return true;
	}

	return visible === href.replace(/^https?:\/\//i, "");
}

export function mergeRanges(ranges: SourceRange[]): SourceRange[] {
	const sorted = [...ranges].sort((a, b) => a.from - b.from || a.to - b.to);
	const merged: SourceRange[] = [];

	for (const range of sorted) {
		const last = merged[merged.length - 1];
		if (last && range.from <= last.to) {
			last.to = Math.max(last.to, range.to);
			if (last.addressFrom === undefined && range.addressFrom !== undefined && range.addressTo !== undefined) {
				last.addressFrom = range.addressFrom;
				last.addressTo = range.addressTo;
			}
			continue;
		}
		merged.push({ ...range });
	}

	return merged;
}

function rangesFrom(text: string, offset: number, pattern: RegExp): SourceRange[] {
	const regex = new RegExp(pattern.source, "g");
	const ranges: SourceRange[] = [];

	for (const match of text.matchAll(regex)) {
		if (match.index === undefined) {
			continue;
		}
		ranges.push({
			from: offset + match.index,
			to: offset + match.index + match[0].length,
		});
	}

	return ranges;
}

function contains(block: SourceRange, range: SourceRange): boolean {
	return range.from >= block.from && range.to <= block.to;
}

function bareMailtoMarkdownRanges(text: string, offset: number): SourceRange[] {
	const regex = /\[([^\]]+)\]\((mailto:[^)]+)\)/g;
	const ranges: SourceRange[] = [];
	for (const match of text.matchAll(regex)) {
		if (match.index === undefined) {
			continue;
		}
		const label = match[1] ?? "";
		const href = match[2] ?? "";
		const address = mailtoAddress(href, label);
		if (!address) {
			continue;
		}
		const addressAt = label.indexOf(address);
		if (addressAt < 0) {
			continue;
		}
		const from = offset + match.index;
		ranges.push({
			from,
			to: from + match[0].length,
			addressFrom: offset + match.index + 1 + addressAt,
			addressTo: offset + match.index + 1 + addressAt + address.length,
		});
	}
	return ranges;
}

function mailtoTokenRanges(text: string, offset: number): SourceRange[] {
	const regex = new RegExp(MAILTO_TOKEN_PATTERN.source, "gi");
	const ranges: SourceRange[] = [];
	for (const match of text.matchAll(regex)) {
		if (match.index === undefined || !match[1]) {
			continue;
		}
		const from = offset + match.index;
		const addressAt = match[0].indexOf(match[1]);
		ranges.push({
			from,
			to: from + match[0].length,
			addressFrom: from + addressAt,
			addressTo: from + addressAt + match[1].length,
		});
	}
	return ranges;
}

const RICH_HTML = /<(?:b|strong|em|i|u|ul|ol|li|h[1-6]|table|tr|td|th)\b/i;
const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

function htmlAllowsMailtoRewrite(html: string): boolean {
	if (RICH_HTML.test(html)) {
		return false;
	}
	for (const anchor of html.matchAll(new RegExp(ANCHOR.source, "gi"))) {
		const href = anchorHref(anchor[1] ?? "");
		if (!isBareMailto(href, anchorLabel(anchor[2] ?? ""))) {
			return false;
		}
	}
	return true;
}

function htmlIsWrapperAroundBareMailto(html: string): boolean {
	if (bareMailtoAnchors(html).length === 0) {
		return false;
	}
	const withoutAnchors = html.replace(new RegExp(ANCHOR.source, "gi"), "");
	const withoutWrappers = withoutAnchors
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<style[\s\S]*?<\/style>/gi, "")
		.replace(/<\/?(?:html|body|head|p|br|div|span|meta|link|font|tbody|thead)\b[^>]*>/gi, "");
	return withoutWrappers.replace(/<[^>]+>/g, "").trim().length === 0;
}

function bareMailtoAnchors(html: string): string[] {
	const found: string[] = [];
	for (const anchor of html.matchAll(new RegExp(ANCHOR.source, "gi"))) {
		const href = anchorHref(anchor[1] ?? "");
		const label = anchorLabel(anchor[2] ?? "");
		const address = addressInMailtoHref(href);
		if (address && isBareMailto(href, label)) {
			found.push(address);
		}
	}
	return found;
}

function anchorHref(attrs: string): string {
	const match = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
	return match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
}

function anchorLabel(inner: string): string {
	return inner
		.replace(/<[^>]+>/g, "")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, "\"")
		.trim();
}
