"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { CodeEditor } from "@/components/CodeEditor";
import { CopyIcon } from "@/components/Icons";
import { apiDate, fmtDate, isFinished, LANGUAGES, languageLabel, scoreText, timeText, VerdictLabel, type Language } from "@/components/Verdict";
import { BackLink, Loading, LoadError, useTitle } from "@/components/ui";
import { API, ApiError, apiFetch, CHECK_TIMEOUT_MS, getJson, withDeadline } from "@/lib/api";
import type { SubmissionOut } from "@/lib/types";

type SubmissionDetail = SubmissionOut & { source: string };

// How often to check a submission that is still being judged, when the live stream isn't available.
const POLL_MS = 2000;
// Consecutive failed checks (about 10 s) before giving up, as the problem page does.
const MAX_POLL_FAILURES = 5;

function editorLanguage(lang: string): Language {
  if (lang === "node") return "javascript";
  return LANGUAGES.some((l) => l.value === lang) ? (lang as Language) : "python3";
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-line py-3">
      <dt className="text-[14px] text-grey">{label}</dt>
      <dd className="m-0 text-[17px] font-semibold">{children}</dd>
    </div>
  );
}

function SourceCode({ source, language }: { source: string; language: string }) {
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  const initial = useCallback(() => source, [source]);
  // One timer at a time, so an earlier click can't clear a later click's message early.
  const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resetTimer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setCopied("done");
    } catch {
      // Clipboard blocked (e.g. no permission): say so, so the button doesn't seem to do nothing.
      setCopied("failed");
    }
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopied(""), 2000);
  }

  return (
    <section aria-labelledby="src-h" className="min-w-0 overflow-hidden rounded-[14px] border-2 border-ink">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-panel py-2 pl-4 pr-2.5">
        <h2 id="src-h" className="m-0 text-[15px] font-extrabold">
          Source code
        </h2>
        <button
          type="button"
          onClick={copy}
          className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border-2 border-ink bg-white px-3.5 text-[14px] font-bold"
        >
          <CopyIcon />
          {copied === "done" ? "Copied" : copied === "failed" ? "Couldn't copy" : "Copy code"}
        </button>
        <span role="status" className="sr-only">
          {copied === "done" ? "Code copied" : copied === "failed" ? "Couldn't copy the code. Select it and copy it instead." : ""}
        </span>
      </div>
      {/* Long code scrolls inside the box instead of making the page very long. */}
      <div className="max-h-[70vh] overflow-y-auto">
        <CodeEditor language={editorLanguage(language)} initialFor={initial} label="Source code" readOnly />
      </div>
    </section>
  );
}

function SubmissionView({ id }: { id: string | null }) {
  const router = useRouter();
  const [sub, setSub] = useState<SubmissionDetail | "not-found" | "error" | null>(null);
  const [lostContact, setLostContact] = useState(false);

  useEffect(() => {
    if (!id) {
      router.replace("/submissions/");
      return;
    }
    let live = true;
    let stream: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const path = `/submissions/${encodeURIComponent(id)}`;

    // Checks the submission every few seconds until it is finished. Also fetches the finished one once
    // after the live stream ends, since the stream leaves out the compile error. Failed checks are retried.
    let failures = 0;
    const poll = async () => {
      if (!live) return;
      try {
        const s = await getJson<SubmissionDetail>(path, CHECK_TIMEOUT_MS);
        if (!live) return;
        failures = 0;
        setSub(s);
        if (isFinished(s)) return;
      } catch {
        if (!live) return;
        if (++failures >= MAX_POLL_FAILURES) {
          setLostContact(true);
          return;
        }
      }
      timer = setTimeout(poll, POLL_MS);
    };

    // Still being judged: follow it live, as before. A single-use ticket keeps the access token out of
    // the stream URL (and so out of server logs). EventSource can't send the token any other way, so
    // without a ticket, or when the stream drops before the verdict, it polls instead.
    // A ticket request that never answers falls back to polling too.
    const follow = async (sid: number) => {
      const ticket = await withDeadline(CHECK_TIMEOUT_MS, async (signal) => {
        const t = await apiFetch(`/submissions/${sid}/stream-ticket`, { method: "POST", body: "{}", signal });
        if (!t.ok) throw new Error("No stream ticket");
        return ((await t.json()) as { ticket: string }).ticket;
      });
      if (!live) return;
      let ended = false;
      const es = new EventSource(`${API}/submissions/${sid}/stream?ticket=${encodeURIComponent(ticket)}`);
      stream = es;
      const end = () => {
        if (ended) return;
        ended = true;
        es.close();
        poll();
      };
      es.onmessage = (e) => {
        let data: Partial<SubmissionOut>;
        try {
          data = JSON.parse(e.data);
        } catch {
          return;
        }
        setSub((prev) => (prev && typeof prev === "object" ? { ...prev, ...data } : prev));
        if (data.status === "DONE" || data.status === "ERROR") end();
      };
      es.addEventListener("close", end);
      es.onerror = end;
    };

    getJson<SubmissionDetail>(path).then(
      (s) => {
        if (!live) return;
        setSub(s);
        if (!isFinished(s)) follow(s.id).catch(poll);
      },
      // 404, 403 (someone else's) and 422 (not a number) all mean there's nothing to show; anything
      // else (server error, no connection) is a failed load.
      (e) => {
        if (!live) return;
        setSub(e instanceof ApiError && [403, 404, 422].includes(e.status) ? "not-found" : "error");
      },
    );

    return () => {
      live = false;
      stream?.close();
      clearTimeout(timer);
    };
  }, [id, router]);

  useTitle(
    !sub || sub === "error" ? null : sub === "not-found" ? "Submission not found or access denied" : `Submission #${sub.id}`,
  );

  if (!sub) return <Loading />;
  if (sub === "error") {
    return (
      <div className="flex flex-col gap-3">
        <LoadError>Failed to load this submission. Reload the page to try again.</LoadError>
        <Link href="/submissions/" className="text-base font-semibold underline">
          Back to my submissions
        </Link>
      </div>
    );
  }
  if (sub === "not-found") {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="m-0 text-[clamp(28px,3vw,40px)] font-extrabold tracking-[-0.03em]">
          Submission not found or access denied.
        </h1>
        <Link href="/submissions/" className="text-base font-semibold underline">
          Back to my submissions
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[22px]">
      <BackLink href="/submissions/">My submissions</BackLink>
      <h1 className="m-0 text-[clamp(32px,3.4vw,48px)] font-extrabold leading-none tracking-[-0.03em]">Submission #{sub.id}</h1>
      <div className="flex flex-wrap items-start gap-x-10 gap-y-8">
        <aside aria-label="Summary" className="flex min-w-0 flex-[0_1_260px] flex-col">
          <div className="flex flex-col gap-1.5 border-b-[3px] border-ink pb-4">
            <p className="m-0 text-[14px] text-grey">Status</p>
            <p role="status" aria-live="polite" className="m-0 text-[28px] tracking-[-0.01em]">
              <VerdictLabel sub={sub} size={24} strong />
            </p>
            {/* Also after a final status from the stream: the follow-up fetch (error output) may be what failed. */}
            {lostContact && (
              <p role="alert" className="m-0 text-[14px] font-semibold text-fail">
                Lost contact with the server. Reload the page to see the latest status.
              </p>
            )}
          </div>
          <dl className="m-0">
            <Fact label="Problem">
              <Link href={`/problem/?id=${encodeURIComponent(sub.problem_id)}`}>{sub.problem_id}</Link>
            </Fact>
            <Fact label="Language">{languageLabel(sub.language)}</Fact>
            <Fact label="Test cases">{scoreText(sub)}</Fact>
            <Fact label="Time">{timeText(sub)}</Fact>
            <Fact label="Submitted">
              <time dateTime={apiDate(sub.created_at).toISOString()}>{fmtDate(sub.created_at, true)}</time>
            </Fact>
          </dl>
        </aside>
        <div className="flex min-w-0 flex-[1_1_560px] flex-col gap-5">
          {sub.compile_error && (
            <section aria-labelledby="err-h" className="flex flex-col gap-2">
              <h2 id="err-h" className="m-0 text-[15px] font-extrabold text-fail">
                Error output
              </h2>
              <pre className="m-0 max-h-72 overflow-auto whitespace-pre-wrap rounded-[10px] border border-line bg-panel px-3.5 py-3 text-[13px] leading-relaxed text-fail">
                {sub.compile_error}
              </pre>
            </section>
          )}
          <SourceCode source={sub.source ?? ""} language={sub.language} />
        </div>
      </div>
    </div>
  );
}

function KeyedSubmissionView() {
  const id = useSearchParams().get("id");
  return <SubmissionView key={id ?? ""} id={id} />;
}

export default function SubmissionPage() {
  return (
    <AppShell active="submissions" requireAuth>
      <Suspense fallback={<Loading />}>
        <KeyedSubmissionView />
      </Suspense>
    </AppShell>
  );
}
