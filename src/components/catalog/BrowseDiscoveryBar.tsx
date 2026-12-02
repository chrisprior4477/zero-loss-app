"use client";

import Link from "next/link";
import Image from "next/image";
import { DemoOutcomeLetter } from "./DemoOutcomeLetter";
import { BrowseResultsLink } from "./BrowsePrizeLink";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { FilterForm, type BrowseFilterProps, type BrowseFilterDraft } from "./BrowseFilters";
import { searchRetailerDirectory } from "@/lib/catalog/retailer-directory-search";
import { discoveryCategoryHref } from "@/lib/catalog/discovery-navigation";
import { browseCategoryProductType, browsePrizeValueLabel, parseBrowseFilterState } from "@/lib/catalog/browse-filters";
import { catalogSearchLimitMessage, catalogSearchTooLong, invalidCatalogSearch, invalidCatalogSearchMessage, maxCatalogSearchLength, searchTextMatches } from "@/lib/catalog/search-text";
import { marketplaceCategories, marketplaceCategoryHref, type MarketplaceCategoryId } from "@/lib/catalog/navigation";
import { productHrefWithBrowseReturn } from "@/lib/catalog/product-return";
import { useMenuViewport } from "@/components/layout/useMenuViewport";
import { useDialogBack } from "@/components/account/useDialogBack";
import { isDemoOffline, keepSharedSearchFocusOffline, usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { containDialogTab, restoreDialogTrigger } from "@/components/account/dialog-keyboard";
import { VoiceSearchControl } from "@/components/home/VoiceSearchButton";
import { useVoiceSearch } from "@/components/search/useVoiceSearch";
import { scrollToCurrentSearch } from "@/lib/navigation/search-examples";
import styles from "./browse-discovery.module.css";
import { BrowseSearchScope, useBrowseResultsSearch } from "./BrowseResultsSearch";
import { forgetBrowseLowerTrigger, rememberBrowseCategoryTrigger, rememberBrowseLowerTrigger, requestBrowseResultsFocus } from "./SearchResultsAutoScroll";
import popupStyles from "@/components/layout/responsive-popup.module.css";
import { retailerView, validRetailerView } from "@/lib/personal-demo/retailer-view";
import { categoriesAt, categoryPositions, readCategoryView } from "@/lib/personal-demo/category-view";

const BrowseControlsContext = createContext<ReactNode>(null);
type BrowsePanel = "categories" | "filters";
type ControlsPosition = "top" | "bottom";
type PrizeCategoryChoice = { id: MarketplaceCategoryId | ""; label: string };
export type BrowsePreviewProduct = {
  slug: string;
  title: string;
  image: string;
  remaining: number;
};
type PreviewResume = { destination: string; category: string; position: ControlsPosition; expires: number };
const previewHistoryKey = "zeroLossCategoryPreviewReturn";
let pendingPreview: PreviewResume | null = null;

type FirstBrowsePanel = {
  href: string; expires: number; panel: BrowsePanel; position: ControlsPosition; trigger: "categories" | "filter";
  mode: "categories" | "retailers"; queries: Record<"categories" | "retailers", string>; preview: string | null;
  refine: { category: MarketplaceCategoryId | null; href: string } | null; draft?: BrowseFilterDraft;
  historyKey?: string; historyLength: number; markers: Record<string, string>; input?: string; caret?: number | null;
};
// Only a public picker from this tab can be resumed when its first wallet starts.
let firstBrowsePanel: FirstBrowsePanel | undefined;
const browseHistoryScopes = ["zeroLossDialog-browse-discovery", "zeroLossDialog-browse-category-refine"];
function currentHistoryKey() {
  return (window as Window & { navigation?: { currentEntry?: { key: string } } }).navigation?.currentEntry?.key;
}

function rememberPreview(destination: string, category: string, position: ControlsPosition) {
  pendingPreview = { destination, category, position, expires: Date.now() + 10_000 };
}

function comparableBrowseHref(href: string) {
  const url = new URL(href, "https://zeroloss.local");
  url.searchParams.sort();
  return url.pathname + url.search;
}

export function BrowseDiscoveryFooterControls() {
  const controls = useContext(BrowseControlsContext);
  return <div className={`${styles.controls} ${styles.footerControls}`} role="group" aria-label="Browse options at the bottom">{controls}</div>;
}

export function BrowseDiscoveryBar(props: BrowseFilterProps & {
  browseHref: string; scopedOfferRetailers?: string[];
  previews?: Record<string, BrowsePreviewProduct[]>; searchField?: ReactNode; children?: ReactNode;
}) {
  const router = useRouter();
  const desktop = useMenuViewport() === "desktop";
  const previousDesktop = useRef(desktop);
  const dialog = useRef<HTMLDialogElement>(null);
  const categoryList = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const pickerInput = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const previewFocus = useRef<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const lastPanel = useRef<{ panel: BrowsePanel; position: ControlsPosition; trigger: HTMLButtonElement; href: string; queries: Record<"categories" | "retailers", string>; mode: "categories" | "retailers"; preview: string | null } | null>(null);
  const topCategories = useRef<HTMLButtonElement>(null);
  const bottomCategories = useRef<HTMLButtonElement>(null);
  const [openPanel, setOpenPanel] = useState<{ panel: BrowsePanel; position: ControlsPosition } | null>(null);
  const panel = openPanel?.panel;
  const panelOpen = Boolean(panel);
  const [mode, setMode] = useState<"categories" | "retailers">("categories");
  const [queries, setQueries] = useState({ categories: "", retailers: "" });
  const [followedRetailers, setFollowedRetailers] = useState<Set<string> | null>(null);
  const [followedCategories, setFollowedCategories] = useState<ReturnType<typeof readCategoryView>>(null);
  const query = queries[mode];
  const filterDraft = useRef<BrowseFilterDraft | undefined>(undefined);
  const [initialFilterDraft, setInitialFilterDraft] = useState<BrowseFilterDraft>();
  function setQuery(value: string) {
    if (mode === "retailers") setFollowedRetailers(null);
    else setFollowedCategories(null);
    window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    setQueries(current => ({ ...current, [mode]: value }));
  }
  function changeMode(next: typeof mode) {
    if (next === mode) return;
    pickerVoice.reset();
    setMode(next);
    setPreview(null);
  }
  const [preview, setPreview] = useState<string | null>(null);
  useLayoutEffect(() => {
    const follow = (event: Event) => {
      const detail = (event as CustomEvent<string | null>).detail;
      const matches = readCategoryView(detail);
      setQueries(current => ({ ...current, categories: "" }));
      setFollowedCategories(matches);
      setPreview(matches ? matches.preview : detail);
    };
    const followRetailers = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (!validRetailerView(detail)) return;
      setQueries(current => ({ ...current, retailers: "" }));
      setFollowedRetailers(detail === "retailers:all" ? null : new Set(detail.slice("retailers:list:".length).split("|")));
    };
    window.addEventListener("zl-demo-follow-retailers", followRetailers);
    window.addEventListener("zl-demo-follow-category", follow);
    return () => {
      window.removeEventListener("zl-demo-follow-retailers", followRetailers);
      window.removeEventListener("zl-demo-follow-category", follow);
    };
  }, []);
  const [refineTarget, setRefineTarget] = useState<{ category: MarketplaceCategoryId | null; href: string } | null>(null);
  const [refineVisit, setRefineVisit] = useState(0);
  const refining = panel === "filters" ? refineTarget : null;
  const demo = usePersonalDemoSession();
  const panelHistory = useRef<Pick<FirstBrowsePanel, "historyKey" | "historyLength" | "markers"> | null>(null);
  const capturePublicPanel = useEffectEvent((href: string) => {
    if (!openPanel || !panelHistory.current || href !== location.href) return;
    const active = document.activeElement;
    const field = active instanceof HTMLInputElement && dialog.current?.contains(active) ? active : null;
    firstBrowsePanel = {
      ...openPanel, ...panelHistory.current, href, expires: Date.now() + 60_000,
      trigger: opener.current?.hasAttribute("data-browse-filter") ? "filter" : "categories",
      mode, queries, preview, refine: refineTarget, draft: filterDraft.current,
      input: field?.type === "search" ? (field === pickerInput.current ? "picker" : "filter-search") : undefined,
      caret: field?.type === "search" ? field.selectionStart : undefined,
    };
  });
  const restorePublicPanel = useEffectEvent((saved: FirstBrowsePanel) => {
    const trigger = document.querySelector<HTMLButtonElement>(`[data-browse-${saved.trigger}="${saved.position}"]`);
    if (!trigger) return;
    opener.current = trigger;
    setMode(saved.mode); setQueries(saved.queries); setPreview(saved.preview);
    setInitialFilterDraft(saved.draft); setRefineTarget(saved.refine);
    setOpenPanel({ panel: saved.panel, position: saved.position });
    if (!saved.input) return;
    const frame = requestAnimationFrame(() => {
      const input = saved.input === "picker" ? pickerInput.current : dialog.current?.querySelector<HTMLInputElement>('input[name="q"]');
      input?.focus({ preventScroll: true });
      if (saved.caret != null) input?.setSelectionRange(saved.caret, saved.caret);
    });
    return () => cancelAnimationFrame(frame);
  });
  useLayoutEffect(() => {
    const href = location.href;
    const saved = firstBrowsePanel;
    if (demo && saved?.href === href && saved.expires >= Date.now()) {
      const sameStep = saved.historyKey ? currentHistoryKey() === saved.historyKey : history.length === saved.historyLength;
      if (sameStep) {
        // Transfer the open steps to the new picker before the old one cleans up.
        const state = { ...history.state };
        for (const scope of Object.keys(saved.markers)) state[scope] = crypto.randomUUID();
        history.replaceState(state, "");
      }
      let cancelFocus: (() => void) | undefined;
      const frame = requestAnimationFrame(() => {
        if (firstBrowsePanel !== saved || location.href !== href) return;
        firstBrowsePanel = undefined;
        cancelFocus = restorePublicPanel(saved);
      });
      return () => { cancelAnimationFrame(frame); cancelFocus?.(); };
    }
    firstBrowsePanel = undefined;
    if (!demo && document.querySelector("[data-first-demo-visit]")) return () => capturePublicPanel(href);
  }, [demo]);
  const [localSearch, setLocalSearch] = useState(props.searchTerm);
  const session = useBrowseResultsSearch();
  const search = session?.draft ?? localSearch;
  const setSearch = session?.setDraft ?? setLocalSearch;
  const connectSearchInput = useCallback((node: HTMLInputElement | null) => {
    if (node && !searchInput.current && node.value !== node.defaultValue) {
      const typed = node.value;
      queueMicrotask(() => setSearch(typed));
    }
    searchInput.current = node;
  }, [setSearch]);
  const voice = useVoiceSearch(value => { session?.setEditor(null); setSearch(value); });
  const invalidSearch = invalidCatalogSearch(search);
  const showSearchLimit = (catalogSearchTooLong(search.trim()) || invalidSearch) && (!session?.editor || session.editor === "top");
  const pickerVoice = useVoiceSearch(value => { setQuery(value); setPreview(null); });
  const id = useId();
  const categoryLabel = props.subcategory || marketplaceCategories.find(category => category.id === props.selectedCategory)?.label;
  const retailerScope = props.filters.retailer || props.selectedRetailerGroup?.category;
  const scope = [...new Set([retailerScope, categoryLabel].filter(Boolean))].join(" in ");
  const searchLabel = scope ? `Search ${scope}` : "Search all prizes";
  const withoutRetailer = new URL(props.browseHref, "https://zeroloss.local");
  withoutRetailer.searchParams.delete("retailer");
  if (!props.selectedRetailerGroup) withoutRetailer.searchParams.delete("partnerCategory");
  withoutRetailer.searchParams.delete("batch");
  const withoutRetailerGroup = new URL(props.browseHref, "https://zeroloss.local");
  withoutRetailerGroup.searchParams.delete("partnerCategory");
  withoutRetailerGroup.searchParams.delete("batch");
  const withoutBudget = new URL(props.browseHref, "https://zeroloss.local");
  withoutBudget.searchParams.delete("batch");
  withoutBudget.searchParams.delete("minValue");
  withoutBudget.searchParams.delete("maxValue");
  const budgetLabel = browsePrizeValueLabel(props.filters);
  const activeCount = Number(props.filters.type !== "all") + Number(props.filters.availableOnly) + Number(Boolean(props.ticketsLeft))
    + Number(props.filters.minValue !== null || props.filters.maxValue !== null)
    + Number(props.filters.sort !== "featured" || props.filters.featuredExplicit === true);
  const categoryMatches = mode === "categories" ? followedCategories : null;
  const categorySearchActive = Boolean(query.trim() || categoryMatches);
  const prizeCategories = categoryMatches ? categoriesAt(marketplaceCategories, categoryMatches.prizes)
    : marketplaceCategories.filter(category => !query.trim() || searchTextMatches(category.label, query));
  const prizeCategoryLabels = new Set(prizeCategories.map(category => category.label.toLowerCase()));
  const groups = categoryMatches ? categoriesAt(props.retailerGroups, categoryMatches.retailers) : query.trim().length > 1
    ? searchRetailerDirectory(props.retailerGroups, query.trim(), props.retailerGroups.length)
    : props.retailerGroups.filter(group => !query.trim() || group.category.toLowerCase().startsWith(query.trim().toLowerCase()));
  const scopedOfferRetailers = props.scopedOfferRetailers ? new Set(props.scopedOfferRetailers) : null;
  function allCategoriesRetailerHref(retailer: string) {
    const url = new URL(props.browseHref, "https://zeroloss.local");
    for (const key of ["category", "subcategory", "partnerCategory", "batch", "groceryIdea", "ticketsLeft", "q", "type", "minValue", "maxValue", "available"]) url.searchParams.delete(key);
    if (url.searchParams.get("sort") === "ending-soon") url.searchParams.delete("sort");
    url.searchParams.set("retailer", retailer);
    return `${url.pathname}${url.search}#search-results`;
  }
  const distinctGroups = groups.filter(group => !prizeCategoryLabels.has(group.category.toLowerCase()));
  const previewKey = preview === "" ? "all-categories" : preview ?? "";
  const categoryDetail = mode === "categories" && categorySearchActive
    ? ["cats", previewKey, categoryPositions(marketplaceCategories, prizeCategories), categoryPositions(props.retailerGroups, groups)].join(":")
    : previewKey || undefined;
  const retailerSearchActive = Boolean(query.trim() || mode === "retailers" && followedRetailers);
  const retailerGroups = retailerSearchActive ? props.retailerGroups : props.selectedRetailerGroup ? [props.selectedRetailerGroup] : props.retailerGroups;
  const retailers = Array.from(new Map(retailerGroups.flatMap(group => group.options.map(option => [option.value, { ...option, groupId: group.id }] as const))).values())
    .filter(option => mode === "retailers" && followedRetailers ? followedRetailers.has(encodeURIComponent(option.value)) : !query.trim() || searchTextMatches(option.label, query))
    .sort((left, right) => left.label.localeCompare(right.label));

  useLayoutEffect(() => {
    if (!panelOpen) return;
    const element = dialog.current;
    element?.showModal();
    const previousOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    // Keep the chosen row in view when reopening the scrolling picker.
    const frame = requestAnimationFrame(() => {
      if (!window.matchMedia("(min-width: 1024px)").matches) categoryList.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" });
    });
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      element?.close();
      restoreDialogTrigger(opener.current, opener.current?.dataset.browseFilter === "bottom" || opener.current?.dataset.browseCategories === "bottom");
    };
  }, [panelOpen]);

  useLayoutEffect(() => {
    const changed = previousDesktop.current !== desktop;
    previousDesktop.current = desktop;
    if (!changed || panel !== "categories" || dialog.current?.contains(document.activeElement)) return;
    const category = Array.from(categoryList.current?.querySelectorAll<HTMLButtonElement>("[data-prize-category]") ?? [])
      .find(button => button.dataset.prizeCategory === preview);
    restoreDialogTrigger(category ?? pickerInput.current);
  }, [desktop, panel, preview]);

  useLayoutEffect(() => {
    if (panel !== "categories" || preview === null) return;
    previewRef.current?.scrollIntoView?.({ block: "nearest" });
    const target = previewFocus.current;
    if (!target) return;
    previewFocus.current = null;
    const control = target === "refine"
      ? previewRef.current?.querySelector<HTMLButtonElement>("[data-refine-preview]")
      : Array.from(previewRef.current?.querySelectorAll<HTMLAnchorElement>("[data-preview-prize]") ?? [])
        .find(link => link.dataset.previewPrize === target);
    restoreDialogTrigger(control);
  }, [panel, preview]);

  useLayoutEffect(() => {
    function restorePreview() {
      const destination = comparableBrowseHref(props.browseHref);
      const state = window.history.state;
      const explicit = /^#category-preview~(top|bottom)~([a-z0-9-]*)~([a-z0-9-]+)$/.exec(window.location.hash);
      if (!desktop && !explicit) return;
      const saved = explicit
        ? { destination, position: explicit[1], category: explicit[2], slug: explicit[3] }
        : state?.[previewHistoryKey];
      const fromPrize = saved?.destination === destination && (saved.position === "top" || saved.position === "bottom")
        && typeof saved.slug === "string" && typeof saved.category === "string" && Object.hasOwn(props.previews ?? {}, saved.category);
      const resume = fromPrize ? saved as Pick<PreviewResume, "category" | "position"> : pendingPreview;
      if (!resume || (!fromPrize && (!pendingPreview || pendingPreview.expires < Date.now() || pendingPreview.destination !== destination))) return;
      if (fromPrize) {
        previewFocus.current = saved.slug;
        const nextState = { ...state };
        delete nextState[previewHistoryKey];
        window.history.replaceState(nextState, "", explicit ? "#search-results" : undefined);
        if (explicit && resume.position === "bottom") rememberBrowseLowerTrigger("categories");
      } else pendingPreview = null;
      opener.current = (resume.position === "top" ? topCategories : bottomCategories).current;
      setPreview(resume.category);
      setOpenPanel({ panel: "categories", position: resume.position });
    }
    restorePreview();
    window.addEventListener("popstate", restorePreview);
    return () => window.removeEventListener("popstate", restorePreview);
  }, [desktop, props.browseHref, props.previews]);

  function resetPicker(next: BrowsePanel, position: ControlsPosition) {
    voice.cancel();
    session?.voice.cancel();
    setPreview(null);
    setRefineTarget(null);
    setQueries({ categories: "", retailers: "" });
    setFollowedRetailers(null);
    setFollowedCategories(null);
    filterDraft.current = undefined;
    setInitialFilterDraft(undefined);
    setMode("categories"); setOpenPanel({ panel: next, position });
  }
  function open(next: BrowsePanel, position: ControlsPosition, button: HTMLButtonElement) {
    opener.current = button;
    if (position === "bottom") rememberBrowseLowerTrigger(next, scrollY);
    else forgetBrowseLowerTrigger();
    resetPicker(next, position);
  }
  function stopFilterVoice() {
    pickerVoice.cancel();
    if (panel === "filters" && session?.editor === "filters") {
      session.voice.cancel();
      session.setEditor(null);
    }
  }
  function returnToPreview() {
    stopFilterVoice();
    previewFocus.current = "refine";
    setOpenPanel(current => current && { ...current, panel: "categories" });
  }
  function dismissPicker() {
    stopFilterVoice();
    setOpenPanel(null);
  }
  useLayoutEffect(() => {
    const trigger = opener.current;
    if (openPanel && trigger && !refining) lastPanel.current = { ...openPanel, trigger, href: props.browseHref, queries, mode, preview };
  }, [openPanel, props.browseHref, queries, mode, preview, refining]);
  const endPanelHistory = useDialogBack(panelOpen, dismissPicker, false, true, false, "browse-discovery", () => {
    const last = lastPanel.current;
    if (last?.trigger.isConnected && last.href === props.browseHref) {
      opener.current = last.trigger;
      setQueries(last.queries);
      setMode(last.mode);
      setPreview(last.preview);
      setInitialFilterDraft(filterDraft.current);
      setOpenPanel({ panel: last.panel, position: last.position });
    }
  });
  const endRefineHistory = useDialogBack(Boolean(refining), returnToPreview, false, false, true, "browse-category-refine", () => {
    if (panel === "categories" && refineTarget) setOpenPanel(current => current && { ...current, panel: "filters" });
  });
  useLayoutEffect(() => {
    if (demo || !openPanel || !document.querySelector("[data-first-demo-visit]")) return;
    const markers: Record<string, string> = {};
    for (const scope of browseHistoryScopes) {
      if (typeof history.state?.[scope] === "string") markers[scope] = history.state[scope];
    }
    panelHistory.current = { historyKey: currentHistoryKey(), historyLength: history.length, markers };
  }, [demo, openPanel, refining]);
  function close() {
    if (refining) {
      endRefineHistory();
      returnToPreview();
    } else dismissPicker();
  }
  useLayoutEffect(() => {
    if (!refining) return;
    restoreDialogTrigger(dialog.current?.querySelector<HTMLInputElement>('input[name="q"]'));
  }, [refining]);
  const collection = new URL(props.browseHref, "https://zeroloss.local").searchParams.get("collection");
  function navigateFromPanel(destination: string) {
    if (isDemoOffline(demo)) return;
    if (panel === "categories" && openPanel && comparableBrowseHref(destination) !== comparableBrowseHref(props.browseHref)) {
      rememberBrowseCategoryTrigger(openPanel.position);
    }
    if (panel === "filters" && refining && openPanel) {
      const target = comparableBrowseHref(destination);
      if (target === comparableBrowseHref(props.browseHref)) { close(); return; }
      rememberPreview(target, refining.category ?? "", openPanel.position);
    }
    dismissPicker();
    if (new URL(destination, window.location.origin).href !== window.location.href) {
      endRefineHistory(true);
      endPanelHistory(true);
      if (destination.startsWith("/browse")) requestBrowseResultsFocus(destination);
      router.replace(destination, { scroll: false });
    }
  }
  const followBrowseDestination = useEffectEvent((event: Event) => {
    const url = (event as CustomEvent<string>).detail;
    if (!panelOpen || typeof url !== "string" || !/^\/browse(?:[?#]|$)/.test(url)) return;
    event.preventDefault();
    dismissPicker();
    endRefineHistory(true);
    endPanelHistory(true);
    router.replace(url, { scroll: false });
  });
  useEffect(() => {
    const follow = (event: Event) => followBrowseDestination(event);
    window.addEventListener("zl-demo-leave-browse-panel", follow);
    return () => window.removeEventListener("zl-demo-leave-browse-panel", follow);
  }, []);
  const validOuterSearch = invalidCatalogSearch(search) || catalogSearchTooLong(search.trim()) ? props.searchTerm : search.trim();
  function choose(href: string, preserveSubcategory = false, replacementSearch = validOuterSearch) {
    const url = new URL(href, "https://zeroloss.local");
    if (collection) url.searchParams.set("collection", collection);
    if (replacementSearch) url.searchParams.set("q", replacementSearch);
    if (preserveSubcategory && props.subcategory) url.searchParams.set("subcategory", props.subcategory);
    const destination = `${url.pathname}${url.search}#search-results`;
    navigateFromPanel(destination);
  }
  function prizeCategoryHref(value: string, term = search) {
    const url = new URL(marketplaceCategoryHref(value), "https://zeroloss.local");
    if (collection) url.searchParams.set("collection", collection);
    const type = browseCategoryProductType(value, props.filters.type);
    if (type !== "all") url.searchParams.set("type", type);
    if (props.filters.availableOnly) url.searchParams.set("available", "1");
    if (props.filters.minValue !== null) url.searchParams.set("minValue", String(props.filters.minValue));
    if (props.filters.maxValue !== null) url.searchParams.set("maxValue", String(props.filters.maxValue));
    const endingSoon = url.searchParams.get("sort") === "ending-soon";
    if (endingSoon && props.ticketsLeft) url.searchParams.set("ticketsLeft", props.ticketsLeft);
    if (!endingSoon && props.filters.sort !== "featured") {
      url.searchParams.set("sort", props.filters.sort);
    }
    if (endingSoon && props.selectedCategory === "ending-soon" && (props.filters.sort !== "featured" || props.filters.featuredExplicit)) {
      url.searchParams.set("category", "ending-soon");
      url.searchParams.set("sort", props.filters.sort);
    }
    if (term.trim() && !invalidCatalogSearch(term) && !catalogSearchTooLong(term.trim())) url.searchParams.set("q", term.trim());
    return `${url.pathname}${url.search}#search-results`;
  }
  function refineCategory(category: MarketplaceCategoryId | null) {
    pickerVoice.cancel();
    const href = prizeCategoryHref(category ?? "");
    setPreview(category ?? "");
    if (refineTarget?.href !== href) {
      setRefineTarget({ category, href });
      setRefineVisit(visit => visit + 1);
      filterDraft.current = undefined;
      setInitialFilterDraft(undefined);
    }
    setOpenPanel(current => current && { ...current, panel: "filters" });
  }
  const followRefine = useEffectEvent((event: Event) => {
    if (!panelOpen) return;
    const value = (event as CustomEvent<string | null>).detail;
    if (value === null) { setRefineTarget(null); return; }
    const category = marketplaceCategories.find(item => item.id === value);
    if (category || value === "all-categories") refineCategory(category?.id ?? null);
  });
  useEffect(() => {
    const follow = (event: Event) => followRefine(event);
    window.addEventListener("zl-demo-follow-refine", follow);
    return () => window.removeEventListener("zl-demo-follow-refine", follow);
  }, []);

  function choosePrizeCategory(value: string) {
    if (desktop && props.previews) {
      const term = search.trim();
      if (openPanel && term !== props.searchTerm && !invalidCatalogSearch(term) && !catalogSearchTooLong(term)) {
        const href = prizeCategoryHref(value, term);
        rememberPreview(comparableBrowseHref(href), value, openPanel.position);
        navigateFromPanel(href);
      } else setPreview(current => current === value ? null : value);
    } else navigateFromPanel(prizeCategoryHref(value));
  }
  function searchDestination(value: string, allCategories = false) {
    const url = new URL(props.browseHref, "https://zeroloss.local");
    const term = value.trim();
    if (term) url.searchParams.set("q", term);
    else url.searchParams.delete("q");
    url.searchParams.delete("batch");
    if (allCategories) {
      for (const key of ["category", "subcategory", "retailer", "partnerCategory", "groceryIdea", "ticketsLeft"]) {
        url.searchParams.delete(key);
      }
      if (url.searchParams.get("sort") === "ending-soon") url.searchParams.delete("sort");
    }
    return `${url.pathname}${url.search}#search-results`;
  }
  function applySearch(value: string, restoreSearch = false) {
    if (keepSharedSearchFocusOffline(searchInput.current)) return;
    if (isDemoOffline(demo)) {
      searchInput.current?.blur();
      return;
    }
    if (session) {
      session.search(value, undefined, restoreSearch);
      return;
    }
    const destination = searchDestination(value);
    if (restoreSearch || value.trim()) requestBrowseResultsFocus(destination, restoreSearch ? "top-search" : "heading");
    if (!scrollToCurrentSearch(destination)) router.push(destination, { scroll: false });
  }
  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (voice.busy) return;
    if (catalogSearchTooLong(search.trim()) || invalidSearch) { searchInput.current?.focus(); return; }
    voice.cancel();
    applySearch(search, Boolean(props.searchTerm && !search.trim()));
  }
  function clearSearch() {
    voice.reset();
    setSearch("");
    searchInput.current?.focus();
    if (props.searchTerm || session?.pending) applySearch("", true);
  }
  function submitPickerSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!query.trim() || pickerVoice.busy) return;
    if (catalogSearchTooLong(query.trim()) || invalidCatalogSearch(query)) { pickerInput.current?.focus(); return; }
    if (keepSharedSearchFocusOffline(pickerInput.current)) return;
    if (isDemoOffline(demo)) {
      pickerInput.current?.blur();
      return;
    }
    navigateFromPanel(searchDestination(query, true));
  }

  function navigatePreview(href: string) {
    return (event: { preventDefault: () => void }) => {
      event.preventDefault();
      navigateFromPanel(href);
    };
  }

  const categoryChoices: PrizeCategoryChoice[] = [
    ...(!categorySearchActive ? [{ id: "" as const, label: "All categories" }] : []),
    ...prizeCategories,
  ];
  const wideCategories = desktop && Boolean(props.previews) && panel === "categories";
  function prizeButton(category: PrizeCategoryChoice) {
    const current = category.id ? props.selectedCategory === category.id && !props.selectedRetailerGroup
      : !props.selectedCategory && !props.selectedRetailerGroup && !props.filters.retailer;
    return <button type="button" key={category.id} className={styles.choice}
      data-prize-category={category.id} aria-current={current ? "true" : undefined} aria-expanded={wideCategories ? preview === category.id : undefined}
      onClick={() => choosePrizeCategory(category.id)}>
      <span>{category.label}{!wideCategories && category.id ? <small>Browse prizes</small> : null}</span>
      <span aria-hidden="true">{wideCategories ? preview === category.id ? "⌄" : "›" : "→"}</span>
    </button>;
  }
  function previewSection(category: PrizeCategoryChoice) {
    const products = props.previews?.[category.id] ?? [];
    // The preview was matched on the server using the applied search.
    const href = prizeCategoryHref(category.id);
    const fullCategory = new URL(marketplaceCategoryHref(category.id), "https://zeroloss.local");
    if (collection) fullCategory.searchParams.set("collection", collection);
    const fullCategoryHref = fullCategory.pathname + fullCategory.search + "#search-results";
    const seeAllHref = products.length ? href : fullCategoryHref;
    const matchesFilters = products.length > 0 && (Boolean(search.trim()) || browseCategoryProductType(category.id, props.filters.type) !== "all" || props.filters.availableOnly
      || props.filters.minValue !== null || props.filters.maxValue !== null || category.id === "ending-soon" && Boolean(props.ticketsLeft));
    const seeAllLabel = matchesFilters ? "See matching prizes" : category.id ? "See all " + category.label : "See all products";
    return <section ref={previewRef} className={styles.preview} aria-label={`${category.label} product preview`}>
      <div className={styles.previewHeader}><h3>{category.label}{search.trim() !== props.searchTerm && props.searchTerm ? <> · “{props.searchTerm}”</> : null}</h3>{budgetLabel ? <span>{budgetLabel}</span> : null}</div>
      {products.length ? <div className={styles.previewProducts}>{products.map(product => {
        const back = `${props.browseHref.split("#")[0]}#category-preview~${openPanel?.position ?? "top"}~${category.id}~${product.slug}`;
        const destination = productHrefWithBrowseReturn(product.slug, back);
        return <Link key={product.slug} data-preview-prize={product.slug} className={styles.previewProduct} prefetch={false} href={destination}
          onNavigate={() => {
            window.history.replaceState({ ...window.history.state, [previewHistoryKey]: {
              destination: comparableBrowseHref(props.browseHref), category: category.id, position: openPanel?.position ?? "top", slug: product.slug,
            } }, "");
          }}>
          <div className={styles.previewImage}>
            <Image src={product.image} alt="" fill sizes="190px" />
            {product.remaining > 0 && <DemoOutcomeLetter product={product.slug} />}
          </div>
          <strong>{product.title}</strong>
          <small>{product.remaining ? `${product.remaining.toLocaleString()} left` : "No open entries"}</small>
        </Link>;
      })}</div> : <p className={styles.noMatches}>No matching prizes with these filters.</p>}
      <div className={styles.previewActions}>
        <Link href={seeAllHref} prefetch={false} scroll={false} onNavigate={event => { event.preventDefault(); navigateFromPanel(seeAllHref); }}>
          {seeAllLabel} <span aria-hidden="true">→</span>
        </Link>
        <button type="button" data-refine-preview onClick={() => refineCategory(category.id || null)}>Refine search</button>
      </div>
    </section>;
  }

  const retailerCategoryChoices = distinctGroups.map(group => <button type="button" key={group.id} className={styles.choice}
    aria-current={props.selectedRetailerGroup?.id === group.id ? "true" : undefined}
    onClick={() => choose(discoveryCategoryHref(group.id, props.filters, props.selectedCategory, "", props.ticketsLeft), false,
      query.trim() && !searchTextMatches(group.category, query) && group.options.some(option => searchTextMatches(option.label, query))
        ? query.trim() : validOuterSearch)}>
    <span>{group.category}<small>{group.options.filter(option => option.hasOffer).length} retailers with offers</small></span><span aria-hidden="true">→</span>
  </button>);

  const filterProps = refineTarget ? {
    ...props,
    selectedCategory: refineTarget.category, selectedRetailerGroup: null, subcategory: "",
    ticketsLeft: refineTarget.category === "ending-soon" ? props.ticketsLeft : null,
    filters: parseBrowseFilterState(Object.fromEntries(new URL(refineTarget.href, "https://zeroloss.local").searchParams), []),
    clearHref: (() => {
      const url = new URL(refineTarget.category ? marketplaceCategoryHref(refineTarget.category) : "/browse", "https://zeroloss.local");
      if (collection) url.searchParams.set("collection", collection);
      return url.pathname + url.search;
    })(),
  } : props;

  const controls = (position: ControlsPosition) => <>
    <button ref={position === "top" ? topCategories : bottomCategories} data-browse-categories={position} type="button" className={styles.control} aria-haspopup="dialog" aria-expanded={panel === "categories" && openPanel?.position === position} onClick={event => open("categories", position, event.currentTarget)}>
      <span aria-hidden="true">☷</span><span>{props.selectedRetailerGroup?.category ?? "Categories"}</span>
    </button>
    <button type="button" data-browse-filter={position} className={styles.control} aria-haspopup="dialog" aria-expanded={panel === "filters" && openPanel?.position === position} onClick={event => open("filters", position, event.currentTarget)}>
      Filter &amp; sort{activeCount ? <b>{activeCount}</b> : <span aria-hidden="true">↕</span>}
    </button>
  </>;

  return <BrowseControlsContext.Provider value={controls("bottom")}>
  <div className={styles.discovery}>
    <span id="retailer-categories-heading" className={styles.anchor} />
    {props.searchField ?? <div><form role="search" aria-label="Search marketplace" action="/browse#search-results" method="get" onSubmit={submitSearch} className={styles.search}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        voice.reset();
        setSearch(props.searchTerm);
      }}>
      <label htmlFor={`${id}-search`} className={styles.srOnly}>{searchLabel}</label>
      <BrowseSearchScope href={props.browseHref} />
      <input ref={connectSearchInput} id={`${id}-search`} type="search" name="q" value={search} maxLength={maxCatalogSearchLength} aria-invalid={catalogSearchTooLong(search.trim()) || invalidSearch || undefined} aria-describedby={showSearchLimit ? `${id}-search-limit` : undefined} onChange={event => { voice.reset(); session?.setEditor(null); setSearch(event.target.value); }} placeholder={searchLabel} enterKeyHint="search" autoComplete="off" />
      {search ? <button type="button" className={styles.clearSearch} aria-label="Clear search" onClick={clearSearch}>×</button> : null}
      {search.trim() && !voice.busy && !invalidSearch && !catalogSearchTooLong(search.trim()) ? <button type="submit" className={styles.go} aria-label="Go to search results">Go</button> : null}
      <VoiceSearchControl {...voice} />
    </form>{showSearchLimit ? <p id={`${id}-search-limit`} role="status" className="mb-2 text-sm font-bold text-amber-100">{invalidSearch ? invalidCatalogSearchMessage : catalogSearchLimitMessage}</p> : null}</div>}
    <div className={styles.controls} role="group" aria-label="Browse options at the top">{controls("top")}</div>
    {(props.filters.retailer || props.selectedRetailerGroup || props.searchTerm || props.subcategory || activeCount > 0) ? <div className={styles.current}>
      {budgetLabel ? <span className={styles.budgetChip}>Prize value: <strong>{budgetLabel}</strong><Link scroll={false} href={`${withoutBudget.pathname}${withoutBudget.search}#search-results`} onNavigate={() => requestBrowseResultsFocus(`${withoutBudget.pathname}${withoutBudget.search}#search-results`)} aria-label={`Remove prize value filter: ${budgetLabel}`}>×</Link></span> : null}
      <span>{props.filters.retailer ? `Showing ${props.filters.retailer}` : props.searchTerm ? `Results for “${props.searchTerm}”${scope ? ` · ${scope}` : ""}` : props.selectedRetailerGroup?.category ?? (props.subcategory || "Filtered results")}</span>
      {props.filters.retailer ? <BrowseResultsLink target="heading" href={`${withoutRetailer.pathname}${withoutRetailer.search}#search-results`}>View all in this category</BrowseResultsLink> : null}
      {!props.filters.retailer && props.selectedRetailerGroup ? <BrowseResultsLink target="heading" href={`${withoutRetailerGroup.pathname}${withoutRetailerGroup.search}#search-results`}>Remove {props.selectedRetailerGroup.category}</BrowseResultsLink> : null}
      {activeCount > 0 || props.filters.retailer || props.subcategory ? <BrowseResultsLink returnAnchor="browse-clear-filters" target="heading" href={`${props.clearHref}#search-results`}>Clear filters</BrowseResultsLink> : null}
    </div> : null}
    {panel ? <dialog data-demo-refine={refining ? refining.category ?? "all-categories" : undefined} ref={dialog} className={`${styles.dialog} ${popupStyles.dialog} ${wideCategories && mode === "categories" ? styles.wideDialog : ""}`} aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); close(); }} onKeyDown={containDialogTab} onKeyDownCapture={event => {
      if (event.key === "Escape" && event.target instanceof HTMLInputElement && event.target.type === "search") {
        event.preventDefault(); event.stopPropagation(); close();
      }
    }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className={styles.sheet}>
        <header className={styles.sheetHeader}><div><h2 id={`${id}-title`}>{panel === "categories" ? "Find your category" : "Filter & sort"}</h2><p>{panel === "categories" ? wideCategories ? "Choose a category to preview its prizes." : "Scroll or search, then tap to see the products." : "Choose what you’d like to see."}</p></div><button type="button" aria-label={refining && panel === "filters" ? "Back to category preview" : "Close browse options"} onClick={() => close()}>×</button></header>
        {panel === "categories" ? <>
          <div className={styles.pickerModes} role="group" aria-label="Browse by"><button type="button" aria-pressed={mode === "categories"} data-demo-picker-mode="categories" onClick={() => changeMode("categories")}>Categories</button><button type="button" aria-pressed={mode === "retailers"} data-demo-picker-mode="retailers" onClick={() => changeMode("retailers")}>Retailers</button></div>
          <form role="search" aria-label="Find a category or retailer" className={`${styles.search} ${styles.pickerSearch}`} onSubmit={submitPickerSearch}>
            <label className={styles.srOnly} htmlFor={`${id}-picker`}>Find a category or retailer</label>
            <input id={`${id}-picker`} ref={pickerInput} type="search" value={query} maxLength={maxCatalogSearchLength} aria-invalid={(invalidCatalogSearch(query) || catalogSearchTooLong(query.trim())) || undefined} aria-describedby={(invalidCatalogSearch(query) || catalogSearchTooLong(query.trim())) ? `${id}-picker-limit` : undefined} enterKeyHint="search" autoComplete="off"
              onChange={event => { pickerVoice.reset(); setQuery(event.target.value); setPreview(null); }} placeholder="Search categories, retailers, or prizes" />
            {query || categoryMatches || mode === "retailers" && followedRetailers ? <button type="button" className={styles.clearSearch} aria-label="Clear search" onClick={() => {
              pickerVoice.reset(); setQuery(""); setPreview(null); pickerInput.current?.focus();
            }}>×</button> : null}
            {query.trim() && !pickerVoice.busy && !invalidCatalogSearch(query) && !(invalidCatalogSearch(query) || catalogSearchTooLong(query.trim())) ? <button type="submit" className={styles.go} aria-label="Go to search results">Go</button> : null}
            <VoiceSearchControl {...pickerVoice} />
          </form>
          {(invalidCatalogSearch(query) || catalogSearchTooLong(query.trim())) ? <p id={`${id}-picker-limit`} role="status" className="mb-2 text-sm font-bold text-amber-100">{invalidCatalogSearch(query) ? invalidCatalogSearchMessage : catalogSearchLimitMessage}</p> : null}
          <div data-demo-retailer-results={mode === "retailers" ? retailerView(retailerSearchActive ? retailers.map(option => option.value) : null) : undefined} data-demo-category-preview={categoryDetail} ref={categoryList} className={wideCategories && mode === "categories" ? styles.wideChoices : styles.wheel}
            role="region" aria-label={mode === "categories" ? wideCategories ? "Prize categories" : "Scrollable categories" : "Scrollable retailers"} tabIndex={0}>
            {mode === "categories" ? <>
              {wideCategories ? Array.from({ length: Math.ceil(categoryChoices.length / 4) }, (_, index) => {
                const row = categoryChoices.slice(index * 4, index * 4 + 4);
                const expanded = row.find(category => category.id === preview);
                return <div key={row[0].id}>
                  <div className={styles.categoryRow}>{row.map(prizeButton)}</div>
                  {expanded ? previewSection(expanded) : null}
                </div>;
              }) : categoryChoices.map(category => {
                if (preview !== category.id) return prizeButton(category);
                const href = prizeCategoryHref(category.id);
                return <div key={category.id}>
                  {prizeButton(category)}
                  <div className={styles.previewActions}>
                    <Link href={href} onNavigate={navigatePreview(href)}>
                      {category.id ? `See all ${category.label}` : "See all products"} <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                </div>;
              })}
              {wideCategories && retailerCategoryChoices.length ? <details className={styles.directory} open={categorySearchActive ? true : undefined}>
                <summary>Retailer categories</summary>
                <div className={styles.categoryRow}>{retailerCategoryChoices}</div>
              </details> : retailerCategoryChoices}
            </>
              : <>{!retailerSearchActive ? <button type="button" className={styles.choice} onClick={() => navigateFromPanel(prizeCategoryHref(""))}>
                All categories<span aria-hidden="true">→</span>
              </button> : null}{retailers.map(option => {
                const hasScopedOffer = scopedOfferRetailers ? scopedOfferRetailers.has(option.value) : option.hasOffer;
                const offerLabel = hasScopedOffer ? "View current offers" : option.hasOffer ? "No matches with your current search or filters" : "No current offers here";
                return <div key={option.value}>
                  <button type="button" className={styles.choice} aria-current={props.filters.retailer === option.value ? "true" : undefined} onClick={() => choose(discoveryCategoryHref(option.groupId, props.filters, props.selectedCategory, option.value, props.ticketsLeft), true)}><span>{option.label}<small>{offerLabel}</small></span><span aria-hidden="true">→</span></button>
                  {scopedOfferRetailers && !hasScopedOffer && option.hasOffer && (props.selectedCategory || props.subcategory)
                    ? <Link className="block px-3 py-2 text-sm font-bold underline" href={allCategoriesRetailerHref(option.value)} onNavigate={event => { event.preventDefault(); navigateFromPanel(allCategoriesRetailerHref(option.value)); }}>View all {option.label} offers</Link> : null}
                </div>;
              })}</>}
            {(mode === "categories" ? prizeCategories.length + distinctGroups.length : retailers.length) === 0
              ? <p className={styles.noMatches}>{invalidCatalogSearch(query) || catalogSearchTooLong(query.trim()) ? "" : query.trim() ? "No matching category or retailer. Choose Go to search for prizes." : "No categories or retailers available."}</p> : null}
          </div>
        </> : null}
        {panel === "filters" || refineTarget ? <div className={styles.filterBody} hidden={panel !== "filters"}><FilterForm key={refineTarget ? refineVisit : "filters"} {...filterProps} active={panel === "filters"} initialSearch={search} initialDraft={initialFilterDraft} onDraftChange={value => { filterDraft.current = value; }} id={`${id}-filters`} onNavigate={navigateFromPanel} /></div> : null}
      </div>
    </dialog> : null}
  </div>
  {props.children}
  </BrowseControlsContext.Provider>;
}
