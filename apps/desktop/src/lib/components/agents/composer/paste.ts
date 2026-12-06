/** How pasted rich text lands in the field: `plain` keeps the text only, `markdown` keeps the formatting as Markdown. */
export type ComposerPasteFormat = "plain" | "markdown";

const WRAP: Record<string, string> = {
	B: "**",
	STRONG: "**",
	I: "_",
	EM: "_",
	S: "~~",
	DEL: "~~",
	CODE: "`",
};
const BLOCK = new Set(["P", "DIV", "SECTION", "ARTICLE", "BLOCKQUOTE", "TABLE", "TR"]);

function walk(node: Node, list?: { ordered: boolean; index: number }): string {
	if (node.nodeType === Node.TEXT_NODE)
		return (node.textContent ?? "").replace(/\s+/g, " ");
	if (!(node instanceof Element)) return "";
	const tag = node.tagName;
	if (tag === "BR") return "\n";
	if (tag === "PRE")
		return `\n\`\`\`\n${node.textContent?.replace(/\n$/, "") ?? ""}\n\`\`\`\n`;
	if (tag === "UL" || tag === "OL") {
		const own = { ordered: tag === "OL", index: 0 };
		return `\n${[...node.childNodes].map((child) => walk(child, own)).join("")}\n`;
	}
	const inner = [...node.childNodes].map((child) => walk(child, list)).join("");
	if (tag === "LI") {
		const index = list ? ++list.index : 1;
		return `${list?.ordered ? `${index}.` : "-"} ${inner.trim()}\n`;
	}
	if (/^H[1-6]$/.test(tag)) return `\n${"#".repeat(Number(tag[1]))} ${inner.trim()}\n`;
	if (tag === "A") {
		const href = node.getAttribute("href");
		return href && inner.trim() ? `[${inner.trim()}](${href})` : inner;
	}
	const mark = WRAP[tag];
	if (mark && inner.trim()) return `${mark}${inner.trim()}${mark}`;
	return BLOCK.has(tag) ? `\n${inner.trim()}\n` : inner;
}

/** Converts clipboard HTML to Markdown: emphasis, code, links, headings, lists and paragraphs. */
export function htmlToMarkdown(html: string): string {
	const doc = new DOMParser().parseFromString(html, "text/html");
	return walk(doc.body)
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** The text a paste should insert, or null to leave the browser's default plain paste alone. */
export function pastedText(
	data: DataTransfer,
	format: ComposerPasteFormat,
): string | null {
	if (format !== "markdown") return null;
	const html = data.getData("text/html");
	return html ? htmlToMarkdown(html) : null;
}

/** Files on the clipboard, such as a copied screenshot or files copied from the desktop. */
export function pastedFiles(data: DataTransfer): File[] {
	return [...data.files];
}

/** Inserts text at the caret as if typed, so the field's own input handling runs. */
export function insertAtCaret(area: HTMLTextAreaElement, text: string) {
	area.focus();
	// insertText keeps the browser's undo stack; setRangeText is the fallback where it is gone.
	if (document.execCommand?.("insertText", false, text)) return;
	area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
	area.dispatchEvent(new Event("input", { bubbles: true }));
}
