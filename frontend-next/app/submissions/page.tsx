"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { apiDate, fmtDay, fmtTime, isFinished, languageLabel, scoreText, timeText, VerdictLabel } from "@/components/Verdict";
import { BUTTON, EmptyMessage, Loading, LoadError, NUM, TD, TH } from "@/components/ui";
import { CHECK_TIMEOUT_MS, getJson } from "@/lib/api";
import type { SubmissionOut } from "@/lib/types";

/** While something is still being judged, look again this often (the old page reloaded every 3 s). */
const REFRESH_MS = 3000;

/** Newest first, grouped under one heading per day. */
function byDay(subs: SubmissionOut[]) {
  const groups: { day: string; items: SubmissionOut[] }[] = [];
  for (const s of subs) {
    const day = fmtDay(s.created_at);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(s);
    else groups.push({ day, items: [s] });
  }
  return groups;
}

function SubmissionsTable({ subs }: { subs: SubmissionOut[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-base">
        <thead>
          <tr>
            <th scope="col" className={TH}>Verdict</th>
            <th scope="col" className={TH}>Submission</th>
            <th scope="col" className={TH}>Problem</th>
            <th scope="col" className={TH}>Language</th>
            <th scope="col" className={`${TH} text-right`}>Score</th>
            <th scope="col" className={`${TH} text-right`}>Time</th>
            <th scope="col" className={`${TH} text-right`}>Submitted</th>
          </tr>
        </thead>
        {byDay(subs).map((g) => (
          <tbody key={g.day}>
            <tr>
              <th scope="rowgroup" colSpan={7} className="border-b border-line pb-2 pt-6 text-left text-[15px] font-extrabold">
                {g.day}
              </th>
            </tr>
            {g.items.map((s) => (
              <tr key={s.id} className="border-b border-line">
                <td className={`${TD} py-3.5`}>
                  <VerdictLabel sub={s} />
                </td>
                <td className={TD}>
                  <Link href={`/submission/?id=${s.id}`} className="font-bold">
                    #{s.id}
                  </Link>
                </td>
                <td className={TD}>
                  <Link href={`/problem/?id=${encodeURIComponent(s.problem_id)}`}>{s.problem_id}</Link>
                </td>
                <td className={TD}>{languageLabel(s.language)}</td>
                <td className={`${TD} ${NUM}`}>{scoreText(s)}</td>
                <td className={`${TD} ${NUM}`}>{timeText(s)}</td>
                <td className={`${TD} whitespace-nowrap text-right`}>
                  <time dateTime={apiDate(s.created_at).toISOString()}>{fmtTime(s.created_at)}</time>
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function SubmissionsView() {
  // ?problem= comes from the problem page's "My submissions" link.
  const problem = useSearchParams().get("problem");
  // Kept with the filter it was loaded for, so another filter's list never shows under this heading.
  const [data, setData] = useState<{ problem: string | null; subs: SubmissionOut[] | "error" } | null>(null);

  useEffect(() => {
    let live = true;
    let loaded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const path = "/submissions/my" + (problem ? `?problem_id=${encodeURIComponent(problem)}` : "");
    const load = async () => {
      try {
        const list = await getJson<SubmissionOut[]>(path, CHECK_TIMEOUT_MS);
        if (!live) return;
        loaded = true;
        setData({ problem, subs: list });
        if (list.some((s) => !isFinished(s))) timer = setTimeout(load, REFRESH_MS);
      } catch {
        if (!live) return;
        // A failed refresh keeps the list on screen and tries again; only a failed first load is an error.
        if (loaded) timer = setTimeout(load, REFRESH_MS);
        else setData({ problem, subs: "error" });
      }
    };
    load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [problem]);

  const subs = data && data.problem === problem ? data.subs : null;

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-3">
          <h1 className="m-0 text-[clamp(32px,3.4vw,48px)] font-extrabold leading-none tracking-[-0.03em]">My submissions</h1>
          {problem && (
            <p className="m-0 text-[17px] text-grey">
              For{" "}
              <Link href={`/problem/?id=${encodeURIComponent(problem)}`} className="font-semibold text-ink">
                {problem}
              </Link>{" "}
              only.{" "}
              <Link href="/submissions/" className="font-semibold text-ink">
                Show all
              </Link>
            </p>
          )}
        </div>
        <Link href="/" className={BUTTON}>
          Browse problems
        </Link>
      </div>

      {subs === null ? (
        <Loading />
      ) : subs === "error" ? (
        <LoadError>Failed to load submissions. Reload the page to try again.</LoadError>
      ) : subs.length === 0 ? (
        <EmptyMessage>
          No submissions yet.{" "}
          <Link href="/" className="font-semibold text-ink">
            Solve a problem!
          </Link>
        </EmptyMessage>
      ) : (
        <SubmissionsTable subs={subs} />
      )}
    </div>
  );
}

export default function SubmissionsPage() {
  return (
    <AppShell active="submissions" requireAuth>
      <Suspense fallback={<Loading />}>
        <SubmissionsView />
      </Suspense>
    </AppShell>
  );
}
