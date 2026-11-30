import Link from "next/link";
import { footerLinkGroups } from "@/lib/navigation";
import { SendDemoShare } from "@/components/notifications/SendDemoShare";
import { FooterHelpLink } from "./FooterHelpLink";
import { FooterPolicyLinks } from "./FooterPolicyLinks";

const footerLinkClass = "inline-flex min-h-6 items-center text-[10px] leading-tight text-white/58 transition-colors hover:text-cyan-300 sm:min-h-0 sm:text-[11px]";

export function SiteFooter({ demoSharing = false }: { demoSharing?: boolean }) {
  const year = new Date().getFullYear();

  return (
    <footer id="footer" className="mt-auto border-t border-cyan-300/10 bg-[#000f25]">
      <div className="mx-auto grid max-w-[1600px] grid-cols-3 gap-x-4 gap-y-4 px-4 py-5 sm:px-6 md:grid-cols-[1.5fr_repeat(4,1fr)] md:gap-8 md:py-8 lg:px-[clamp(3rem,6vw,7rem)]">
        <div className="col-span-2 md:col-span-1">
          <p className="text-[22px] font-extrabold uppercase tracking-[-0.04em] text-white">
            ZERØ<span className="text-[#73e72d]">LØSS</span>
          </p>
          <p className="mt-2 max-w-[250px] text-[12px] leading-relaxed text-white/60">
            A fair way to play for real rewards.<br />
            Real shots. Real wins. Zero loss.
          </p>
          <div className="mt-4 flex gap-2" aria-label="Social media links coming soon">
            {[
              ["f", "Facebook"],
              ["𝕏", "X"],
              ["◎", "Instagram"],
              ["▶", "YouTube"],
            ].map(([symbol, label]) => (
              <span key={label} title={`${label} coming soon`} aria-label={`${label} coming soon`} className="grid h-7 w-7 place-items-center rounded-full border border-white/10 bg-white/10 text-[11px] font-bold text-white/80">
                {symbol}
              </span>
            ))}
          </div>
        </div>

        <div className="contents">
          {footerLinkGroups.map((group) => (
            <div key={group.title} className="min-w-0">
              <p className="text-[11px] font-extrabold text-white sm:text-[12px]">
                {group.title}
              </p>
              <ul className="mt-2 space-y-1.5">
                {group.title === "Legal" ? <FooterPolicyLinks links={group.links} className={footerLinkClass} /> : group.links.map((link) => (
                  <li key={`${link.label}-${link.href}`}>
                    {link.label === "Help Center" && link.href === "/support" ? <FooterHelpLink className={footerLinkClass} /> : <Link
                      href={link.href === "/contact" ? "/contact#contact-intro" : link.href}
                      data-footer-return={link.href === "/contact" || undefined}
                      className={footerLinkClass}
                    >
                      {link.label}
                    </Link>}
                  </li>
                ))}
                {demoSharing && group.title === "Support" ? <li><SendDemoShare /></li> : null}
              </ul>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-white/8">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-1 px-4 py-2 text-[10px] text-white/60 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-6 sm:py-3 lg:px-[clamp(3rem,6vw,7rem)]">
          <p>© {year} ZeroLoss. All rights reserved.</p>
          <p>Shopping should never feel like losing.</p>
        </div>
      </div>
    </footer>
  );
}
