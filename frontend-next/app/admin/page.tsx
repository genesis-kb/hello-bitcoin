"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminSubmissionsTable } from "@/components/AdminSubmissionsTable";
import { AppShell } from "@/components/AppShell";
import { VerdictIcon } from "@/components/Icons";
import { BUTTON, BUTTON_PRIMARY, EmptyMessage, Loading, LoadError, TD, TH } from "@/components/ui";
import { apiSend, errorDetail, getJson, TimedOut } from "@/lib/api";
import type { ProblemListItem, SubmissionOut } from "@/lib/types";

type Stats = {
  problems_total: number;
  problems_published: number;
  submissions_total: number;
  users_total: number;
};

/** null while loading, "error" if the request failed. */
type Loaded<T> = T | null | "error";

function StatusLabel({ published }: { published: boolean }) {
  if (published) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-bold text-pass">
        <VerdictIcon ok size={16} />
        Published
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-grey">
      <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
        <circle cx="9" cy="9" r="7.2" fill="none" stroke="var(--color-num)" strokeWidth="1.8" strokeDasharray="3 2.6" />
      </svg>
      Draft
    </span>
  );
}

function StatsRow({ stats }: { stats: Partial<Stats> }) {
  const items: [string, number | undefined][] = [
    ["Total problems", stats.problems_total],
    ["Published", stats.problems_published],
    ["Submissions", stats.submissions_total],
    ["Users", stats.users_total],
  ];
  return (
    <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] border-b border-t-[3px] border-b-line border-t-ink">
      {items.map(([label, n]) => (
        <div key={label} className="pb-4 pr-4 pt-3.5">
          <dt className="text-[14px] text-grey">{label}</dt>
          <dd className="m-0 mt-1 text-[34px] font-extrabold tracking-[-0.02em] tabular-nums">{n ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProblemsTable({ problems, onDelete }: { problems: ProblemListItem[]; onDelete: (id: string) => void }) {
  if (!problems.length) {
    return (
      <EmptyMessage>
        No problems yet.{" "}
        <Link href="/admin/problem/" className="font-semibold text-ink">
          Create one
        </Link>
        .
      </EmptyMessage>
    );
  }
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[820px] border-collapse text-[15px]">
        <thead>
          <tr>
            <th scope="col" className={TH}>ID</th>
            <th scope="col" className={TH}>Title</th>
            <th scope="col" className={TH}>Source</th>
            <th scope="col" className={TH}>Status</th>
            <th scope="col" className={TH}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {problems.map((p) => (
            <tr key={p.id} className="border-b border-line">
              <td className={TD}>{p.id}</td>
              <td className={TD}>
                <Link href={`/problem/?id=${encodeURIComponent(p.id)}`}>{p.title}</Link>
              </td>
              <td className={TD}>{p.parent_name || "—"}</td>
              <td className={TD}>
                <StatusLabel published={p.is_published} />
              </td>
              <td className={TD}>
                <span className="inline-flex gap-4">
                  <Link href={`/admin/problem/?id=${encodeURIComponent(p.id)}`} className="font-bold">
                    Edit<span className="sr-only"> {p.title}</span>
                  </Link>
                  <button type="button" onClick={() => onDelete(p.id)} className="border-0 bg-transparent p-0 font-bold text-fail">
                    Delete<span className="sr-only"> {p.title}</span>
                  </button>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdminDashboard() {
  const [stats, setStats] = useState<Loaded<Stats>>(null);
  const [problems, setProblems] = useState<Loaded<ProblemListItem[]>>(null);
  const [subs, setSubs] = useState<Loaded<SubmissionOut[]>>(null);
  const [error, setError] = useState("");
  // Bumped after a delete, to load everything again (the old page reloaded).
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    // Separate requests, so one failing section shows its own error instead of an empty list.
    const load = <T,>(path: string, set: (value: Loaded<T>) => void) =>
      getJson<T>(path).then(
        (value) => live && set(value),
        () => live && set("error"),
      );
    load<Stats>("/admin/stats", setStats);
    load<ProblemListItem[]>("/admin/problems", setProblems);
    load<SubmissionOut[]>("/admin/submissions?limit=50", setSubs);
    return () => {
      live = false;
    };
  }, [version]);

  async function deleteProblem(id: string) {
    if (!confirm(`Delete problem "${id}"? This cannot be undone.`)) return;
    setError("");
    try {
      const res = await apiSend("DELETE", `/admin/problems/${encodeURIComponent(id)}`);
      if (res.ok) setVersion((v) => v + 1);
      else setError(`Delete failed: ${await errorDetail(res, `error ${res.status}`)}`);
    } catch (e) {
      // It may have gone through after all: reload the list either way.
      setVersion((v) => v + 1);
      setError(e instanceof TimedOut ? "The server took too long to answer. Check the list to see if the problem was deleted." : "Delete failed: couldn't reach the server.");
    }
  }

  return (
    <div className="flex flex-col gap-9">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h1 className="m-0 text-[clamp(32px,3.4vw,46px)] font-extrabold leading-none tracking-[-0.03em]">Admin dashboard</h1>
        <div className="flex flex-wrap gap-2.5">
          <Link href="/admin/users/" className={BUTTON}>
            Users
          </Link>
          <Link href="/admin/problem/" className={BUTTON_PRIMARY}>
            New problem
          </Link>
        </div>
      </div>

      {stats === "error" ? <LoadError>Failed to load the numbers.</LoadError> : <StatsRow stats={stats ?? {}} />}

      <section aria-labelledby="ap-h" className="flex flex-col gap-3.5">
        <h2 id="ap-h" className="m-0 text-2xl font-extrabold tracking-[-0.02em]">
          Problems
        </h2>
        {error && (
          <p role="alert" className="m-0 font-semibold text-fail">
            {error}
          </p>
        )}
        {problems === null ? (
          <Loading />
        ) : problems === "error" ? (
          <LoadError>Failed to load problems.</LoadError>
        ) : (
          <ProblemsTable problems={problems} onDelete={deleteProblem} />
        )}
      </section>

      <section aria-labelledby="as-h" className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <h2 id="as-h" className="m-0 text-2xl font-extrabold tracking-[-0.02em]">
              Recent submissions
            </h2>
            <p className="m-0 mt-1 text-[14px] text-grey">Latest 50</p>
          </div>
          <Link href="/admin/submissions/" className="text-[15px] font-bold">
            View all
          </Link>
        </div>
        {subs === null ? (
          <Loading />
        ) : subs === "error" ? (
          <LoadError>Failed to load submissions.</LoadError>
        ) : subs.length === 0 ? (
          <EmptyMessage>No submissions yet.</EmptyMessage>
        ) : (
          <AdminSubmissionsTable subs={subs} />
        )}
      </section>
    </div>
  );
}

export default function AdminPage() {
  return (
    <AppShell active="admin" requireAdmin>
      <AdminDashboard />
    </AppShell>
  );
}
