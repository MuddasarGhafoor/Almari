"use client";

import { Fragment, useEffect, useRef } from "react";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import { Slice } from "@tiptap/pm/model";
import { useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading1, Heading2, Italic, List, ListOrdered, RemoveFormatting, Strikethrough, Underline, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Note } from "@/lib/vault/model";
import { fromEditor, richToText, textToRich, type RichNode } from "@/lib/vault/rich";

/** Stays under the limit for one locked note (MAX_SEALED), also in Urdu and other scripts. */
const MAX_LENGTH = 90_000;

type NoteText = Pick<Note, "body" | "rich">;

/** The editor for a note's text. Gives plain text back as long as nothing is formatted. */
export function useNoteTextEditor({
  body,
  rich = null,
  editable,
  autoFocus,
  onChange,
}: NoteText & { editable: boolean; autoFocus: boolean; onChange: (text: NoteText) => void }): Editor | null {
  /** What the editor shows now, to notice changes that come from outside */
  const shown = useRef<NoteText>({ body, rich });

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    autofocus: autoFocus && "end",
    content: rich ?? textToRich(body),
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2] }, blockquote: false, code: false, codeBlock: false, horizontalRule: false, link: false, trailingNode: false }),
      Placeholder.configure({ placeholder: "Write a note or paste a link" }),
      CharacterCount.configure({ limit: MAX_LENGTH }),
    ],
    editorProps: {
      attributes: { "aria-label": "Note", class: "rich-text min-h-32 text-base leading-relaxed outline-none" },
      // Every line stays its own line, also empty ones, both when pasting and when copying.
      clipboardTextParser: (text, _context, _plain, view) => {
        const doc = view.state.schema.nodeFromJSON(textToRich(text.replace(/\r\n?/g, "\n")));
        return new Slice(doc.content, 1, 1);
      },
      clipboardTextSerializer: (slice) => richToText({ type: "doc", content: slice.content.toJSON() ?? [] }),
    },
    onUpdate: ({ editor: updated }) => {
      shown.current = fromEditor(updated.getJSON() as RichNode);
      onChange(shown.current);
    },
  });

  // Changed on another device, or turned into text from a checklist.
  useEffect(() => {
    if (!editor || (shown.current.body === body && shown.current.rich === rich)) return;
    shown.current = { body, rich };
    const { from, to } = editor.state.selection;
    editor.commands.setContent(rich ?? textToRich(body), { emitUpdate: false });
    const end = editor.state.doc.content.size;
    editor.commands.setTextSelection({ from: Math.min(from, end), to: Math.min(to, end) });
  }, [editor, body, rich]);

  return editor;
}

type Tool = { label: string; icon: LucideIcon; isOn?: boolean; run: () => void };

/** Headings, bold and so on, for the selected text. */
export function FormatBar({ editor }: { editor: Editor }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      h1: current.isActive("heading", { level: 1 }),
      h2: current.isActive("heading", { level: 2 }),
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      strike: current.isActive("strike"),
      bullets: current.isActive("bulletList"),
      numbers: current.isActive("orderedList"),
    }),
  });
  const chain = () => editor.chain().focus();
  const groups: Tool[][] = [
    [
      { label: "Big heading", icon: Heading1, isOn: on.h1, run: () => chain().toggleHeading({ level: 1 }).run() },
      { label: "Small heading", icon: Heading2, isOn: on.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    ],
    [
      { label: "Bold", icon: Bold, isOn: on.bold, run: () => chain().toggleBold().run() },
      { label: "Italic", icon: Italic, isOn: on.italic, run: () => chain().toggleItalic().run() },
      { label: "Underline", icon: Underline, isOn: on.underline, run: () => chain().toggleUnderline().run() },
      { label: "Strikethrough", icon: Strikethrough, isOn: on.strike, run: () => chain().toggleStrike().run() },
    ],
    [
      { label: "Bullet list", icon: List, isOn: on.bullets, run: () => chain().toggleBulletList().run() },
      { label: "Numbered list", icon: ListOrdered, isOn: on.numbers, run: () => chain().toggleOrderedList().run() },
    ],
    [{ label: "Clear formatting", icon: RemoveFormatting, run: () => chain().unsetAllMarks().clearNodes().run() }],
  ];

  return (
    <div role="toolbar" aria-label="Formatting" className="flex items-center gap-0.5 overflow-x-auto border-t border-foreground/10 px-2 py-1.5 sm:px-4">
      {groups.map((tools, index) => (
        <Fragment key={index}>
          {index > 0 && <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-foreground/15" />}
          {tools.map((tool) => (
            <Button
              key={tool.label}
              variant="ghost"
              size="icon"
              aria-label={tool.label}
              title={tool.label}
              aria-pressed={tool.isOn}
              // Keeps the text selected.
              onMouseDown={(event) => event.preventDefault()}
              onClick={tool.run}
              className="hover:bg-foreground/5 aria-pressed:bg-foreground/10 dark:hover:bg-foreground/10 dark:aria-pressed:bg-foreground/15"
            >
              <tool.icon />
            </Button>
          ))}
        </Fragment>
      ))}
    </div>
  );
}

const MARKS: Record<string, React.ElementType> = { bold: "strong", italic: "em", underline: "u", strike: "s" };

/** Formatted text for reading. Only the parts listed here are shown, never raw HTML. */
export function RichText({ node }: { node: RichNode }) {
  const children = node.content?.map((child, index) => <RichText key={index} node={child} />);
  switch (node.type) {
    case "doc":
    case "listItem":
      return node.type === "doc" ? children : <li>{children}</li>;
    case "heading":
      return <p data-heading={String(node.attrs?.level)}>{children}</p>;
    case "bulletList":
      return <ul>{children}</ul>;
    case "orderedList":
      return <ol start={Number(node.attrs?.start ?? 1)}>{children}</ol>;
    case "hardBreak":
      return <br />;
    case "text":
      return (node.marks ?? []).reduce<React.ReactNode>((text, mark) => {
        const Mark = MARKS[mark.type];
        return Mark ? <Mark>{text}</Mark> : text;
      }, node.text);
    default:
      return <p>{children}</p>;
  }
}
