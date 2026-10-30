import type { Metadata } from "next";
import Link from "next/link";
import { entryDesigns, entryDesignHref } from "@/lib/catalog/entry-designs";

export const metadata: Metadata = { title: "Six entry page previews", robots: { index: false, follow: false } };

export default function EntryDesignsPage() {
  return <section className="mx-auto max-w-5xl px-4 py-7 text-white sm:px-7">
    <p className="text-xs font-extrabold uppercase tracking-widest text-cyan-300">Separate branch · Design previews</p>
    <h1 className="mt-2 text-3xl font-black">Six ways to clean up the entry page.</h1>
    <p className="mt-3 max-w-2xl text-sm leading-6 text-white/75">Try the real page size, buttons, extra-entry explanation, and funding return. Preview funds and entries stay in this walkthrough; your account is unchanged.</p>
    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {entryDesigns.map(design => <article key={design.id} className="flex flex-col rounded-2xl bg-[#c3eeff] p-5 text-[#102344]">
        <span className="text-xs font-bold text-[#0064aa]">VERSION {design.id}</span>
        <h2 className="mt-1 text-xl font-black">{design.name}</h2>
        <p className="mb-5 mt-2 text-sm leading-5">{design.note}</p>
        <div className="mt-auto grid gap-2 text-center text-sm font-bold">
          <Link className="rounded-lg bg-[#31e800] px-3 py-3" href={entryDesignHref("publix-100-gift-card", design.id)}>Open with $0 →</Link>
          <Link className="rounded-lg bg-white px-3 py-3" href={entryDesignHref("publix-100-gift-card", design.id, undefined, "funded")}>Open with $25 →</Link>
          <Link className="py-2 text-[#0064aa] underline" href={`/browse?category=groceries&entryDesign=${design.id}#more-groceries`}>Start from the grocery cards</Link>
        </div>
      </article>)}
    </div>
  </section>;
}
