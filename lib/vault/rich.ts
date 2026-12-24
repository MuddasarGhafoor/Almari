/**
 * Formatted text: headings, bold, lists and so on, in the shape the editor (Tiptap) uses.
 * Notes without any formatting stay plain text (`rich` is null then), which is smaller.
 */

export type RichNode = {
  type?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string }[];
  text?: string;
  content?: RichNode[];
};

const LISTS = ["bulletList", "orderedList"];

/** The words of one block on one line (a line break inside it counts as a new line). */
const inlineText = (node: RichNode): string =>
  node.type === "hardBreak" ? "\n" : (node.text ?? (node.content ?? []).map(inlineText).join(""));

function lines(node: RichNode, indent = ""): string[] {
  if (!LISTS.includes(node.type ?? "")) return [indent + inlineText(node)];
  const first = Number(node.attrs?.start ?? 1);
  return (node.content ?? []).flatMap((item, index) => {
    const marker = node.type === "orderedList" ? `${first + index}. ` : "• ";
    const [text, ...rest] = item.content ?? [];
    return [
      indent + marker + (text ? inlineText(text) : ""),
      ...rest.flatMap((child) => lines(child, `${indent}  `)),
    ];
  });
}

/** Plain text, for copying and searching. Lists keep their bullets and numbers. */
export const richToText = (doc: RichNode): string => (doc.content ?? []).flatMap((node) => lines(node)).join("\n");

/** Without the bullets and numbers, one line per item: for turning a note into a checklist. */
export const richToLines = (doc: RichNode): string[] =>
  richToText(doc)
    .split("\n")
    .map((line) => line.replace(/^\s*(?:•|\d+\.)\s/, ""));

export const textToRich = (text: string): RichNode => ({
  type: "doc",
  content: text.split("\n").map((line) => ({ type: "paragraph", ...(line && { content: [{ type: "text", text: line }] }) })),
});

const isPlain = (doc: RichNode) =>
  (doc.content ?? []).every(
    (node) => node.type === "paragraph" && (node.content ?? []).every((part) => part.type === "text" && !part.marks?.length),
  );

/** What to keep in the note: formatted text, or plain text if nothing is formatted. */
export const fromEditor = (doc: RichNode): { body: string; rich: RichNode | null } =>
  isPlain(doc) ? { body: richToText(doc), rich: null } : { body: "", rich: doc };
