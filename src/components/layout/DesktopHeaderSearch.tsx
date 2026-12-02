"use client";

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFirstDemoSearch } from "./useFirstDemoSearch";
import { isDemoOffline, keepSharedSearchFocusOffline, usePersonalDemoSession } from "./PersonalDemoSession";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { scrollToCurrentSearch, searchExamples, searchResultsHref } from "@/lib/navigation/search-examples";
import { useVoiceSearch } from "@/components/search/useVoiceSearch";
import { requestBrowseResultsFocus } from "@/components/catalog/SearchResultsAutoScroll";
import { SHARED_SHOPPING_DESTINATION } from "@/lib/personal-demo/shared-view";
import { deferShoppingSearch } from "@/lib/personal-demo/shopping-handoff";
import { catalogSearchLimitMessage, catalogSearchTooLong, invalidCatalogSearch, invalidCatalogSearchMessage, maxCatalogSearchLength } from "@/lib/catalog/search-text";

function HeaderMicrophoneIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-6 w-6" fill="none">
      <rect x="10" y="2" width="12" height="18" rx="6" fill="currentColor" />
      <path
        d="M6 14v1.5a10 10 0 0 0 20 0V14M16 25.5V30M10 30h12"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const SearchDraftContext = createContext<{ query: string; setQuery: (value: string) => void } | null>(null);
const headerDraftKey = "zeroLossHeaderSearchDraft";

function currentSearchRoute() {
  return location.pathname + "?" + new URLSearchParams(location.search).toString();
}

function SearchDraftSession({ pathname, routeKey, initialQuery, children }: { pathname: string; routeKey: string; initialQuery: string; children: ReactNode }) {
  const [query, updateQuery] = useState(initialQuery);
  const scope = JSON.stringify([pathname, initialQuery]);
  const [previousScope, setPreviousScope] = useState(scope);
  if (previousScope !== scope) {
    setPreviousScope(scope);
    updateQuery(initialQuery);
  }
  const setQuery = useCallback((value: string) => {
    updateQuery(value);
    const state = { ...window.history.state };
    if (value === initialQuery) {
      if (!state[headerDraftKey]) return;
      delete state[headerDraftKey];
    } else {
      if (state[headerDraftKey]?.routeKey === routeKey && state[headerDraftKey]?.value === value) return;
      state[headerDraftKey] = { routeKey, value };
    }
    try { window.history.replaceState(state, ""); } catch { /* The search input still works. */ }
  }, [initialQuery, routeKey]);
  const previousVisit = useRef({ scope, routeKey });
  const popRoute = useRef<string | null>(null);
  const arrive = useEffectEvent((carryForward: boolean) => {
    if (routeKey !== currentSearchRoute()) return;
    const returned = popRoute.current === routeKey;
    popRoute.current = null;
    const saved = history.state?.[headerDraftKey];
    if (saved?.routeKey === routeKey && typeof saved.value === "string" && saved.value.length <= maxCatalogSearchLength) {
      updateQuery(saved.value);
    } else if (returned) {
      updateQuery(initialQuery);
    } else if (carryForward && query !== initialQuery) {
      setQuery(query);
    }
  });
  useLayoutEffect(() => {
    const rememberBackOrForward = () => {
      popRoute.current = currentSearchRoute();
      if (popRoute.current === routeKey) arrive(false);
    };
    window.addEventListener("popstate", rememberBackOrForward, true);
    return () => window.removeEventListener("popstate", rememberBackOrForward, true);
  }, [routeKey]);
  useLayoutEffect(() => {
    const previous = previousVisit.current;
    const frame = requestAnimationFrame(() => {
      // A compatible filter change keeps the typed draft and gives the new
      // history entry its own copy. Back and Forward restore their own entries.
      arrive(previous.scope === scope && previous.routeKey !== routeKey);
      previousVisit.current = { scope, routeKey };
    });
    return () => cancelAnimationFrame(frame);
  }, [routeKey, scope]);
  const value = useMemo(() => ({ query, setQuery }), [query, setQuery]);
  return <SearchDraftContext.Provider value={value}>{children}</SearchDraftContext.Provider>;
}

/** One route-scoped draft for both responsive search boxes, including voice and suggestions. */
export function SharedHeaderSearchDraft({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialQuery = pathname === "/browse" ? searchParams.get("q")?.trim() ?? "" : "";
  return <SearchDraftSession pathname={pathname} routeKey={`${pathname}?${searchParams.toString()}`} initialQuery={initialQuery}>{children}</SearchDraftSession>;
}

type SearchOptions = { inputId?: string; active?: boolean; onActivate?: () => void; onSubmitted?: () => void; onDismiss?: () => void };
function HeaderSearchForm({ inputId, initialQuery, active, onActivate, onSubmitted, onDismiss, navigate }: SearchOptions & { inputId: string; initialQuery: string; navigate?: (href: string) => void }) {
  const [localQuery, setLocalQuery] = useState(initialQuery);
  const draft = useContext(SearchDraftContext);
  const query = draft?.query ?? localQuery;
  const setQuery = draft?.setQuery ?? setLocalQuery;
  const tooLong = catalogSearchTooLong(query.trim());
  const invalid = invalidCatalogSearch(query);
  const invalidQuery = tooLong || invalid;
  const personalDemo = usePersonalDemoSession();
  const voice = useVoiceSearch(setQuery);
  const stopVoice = voice.cancel;
  const inputRef = useRef<HTMLInputElement>(null);
  const [suggestions, setSuggestions] = useState(false);
  useFirstDemoSearch(inputRef, value => { setQuery(value); setSuggestions(false); });
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // The other responsive search box can edit this same draft.
    stopVoice();
  }, [query, stopVoice]);
  useEffect(() => {
    if (!suggestions) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !formRef.current?.contains(event.target)) setSuggestions(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [suggestions]);
  useEffect(() => {
    if (active === false) {
      stopVoice();
      inputRef.current?.blur();
    }
  }, [active, stopVoice]);

  const toggleVoiceSearch = () => { setSuggestions(false); onActivate?.(); voice.toggle(); };

  return (
    <form
      ref={formRef}
      role="search"
      aria-label="Search all prizes"
      action="/browse"
      method="get"
      onSubmit={event => {
        if (voice.busy || !query.trim() || invalidQuery) {
          event.preventDefault();
          if (invalidQuery) inputRef.current?.focus();
          return;
        }
        if (keepSharedSearchFocusOffline(inputRef.current)) {
          event.preventDefault();
          return;
        }
        setSuggestions(false);
        voice.cancel();
        inputRef.current?.blur();
        onSubmitted?.();
        if (isDemoOffline(personalDemo)) {
          event.preventDefault();
          return;
        }
        const href = searchResultsHref(query);
        if (!navigate || !deferShoppingSearch(href))
          window.dispatchEvent(new CustomEvent(SHARED_SHOPPING_DESTINATION, { detail: navigate ? href : href.split("#")[0] }));
        if (navigate) {
          event.preventDefault();
          requestBrowseResultsFocus(href);
          navigate(href);
        }
      }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSuggestions(false); }}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        voice.reset();
        setSuggestions(false);
        onDismiss?.();
      }}
      className="relative mx-auto flex h-9 min-w-0 max-w-[760px] flex-1 items-center rounded-full bg-[#f5f7fa] px-3 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.55)] sm:h-10 sm:min-w-[240px] sm:px-4"
    >
      <button type="submit" aria-label="Search catalog" title="Search catalog" className="relative mr-3 h-5 w-5 shrink-0 text-[#087feb]">
        <span className="absolute left-0 top-0 h-3.5 w-3.5 rounded-full border-2 border-current" />
        <span className="absolute left-[12px] top-[12px] h-0.5 w-2 origin-left rotate-45 rounded-full bg-current" />
      </button>
      <label htmlFor={inputId} className="sr-only">Search all prizes</label>
      <input
        ref={inputRef}
        id={inputId}
        name="q"
        type="search"
        autoComplete="off"
        maxLength={maxCatalogSearchLength}
        aria-invalid={invalidQuery || undefined}
        aria-describedby={invalidQuery ? `${inputId}-limit` : undefined}
        value={query}
        onChange={(event) => { voice.reset(); setQuery(event.target.value); setSuggestions(false); }}
        onFocus={() => { onActivate?.(); setSuggestions(true); }}
        onClick={() => setSuggestions(true)}
        aria-controls={suggestions && active !== false ? `${inputId}-suggestions` : undefined}
        enterKeyHint="search"
        placeholder="Search all prizes"
        className="min-w-0 flex-1 bg-transparent [&::-webkit-search-cancel-button]:hidden text-[14px] text-[#00132e] outline-none placeholder:text-slate-500"
      />
      {invalidQuery ? <span id={`${inputId}-limit`} role="status" className="absolute inset-x-0 top-full z-[51] mt-2 rounded-xl bg-[#052749] p-2 text-xs font-bold text-white">{invalid ? invalidCatalogSearchMessage : catalogSearchLimitMessage}</span> : null}
      {query ? <button type="button" aria-label="Clear search" onClick={() => { voice.reset(); setQuery(""); setSuggestions(false); inputRef.current?.focus(); }} className="ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-xl text-[#365875] hover:bg-slate-200">×</button> : null}
      {query.trim() && !voice.busy && !invalidQuery ? (
        <button type="submit" aria-label="Go to search results" className="ml-2 min-h-8 shrink-0 rounded-full bg-[#0068c9] px-3 text-sm font-black text-white transition hover:bg-[#005fc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087feb]">
          Go
        </button>
      ) : null}
      <button
        type="button"
        onClick={toggleVoiceSearch}
        disabled={voice.finishing}
        aria-label={voice.finishing ? "Finishing voice search" : voice.listening ? "Stop voice search" : "Start voice search"}
        aria-pressed={voice.listening}
        title="Search with your voice"
        className={`relative ml-1 grid h-8 w-8 sm:ml-3 shrink-0 place-items-center rounded-full transition-colors ${
          voice.listening
            ? "bg-[var(--live)] text-[#00132e]"
            : "text-[#087feb] hover:bg-[#087feb]/10"
        }`}
      >
        <HeaderMicrophoneIcon />
      </button>
      {onDismiss ? <button type="button" aria-label="Close search" onClick={() => { voice.cancel(); onDismiss(); }} className="ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-xl text-[#00132e] hover:bg-slate-200">×</button> : null}
      {suggestions && active !== false ? <div id={`${inputId}-suggestions`} role="group" aria-label="Try a search" className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-cyan-300 bg-[#052749] p-2 text-white shadow-xl">
        <p className="px-2 py-1 text-xs font-bold text-cyan-200">Try a search</p>
        {searchExamples.map(example => <button key={example} type="button" className="block min-h-9 w-full rounded-lg px-3 py-2 text-left text-sm font-bold hover:bg-[#124674] focus-visible:bg-[#124674] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" onPointerDown={event => event.preventDefault()} onClick={() => { voice.reset(); setQuery(example); inputRef.current?.focus(); setSuggestions(false); }}>{example}</button>)}
      </div> : null}
      {voice.finishing ? <span role="status" className="absolute left-2 right-2 top-full rounded-lg bg-white p-3 text-sm text-[#00132e] shadow-lg">Finishing voice search…</span> : null}
      {voice.error ? <span role="status" className="absolute left-2 right-2 top-full rounded-lg bg-white p-3 text-sm text-[#00132e] shadow-lg">{voice.error}</span> : null}
    </form>
  );
}

export function DesktopHeaderSearch({ inputId = "desktop-header-search", ...options }: SearchOptions) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const currentQuery = pathname === "/browse" ? searchParams.get("q")?.trim() ?? "" : "";
  return <HeaderSearchForm key={`${pathname}:${currentQuery}`} inputId={inputId} initialQuery={currentQuery} {...options} navigate={href => { if (!scrollToCurrentSearch(href)) router.push(href); }} />;
}

export function DesktopHeaderSearchFallback({ inputId = "desktop-header-search", initialQuery = "", ...options }: SearchOptions & { initialQuery?: string; navigate?: (href: string) => void }) {
  return <HeaderSearchForm inputId={inputId} initialQuery={initialQuery} {...options} />;
}
