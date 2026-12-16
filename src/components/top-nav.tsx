"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { APP_NAME } from "@/config";
import { createClient } from "@/lib/supabase/client";

/** Pages that belong to the Jobs tab (they keep their existing URLs). */
export const JOB_TABS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/jobs", label: "To apply" },
  { href: "/tracker", label: "Applied" },
  { href: "/cv-builder", label: "CV Builder" },
  { href: "/form-filler", label: "Form Filler" },
  { href: "/templates", label: "CV & Templates" },
];
const JOB_PREFIXES = ["/dashboard", "/jobs", "/tracker", "/cv-builder", "/form-filler", "/templates", "/recommended", "/suggested", "/forms"];

const MAIN_TABS = [
  { href: "/", label: "Home", match: (p: string) => p === "/" },
  { href: "/dashboard", label: "Jobs", match: (p: string) => JOB_PREFIXES.some((x) => p === x || p.startsWith(x + "/")) },
  { href: "/todo", label: "To do" },
  { href: "/finance", label: "Finance" },
  { href: "/fitness", label: "Fitness" },
  { href: "/vision", label: "Vision" },
  { href: "/privacy", label: "Privacy" },
];

const isUnder = (p: string, href: string) => p === href || p.startsWith(href + "/");

/** Conor's Dashboard navigation: main tabs along the top, Jobs sub-tabs underneath. */
export function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const inJobs = JOB_PREFIXES.some((x) => isUnder(pathname, x));

  async function signOut() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-blue-950 bg-blue-900 text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 px-4 md:flex-nowrap">
        <Link href="/" className="shrink-0 py-3 text-base font-semibold tracking-tight">
          {APP_NAME}
        </Link>
        <nav className="order-3 -mx-1 -mb-px flex w-full min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] md:order-none md:mx-0 md:w-auto md:flex-1">
          {MAIN_TABS.map((t) => {
            const active = t.match ? t.match(pathname) : isUnder(pathname, t.href);
            return (
              <Link
                key={t.label}
                href={t.href}
                className={`shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors md:py-3 ${
                  active ? "border-white text-white" : "border-transparent text-blue-100/80 hover:text-white"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1 text-sm md:ml-0">
          <Link
            href="/settings"
            className={`rounded-lg px-2 py-1.5 ${isUnder(pathname, "/settings") ? "bg-white/15" : "text-blue-100/80 hover:text-white"}`}
            title="Settings"
            aria-label="Settings"
          >
            ⚙
          </Link>
          <button onClick={signOut} className="hidden rounded-lg px-2 py-1.5 text-blue-100/80 hover:text-white sm:block">
            Sign out
          </button>
        </div>
      </div>
      {inJobs && (
        <div className="border-t border-white/10 bg-blue-950/40">
          <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 [scrollbar-width:none]">
            {JOB_TABS.map((t) => {
              const active =
                isUnder(pathname, t.href) && !(t.href === "/jobs" && JOB_TABS.some((o) => o.href !== "/jobs" && isUnder(pathname, o.href)));
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`shrink-0 rounded-md px-3 py-1.5 my-1 text-xs font-medium ${
                    active ? "bg-white/15 text-white" : "text-blue-100/75 hover:text-white"
                  }`}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
}
