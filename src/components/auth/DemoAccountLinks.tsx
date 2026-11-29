import Link from "next/link";

export function DemoAccountLinks({ onNavigate, replace }: { onNavigate: () => void; replace?: boolean }) {
  const link = "grid min-h-9 place-items-center rounded-lg px-3 py-1 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005d9d]";
  return <nav aria-label="Email account" className="grid grid-cols-2 gap-2">
    <Link href="/login" replace={replace} onNavigate={onNavigate} className={`${link} bg-[#1468af] text-white`}>Sign in</Link>
    <Link href="/signup" replace={replace} onNavigate={onNavigate} className={`${link} bg-[#def2ff] text-[#084a73]`}>Sign up</Link>
  </nav>;
}
