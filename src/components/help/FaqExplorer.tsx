"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { faqCategories, faqItems, faqSearchWords, filterFaqs, isPasswordChangeQuery, type FaqCategory } from "@/lib/help/faq";
import { useFirstDemoSearch } from "@/components/layout/useFirstDemoSearch";
import { FaqAnswer } from "./FaqAnswer";
import styles from "./help-tickets.module.css";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { faqReturnKey, readFaqReturn, type FaqReturn } from "@/lib/help/faq-return";

const explicitFaqReturns = {
  "#faq-request-product": { pathname: "/contact/product-request", key: "zero-loss-faq-product-request-return" },
  "#faq-free-entry": { pathname: "/free-entry", key: "zero-loss-faq-free-entry-return" },
};

// Keep only this tab's last typed search for a short return from an answer.
// The room receives catalog result IDs, never the visitor's question.
let lastDemoSearch: { wallet: string; query: string; until: number } | null = null;
let firstVisitAnswer: { saved: FaqReturn; expires: number } | null = null;

function answersForQuestion(query: string) {
  if (query.trim() && !/[a-z0-9]/i.test(query) && !faqSearchWords(query).length) return [];
  return filterFaqs(query, "all");
}

export function FaqExplorer({ signedIn = false, demoWallet }: { signedIn?: boolean; demoWallet?: string }) {
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  useFirstDemoSearch(searchInput, setQuery);
  const [answerMissing, setAnswerMissing] = useState(false);
  const [category, setCategory] = useState<FaqCategory>("all");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const panel = useRef<HTMLElement>(null);
  const revealOnFollow = useRef<string | null>(null);
  const [remoteResults, setRemoteResults] = useState<string[] | null>(null);
  const searching = remoteResults !== null || faqSearchWords(query).length > 0;
  const fillerOnly = /[a-z0-9]/i.test(query) && !searching;
  const invalidSearch = Boolean(query.trim()) && !searching && !fillerOnly;
  const allMatches = remoteResults !== null ? remoteResults.flatMap(id => faqItems.find(item => item.id === id) ?? [])
    : answersForQuestion(query);
  const items = category === "all" ? allMatches : allMatches.filter(item => item.category === category);
  const changePassword = signedIn && isPasswordChangeQuery(query);
  const otherTopicMatches = items.length === 0 && searching && category !== "all" && allMatches.length > 0;
  function updateBookmark(changes: Partial<FaqReturn>) {
    const saved: FaqReturn = {
      href: window.location.href, query, category, sharedResults: remoteResults ?? undefined, expanded, collapsed, scrollY: window.scrollY, answer: null, answerTop: 0, ...changes,
    };
    window.history.replaceState({ ...window.history.state, [faqReturnKey]: saved }, "");
    if (document.querySelector("[data-first-demo-visit]")) firstVisitAnswer = { saved, expires: Date.now() + 60_000 };
  }
  // Each searched result is one catalog index with its open state in the high bit.
  // This keeps relevance order without transmitting the visitor's search text.
  const searchedView = Boolean(query) || remoteResults !== null;
  const sharedDetail = "faq:" + category + ":" + (searchedView
    ? (items.length === allMatches.length ? "s:" : "a:") + btoa(allMatches.map(item => String.fromCharCode(faqItems.indexOf(item) |
        ((searching ? !collapsed.includes(item.id) : expanded.includes(item.id)) ? 128 : 0))).join(""))
    : faqItems.map(item => expanded.includes(item.id) ? "1" : "0").join(""));
  const followAnswers = useEffectEvent((event: Event) => {
    const [prefix, topic, mask, packed] = String((event as CustomEvent<string>).detail).split(":");
    if (prefix !== "faq") return;
    const match = faqCategories.find(([id]) => id === topic);
    if (!match) return;
    let open: string[], results: string[] | null = null;
    if ((mask === "s" || mask === "a") && typeof packed === "string") {
      let bytes: number[];
      try { bytes = Array.from(atob(packed), char => char.charCodeAt(0)); } catch { return; }
      if (bytes.some(byte => !faqItems[byte & 127])) return;
      results = bytes.map(byte => faqItems[byte & 127].id);
      if (new Set(results).size !== results.length) return;
      open = bytes.filter(byte => byte & 128).map(byte => faqItems[byte & 127].id);
    } else {
      if (!mask || mask.length !== faqItems.length || !/^[01]+$/.test(mask)) return;
      open = faqItems.filter((_, index) => mask[index] === "1").map(item => item.id);
    }
    const previouslyOpen = searching ? items.filter(item => !collapsed.includes(item.id)).map(item => item.id) : expanded;
    const newlyOpen = open.filter(id => !previouslyOpen.includes(id) && (match[0] === "all" || faqItems.some(item => item.id === id && item.category === match[0])));
    revealOnFollow.current = newlyOpen.length === 1 ? newlyOpen[0] : !results && open.length === 1 ? open[0] : null;
    const closed = results?.filter(id => !open.includes(id)) ?? [];
    const ownQuery = query || (demoWallet && lastDemoSearch?.wallet === demoWallet && lastDemoSearch.until > Date.now() ? lastDemoSearch.query : "");
    const ownMatches = ownQuery && results ? answersForQuestion(ownQuery) : null;
    const keepQuery = Boolean(ownMatches && results && ownMatches.length === results.length && ownMatches.every((item, index) => item.id === results[index]));
    const localQuery = keepQuery ? ownQuery : "";
    const sharedResults = keepQuery ? null : results;
    if (demoWallet && lastDemoSearch?.wallet === demoWallet && !keepQuery && (results || searchedView)) lastDemoSearch = null;
    setRemoteResults(sharedResults);
    setCategory(match[0]);
    setQuery(localQuery); setCollapsed(closed); setExpanded(open);
    updateBookmark({ category: match[0], query: localQuery, sharedResults: sharedResults ?? undefined, collapsed: closed, expanded: open });
  });
  useEffect(() => {
    const follow = (event: Event) => followAnswers(event);
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => window.removeEventListener("zl-demo-follow-page-detail", follow);
  }, []);
  useLayoutEffect(() => {
    const id = revealOnFollow.current;
    if (!id) return;
    revealOnFollow.current = null;
    const reveal = () => {
      const summary = document.getElementById("faq-" + id)?.querySelector("summary");
      const answer = summary?.parentElement;
      if (!summary || !answer?.hasAttribute("open")) return;
      const top = (document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0) + 12;
      const bottom = (window.visualViewport?.height ?? window.innerHeight) - 12;
      const bounds = summary.getBoundingClientRect();
      const readingEnd = Math.min(answer.getBoundingClientRect().bottom, bounds.bottom + 120);
      if (bounds.top < top || readingEnd > bottom) {
        window.scrollTo({ top: Math.max(0, window.scrollY + bounds.top - top), behavior: "instant" });
      }
    };
    const frame = requestAnimationFrame(reveal);
    const timer = window.setTimeout(reveal, 220);
    const cancel = () => { cancelAnimationFrame(frame); clearTimeout(timer); };
    window.addEventListener("pointerdown", cancel, { once: true });
    window.addEventListener("wheel", cancel, { once: true, passive: true });
    return () => {
      cancel(); window.removeEventListener("pointerdown", cancel); window.removeEventListener("wheel", cancel);
    };
  }, [expanded, collapsed, remoteResults]);
  function changeQuery(value: string) {
    if (demoWallet) lastDemoSearch = value.trim() && value.length <= 200 ? { wallet: demoWallet, query: value, until: Date.now() + 120000 } : null;
    window.dispatchEvent(new Event("zl-demo-page-detail-edited")); setRemoteResults(null); updateBookmark({ query: value, sharedResults: undefined, collapsed: [] }); setCollapsed([]); setQuery(value);
  }
  function clearQuery() {
    changeQuery("");
    document.getElementById("faq-search")?.focus();
  }
  function changeCategory(value: FaqCategory) { updateBookmark({ category: value }); setCategory(value); }
  // Preserve the exact public answer through the first anonymous-to-demo refresh.
  // Registered accounts and later navigation keep their own history.
  useLayoutEffect(() => {
    const pending = firstVisitAnswer;
    firstVisitAnswer = null;
    if (!demoWallet || !pending || pending.expires < Date.now() || pending.saved.href !== location.href) return;
    history.replaceState({ ...history.state, [faqReturnKey]: pending.saved }, "");
    if (pending.saved.query) lastDemoSearch = { wallet: demoWallet, query: pending.saved.query, until: Date.now() + 120000 };
  }, [demoWallet]);
  useLayoutEffect(() => {
    let first = 0, second = 0, interrupted = false;
    const timers: number[] = [];
    function cancel() { cancelAnimationFrame(first); cancelAnimationFrame(second); timers.splice(0).forEach(clearTimeout); }
    function interrupt() { interrupted = true; cancel(); }
    function restore() {
      const anchors = window.location.hash.slice(1).toLowerCase().split("#");
      const fragment = "#" + anchors[0];
      const answerId = anchors.every(anchor => anchor === anchors[0]) && faqItems.find(item => fragment === `#faq-${item.id}`);
      if (answerId && window.location.hash !== fragment) {
        window.history.replaceState(window.history.state, "", `#faq-${answerId.id}`);
      }
      let saved = readFaqReturn(window.history.state, window.location.href);
      const explicitReturn = explicitFaqReturns[window.location.hash as keyof typeof explicitFaqReturns];
      if (explicitReturn) {
        try {
          const returned = readFaqReturn(JSON.parse(sessionStorage.getItem(explicitReturn.key) ?? "null"), window.location.href);
          sessionStorage.removeItem(explicitReturn.key);
          if (returned) {
            saved = returned;
            window.history.replaceState({ ...window.history.state, [faqReturnKey]: saved }, "");
          }
        } catch { /* The direct answer link works without a recorded search. */ }
      }
      const direct = faqItems.find(item => window.location.hash === `#faq-${item.id}`);
      const missing = !direct && window.location.hash.startsWith("#faq-") && window.location.hash !== "#faq-intro";
      setAnswerMissing(missing);
      if (missing && !saved) {
        cancel(); interrupted = false;
        first = requestAnimationFrame(() => {
          if (interrupted) return;
          const field = document.getElementById("faq-search");
          if (field) { field.focus({ preventScroll: true }); revealBelowHeader(field); }
        });
      }
      const destination: FaqReturn | null = saved ?? (direct ? {
        href: window.location.href, query: "", category: "all" as const, expanded: [direct.id], collapsed: [],
        scrollY: 0, answer: direct.id, answerTop: 0, answerLink: explicitReturn ? direct.action.href : undefined,
      } : null);
      if (!destination) return;
      const followUp = destination.answerLink && destination.answer;
      setRemoteResults(destination.sharedResults ?? null); setQuery(destination.query); setCategory(destination.category);
      setExpanded(followUp && !destination.expanded.includes(followUp) ? [...destination.expanded, followUp] : destination.expanded);
      setCollapsed((destination.collapsed ?? []).filter(id => id !== followUp));
      cancel(); interrupted = false;
      let focused = false;
      const align = () => {
        if (interrupted) return;
        cancelAnimationFrame(first); cancelAnimationFrame(second);
        first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
          if (interrupted || window.location.href !== destination.href) return;
          const answer = Array.from(panel.current?.querySelectorAll<HTMLElement>("[data-faq-id]") ?? []).find(element => element.dataset.faqId === destination.answer);
          const header = Math.max(0, document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0);
          const top = answer ? window.scrollY + answer.getBoundingClientRect().top - Math.max(header + 12, destination.answerTop) : destination.scrollY;
          window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
          if (answer || destination.answerLink) {
            const scope = answer ?? panel.current?.querySelector("[data-faq-empty]");
            const action = destination.answerLink
              ? Array.from(scope?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []).find(candidate => candidate.getAttribute("href") === destination.answerLink)
              : null;
            const link = action?.getClientRects().length ? action : scope?.querySelector("summary");
            if (link?.getClientRects().length) {
              if (!focused) link.focus({ preventScroll: true });
              if (document.activeElement === link && (link.getBoundingClientRect().bottom > window.innerHeight || link.getBoundingClientRect().top < header)) revealBelowHeader(link);
              focused = true;
            }
          }
        }); });
      };
      align(); for (const delay of [150, 400, 900]) timers.push(window.setTimeout(align, delay));
    }
    restore(); window.addEventListener("popstate", restore); window.addEventListener("pageshow", restore); window.addEventListener("hashchange", restore);
    for (const name of ["pointerdown", "touchstart", "wheel", "keydown"]) window.addEventListener(name, interrupt, { passive: true });
    return () => {
      cancel(); window.removeEventListener("popstate", restore); window.removeEventListener("pageshow", restore); window.removeEventListener("hashchange", restore);
      for (const name of ["pointerdown", "touchstart", "wheel", "keydown"]) window.removeEventListener(name, interrupt);
    };
  }, []);
  return <section data-demo-page-detail={sharedDetail} ref={panel} aria-label="Find an answer" onClickCapture={event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.target && anchor.target !== "_self") return;
    const answer = anchor.closest<HTMLElement>("[data-faq-id]");
    const returnUrl = new URL(window.location.href);
    // The other screen can return to the public question without receiving this tab's search.
    if (demoWallet && answer && anchor.origin === returnUrl.origin && anchor.pathname !== returnUrl.pathname) {
      returnUrl.hash = answer.id;
    }
    const saved: FaqReturn = { href: returnUrl.href, query, category, collapsed, sharedResults: remoteResults ?? undefined,
      expanded: Array.from(panel.current?.querySelectorAll<HTMLDetailsElement>("details[open][data-faq-id]") ?? []).map(element => element.dataset.faqId!),
      scrollY: window.scrollY, answer: answer?.dataset.faqId ?? null, answerTop: answer?.getBoundingClientRect().top ?? 0,
      answerLink: answer || anchor.closest("[data-faq-empty]") ? anchor.getAttribute("href") ?? undefined : undefined };
    window.history.replaceState({ ...window.history.state, [faqReturnKey]: saved }, "", returnUrl.href);
    const fragment = `#faq-${saved.answer}` as keyof typeof explicitFaqReturns;
    const explicitReturn = explicitFaqReturns[fragment];
    if (explicitReturn && anchor.pathname === explicitReturn.pathname) {
      try {
        sessionStorage.setItem(explicitReturn.key, JSON.stringify({
          [faqReturnKey]: { ...saved, href: new URL("/faq" + fragment, window.location.origin).href },
        }));
      } catch { /* Browser Back still has its own bookmark. */ }
    }
  }}>
    {answerMissing && <p role="status" className="mb-3 text-sm text-amber-200">That FAQ answer is unavailable. Search for a current answer below.</p>}
    <div className={`${styles.ticket} ${styles.panel}`}>
      <label htmlFor="faq-search" className="block text-lg font-extrabold">What do you need help with?</label>
      <div className={styles.searchRow}><div className={`${styles.ticket} ${styles.field}`}><input ref={searchInput} id="faq-search" type="search" maxLength={200} value={query} onChange={event => changeQuery(event.target.value)} placeholder="Try ‘undo’, ‘gift card’, or ‘password’" aria-controls="faq-results" /></div>{searchedView ? <button type="button" onClick={clearQuery} className={`${styles.ticket} ${styles.button}`}>Clear</button> : null}</div>
      <p className={`mt-2 text-xs leading-5 ${styles.muted}`}>Answers update as you type. No search button or extra page.</p>
    </div>
    <div aria-label="Question topics" className={styles.topics}>{faqCategories.map(([key, label]) => <button key={key} type="button" aria-controls="faq-results" aria-pressed={category === key} onClick={() => changeCategory(key)} className={`${styles.ticket} ${styles.button}`}>{label}</button>)}</div>
    <p role="status" className="mb-4 text-sm text-white/65">{fillerOnly ? "Enter a topic word, such as password or gift card. " : ""}{items.length} {items.length === 1 ? "answer" : "answers"}{remoteResults !== null ? " in the shared search" : searching ? " matching your search" : ""}</p>
    <div id="faq-results" className="space-y-3">{items.length ? items.map(item => <FaqAnswer key={JSON.stringify([item.id, searching ? query.trim() : null])} item={changePassword && item.id === "password" ? { ...item, action: { label: "Open Change password", href: "/account/security#change-password" } } : item} expanded={searching ? !collapsed.includes(item.id) : expanded.includes(item.id)} onToggle={open => {
      if (searching && open === collapsed.includes(item.id)) {
        const next = open ? collapsed.filter(id => id !== item.id) : [...collapsed, item.id];
        updateBookmark({ collapsed: next, answer: item.id, answerTop: document.getElementById(`faq-${item.id}`)?.getBoundingClientRect().top ?? 0 }); setCollapsed(next);
      } else if (!searching && open !== expanded.includes(item.id)) {
        const next = open ? expanded.includes(item.id) ? expanded : [...expanded, item.id] : expanded.filter(id => id !== item.id);
        // Ignore a native toggle caused by restoring the same controlled state.
        if (next !== expanded) {
          updateBookmark({ expanded: next, answer: item.id, answerTop: document.getElementById(`faq-${item.id}`)?.getBoundingClientRect().top ?? 0 });
          setExpanded(next);
        }
      }
    }} />) : <div data-faq-empty className={`${styles.ticket} ${styles.panel}`}><h2 className="text-xl font-extrabold break-words">{invalidSearch ? "Enter a word to search for answers." : otherTopicMatches ? "No matches in this topic." : query.trim() ? <>No answers found for &ldquo;{query.trim()}&rdquo;.</> : "No answers found in this topic."}</h2><p className={`mt-2 ${styles.muted}`}>{otherTopicMatches ? "Other topics have answers for this search." : "Try different words or contact Support."}</p><div className="mt-4 flex flex-wrap gap-3">{otherTopicMatches ? <button type="button" onClick={() => { changeCategory("all");
      const field = document.getElementById("faq-search");
      field?.focus({ preventScroll: true });
      requestAnimationFrame(() => { if (field && document.activeElement === field) revealBelowHeader(field); }); }} className={`${styles.ticket} ${styles.button} ${styles.primary}`}>Search all topics</button> : null}<button type="button" onClick={clearQuery} className={`${styles.ticket} ${styles.button}`}>Clear search</button><Link href="/contact#message" className={`${styles.ticket} ${styles.button}`}>Contact Support</Link></div></div>}</div>
  </section>;
}
