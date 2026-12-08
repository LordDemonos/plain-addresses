import assert from "node:assert/strict";

import {
	addressRangesInLine,
	DEFAULT_SETTINGS,
	copyNotice,
	isBareMailto,
	isBareWeb,
	effectiveSettings,
	listedAddresses,
	plainRangesInLine,
	mailtoInsertion,
	shouldTakePlainPaste,
	webLinkClipboard,
	webLinksClipboard,
	type AddressKinds,
	type ListedRange,
	type PlainAddressesSettings,
} from "../src/match";

const bothOn: PlainAddressesSettings = {
	plainEmailAddresses: true,
	plainWebAddresses: true,
	copyEmailButtons: false,
	copyWebButtons: false,
	copyWebAsLink: false,
	plainTextPaste: false,
	showCopyNotice: true,
	selectWholeAddress: true,
};

const emailAndWeb: AddressKinds = { email: true, web: true };

function texts(line: string, settings: PlainAddressesSettings = DEFAULT_SETTINGS): string[] {
	return plainRangesInLine(line, 0, settings).map((range) => line.slice(range.from, range.to));
}

assert.deepEqual(texts("Write name@domain.com today"), ["name@domain.com"]);
assert.deepEqual(texts("Ping @mention about it"), []);
assert.deepEqual(texts("Use [write me](mailto:name@domain.com) please"), []);
assert.deepEqual(texts("Code spans are filtered later: `name@domain.com`"), ["name@domain.com"]);
assert.deepEqual(texts("See [[name@domain.com]] later"), []);
assert.deepEqual(
	texts("Open https://example.com now", { ...DEFAULT_SETTINGS, plainWebAddresses: true }),
	["https://example.com"]
);
assert.deepEqual(texts("Open https://example.com now"), []);
assert.deepEqual(
	texts("Keep [label](https://example.com) linked", bothOn),
	[]
);
assert.deepEqual(
	texts("Mail name@domain.com and https://example.com", bothOn),
	["name@domain.com", "https://example.com"]
);
assert.deepEqual(texts("Check www.example.com here", bothOn), ["www.example.com"]);
assert.deepEqual(texts("Keep [label](http://www.example.com) linked", bothOn), []);

assert.equal(isBareMailto("mailto:name@domain.com", "name@domain.com"), true);
assert.equal(isBareMailto("mailto:name@domain.com?subject=Hi", "name@domain.com"), true);
assert.equal(isBareMailto("mailto:name%40domain.com", "name@domain.com"), true);
assert.equal(isBareMailto("mailto:name@domain.com", "write me"), false);
assert.equal(isBareMailto("mailto:name@domain.com", "mailto:name@domain.com"), true);
assert.equal(isBareMailto("mailto:name@domain.com", "<mailto:name@domain.com>"), true);
assert.equal(isBareMailto("mailto:name@domain.com?subject=Hi", "mailto:name@domain.com?subject=Hi"), true);
assert.equal(isBareMailto("mailto:jane@example.com", "Jane Doe"), false);
assert.equal(isBareWeb("https://example.com", "https://example.com"), true);
assert.equal(isBareWeb("https://www.example.com", "www.example.com"), true);
assert.equal(isBareWeb("https://example.com", "label"), false);
assert.equal(isBareWeb("mailto:name@domain.com", "name@domain.com"), false);
assert.equal(isBareWeb("/local", "/local"), false);

function addressTexts(line: string, which: AddressKinds = emailAndWeb): string[] {
	return addressRangesInLine(line, 0, which).map((range) => line.slice(range.from, range.to));
}

assert.deepEqual(addressTexts("Write name@domain.com today", { email: true, web: false }), ["name@domain.com"]);
assert.deepEqual(addressTexts("Open https://example.com now", { email: false, web: true }), ["https://example.com"]);
assert.deepEqual(addressTexts("Check www.example.com here"), ["www.example.com"]);
assert.deepEqual(addressTexts("Use [write me](mailto:name@domain.com) please"), []);
assert.deepEqual(addressTexts("Keep [label](https://example.com) linked"), []);
assert.deepEqual(addressTexts("Keep [[Some note]] linked"), []);
assert.deepEqual(addressTexts("Ping @someone here"), []);

function copiedAddress(line: string, which: AddressKinds = emailAndWeb): string[] {
	return addressRangesInLine(line, 0, which).map((range) => line.slice(range.addressFrom ?? range.from, range.addressTo ?? range.to));
}

assert.deepEqual(copiedAddress("mailto:name@domain.com"), ["name@domain.com"]);
assert.deepEqual(copiedAddress("<mailto:name@domain.com>"), ["name@domain.com"]);
assert.deepEqual(copiedAddress("mailto:name@domain.com?subject=Hi"), ["name@domain.com"]);
assert.deepEqual(copiedAddress("Use [Jane Doe](mailto:jane@example.com) please"), []);
assert.deepEqual(copiedAddress("[write me](mailto:name@domain.com)"), []);
assert.deepEqual(copiedAddress("[Name@Domain.com](mailto:name@domain.com)"), []);

const shaped = "[name@domain.com](mailto:name@domain.com)";
const shapedRanges = addressRangesInLine(shaped, 0, { email: true, web: false });
assert.equal(shapedRanges.length, 1);
assert.equal(shaped.slice(shapedRanges[0].from, shapedRanges[0].to), shaped);
assert.equal(shaped.slice(shapedRanges[0].addressFrom, shapedRanges[0].addressTo), "name@domain.com");
assert.deepEqual(copiedAddress("[name@domain.com](mailto:name@domain.com?subject=Hi)"), ["name@domain.com"]);
assert.deepEqual(copiedAddress("[name@domain.com](mailto:name%40domain.com)"), ["name@domain.com"]);

const mailtoLabel = "[mailto:name@domain.com](mailto:name@domain.com)";
const mailtoLabelRanges = addressRangesInLine(mailtoLabel, 0, { email: true, web: false });
assert.equal(mailtoLabelRanges.length, 1);
assert.equal(mailtoLabel.slice(mailtoLabelRanges[0].from, mailtoLabelRanges[0].to), mailtoLabel);
assert.equal(mailtoLabel.slice(mailtoLabelRanges[0].addressFrom, mailtoLabelRanges[0].addressTo), "name@domain.com");
assert.ok((mailtoLabelRanges[0].addressFrom ?? 0) > mailtoLabelRanges[0].from);

const mixedLine = "a [name@domain.com](mailto:name@domain.com) b name@domain.com";
assert.equal(addressRangesInLine(mixedLine, 0, emailAndWeb).length, 2);
assert.deepEqual(copiedAddress(mixedLine), ["name@domain.com", "name@domain.com"]);
assert.deepEqual(addressTexts(shaped, { email: false, web: true }), []);

const mailtoToken = addressRangesInLine("mailto:name@domain.com", 0, { email: true, web: false })[0];
assert.equal("mailto:name@domain.com".slice(mailtoToken.from, mailtoToken.to), "mailto:name@domain.com");

const paste = { fileCount: 0, html: "", uriList: "", plainEmails: true };
assert.equal(mailtoInsertion({ ...paste, plain: "See mailto:name@domain.com today" }), "See name@domain.com today");
assert.equal(mailtoInsertion({ ...paste, plain: "See [Jane Doe](mailto:jane@example.com) and mailto:name@domain.com today" }), "See [Jane Doe](mailto:jane@example.com) and name@domain.com today");
assert.equal(mailtoInsertion({ ...paste, plain: "[name@domain.com](mailto:name@domain.com)" }), null);
assert.equal(mailtoInsertion({ ...paste, plain: "", uriList: "mailto:name@domain.com" }), "name@domain.com");
assert.equal(mailtoInsertion({ ...paste, plain: "", html: '<a href="mailto:name@domain.com">mailto:name@domain.com</a>' }), "name@domain.com");
assert.equal(mailtoInsertion({ ...paste, plain: "name@domain.com", html: '<a href="mailto:name@domain.com">name@domain.com</a>' }), "name@domain.com");
assert.equal(mailtoInsertion({ ...paste, plain: "mailto:jane@example.com", html: '<a href="mailto:jane@example.com">Jane Doe</a>' }), null);
assert.equal(mailtoInsertion({ ...paste, plain: "mailto:name@domain.com", html: "<b>mailto:name@domain.com</b>" }), null);
assert.equal(mailtoInsertion({ ...paste, plain: "mailto:name@domain.com", plainEmails: false }), null);

assert.equal(shouldTakePlainPaste({ fileCount: 1, plain: "See name@domain.com today", html: "<p>x</p>", uriList: "" }), false);
assert.equal(shouldTakePlainPaste({ fileCount: 0, plain: "", html: "<p>x</p>", uriList: "" }), false);
assert.equal(shouldTakePlainPaste({ fileCount: 0, plain: "See name@domain.com today", html: "<p>x</p>", uriList: "" }), true);
assert.equal(shouldTakePlainPaste({ fileCount: 0, plain: "Check www.example.com here", html: "", uriList: "http://www.example.com" }), true);
assert.equal(shouldTakePlainPaste({ fileCount: 0, plain: "No address here", html: "<p>x</p>", uriList: "" }), false);
assert.equal(shouldTakePlainPaste({ fileCount: 0, plain: "Ping @someone here", html: "<p>x</p>", uriList: "" }), false);

assert.deepEqual(effectiveSettings(DEFAULT_SETTINGS, null), DEFAULT_SETTINGS);
assert.equal(effectiveSettings(DEFAULT_SETTINGS, { "plain-addresses-copy-emails": true }).copyEmailButtons, true);
assert.equal(effectiveSettings(DEFAULT_SETTINGS, { "plain-addresses-plain-emails": "yes" }).plainEmailAddresses, true);
assert.equal(effectiveSettings(DEFAULT_SETTINGS, { "nohyperlink-copy-emails": true }).copyEmailButtons, true);
assert.equal(effectiveSettings(DEFAULT_SETTINGS, { "other-key": false }).plainWebAddresses, false);
const emailsStayPlain = effectiveSettings(
	{ ...DEFAULT_SETTINGS, plainEmailAddresses: true, plainWebAddresses: true },
	{ "plain-addresses-plain-web": false }
);
assert.equal(emailsStayPlain.plainEmailAddresses, true);
assert.equal(emailsStayPlain.plainWebAddresses, false);

assert.deepEqual(webLinkClipboard("https://example.com"), { plain: "https://example.com", href: "https://example.com" });
assert.deepEqual(webLinkClipboard("www.example.com"), { plain: "www.example.com", href: "https://www.example.com" });

function collected(line: string, which: AddressKinds): ListedRange[] {
	return addressRangesInLine(line, 0, which).map((range) => ({
		text: line.slice(range.from, range.to),
		from: range.from,
		to: range.to,
	}));
}

const mixed = "name@domain.com https://example.com name@domain.com company@domain.com";
assert.deepEqual(listedAddresses(collected(mixed, { email: true, web: false }), null), ["name@domain.com", "company@domain.com"]);
assert.deepEqual(listedAddresses(collected(mixed, { email: false, web: true }), null), ["https://example.com"]);
const company = collected(mixed, { email: true, web: false }).find((range) => range.text === "company@domain.com");
assert.ok(company);
assert.deepEqual(listedAddresses(collected(mixed, { email: true, web: false }), company), ["company@domain.com"]);

assert.equal(copyNotice("email", ["name@domain.com"], true, "list"), "Copied name@domain.com");
assert.equal(copyNotice("web", ["https://example.com", "www.example.com"], true, "list"), "Copied 2 web addresses");
assert.equal(copyNotice("email", ["name@domain.com"], false, "list"), null);
assert.equal(copyNotice("email", [], false, "list"), "No email addresses here");
assert.equal(copyNotice("web", [], false, "cursor"), "No web address here");

const links = webLinksClipboard(["https://example.com", "www.example.com"]);
assert.equal(links.plain, "https://example.com\nwww.example.com");
assert.equal(links.html, '<a href="https://example.com">https://example.com</a><br><a href="https://www.example.com">www.example.com</a>');

console.log("match tests passed");
