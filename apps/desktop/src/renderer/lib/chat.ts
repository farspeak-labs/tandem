import { useEffect, useRef, useState } from "react";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { ChatContext, ChatMessage, ChatPresence, TandemApi } from "./api";

const QUOTE_MAX = 500;

/** What the reviewer is looking at: the selection, the section it's in and, inside a table, its row and column. */
export function chatContext(state: EditorState): ChatContext {
  const { from, to, $from } = state.selection;
  const context: ChatContext = {};
  const quote = state.doc.textBetween(from, to, " ").replace(/\s+/g, " ").trim();
  if (quote) context.quote = quote.length > QUOTE_MAX ? `${quote.slice(0, QUOTE_MAX)}…` : quote;
  let section: string | undefined;
  state.doc.forEach((node, pos) => {
    if (pos <= from && node.type.name === "heading") section = node.textContent.trim() || section;
  });
  if (section) context.section = section;
  for (let d = $from.depth; d > 1; d--) {
    const cell = $from.node(d);
    if (cell.type.name !== "tableCell" && cell.type.name !== "tableHeader") continue;
    const row = $from.node(d - 1);
    const table = $from.node(d - 2);
    const col = $from.index(d - 1);
    const rowIndex = $from.index(d - 2);
    const header = table.firstChild?.maybeChild(col)?.textContent.trim();
    const label = rowIndex > 0 ? row.firstChild?.textContent.trim() : undefined;
    if (header || label) context.table = { ...(label ? { row: label } : {}), ...(header ? { column: header } : {}) };
    break;
  }
  return context;
}

/** A short line describing a context, for the composer and message headers. */
export function contextLabel(c: ChatContext): string {
  const parts: string[] = [];
  if (c.section) parts.push(c.section);
  if (c.table?.row) parts.push(`row ${c.table.row}`);
  if (c.table?.column) parts.push(`column ${c.table.column}`);
  return parts.join(" · ");
}

/** Finds `needle` inside one textblock; whitespace-insensitive, falling back to its first 60 characters. */
export function findText(doc: PMNode, needle: string): { from: number; to: number } | null {
  const want = needle.replace(/\s+/g, " ").trim();
  if (!want) return null;
  for (const probe of want.length > 60 ? [want, want.slice(0, 60)] : [want]) {
    let hit: { from: number; to: number } | null = null;
    doc.descendants((node, pos) => {
      if (hit) return false;
      if (!node.isTextblock) return true;
      // Map each character of the block's text (whitespace collapsed) back to a document position.
      let text = "";
      const at: number[] = [];
      node.forEach((child, offset) => {
        if (!child.isText) return;
        const t = child.text ?? "";
        for (let i = 0; i < t.length; i++) {
          const ch = /\s/.test(t[i]) ? " " : t[i];
          if (ch === " " && text.endsWith(" ")) continue;
          text += ch;
          at.push(pos + 1 + offset + i);
        }
      });
      const idx = text.indexOf(probe);
      if (idx >= 0) hit = { from: at[idx], to: at[idx + probe.length - 1] + 1 };
      return false;
    });
    if (hit) return hit;
  }
  return null;
}

/** The document's chat and who is listening, kept live from the event stream. */
export function useChat(api: TandemApi, open: boolean) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [presence, setPresence] = useState<ChatPresence>({ listening: [], reading: [] });
  const [unread, setUnread] = useState(0);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    let alive = true;
    void api
      .chat()
      .then((c) => {
        if (!alive) return;
        setMessages(c.messages);
        setPresence(c.presence);
      })
      .catch(() => {});
    const unsubscribe = api.subscribe((type, data) => {
      if (type === "chat.message") {
        const m = data as ChatMessage;
        setMessages((list) => (list.some((x) => x.sequence === m.sequence) ? list : [...list, m]));
        if (m.role === "agent" && !openRef.current) setUnread((n) => n + 1);
      } else if (type === "chat.presence") {
        const p = data as ChatPresence;
        setPresence({ listening: p.listening ?? [], reading: p.reading ?? [] });
      }
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [api]);

  useEffect(() => {
    if (open) setUnread(0);
  }, [open]);

  return { messages, presence, unread };
}
