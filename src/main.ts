import { App, Editor, MarkdownView, Menu, Modal, Notice, Plugin, PluginSettingTab, Setting, TFile, editorInfoField } from "obsidian";
import type { MarkdownFileInfo } from "obsidian";
import type { EditorView } from "@codemirror/view";

import { copyButtonLabel, copyPlainText, copyVisibleText, copyWebLink, copyWebLinks, createCopyButton, isCopyButtonTarget, isForeignButtonTarget } from "./copy";
import {
	addressesInDocument,
	bareAddressAt,
	editorViewFromTarget,
	createPlainTextExtensions,
	isSuppressedAt,
} from "./editor";
import {
	DEFAULT_SETTINGS,
	LEGACY_NOTE_KEYS,
	NOTE_OVERRIDE_FIELDS,
	copyNotice,
	effectiveSettings,
	isBareWeb,
	listedAddresses,
	mailtoAddress,
	mailtoInsertion,
	rewriteMailtoTokens,
	shouldTakePlainPaste,
	type AddressCopyKind,
	type PlainAddressesSettings,
} from "./match";

export default class PlainAddressesPlugin extends Plugin {
	settings: PlainAddressesSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new PlainAddressesSettingTab(this.app, this));
		this.registerPlainTextPostProcessor();
		this.registerEditorExtension(createPlainTextExtensions((view) => this.settingsForView(view)));
		this.addCommand({
			id: "copy-email-addresses",
			name: "Copy email addresses",
			callback: () => {
				void this.copyListedAddresses("email");
			},
		});
		this.addCommand({
			id: "copy-web-addresses",
			name: "Copy web addresses",
			callback: () => {
				void this.copyListedAddresses("web");
			},
		});
		this.addCommand({
			id: "copy-this-email-address",
			name: "Copy this email address",
			callback: () => {
				void this.copyAddressAtCursor("email");
			},
		});
		this.addCommand({
			id: "copy-this-web-address",
			name: "Copy this web address",
			callback: () => {
				void this.copyAddressAtCursor("web");
			},
		});
		this.addCommand({
			id: "this-note",
			name: "This note",
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!(file instanceof TFile) || file.extension !== "md") {
					return false;
				}
				if (!checking) {
					new NoteExceptionModal(this.app, this, file).open();
				}
				return true;
			},
		});
		this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
			if (!(file instanceof TFile) || file.extension !== "md") {
				return;
			}
			menu.addItem((item) => {
				item.setTitle("Plain Addresses: This note").onClick(() => {
					new NoteExceptionModal(this.app, this, file).open();
				});
			});
		}));
		this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
			this.addCopyMenuItem(menu, editor, info);
		}));
		this.registerEvent(this.app.workspace.on("editor-paste", (event, editor, info) => {
			this.onEditorPaste(event, editor, info);
		}));

		// Left click opens from the bubble listener on .markdown-source-view.
		// Capture on document runs first. Left mousedown is not cancelled, so the caret can enter the address.
		// Middle click opens from capture mousedown, so button 1 on a plain address is cancelled here.
		this.registerDomEvent(document, "click", this.onEditorPointer, {
			capture: true,
		});
		this.registerDomEvent(document, "mousedown", this.onMiddleClick, {
			capture: true,
		});
		this.registerEvent(this.app.metadataCache.on("changed", () => {
			this.refreshAllMarkdownViews();
		}));
	}

	async loadSettings(): Promise<void> {
		const stored = (await this.loadData()) as StoredSettings | null;
		const data = stored ?? {};
		const legacyCopy = data.copyButtons === true && data.copyEmailButtons === undefined && data.copyWebButtons === undefined;
		this.settings = {
			plainEmailAddresses: data.plainEmailAddresses ?? DEFAULT_SETTINGS.plainEmailAddresses,
			plainWebAddresses: data.plainWebAddresses ?? DEFAULT_SETTINGS.plainWebAddresses,
			copyEmailButtons: data.copyEmailButtons ?? (legacyCopy || DEFAULT_SETTINGS.copyEmailButtons),
			copyWebButtons: data.copyWebButtons ?? (legacyCopy || DEFAULT_SETTINGS.copyWebButtons),
			copyWebAsLink: data.copyWebAsLink ?? DEFAULT_SETTINGS.copyWebAsLink,
			plainTextPaste: data.plainTextPaste ?? DEFAULT_SETTINGS.plainTextPaste,
			showCopyNotice: data.showCopyNotice ?? DEFAULT_SETTINGS.showCopyNotice,
			selectWholeAddress: data.selectWholeAddress ?? DEFAULT_SETTINGS.selectWholeAddress,
		};
	}

	settingsForView(view: EditorView): PlainAddressesSettings {
		let file: TFile | null = null;
		try {
			file = view.state.field(editorInfoField, false)?.file ?? null;
		} catch {
			file = null;
		}
		return this.settingsForFile(file);
	}

	settingsForFile(file: TFile | null): PlainAddressesSettings {
		const frontmatter = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
		return effectiveSettings(this.settings, frontmatter);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	refreshAllMarkdownViews(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (!(leaf.view instanceof MarkdownView)) {
				return;
			}

			const markdownView = leaf.view;
			markdownView.previewMode?.rerender(true);

			const editor = markdownView.editor as { cm?: EditorView };
			editor.cm?.dispatch({});
		});
	}

	private onEditorPointer = (event: MouseEvent): void => {
		if (event.button !== 0 || event.ctrlKey || event.metaKey) {
			return;
		}

		// The button is drawn at the end of the address. A coordinate hit test
		// treats that click as a click on the address and would cancel it
		// before the button's own listener can copy.
		if (isCopyButtonTarget(event.target) || isForeignButtonTarget(event.target)) {
			return;
		}

		const view = editorViewFromTarget(event.target);
		if (!view) {
			return;
		}

		const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
		if (pos == null || !isSuppressedAt(view, pos, this.settingsForView(view))) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
	};

	private onMiddleClick = (event: MouseEvent): void => {
		if (event.button !== 1 || event.ctrlKey || event.metaKey) {
			return;
		}

		if (isForeignButtonTarget(event.target)) {
			return;
		}

		if (isCopyButtonTarget(event.target)) {
			event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation();
			return;
		}

		const view = editorViewFromTarget(event.target);
		if (!view) {
			return;
		}

		const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
		if (pos == null || !isSuppressedAt(view, pos, this.settingsForView(view))) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
	};

	private async copyListedAddresses(kind: AddressCopyKind): Promise<void> {
		const markdown = this.app.workspace.getActiveViewOfType(MarkdownView);
		const view = activeEditor(markdown);
		if (!view) {
			new Notice("Open the note to copy addresses.");
			return;
		}

		const selection = view.state.selection.main;
		const chosen = selection.from === selection.to ? null : { from: selection.from, to: selection.to };
		const addresses = listedAddresses(
			addressesInDocument(view, { email: kind === "email", web: kind === "web" }),
			chosen
		);
		const message = copyNotice(kind, addresses, this.settings.showCopyNotice, "list");
		if (addresses.length === 0) {
			if (message) {
				new Notice(message);
			}
			return;
		}

		const asLink = kind === "web" && this.settingsForView(view).copyWebAsLink;
		const copied = asLink ? await copyWebLinks(addresses) : await copyPlainText(addresses.join("\n"));
		if (copied && message) {
			new Notice(message);
		}
	}

	private async copyAddressAtCursor(kind: AddressCopyKind): Promise<void> {
		const markdown = this.app.workspace.getActiveViewOfType(MarkdownView);
		const view = activeEditor(markdown);
		if (!view) {
			new Notice("Open the note to copy addresses.");
			return;
		}

		const text = bareAddressAt(view, view.state.selection.main.head);
		const matches = kind === "email" ? text?.includes("@") === true : text != null && !text.includes("@");
		if (!text || !matches) {
			const message = copyNotice(kind, [], false, "cursor");
			if (message) {
				new Notice(message);
			}
			return;
		}

		const asLink = kind === "web" && this.settingsForView(view).copyWebAsLink;
		if (asLink) {
			await copyWebLink(text, this.settings.showCopyNotice);
			return;
		}
		await copyVisibleText(text, this.settings.showCopyNotice);
	}

	private addCopyMenuItem(menu: Menu, editor: Editor, info: MarkdownFileInfo): void {
		const view = (editor as { cm?: EditorView }).cm;
		if (!view) {
			return;
		}

		const text = bareAddressAt(view, editor.posToOffset(editor.getCursor()));
		if (!text) {
			return;
		}

		const asLink = this.settingsForFile(info.file).copyWebAsLink && !text.includes("@");
		menu.addItem((item) => {
			item.setTitle(copyButtonLabel(text, asLink)).onClick(() => {
				void (asLink ? copyWebLink(text, this.settings.showCopyNotice) : copyVisibleText(text, this.settings.showCopyNotice));
			});
		});
	}

	private onEditorPaste(event: ClipboardEvent, editor: Editor, info: MarkdownFileInfo): void {
		const settings = this.settingsForFile(info.file);
		const data = event.clipboardData;
		if (!data) {
			return;
		}

		const plain = data.getData("text/plain");
		const html = data.getData("text/html");
		const uriList = data.getData("text/uri-list");
		const fileCount = data.files?.length ?? 0;
		const mailto = mailtoInsertion({
			fileCount,
			plain,
			html,
			uriList,
			plainEmails: settings.plainEmailAddresses,
		});
		if (mailto !== null) {
			event.preventDefault();
			editor.replaceSelection(mailto);
			return;
		}

		if (!settings.plainTextPaste || !shouldTakePlainPaste({ fileCount, plain, html, uriList })) {
			return;
		}

		event.preventDefault();
		editor.replaceSelection(settings.plainEmailAddresses ? rewriteMailtoTokens(plain) : plain);
	}

	private registerPlainTextPostProcessor(): void {
		this.registerMarkdownPostProcessor((element, ctx) => {
			const settings = effectiveSettings(this.settings, ctx.frontmatter);
			const links = Array.from(
				element.querySelectorAll<HTMLAnchorElement>("a.external-link")
			);

			for (const link of links) {
				const href = link.getAttribute("href") ?? "";
				const text = link.textContent ?? "";
				const emailAddress = mailtoAddress(href, text);
				const stripEmail = settings.plainEmailAddresses && emailAddress !== null;
				const stripWeb = settings.plainWebAddresses && isBareWeb(href, text);

				const visible = emailAddress ?? text.trim();
				const copyEmail = settings.copyEmailButtons && emailAddress !== null;
				const copyWeb = settings.copyWebButtons && isBareWeb(href, text);
				const asLink = copyWeb && settings.copyWebAsLink;

				if (stripEmail || stripWeb) {
					const span = plainTextSpan(visible, href);
					const alreadyCopied = link.nextElementSibling?.classList.contains("plain-addresses-copy") === true;
					link.replaceWith(span);
					if (!alreadyCopied && (copyEmail || copyWeb)) {
						span.after(createCopyButton(visible, asLink, this.settings.showCopyNotice));
					}
					continue;
				}

				if (!copyEmail && !copyWeb) {
					continue;
				}
				if (link.nextElementSibling?.classList.contains("plain-addresses-copy")) {
					continue;
				}
				link.after(createCopyButton(visible, asLink, this.settings.showCopyNotice));
			}
		});
	}
}

function plainTextSpan(text: string, href: string): HTMLSpanElement {
	const span = document.createElement("span");
	span.textContent = text;
	span.className = "plain-addresses-plain";
	span.addEventListener("click", (event) => {
		if (event.button !== 0 || (!event.ctrlKey && !event.metaKey)) {
			return;
		}
		event.preventDefault();
		window.open(href);
	});
	return span;
}

class PlainAddressesSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: PlainAddressesPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Emails")
			.setDesc("Bare addresses such as name@domain.com. Right-click one to copy it.")
			.setHeading();
		this.addToggle(
			containerEl,
			"Show as plain text",
			"The address looks like normal text. Clicking it does not open mail. Middle-click does not open it either. Ctrl or Cmd-click still opens it. Alt+Enter and the right-click Open menu still open it.",
			this.plugin.settings.plainEmailAddresses,
			async (value) => {
				this.plugin.settings.plainEmailAddresses = value;
			}
		);
		this.addToggle(
			containerEl,
			"Copy button",
			"A copy button appears after the address. It copies name@domain.com. This works when the address is plain text and when it is still a link.",
			this.plugin.settings.copyEmailButtons,
			async (value) => {
				this.plugin.settings.copyEmailButtons = value;
			}
		);

		new Setting(containerEl)
			.setName("Web addresses")
			.setDesc("Bare addresses such as https://example.com and www.example.com. A labeled link such as [label](https://example.com) and a wikilink stay links. Right-click a bare address to copy it.")
			.setHeading();
		this.addToggle(
			containerEl,
			"Show as plain text",
			"The address looks like normal text. Clicking it does not open the browser. Middle-click does not open it either. Ctrl or Cmd-click still opens it.",
			this.plugin.settings.plainWebAddresses,
			async (value) => {
				this.plugin.settings.plainWebAddresses = value;
			}
		);
		this.addToggle(
			containerEl,
			"Copy button",
			"A copy button appears after the address. It copies the address you see. This works when the address is plain text and when it is still a link.",
			this.plugin.settings.copyWebButtons,
			async (value) => {
				this.plugin.settings.copyWebButtons = value;
			}
		);
		this.addToggle(
			containerEl,
			"Copy as a link",
			"The copy button copies a link. Pasting it into an email or a document makes a link you can click. Pasting it into a plain text box still pastes the address. This applies when the copy button is on.",
			this.plugin.settings.copyWebAsLink,
			async (value) => {
				this.plugin.settings.copyWebAsLink = value;
			}
		);

		new Setting(containerEl)
			.setName("Pasting")
			.setDesc("This changes what is written into the note when you paste. It does not change text that is already there.")
			.setHeading();
		this.addToggle(
			containerEl,
			"Keep pasted addresses as plain text",
			"When a paste from a web page includes an email address or a bare web address, the note receives the plain text of that paste. Bold, lists, and other formatting in that paste are not kept.",
			this.plugin.settings.plainTextPaste,
			async (value) => {
				this.plugin.settings.plainTextPaste = value;
			}
		);

		new Setting(containerEl)
			.setName("Copying")
			.setDesc("These apply to email addresses and web addresses.")
			.setHeading();
		this.addToggle(
			containerEl,
			"Show what was copied",
			"After you copy, a short message shows the address. When you copy several, it shows how many. The copy button still says Copied to your clipboard when this is off. You still see Copy failed. when a copy does not work.",
			this.plugin.settings.showCopyNotice,
			async (value) => {
				this.plugin.settings.showCopyNotice = value;
			}
		);
		this.addToggle(
			containerEl,
			"Select the whole address",
			"Double-click an email address or a web address to select all of it, such as name@domain.com or https://example.com. You can then copy it with Ctrl or Cmd+C. A single click still places the cursor.",
			this.plugin.settings.selectWholeAddress,
			async (value) => {
				this.plugin.settings.selectWholeAddress = value;
			}
		);
		containerEl.createEl("p", {
			text: "Copy email addresses and Copy web addresses copy the whole note, or only what is selected. Each address is copied once. Copy this email address and Copy this web address copy the address at the cursor.",
		});

		containerEl.createEl("p", {
			text: "One note can differ from these settings. Open the note and run the command Plain Addresses: This note.",
		});
	}

	private addToggle(
		containerEl: HTMLElement,
		name: string,
		description: string,
		value: boolean,
		assign: (value: boolean) => Promise<void>
	): void {
		new Setting(containerEl)
			.setName(name)
			.setDesc(description)
			.addToggle((toggle) =>
				toggle.setValue(value).onChange(async (next) => {
					await assign(next);
					await this.plugin.saveSettings();
					this.plugin.refreshAllMarkdownViews();
				})
			);
	}
}

interface StoredSettings {
	plainEmailAddresses?: boolean;
	plainWebAddresses?: boolean;
	copyButtons?: boolean;
	copyEmailButtons?: boolean;
	copyWebButtons?: boolean;
	copyWebAsLink?: boolean;
	plainTextPaste?: boolean;
	showCopyNotice?: boolean;
	selectWholeAddress?: boolean;
}

function activeEditor(view: MarkdownView | null): EditorView | null {
	const editor = view?.editor as { cm?: EditorView } | undefined;
	return editor?.cm ?? null;
}

const NOTE_ROWS: Array<{ section: string; name: string; key: keyof typeof NOTE_OVERRIDE_FIELDS }> = [
	{ section: "Emails", name: "Show as plain text", key: "plain-addresses-plain-emails" },
	{ section: "Emails", name: "Copy button", key: "plain-addresses-copy-emails" },
	{ section: "Web addresses", name: "Show as plain text", key: "plain-addresses-plain-web" },
	{ section: "Web addresses", name: "Copy button", key: "plain-addresses-copy-web" },
	{ section: "Web addresses", name: "Copy as a link", key: "plain-addresses-copy-web-as-link" },
	{ section: "Pasting", name: "Keep pasted addresses as plain text", key: "plain-addresses-plain-paste" },
];

type NoteChoice = "same" | "on" | "off";

class NoteExceptionModal extends Modal {
	private readonly choices = new Map<string, NoteChoice>();

	constructor(app: App, private readonly plugin: PlainAddressesPlugin, private readonly file: TFile) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", { text: "This note" });
		const frontmatter = this.app.metadataCache.getFileCache(this.file)?.frontmatter;
		let section = "";

		for (const row of NOTE_ROWS) {
			if (row.section !== section) {
				new Setting(contentEl).setName(row.section).setHeading();
				section = row.section;
			}
			const current = choiceFor(frontmatter, row.key);
			this.choices.set(row.key, current);
			new Setting(contentEl).setName(row.name).addDropdown((dropdown) => {
				dropdown
					.addOption("same", "Same as settings")
					.addOption("on", "On for this note")
					.addOption("off", "Off for this note")
					.setValue(current)
					.onChange((value) => {
						if (value === "same" || value === "on" || value === "off") {
							this.choices.set(row.key, value);
						}
					});
			});
		}

		new Setting(contentEl).addButton((button) => {
			button.setButtonText("Save").setCta().onClick(() => {
				void this.save();
			});
		});
	}

	private async save(): Promise<void> {
		await this.app.fileManager.processFrontMatter(this.file, (frontmatter) => {
			for (const row of NOTE_ROWS) {
				const choice = this.choices.get(row.key) ?? "same";
				delete frontmatter[LEGACY_NOTE_KEYS[row.key]];
				switch (choice) {
					case "same":
						delete frontmatter[row.key];
						break;
					case "on":
						frontmatter[row.key] = true;
						break;
					case "off":
						frontmatter[row.key] = false;
						break;
					default: {
						const unexpected: never = choice;
						throw new Error(`Unexpected note choice ${String(unexpected)}`);
					}
				}
			}
		});
		this.plugin.refreshAllMarkdownViews();
		this.close();
	}
}

function choiceFor(frontmatter: unknown, key: keyof typeof NOTE_OVERRIDE_FIELDS): NoteChoice {
	if (!frontmatter || typeof frontmatter !== "object") {
		return "same";
	}
	const record = frontmatter as Record<string, unknown>;
	const value = record[key] ?? record[LEGACY_NOTE_KEYS[key]];
	if (value === true) {
		return "on";
	}
	if (value === false) {
		return "off";
	}
	return "same";
}
