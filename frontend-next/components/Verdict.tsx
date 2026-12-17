// Verdicts in words, with a green tick or red cross, plus the date and language helpers that go with them.
import type { SubmissionOut } from "@/lib/types";
import { Spinner, VerdictIcon } from "./Icons";

export const VERDICT_LABEL: Record<string, string> = {
  AC: "Accepted",
  WA: "Wrong answer",
  TLE: "Time limit exceeded",
  RE: "Runtime error",
  CE: "Compile error",
};

export const LANGUAGES = [
  { value: "python3", label: "Python 3" },
  { value: "javascript", label: "JavaScript" },
  { value: "rust", label: "Rust" },
] as const;

export type Language = (typeof LANGUAGES)[number]["value"];

export const languageLabel = (v: string) => LANGUAGES.find((l) => l.value === v)?.label ?? v;

export function isFinished(s: Pick<SubmissionOut, "status">) {
  return s.status === "DONE" || s.status === "ERROR";
}

export function VerdictLabel({
  sub,
  size = 18,
  strong = false,
}: {
  sub: Pick<SubmissionOut, "verdict" | "status">;
  size?: number;
  strong?: boolean;
}) {
  const weight = strong ? "font-extrabold" : "font-bold";
  if (!sub.verdict) {
    const word = sub.status === "PENDING" ? "Pending" : sub.status === "JUDGING" ? "Judging…" : "Error";
    return (
      <span className={`inline-flex items-center gap-2 whitespace-nowrap ${weight} ${sub.status === "ERROR" ? "text-fail" : "text-grey"}`}>
        {sub.status === "ERROR" ? <VerdictIcon ok={false} size={size} /> : <Spinner size={size} />}
        {word}
      </span>
    );
  }
  const ok = sub.verdict === "AC";
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap ${weight} ${ok ? "text-pass" : "text-fail"}`}>
      <VerdictIcon ok={ok} size={size} />
      {VERDICT_LABEL[sub.verdict] ?? sub.verdict}
    </span>
  );
}

/**
 * The API sends UTC times without a zone ("2026-12-16T18:00:12"), which the browser would read as
 * local time. Mark them as UTC so they show in the viewer's own time zone.
 */
export function apiDate(iso: string) {
  return new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`);
}

export function fmtDate(iso: string, withSeconds = false) {
  return apiDate(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds && { second: "2-digit" }),
  });
}

/** "7 December 2026", for grouping submissions by day. */
export const fmtDay = (iso: string) =>
  apiDate(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** "10:15" */
export const fmtTime = (iso: string) =>
  apiDate(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** "5/5" once judged, a dash before that (as on the old pages). */
export const scoreText = (s: Pick<SubmissionOut, "status" | "cases_passed" | "cases_total">) =>
  s.status === "DONE" ? `${s.cases_passed}/${s.cases_total}` : "—";

export const timeText = (s: Pick<SubmissionOut, "time_ms">) => (s.time_ms ? `${s.time_ms} ms` : "—");
