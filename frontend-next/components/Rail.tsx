"use client";

// The orange "spine" from the redesign: a left rail on wide screens, a top bar with a full-screen
// menu on phones. The active page is a white tab that joins the page.
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { logout, type User } from "@/lib/api";
import {
  AdminIcon,
  BooksIcon,
  CloseIcon,
  ConferencesIcon,
  DashboardIcon,
  Logo,
  LogoutIcon,
  MenuIcon,
  SubmissionsIcon,
} from "./Icons";

export type NavKey = "dashboard" | "conferences" | "books" | "submissions" | "admin";

type NavItem = { key: NavKey; href: string; label: string; icon: ReactNode };

const NAV: NavItem[] = [
  { key: "dashboard", href: "/", label: "Dashboard", icon: <DashboardIcon /> },
  { key: "conferences", href: "/conferences/", label: "Conferences", icon: <ConferencesIcon /> },
  { key: "books", href: "/books/", label: "Books", icon: <BooksIcon /> },
  { key: "submissions", href: "/submissions/", label: "Submissions", icon: <SubmissionsIcon /> },
];
const ADMIN: NavItem = { key: "admin", href: "/admin/", label: "Admin", icon: <AdminIcon /> };

function navFor(user: User | null) {
  return user?.role === "admin" ? [...NAV, ADMIN] : NAV;
}

function Brand({ size = 19, onClick }: { size?: number; onClick?: () => void }) {
  return (
    <Link href="/" onClick={onClick} className="flex items-center gap-2.5 no-underline">
      <Logo />
      <span className="font-extrabold tracking-[-0.02em]" style={{ fontSize: size }}>
        Hello Bitcoin
      </span>
    </Link>
  );
}

function Account({ user, ready, large = false }: { user: User | null; ready: boolean; large?: boolean }) {
  const btn = `rounded-[10px] border-2 border-ink bg-transparent px-3 font-bold ${large ? "min-h-11 text-[15px]" : "min-h-10 text-sm"}`;
  if (!ready) return <div className="min-h-10" />;
  if (!user) {
    return (
      <Link href="/login/" className={`${btn} inline-flex items-center no-underline`}>
        Log in
      </Link>
    );
  }
  return (
    <>
      <p className={`m-0 min-w-0 leading-[1.35] text-railtext ${large ? "text-[15px]" : "text-sm"}`}>
        Signed in as
        <br />
        <span className={`font-bold text-ink [overflow-wrap:anywhere] ${large ? "text-[17px]" : "text-base"}`}>
          {user.username}
        </span>
      </p>
      <button type="button" onClick={logout} className={btn}>
        Log out
      </button>
    </>
  );
}

/** Icons-only rail, for pages that need the width (the problem page). */
function CompactRail({ items, active, user, ready }: { items: NavItem[]; active?: NavKey; user: User | null; ready: boolean }) {
  return (
    <aside
      aria-label="Site"
      className="sticky top-0 hidden h-screen w-[72px] shrink-0 flex-col gap-[26px] bg-btc py-[18px] pl-3 text-ink lg:flex"
    >
      <Link href="/" aria-label="Hello Bitcoin dashboard" className="mr-3 flex justify-center">
        <Logo />
      </Link>
      <nav aria-label="Main" className="flex flex-col gap-1.5">
        {items.map((item) => {
          const current = item.key === active;
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-label={item.label}
              title={item.label}
              aria-current={current ? "page" : undefined}
              className={
                current
                  ? "flex h-12 items-center justify-center rounded-l-xl bg-white"
                  : "mr-3 flex h-12 items-center justify-center rounded-xl hover:bg-black/10"
              }
            >
              {item.icon}
            </Link>
          );
        })}
      </nav>
      <div className="mr-3 mt-auto flex flex-col items-center gap-2.5">
        {ready && user ? (
          <>
            <span
              title={`Signed in as ${user.username}`}
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-[15px] font-extrabold uppercase text-btc"
            >
              {user.username.slice(0, 1)}
            </span>
            <span className="sr-only">Signed in as {user.username}</span>
            <button
              type="button"
              onClick={logout}
              aria-label="Log out"
              title="Log out"
              className="flex h-11 w-11 items-center justify-center rounded-[10px] border-2 border-ink"
            >
              <LogoutIcon />
            </button>
          </>
        ) : ready ? (
          <Link href="/login/" className="text-sm font-bold">
            Log in
          </Link>
        ) : null}
      </div>
    </aside>
  );
}

export function Rail({
  active,
  user,
  ready,
  compact = false,
}: {
  active?: NavKey;
  user: User | null;
  ready: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = navFor(user);

  // While the phone menu is open: move focus into it and keep Tab inside it, close it with Escape or
  // when the screen gets wide enough for the rail, and stop the page behind it from scrolling.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close();
      if (e.key !== "Tab") return;
      const focusable = Array.from(menu.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)") ?? []);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = menu.current?.contains(document.activeElement);
      if (!inside || (e.shiftKey && document.activeElement === first)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    const wide = window.matchMedia("(min-width: 64rem)"); // Tailwind's lg, where the menu is hidden
    const trigger = openButton.current;
    menu.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", close);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", close);
      document.body.style.overflow = "";
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
      {/* Wide screens: the rail */}
      {compact ? (
        <CompactRail items={items} active={active} user={user} ready={ready} />
      ) : (
      <aside
        aria-label="Site"
        className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col gap-8 bg-btc py-6 pl-[18px] text-ink lg:flex"
      >
        <div className="mr-[18px]">
          <Brand />
        </div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {items.map((item) => {
            const current = item.key === active;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={
                  current
                    ? "flex min-h-[46px] items-center gap-3 rounded-l-xl bg-white px-3.5 text-base font-bold no-underline"
                    : "mr-[18px] flex min-h-[46px] items-center gap-3 rounded-xl px-3.5 text-base font-medium no-underline hover:bg-black/10"
                }
              >
                {item.icon}
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mr-[18px] mt-auto flex flex-wrap items-center justify-between gap-2.5 border-t-2 border-ink pt-4">
          <Account user={user} ready={ready} />
        </div>
      </aside>
      )}

      {/* Phones and narrow screens: top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-btc py-2.5 pl-4 pr-2 text-ink lg:hidden">
        <Brand size={18} />
        <button
          ref={openButton}
          type="button"
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="phone-menu"
          onClick={() => setOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded-[10px]"
        >
          <MenuIcon />
        </button>
      </header>

      {open && (
        <div
          ref={menu}
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className="fixed inset-0 z-40 flex flex-col bg-btc text-ink lg:hidden"
        >
          <div className="flex items-center justify-between py-2.5 pl-4 pr-2">
            <Brand size={18} onClick={() => setOpen(false)} />
            <button
              type="button"
              data-autofocus
              aria-label="Close menu"
              aria-expanded={true}
              aria-controls="phone-menu"
              onClick={() => setOpen(false)}
              className="flex h-11 w-11 items-center justify-center rounded-[10px] border-2 border-ink"
            >
              <CloseIcon />
            </button>
          </div>
          <nav id="phone-menu" aria-label="Main" className="flex-1 overflow-y-auto px-3 pt-[22px]">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {items.map((item) => {
                const current = item.key === active;
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      aria-current={current ? "page" : undefined}
                      onClick={() => setOpen(false)}
                      className={`flex min-h-14 items-center gap-3.5 rounded-[14px] px-4 text-xl no-underline ${current ? "bg-white font-extrabold" : "font-semibold"}`}
                    >
                      {item.icon}
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="mx-4 flex items-center justify-between gap-3 border-t-2 border-ink pb-7 pt-4">
            <Account user={user} ready={ready} large />
          </div>
        </div>
      )}
    </>
  );
}
