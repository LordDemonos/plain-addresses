import { Notice, setIcon } from "obsidian";

import { webLinksClipboard } from "./match";

export function copyButtonLabel(text: string, asLink = false): string {
	if (text.includes("@")) {
		return "Copy email address";
	}
	return asLink ? "Copy as link" : "Copy link";
}

const COPIED_TO_CLIPBOARD = "Copied to your clipboard";

function eventElement(target: EventTarget | null): Element | null {
	if (target instanceof Element) {
		return target;
	}
	return target instanceof Node ? target.parentElement : null;
}

export function isCopyButtonTarget(target: EventTarget | null): boolean {
	return eventElement(target)?.closest("button.plain-addresses-copy") != null;
}

export function isForeignButtonTarget(target: EventTarget | null): boolean {
	const button = eventElement(target)?.closest("button");
	return button != null && !button.classList.contains("plain-addresses-copy");
}

export function copyPlainText(text: string): Promise<boolean> {
	const desktop = desktopClipboard();
	if (desktop) {
		try {
			desktop.writeText(text);
			return Promise.resolve(true);
		} catch {
			new Notice("Copy failed.");
			return Promise.resolve(false);
		}
	}

	const clipboard = navigator.clipboard;
	if (!clipboard) {
		new Notice("Copy failed.");
		return Promise.resolve(false);
	}
	return clipboard.writeText(text).then(() => true).catch(() => {
		new Notice("Copy failed.");
		return false;
	});
}

function desktopClipboard(): { writeText(text: string): void } | null {
	// navigator.clipboard.writeText resolves here without changing what a paste reads.
	try {
		const electron = require("electron") as {
			clipboard?: { writeText?: (text: string) => void };
		};
		const writeText = electron.clipboard?.writeText;
		if (!electron.clipboard || typeof writeText !== "function") {
			return null;
		}
		const clipboard = electron.clipboard;
		return {
			writeText(text: string) {
				writeText.call(clipboard, text);
			},
		};
	} catch {
		return null;
	}
}

export function copyVisibleText(text: string, confirm = false): Promise<boolean> {
	return copyPlainText(text).then((copied) => {
		if (copied && confirm) {
			new Notice(`Copied ${text}`);
		}
		return copied;
	});
}

export function copyWebLink(text: string, confirm = false): Promise<boolean> {
	return copyWebLinks([text]).then((copied) => {
		if (copied && confirm) {
			new Notice(`Copied ${text}`);
		}
		return copied;
	});
}

export function copyWebLinks(addresses: string[]): Promise<boolean> {
	const { plain, html } = webLinksClipboard(addresses);
	const clipboard = navigator.clipboard;
	if (!clipboard || typeof ClipboardItem === "undefined") {
		return copyPlainText(plain);
	}
	try {
		const item = new ClipboardItem({
			"text/plain": new Blob([plain], { type: "text/plain" }),
			"text/html": new Blob([html], { type: "text/html" }),
		});
		return clipboard.write([item]).then(() => true).catch(() => copyPlainText(plain));
	} catch {
		return copyPlainText(plain);
	}
}

export function createCopyButton(text: string, asLink = false, confirm = false): HTMLButtonElement {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "plain-addresses-copy";
	button.ariaLabel = copyButtonLabel(text, asLink);
	setIcon(button, "copy");

	let copiedFromPress = false;
	const copy = (): Promise<boolean> => asLink ? copyWebLink(text, confirm) : copyVisibleText(text, confirm);
	const finish = (pending: Promise<boolean>): void => {
		void pending.then((copied) => {
			if (copied && !confirm) {
				new Notice(COPIED_TO_CLIPBOARD);
			}
		});
	};

	button.addEventListener("keydown", (event) => {
		if (event.key === "Enter" || event.key === " ") {
			copiedFromPress = false;
		}
	});
	button.addEventListener("mousedown", (event) => {
		if (event.button !== 0) {
			stopButtonEvent(event);
			return;
		}
		copiedFromPress = true;
		const pending = copy();
		stopButtonEvent(event);
		finish(pending);
	});
	button.addEventListener("click", (event) => {
		const fromPress = copiedFromPress;
		copiedFromPress = false;
		stopButtonEvent(event);
		if (!fromPress) {
			finish(copy());
		}
	});
	return button;
}

function stopButtonEvent(event: MouseEvent): void {
	event.preventDefault();
	event.stopPropagation();
	event.stopImmediatePropagation();
}
