import { useEffect, useState } from "react";
import { TextSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { OPENABLE } from "../editor/link-clicks";
import type { Mode } from "../editor/suggest-mode";
import { Floating, MenuItems, anchorFromEvent, type Anchor, type MenuItem } from "./library/Floating";

/**
 * Right-click on a link: Open, Copy and, in Edit mode, Edit (the ⌘K prompt) and Remove.
 * The caret moves into the link first, so Edit and Remove act on the whole link.
 */
export function LinkMenu({ editor, mode, onEdit }: { editor: Editor; mode: Mode; onEdit(): void }) {
  const [menu, setMenu] = useState<{ anchor: Anchor; href: string } | null>(null);

  useEffect(() => {
    const dom = editor.view.dom;
    const onContext = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]");
      if (!a || !dom.contains(a)) return;
      e.preventDefault();
      const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (at) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at.pos)));
      setMenu({ anchor: anchorFromEvent(e), href: a.getAttribute("href") ?? "" });
    };
    dom.addEventListener("contextmenu", onContext);
    return () => dom.removeEventListener("contextmenu", onContext);
  }, [editor]);

  if (!menu) return null;
  const close = () => setMenu(null);
  const items: MenuItem[] = [
    { label: "Open Link", disabled: !OPENABLE.test(menu.href), onSelect: () => window.open(menu.href, "_blank") },
    { label: "Copy Link", onSelect: () => void navigator.clipboard.writeText(menu.href) },
  ];
  if (mode === "edit") {
    items.push(
      { separator: true },
      { label: "Edit Link…", onSelect: onEdit },
      { label: "Remove Link", onSelect: () => editor.chain().focus().extendMarkRange("link").unsetLink().run() },
    );
  }
  return (
    <Floating anchor={menu.anchor} onClose={close} role="menu" label="Link">
      <MenuItems items={items} onDone={close} />
    </Floating>
  );
}
