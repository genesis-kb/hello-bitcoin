"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AdminSubmissionsTable } from "@/components/AdminSubmissionsTable";
import { AppShell } from "@/components/AppShell";
import { BackLink, BUTTON, EmptyMessage, Loading, LoadError } from "@/components/ui";
import { getJson } from "@/lib/api";
import type { SubmissionOut } from "@/lib/types";

const LIMIT = 50;

/** A page number from the URL or the page box: a whole number from 1 up, else page 1. */
function pageNumber(text: string | null): number {
  const n = parseInt(text ?? "", 10);
  // Not just NaN: hundreds of digits parse to Infinity, and huge numbers would go out as "5e+21".
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}

function AllSubmissions() {
  // The page number lives in the URL (?page=2), as before, so a page can be linked to.
  const page = pageNumber(useSearchParams().get("page"));
  const [loaded, setLoaded] = useState<{ page: number; subs: SubmissionOut[] | "error" } | null>(null);

  useEffect(() => {
    let live = true;
    getJson<SubmissionOut[]>(`/admin/submissions?limit=${LIMIT}&offset=${(page - 1) * LIMIT}`).then(
      (subs) => live && setLoaded({ page, subs }),
      () => live && setLoaded({ page, subs: "error" }),
    );
    return () => {
      live = false;
    };
  }, [page]);

  // What is typed in the page box. Every move to a page (Previous, Next, Enter) resets it to that page,
  // including a move to the same page (typing 0 on page 1). The box isn't remounted, so it keeps focus
  // after Enter.
  const [draft, setDraft] = useState({ page, text: String(page) });
  const boxText = draft.page === page ? draft.text : String(page);

  // Next.js keeps useSearchParams in step with history.replaceState, without a page load.
  const goTo = (n: number) => {
    const target = Math.max(1, n);
    setDraft({ page: target, text: String(target) });
    window.history.replaceState(null, "", `?page=${target}`);
  };
  // The page in the URL right now: replaceState updates it at once, before useSearchParams catches up,
  // so quick clicks on Next each move one page on.
  const urlPage = () => pageNumber(new URLSearchParams(window.location.search).get("page"));
  const commit = (value: string) => goTo(pageNumber(value));

  const subs = loaded?.page === page ? loaded.subs : null;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/">Dashboard</BackLink>
      <h1 className="m-0 text-[clamp(32px,3.4vw,46px)] font-extrabold leading-none tracking-[-0.03em]">All submissions</h1>

      {subs === null ? (
        <Loading />
      ) : subs === "error" ? (
        <LoadError>Failed to load submissions.</LoadError>
      ) : subs.length === 0 ? (
        <EmptyMessage>No submissions found.</EmptyMessage>
      ) : (
        <AdminSubmissionsTable subs={subs} />
      )}

      <nav aria-label="Pages" className="flex flex-wrap items-center justify-end gap-3.5 text-[15px]">
        <button type="button" onClick={() => goTo(urlPage() - 1)} disabled={page === 1} className={BUTTON}>
          Previous
        </button>
        <label className="flex items-center gap-2 font-bold">
          Page
          <input
            type="number"
            min={1}
            value={boxText}
            onChange={(e) => setDraft({ page, text: e.currentTarget.value })}
            onBlur={(e) => commit(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget.value)}
            className="min-h-11 w-16 rounded-[10px] border-2 border-ink bg-white px-2 text-center text-[15px] font-bold"
          />
        </label>
        <button
          type="button"
          onClick={() => goTo(urlPage() + 1)}
          disabled={!Array.isArray(subs) || subs.length < LIMIT}
          className={BUTTON}
        >
          Next
        </button>
      </nav>
    </div>
  );
}

export default function AdminSubmissionsPage() {
  return (
    <AppShell active="admin" requireAdmin>
      <Suspense fallback={<Loading />}>
        <AllSubmissions />
      </Suspense>
    </AppShell>
  );
}
