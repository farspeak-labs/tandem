import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import type { ChatContext, ChatMessage, ChatPresence, TandemApi } from "../lib/api";
import { chatContext, contextLabel } from "../lib/chat";
import { relativeTime } from "../lib/threads";

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const display = (name: string) => (name ? name[0].toUpperCase() + name.slice(1) : name);
const list = (names: string[]) => names.map(display).join(" and ");

function presenceLine(p: ChatPresence, waiting: number): { text: string; tone: "reading" | "listening" | "none" } {
  if (p.reading.length) return { text: `${list(p.reading)} ${p.reading.length > 1 ? "are" : "is"} reading…`, tone: "reading" };
  if (p.listening.length) return { text: `${list(p.listening)} ${p.listening.length > 1 ? "are" : "is"} listening`, tone: "listening" };
  // An agent waiting without --chat only hears messages when you finish the review.
  if (waiting > 0) return { text: "An agent is waiting for your review but not listening to chat — messages go with Finish review", tone: "none" };
  return { text: "No agent connected — messages go with your review", tone: "none" };
}

interface Props {
  api: TandemApi;
  editor: Editor;
  messages: ChatMessage[];
  presence: ChatPresence;
  /** Agents waiting on this document (with or without --chat). */
  agentWaiting: number;
  onClose(): void;
  /** Scroll to and select a passage the agent pointed at; false if it isn't in the text. */
  onPoint(text: string): boolean;
  /** Show suggestions the agent proposed. */
  onSuggestions(ids: string[]): void;
}

/** The document's conversation with its agents. Each message carries what the reviewer was looking at. */
export function ChatPanel(p: Props) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pinned, setPinned] = useState<Set<string>>(new Set());
  const [attach, setAttach] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const context = useEditorState({ editor: p.editor, selector: ({ editor }) => chatContext(editor.state), equalityFn: sameJson }) ?? {};
  // A new selection is attached again even if the last one was dismissed.
  useEffect(() => setAttach(true), [context.quote, context.section]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [p.messages.length, p.presence.reading.length]);
  useEffect(() => inputRef.current?.focus(), []);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const sent: ChatContext = attach ? { ...context } : context.section ? { section: context.section } : {};
      const round = (await p.api.rounds().catch(() => [])).at(-1)?.n;
      if (round) sent.round = round;
      await p.api.sendChat(body, sent);
      setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send");
    } finally {
      setSending(false);
    }
  };

  /** A reviewer message and the agent answers after it become a comment thread on the quoted passage. */
  const pin = async (i: number) => {
    const first = p.messages[i];
    const replies: ChatMessage[] = [];
    for (let j = i + 1; j < p.messages.length && p.messages[j].role === "agent"; j++) replies.push(p.messages[j]);
    try {
      const { id } = await p.api.comment(first.body, first.context.quote, first.by);
      for (const r of replies) await p.api.reply(id, r.body, r.by);
      setPinned((s) => new Set(s).add(first.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't pin");
    }
  };

  const status = presenceLine(p.presence, p.agentWaiting);
  const where = contextLabel(context);
  return (
    <aside className="chat" aria-label="Chat">
      <div className="chat__head">
        <div>
          <div className="chat__title">Chat</div>
          <div className={`chat__presence is-${status.tone}`}>
            <span className="chat__dot" />
            {status.text}
          </div>
        </div>
        <button className="icon-button" onClick={p.onClose} title="Close chat (⌘⇧K)" aria-label="Close chat">
          ×
        </button>
      </div>

      <div className="chat__list" ref={listRef}>
        {p.messages.length === 0 && (
          <div className="chat__empty">
            Ask the agent about what you're reading. Select a passage first and it goes with your message.
          </div>
        )}
        {p.messages.map((m, i) => (
          <div key={m.sequence} className={`chat-msg is-${m.role}`}>
            <div className="chat-msg__meta">
              <span className="chat-msg__by">{display(m.by)}</span>
              <span title={m.createdAt}>{relativeTime(m.createdAt)}</span>
              {m.role === "reviewer" && (
                <button className="chat-msg__pin" onClick={() => void pin(i)} disabled={pinned.has(m.id)} title="Keep this exchange as a comment on the passage">
                  {pinned.has(m.id) ? "Pinned as comment" : "Pin as comment"}
                </button>
              )}
            </div>
            {m.role === "reviewer" && (m.context.quote || contextLabel(m.context)) && (
              <button
                className="chat-msg__about"
                title="Show this passage"
                onClick={() => (m.context.quote ? p.onPoint(m.context.quote) : undefined)}
                disabled={!m.context.quote}
              >
                {m.context.quote ? `“${m.context.quote.length > 140 ? `${m.context.quote.slice(0, 140)}…` : m.context.quote}”` : ""}
                {contextLabel(m.context) && <span className="chat-msg__where">{contextLabel(m.context)}</span>}
              </button>
            )}
            <div className="chat-msg__body">{m.body}</div>
            <div className="chat-msg__links">
              {m.context.on && (
                <button className="chip" onClick={() => p.onPoint(m.context.on!)} title="Show this passage">
                  ↳ {m.context.on.length > 50 ? `${m.context.on.slice(0, 50)}…` : m.context.on}
                </button>
              )}
              {!!m.context.suggestions?.length && (
                <button className="chip" onClick={() => p.onSuggestions(m.context.suggestions!)}>
                  Proposed {m.context.suggestions.length} change{m.context.suggestions.length === 1 ? "" : "s"} ▸
                </button>
              )}
            </div>
          </div>
        ))}
        {p.presence.reading.length > 0 && <div className="chat__typing">{list(p.presence.reading)} is reading…</div>}
      </div>

      <div className="chat__composer">
        {(context.quote || where) && (
          <div className={`chat__context ${attach ? "" : "is-off"}`}>
            <span className="chat__context-text" title={context.quote}>
              {attach && context.quote ? `About “${context.quote.length > 80 ? `${context.quote.slice(0, 80)}…` : context.quote}”` : `In ${where}`}
              {attach && context.quote && where ? <span className="chat-msg__where">{where}</span> : null}
            </span>
            {context.quote && (
              <button className="text-button" onClick={() => setAttach((a) => !a)} title={attach ? "Don't send the selection" : "Send the selection"}>
                {attach ? "×" : "+ selection"}
              </button>
            )}
          </div>
        )}
        <textarea
          ref={inputRef}
          className="field"
          rows={3}
          placeholder={p.presence.listening.length || p.presence.reading.length ? "Message the agent…" : "Message (delivered with your review)…"}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            } else if (e.key === "Escape") {
              p.editor.commands.focus();
            }
          }}
        />
        {error && <div className="error-text">{error}</div>}
        <div className="chat__hint">↩ send · ⇧↩ new line</div>
      </div>
    </aside>
  );
}
