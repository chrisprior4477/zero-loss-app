"use client";

import { useEffectEvent, useLayoutEffect, type RefObject } from "react";
import { usePersonalDemoSession } from "./PersonalDemoSession";

type Draft = { href: string; value: string; focused: boolean; caret: number | null; expires: number };
// This tab's public search inputs only. No browser storage or shared-room messages.
const drafts = new Map<string, Draft>();

export function useFirstDemoSearch(ref: RefObject<HTMLInputElement | null>, restore: (value: string) => void) {
  const demo = usePersonalDemoSession();
  const restoreValue = useEffectEvent(restore);
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    const key = field.id;
    const href = location.href;
    if (!demo) {
      drafts.delete(key);
      if (!document.querySelector("[data-first-demo-visit]")) return;
      let edited = false;
      const edit = () => { edited = true; };
      field.addEventListener("input", edit);
      return () => {
        field.removeEventListener("input", edit);
        if (edited && location.href === href && field.value && field.value.length <= field.maxLength) {
          drafts.set(key, { href, value: field.value, focused: document.activeElement === field,
            caret: field.selectionStart, expires: Date.now() + 60_000 });
        }
      };
    }
    const saved = drafts.get(key);
    if (!saved) return;
    if (saved.href !== href || saved.expires < Date.now()) { drafts.delete(key); return; }
    let caretFrame = 0;
    const frame = requestAnimationFrame(() => {
      if (location.href !== href || drafts.get(key) !== saved) return;
      drafts.delete(key);
      if (saved.focused && document.activeElement === document.body) field.focus({ preventScroll: true });
      restoreValue(saved.value);
      caretFrame = requestAnimationFrame(() => {
        if (document.activeElement === field && field.value === saved.value && saved.caret !== null)
          field.setSelectionRange(saved.caret, saved.caret);
      });
    });
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(caretFrame); };
  }, [demo, ref]);
}
