"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useDialogBack } from "@/components/account/useDialogBack";
import { MAX_PRIZE_VALUE } from "@/lib/catalog/browse-filters";
import styles from "./prize-dollar-field.module.css";

const ROW_HEIGHT = 48;
const WINDOW_SPAN = 200;
const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const windowStart = (amount: number) => Math.max(-1, Math.min(MAX_PRIZE_VALUE - WINDOW_SPAN, amount - WINDOW_SPAN / 2));

function DollarWheel({ label, unsetLabel, initial, retainedValue, onPosition, onSave, onCancel }: {
  label: string; unsetLabel: string; initial: number; retainedValue?: string; onPosition: (value: number) => void;
  onSave: (value: string) => void; onCancel: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const wheel = useRef<HTMLDivElement>(null);
  const position = useRef(initial);
  const touched = useRef(false);
  const [amount, setAmount] = useState(initial);
  const [start, setStart] = useState(() => windowStart(initial));

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    wheel.current?.focus({ preventScroll: true });
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    if (wheel.current) wheel.current.scrollTop = (position.current - start) * ROW_HEIGHT;
  }, [start]);

  function select(next: number) {
    touched.current = true;
    const value = Math.max(-1, Math.min(MAX_PRIZE_VALUE, next));
    position.current = value;
    onPosition(value);
    setAmount(value);
    // Shift a small window of rows as needed, including at the two endpoints.
    if (value < start + 10 || value > start + WINDOW_SPAN - 10) {
      const newStart = windowStart(value);
      if (newStart !== start) { setStart(newStart); return; }
    }
    if (wheel.current) wheel.current.scrollTop = (value - start) * ROW_HEIGHT;
  }

  function visibleAmount(element: HTMLDivElement) {
    return start + Math.min(WINDOW_SPAN, Math.max(0, Math.round(element.scrollTop / ROW_HEIGHT)));
  }
  function saveVisibleAmount(element: HTMLDivElement) {
    const value = visibleAmount(element);
    onSave(!touched.current && value === initial && retainedValue !== undefined ? retainedValue : value < 0 ? "" : String(value));
  }

  return <dialog ref={dialog} data-demo-private-review aria-labelledby={id} className={styles.dialog}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel(); }}
    onClick={event => { if (event.target === event.currentTarget) onCancel(); }}
    onKeyDown={event => event.stopPropagation()}>
    <div className={styles.panel}>
      <h3 id={id}>{label}</h3>
      <div className={styles.frame} style={{ "--row": `${ROW_HEIGHT}px` } as CSSProperties}>
        <div ref={wheel} tabIndex={0} role="listbox" aria-labelledby={id}
          aria-activedescendant={`${id}-${amount}`} className={styles.wheel}
          onScroll={event => {
            const next = visibleAmount(event.currentTarget);
            if (next !== position.current) {
              position.current = next;
              touched.current = true;
              onPosition(next);
            }
            setAmount(next);
            if (next < start + 10 || next > start + WINDOW_SPAN - 10) setStart(windowStart(next));
          }}
          onKeyDown={event => {
            const steps: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 };
            if (event.key === "Enter") { event.preventDefault(); saveVisibleAmount(event.currentTarget); return; }
            if (!(event.key in steps) && event.key !== "Home" && event.key !== "End") return;
            event.preventDefault();
            select(event.key === "Home" ? -1 : event.key === "End" ? MAX_PRIZE_VALUE : amount + steps[event.key]);
          }}>
          {Array.from({ length: WINDOW_SPAN + 1 }, (_, index) => {
            const value = start + index;
            return <div role="option" key={value} id={`${id}-${value}`} aria-selected={value === amount}
              className={styles.row} onClick={() => select(value)}>{value < 0 ? unsetLabel : formatter.format(value)}</div>;
          })}
        </div>
      </div>
      <div className={styles.actions}>
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="button" className={styles.done} onClick={() => { if (wheel.current) saveVisibleAmount(wheel.current); }}>Done</button>
      </div>
      <button type="button" className={styles.clear} onClick={() => onSave("")}>Clear amount</button>
    </div>
  </dialog>;
}

export function PrizeDollarField({ name, value, issueId, onActivate, onChange }: {
  name: "minValue" | "maxValue"; value: string; issueId?: string; onActivate: () => void; onChange: (value: string) => void;
}) {
  const id = useId();
  const [visit, setVisit] = useState<{ value: string; position: number | null } | null>(null);
  const open = visit !== null;
  if (visit && visit.value !== value) setVisit({ value, position: null });
  const restoredPosition = visit?.position ?? null;
  const trigger = useRef<HTMLButtonElement>(null);
  const desktopInput = useRef<HTMLInputElement>(null);
  const browsing = useRef<number | null>(null);
  useLayoutEffect(() => { browsing.current = null; }, [value]);
  const isMinimum = name === "minValue";
  const title = isMinimum ? "Minimum prize value" : "Maximum prize value";
  const unsetLabel = isMinimum ? "No minimum" : "No maximum";
  useDialogBack(open, close, false, true, true, `browse-dollar-${name}`, () => {
    if (trigger.current?.getClientRects().length) {
      setVisit({ value, position: browsing.current });
    }
  });
  const amount = Number(value);
  const usable = Number.isInteger(amount) && amount >= 0 && amount <= MAX_PRIZE_VALUE;
  function close() {
    setVisit(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  const commitWheelAmount = useCallback((next: string) => {
    onActivate();
    onChange(next);
    window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
  }, [onActivate, onChange]);
  useLayoutEffect(() => {
    if (!open) return;
    const responsive = window.matchMedia?.("(max-width: 767px), (hover: none) and (pointer: coarse)");
    let frame = 0;
    function moveToDesktopInput() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (responsive?.matches || !desktopInput.current?.getClientRects().length) return;
        if (browsing.current !== null) commitWheelAmount(browsing.current < 0 ? "" : String(browsing.current));
        const href = window.location.href;
        const focus = () => {
          const input = desktopInput.current;
          if (window.location.href === href && input?.getClientRects().length
            && (document.activeElement === document.body || document.activeElement === trigger.current)) input.focus();
        };
        const onReturn = () => requestAnimationFrame(focus);
        window.addEventListener("popstate", onReturn, { once: true });
        window.setTimeout(() => window.removeEventListener("popstate", onReturn), 650);
        setVisit(null);
        requestAnimationFrame(focus);
        window.setTimeout(focus, 150);
      });
    }
    responsive?.addEventListener?.("change", moveToDesktopInput);
    window.addEventListener("resize", moveToDesktopInput);
    moveToDesktopInput();
    return () => {
      cancelAnimationFrame(frame);
      responsive?.removeEventListener?.("change", moveToDesktopInput);
      window.removeEventListener("resize", moveToDesktopInput);
    };
  }, [open, commitWheelAmount]);
  return <div className={styles.field}>
    <label id={`${id}-label`} htmlFor={id}>{isMinimum ? "From ($)" : "To ($)"}</label>
    <input ref={desktopInput} id={id} type="number" name={name} min={0} max={MAX_PRIZE_VALUE} step={1} inputMode="numeric"
      value={value} aria-invalid={issueId ? true : undefined} aria-describedby={issueId}
      onFocus={event => { onActivate(); event.currentTarget.select(); }}
      onChange={event => onChange(event.currentTarget.value)} />
    <button ref={trigger} type="button" data-bound={name} aria-haspopup="dialog" aria-expanded={open}
      aria-labelledby={`${id}-label ${id}-value`} aria-describedby={issueId} onClick={() => { browsing.current = null; setVisit({ value, position: null }); }}>
      <span id={`${id}-value`}>{value && Number.isFinite(amount) ? usable ? formatter.format(amount) : `$${value}` : unsetLabel}</span>
      <span aria-hidden="true">⌄</span>
    </button>
    {open ? <DollarWheel key={value} label={title} unsetLabel={unsetLabel} initial={restoredPosition ?? (value && usable ? amount : -1)} retainedValue={restoredPosition === null && value && !usable && Number.isFinite(amount) ? value : undefined} onPosition={next => { browsing.current = next; }} onCancel={close}
      onSave={next => { commitWheelAmount(next); close(); }} /> : null}
  </div>;
}
