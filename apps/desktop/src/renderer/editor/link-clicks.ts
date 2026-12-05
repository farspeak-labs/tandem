import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Mode } from "./suggest-mode";

export interface LinkClicksOptions {
  getMode: () => Mode;
}

/** Schemes a click may open: the browser, mail, and Tandem's own links. Anything else stays text. */
export const OPENABLE = /^(?:https?:|mailto:|tandem:)/i;

/** Whether a click with these modifiers opens the link in this mode. */
export function opensOnClick(mode: Mode, e: Pick<MouseEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "detail" | "button">): boolean {
  if (e.button !== 0 || e.shiftKey || e.detail > 1) return false;
  if (e.metaKey || e.ctrlKey) return true;
  // Reading and reviewing: a plain click opens (⌥-click puts the cursor in the link instead).
  // Editing: a plain click places the cursor, as in any editor; ⌘-click opens.
  return mode !== "edit" && !e.altKey;
}

/**
 * Opens links on click. Read and Suggest modes open with a plain click; Edit mode with ⌘-click.
 * The window's open handler sends the URL to the default browser (or back to Tandem for tandem://).
 */
export const LinkClicks = Extension.create<LinkClicksOptions>({
  name: "tandemLinkClicks",
  addOptions() {
    return { getMode: () => "edit" };
  },
  addProseMirrorPlugins() {
    const getMode = () => this.options.getMode();
    const linkOf = (view: EditorView, target: EventTarget | null) => {
      const a = (target as HTMLElement | null)?.closest?.("a[href]");
      return a && view.dom.contains(a) ? (a.getAttribute("href") ?? "") : null;
    };
    let down: { x: number; y: number } | null = null;
    return [
      new Plugin({
        key: new PluginKey("tandemLinkClicks"),
        props: {
          // The DOM click event, not handleClick, which ProseMirror skips in some read-only states.
          handleDOMEvents: {
            mousedown(view, event) {
              down = { x: event.clientX, y: event.clientY };
              // ⌘-click would otherwise select the whole block around the link.
              const href = linkOf(view, event.target);
              if (href !== null && OPENABLE.test(href) && (event.metaKey || event.ctrlKey) && event.button === 0) {
                event.preventDefault();
                return true;
              }
              return false;
            },
            click(view, event) {
              const href = linkOf(view, event.target);
              if (href === null || !OPENABLE.test(href) || !opensOnClick(getMode(), event)) return false;
              // A click that ends a drag (selecting text across the link) isn't a click on the link.
              if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4) return false;
              event.preventDefault();
              window.open(href, "_blank");
              return true;
            },
          },
        },
      }),
    ];
  },
});
