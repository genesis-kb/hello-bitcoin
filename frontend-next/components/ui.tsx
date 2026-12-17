"use client";

// Small building blocks shared by the list and detail pages.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Auth, getJson } from "@/lib/api";
import type { ProblemListItem, SubmissionOut } from "@/lib/types";
import { BackIcon, ClockIcon, VerdictIcon } from "./Icons";

/** Outlined button or button-like link, and the orange one for the main action. */
export const BUTTON =
  "inline-flex min-h-11 items-center gap-2 rounded-[10px] border-2 border-ink bg-white px-[18px] text-[15px] font-bold text-ink no-underline disabled:cursor-default disabled:opacity-45";
export const BUTTON_PRIMARY =
  "inline-flex min-h-11 items-center gap-2 rounded-[10px] border-2 border-ink bg-btc px-5 text-[15px] font-extrabold text-ink no-underline disabled:opacity-50";

/** Table header and cells, as in the mocks: a heavy rule under the header, light rules between rows. */
export const TH = "whitespace-nowrap border-b-[3px] border-ink pb-3 pr-4 text-left text-[14px] font-semibold text-grey";
export const TD = "py-3 pr-4 align-middle";
export const NUM = "text-right tabular-nums whitespace-nowrap";

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="m-0 text-[clamp(32px,3.4vw,48px)] font-extrabold leading-none tracking-[-0.03em]">{title}</h1>
      {sub && <p className="m-0 text-[17px] leading-normal text-grey sm:text-[19px]">{sub}</p>}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-10 items-center gap-1.5 self-start text-[15px] font-semibold no-underline">
      <BackIcon />
      {children}
    </Link>
  );
}

/** Black pill when pressed, outlined when not. Used for filters. */
export function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-10 rounded-full border-2 border-ink px-4 text-[15px] ${pressed ? "bg-ink font-bold text-white" : "bg-white font-semibold text-ink"}`}
    >
      {children}
    </button>
  );
}

export function Loading() {
  return <p className="m-0 py-8 text-grey">Loading…</p>;
}

export function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="m-0 py-8 text-grey">{children}</p>;
}

/** A request failed: not the same as an empty list. */
export function LoadError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="m-0 py-8 font-semibold text-fail">
      {children}
    </p>
  );
}

/**
 * Sets the browser tab title, e.g. "Programming Bitcoin · Hello Bitcoin". null leaves just the site name.
 * Pages that use it have their own route title (layout metadata), so when you leave the page Next.js
 * always writes the next page's title over this one.
 */
export function useTitle(title: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · Hello Bitcoin` : "Hello Bitcoin";
  }, [title]);
}

export type ProblemState = "solved" | "attempted" | "none";

/**
 * The signed-in user's status per problem, from their submissions (same rule as the old pages:
 * an accepted submission wins, otherwise any submission counts as attempted).
 * Returns null for logged-out visitors, and when the request fails, so no status is shown rather
 * than a wrong "Not started". The API returns only the latest 100 submissions, as for the old pages.
 */
export function useProblemStates(): Record<string, ProblemState> | null {
  const [states, setStates] = useState<Record<string, ProblemState> | null>(null);
  useEffect(() => {
    if (!Auth.isLoggedIn()) return;
    let live = true;
    getJson<SubmissionOut[]>("/submissions/my")
      .then((subs) => {
        // No prototype, so a problem id like "constructor" can't collide with an Object method.
        const map: Record<string, ProblemState> = Object.create(null);
        for (const s of subs) {
          if (s.verdict === "AC") map[s.problem_id] = "solved";
          else map[s.problem_id] ??= "attempted";
        }
        if (live) setStates(map);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return states;
}

function StateLabel({ state }: { state: ProblemState }) {
  const base = "inline-flex items-center gap-2 whitespace-nowrap text-[15px]";
  if (state === "solved") {
    return (
      <span className={`${base} font-bold text-pass`}>
        <VerdictIcon ok />
        Solved
      </span>
    );
  }
  if (state === "attempted") {
    return (
      <span className={`${base} font-bold text-warm`}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
          <circle cx="9" cy="9" r="7.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M9 1.8a7.2 7.2 0 0 1 0 14.4z" fill="currentColor" />
        </svg>
        Attempted
      </span>
    );
  }
  return (
    <span className={`${base} font-medium text-grey`}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
        <circle cx="9" cy="9" r="7.2" fill="none" stroke="var(--color-num)" strokeWidth="1.8" strokeDasharray="3 2.6" />
      </svg>
      Not started
    </span>
  );
}

export function ProblemRow({ problem, state }: { problem: ProblemListItem; state?: ProblemState }) {
  return (
    <li>
      <Link
        href={`/problem/?id=${encodeURIComponent(problem.id)}`}
        className="flex min-h-16 flex-wrap items-center gap-x-7 gap-y-1.5 border-b border-line px-0.5 py-3 no-underline hover:bg-panel"
      >
        <span className="min-w-0 flex-[1_1_260px] text-[17px] font-bold tracking-[-0.01em] sm:text-[19px]">{problem.title}</span>
        <span className="flex shrink-0 items-center gap-7">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[15px] text-grey">
            <ClockIcon />
            <span className="sr-only">Time limit </span>
            {problem.time_limit} s
          </span>
          {state && (
            <span className="min-w-32">
              <StateLabel state={state} />
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

export function ProblemList({
  problems,
  states,
}: {
  problems: ProblemListItem[];
  states: Record<string, ProblemState> | null;
}) {
  return (
    <ul className="m-0 list-none p-0">
      {problems.map((p) => (
        <ProblemRow key={p.id} problem={p} state={states ? (states[p.id] ?? "none") : undefined} />
      ))}
    </ul>
  );
}
