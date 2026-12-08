import { syntaxTree } from "@codemirror/language";
import { EditorSelection, Prec, RangeSetBuilder } from "@codemirror/state";
import {
	Decoration,
	type DecorationSet,
	EditorView,
	ViewPlugin,
	type ViewUpdate,
	WidgetType,
} from "@codemirror/view";
import type { Extension } from "@codemirror/state";

import { createCopyButton, isCopyButtonTarget, isForeignButtonTarget } from "./copy";
import {
	addressRangesInLine,
	mergeRanges,
	type AddressKinds,
	type ListedRange,
	type PlainAddressesSettings,
	type SourceRange,
} from "./match";

const PLAIN_MARK = Decoration.mark({ class: "plain-addresses-plain" });
const HIDE_SCHEME = Decoration.replace({});

export function createPlainTextExtensions(
	getSettings: (view: EditorView) => PlainAddressesSettings
): Extension[] {
	return [
		Prec.highest(createPlainTextViewPlugin(getSettings)),
		Prec.highest(createPlainTextClickHandler(getSettings)),
	];
}

export function isSuppressedAt(
	view: EditorView,
	pos: number,
	settings: PlainAddressesSettings
): boolean {
	const docLength = view.state.doc.length;
	const clamped = Math.max(0, Math.min(pos, docLength));
	const line = view.state.doc.lineAt(clamped);

	return addressRangesInLine(line.text, line.from, {
		email: settings.plainEmailAddresses,
		web: settings.plainWebAddresses,
	}).some((range) => {
		if (pos < range.from || pos > range.to) {
			return false;
		}
		return !isInExcludedSyntax(view, range.from);
	});
}

export function bareAddressAt(view: EditorView, pos: number): string | null {
	const range = bareRangeAt(view, pos);
	if (!range) {
		return null;
	}
	return view.state.doc.sliceString(range.from, range.to);
}

export function bareRangeAt(view: EditorView, pos: number): SourceRange | null {
	const docLength = view.state.doc.length;
	const clamped = Math.max(0, Math.min(pos, docLength));
	const line = view.state.doc.lineAt(clamped);
	const range = addressRangesInLine(line.text, line.from, { email: true, web: true }).find(
		(item) => clamped >= item.from && clamped <= item.to
	);

	if (!range || isInExcludedSyntax(view, range.from)) {
		return null;
	}

	const shown = addressSpan(range);
	return { from: shown.from, to: shown.to };
}

export function addressesInDocument(view: EditorView, which: AddressKinds): ListedRange[] {
	const collected: ListedRange[] = [];
	const doc = view.state.doc;
	for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
		const line = doc.line(lineNumber);
		for (const range of addressRangesInLine(line.text, line.from, which)) {
			if (isInExcludedSyntax(view, range.from)) {
				continue;
			}
			const shown = addressSpan(range);
			collected.push({
				text: doc.sliceString(shown.from, shown.to),
				from: range.from,
				to: range.to,
			});
		}
	}
	return collected;
}

export function editorViewFromTarget(target: EventTarget | null): EditorView | null {
	const element = target instanceof HTMLElement
		? target
		: target instanceof Node
			? target.parentElement
			: null;

	if (!element?.closest(".markdown-source-view")) {
		return null;
	}

	try {
		return EditorView.findFromDOM(element);
	} catch {
		return null;
	}
}

function createPlainTextViewPlugin(getSettings: (view: EditorView) => PlainAddressesSettings) {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			private signature: string;

			constructor(view: EditorView) {
				this.signature = settingsSignature(getSettings(view));
				this.decorations = buildDecorations(view, getSettings(view));
			}

			update(update: ViewUpdate) {
				const next = settingsSignature(getSettings(update.view));
				if (
					update.docChanged ||
					update.viewportChanged ||
					next !== this.signature
				) {
					this.signature = next;
					this.decorations = buildDecorations(update.view, getSettings(update.view));
				}
			}
		},
		{
			decorations: (value) => value.decorations,
		}
	);
}

function createPlainTextClickHandler(getSettings: (view: EditorView) => PlainAddressesSettings) {
	const suppress = (event: MouseEvent, view: EditorView): boolean => {
		if (isCopyButtonTarget(event.target) || isForeignButtonTarget(event.target) || !isPlainLeftClick(event)) {
			return false;
		}

		const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
		if (pos == null || !isSuppressedAt(view, pos, getSettings(view))) {
			return false;
		}

		event.preventDefault();
		event.stopPropagation();
		return true;
	};

	const selectWhole = (event: MouseEvent, view: EditorView): boolean => {
		if (!getSettings(view).selectWholeAddress) {
			return false;
		}
		const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
		if (pos == null) {
			return false;
		}
		const range = bareRangeAt(view, pos);
		if (!range) {
			return false;
		}
		queueMicrotask(() => {
			view.dispatch({ selection: EditorSelection.range(range.from, range.to) });
		});
		return false;
	};

	return EditorView.domEventHandlers({
		click: suppress,
		dblclick: selectWhole,
	});
}

class CopyButtonWidget extends WidgetType {
	constructor(readonly text: string, readonly asLink: boolean, readonly confirm: boolean) {
		super();
	}

	eq(other: WidgetType): boolean {
		return other instanceof CopyButtonWidget
			&& other.text === this.text
			&& other.asLink === this.asLink
			&& other.confirm === this.confirm;
	}

	ignoreEvent(): boolean {
		return true;
	}

	toDOM(): HTMLElement {
		return createCopyButton(this.text, this.asLink, this.confirm);
	}
}

function buildDecorations(
	view: EditorView,
	settings: PlainAddressesSettings
): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const pieces: Array<{ from: number; to: number; deco: Decoration }> = [];

	for (const range of rangesInView(view, {
		email: settings.plainEmailAddresses,
		web: settings.plainWebAddresses,
	})) {
		const shown = addressSpan(range);
		if (shown.from > range.from) {
			pieces.push({ from: range.from, to: shown.from, deco: HIDE_SCHEME });
		}
		pieces.push({ from: shown.from, to: shown.to, deco: PLAIN_MARK });
		if (shown.to < range.to) {
			pieces.push({ from: shown.to, to: range.to, deco: HIDE_SCHEME });
		}
	}

	for (const range of rangesInView(view, {
		email: settings.copyEmailButtons,
		web: settings.copyWebButtons,
	})) {
		const shown = addressSpan(range);
		const text = view.state.doc.sliceString(shown.from, shown.to);
		const asLink = settings.copyWebAsLink && !text.includes("@");
		pieces.push({
			from: range.to,
			to: range.to,
			deco: Decoration.widget({
				widget: new CopyButtonWidget(text, asLink, settings.showCopyNotice),
				side: 1,
			}),
		});
	}

	pieces.sort((a, b) => a.from - b.from || a.to - b.to);
	for (const piece of pieces) {
		builder.add(piece.from, piece.to, piece.deco);
	}

	return builder.finish();
}

function rangesInView(view: EditorView, which: AddressKinds): SourceRange[] {
	const collected: SourceRange[] = [];

	for (const { from, to } of view.visibleRanges) {
		let pos = from;
		while (pos <= to) {
			const line = view.state.doc.lineAt(pos);
			for (const range of addressRangesInLine(line.text, line.from, which)) {
				if (range.to < from || range.from > to) {
					continue;
				}
				if (isInExcludedSyntax(view, range.from)) {
					continue;
				}
				collected.push(range);
			}
			pos = line.to + 1;
		}
	}

	return mergeRanges(collected);
}

function isInExcludedSyntax(view: EditorView, pos: number): boolean {
	let node = syntaxTree(view.state).resolveInner(pos, 1);

	while (node) {
		const name = node.name.toLowerCase();
		if (
			name.includes("code") ||
			name.includes("frontmatter") ||
			name.includes("comment")
		) {
			return true;
		}
		const parent = node.parent;
		if (!parent) {
			break;
		}
		node = parent;
	}

	return false;
}

function addressSpan(range: SourceRange): { from: number; to: number } {
	return {
		from: range.addressFrom ?? range.from,
		to: range.addressTo ?? range.to,
	};
}

function isPlainLeftClick(event: MouseEvent): boolean {
	return event.button === 0 && !event.ctrlKey && !event.metaKey;
}

function settingsSignature(settings: PlainAddressesSettings): string {
	return `${settings.plainEmailAddresses}:${settings.plainWebAddresses}:${settings.copyEmailButtons}:${settings.copyWebButtons}:${settings.copyWebAsLink}:${settings.plainTextPaste}:${settings.showCopyNotice}`;
}
