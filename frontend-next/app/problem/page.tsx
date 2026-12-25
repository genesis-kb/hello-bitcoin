"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { CodeEditor, type CodeEditorHandle } from "@/components/CodeEditor";
import { ClockIcon, MemoryIcon, PlayIcon, Spinner } from "@/components/Icons";
import { Markdown } from "@/components/Markdown";
import { apiDate, fmtDate, isFinished, LANGUAGES, languageLabel, scoreText, VerdictLabel, type Language } from "@/components/Verdict";
import { Loading, LoadError, useTitle } from "@/components/ui";
import { apiFetch, ApiError, Auth, CHECK_TIMEOUT_MS, errorDetail, getJson, LOAD_TIMEOUT_MS, redirectToLogin, TimedOut, withDeadline } from "@/lib/api";
import type { SubmissionOut } from "@/lib/types";

type TestCase = { id: number; input: string; expected_output: string };
type ProblemDetail = {
  id: string;
  title: string;
  source_type: string;
  description: string;
  starter_code: Record<string, string>;
  time_limit: number;
  memory_limit: number;
  sample_cases: TestCase[];
  parent_name: string | null;
  parent_slug: string | null;
};

const POLL_MS = 1200;
// Consecutive failed status checks (about 6 s) before giving up on a submission.
const MAX_POLL_FAILURES = 5;
const LABEL = "m-0 mb-1 text-[14px] text-grey";
const PRE =
  "m-0 whitespace-pre-wrap rounded-[10px] border border-line bg-panel px-3.5 py-3 text-[14px] leading-relaxed [overflow-wrap:anywhere]";

function Samples({ cases }: { cases: TestCase[] }) {
  if (!cases.length) return null;
  return (
    <div className="mt-2 max-w-[64ch]">
      <h3 className="mb-2 mt-[26px] text-[18px] font-extrabold tracking-[-0.01em]">Sample cases</h3>
      {cases.map((tc, i) => (
        <div key={tc.id} className="mb-4 grid grid-cols-1 gap-x-3 gap-y-1.5 sm:grid-cols-2">
          <p className="m-0 text-[15px] font-bold sm:col-span-2">Sample {i + 1}</p>
          <div className="min-w-0">
            <p className={LABEL}>Input</p>
            <pre className={PRE}>{tc.input}</pre>
          </div>
          <div className="min-w-0">
            <p className={LABEL}>Output</p>
            <pre className={PRE}>{tc.expected_output}</pre>
          </div>
        </div>
      ))}
    </div>
  );
}

function ResultLine({ result, judging, error }: { result: SubmissionOut | null; judging: boolean; error: string }) {
  if (judging) {
    return (
      <p className="m-0 inline-flex items-center gap-2 text-base text-grey">
        <Spinner />
        Judging…
      </p>
    );
  }
  if (error) return <p className="m-0 text-base font-semibold text-fail">{error}</p>;
  if (!result) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-base">
        <VerdictLabel sub={result} size={20} strong />
        <span>
          {result.cases_passed}/{result.cases_total} test cases passed
        </span>
        <span className="text-grey">{result.time_ms} ms</span>
      </p>
      {result.compile_error && (
        <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap rounded-[10px] border border-line bg-panel px-3.5 py-3 text-[13px] leading-relaxed text-fail">
          {result.compile_error}
        </pre>
      )}
    </div>
  );
}

function RecentSubmissions({ subs, problemId }: { subs: SubmissionOut[]; problemId: string }) {
  if (!subs.length) return null;
  return (
    <div>
      <h2 className="mb-1.5 mt-0 text-base font-extrabold">Recent submissions</h2>
      <ul className="m-0 list-none p-0">
        {subs.slice(0, 5).map((s) => (
          <li key={s.id} className="flex min-h-[42px] flex-wrap items-center gap-x-5 gap-y-1 border-t border-line text-[15px]">
            <span className="min-w-[150px]">
              <VerdictLabel sub={s} size={16} />
            </span>
            {/* New tab, as before, so the code in the editor isn't lost */}
            <a href={`/submission/?id=${s.id}`} target="_blank" rel="noopener" className="font-bold">
              #{s.id}
            </a>
            <span className="text-grey">{languageLabel(s.language)}</span>
            <span>{scoreText(s)}</span>
            <time dateTime={apiDate(s.created_at).toISOString()} className="ml-auto whitespace-nowrap text-grey">
              {fmtDate(s.created_at)}
            </time>
          </li>
        ))}
      </ul>
      {subs.length >= 5 && (
        <Link
          href={`/submissions/?problem=${encodeURIComponent(problemId)}`}
          className="mt-2 inline-block text-[15px] font-semibold underline"
        >
          View all
        </Link>
      )}
    </div>
  );
}

type Kind = "books" | "conferences";

function ProblemView({ id, onKind }: { id: string | null; onKind: (k: Kind) => void }) {
  const router = useRouter();
  const [problem, setProblem] = useState<ProblemDetail | "not-found" | "error" | null>(null);
  const [language, setLanguage] = useState<Language>("python3");
  const [judging, setJudging] = useState(false);
  const [result, setResult] = useState<SubmissionOut | null>(null);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<SubmissionOut[]>([]);
  const editor = useRef<CodeEditorHandle>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The submission being polled (0 for none), so a check that comes back late can't touch a newer one.
  const polling = useRef(0);
  // False once the page is gone, so a submission that comes back afterwards doesn't start polling.
  const mounted = useRef(false);

  // Recent submissions are extra: if they fail to load, the list just stays as it was. Only the newest
  // request's answer is shown, so a slow first load can't replace the list fetched after a submission.
  const recentRequest = useRef(0);
  const loadRecent = useCallback((pid: string) => {
    const n = ++recentRequest.current;
    getJson<SubmissionOut[]>(`/submissions/my?problem_id=${encodeURIComponent(pid)}`).then(
      (list) => n === recentRequest.current && setRecent(list),
      () => {},
    );
  }, []);

  useEffect(() => {
    if (!id) {
      router.replace("/");
      return;
    }
    let live = true;
    getJson<ProblemDetail>(`/problems/${encodeURIComponent(id)}`).then(
      (p) => {
        if (!live) return;
        setProblem(p);
        onKind(p.source_type === "conference" ? "conferences" : "books");
        loadRecent(p.id);
      },
      // 404 is a missing problem; anything else (server error, no connection) is a failed load.
      (e) => live && setProblem(e instanceof ApiError && e.status === 404 ? "not-found" : "error"),
    );
    return () => {
      live = false;
    };
  }, [id, router, loadRecent, onKind]);

  useTitle(
    !problem || problem === "error" ? null : problem === "not-found" ? "Problem not found" : problem.title,
  );

  // Stop polling when leaving the page.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      polling.current = 0;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  // JavaScript starter code is stored under "node" in the seed data, while submissions use "javascript".
  const starterFor = useCallback(
    (lang: Language) => {
      if (!problem || problem === "not-found" || problem === "error") return "";
      const sc = problem.starter_code ?? {};
      // Older problems keep JavaScript under "node" and Python 3 under "python" (the judge reads either).
      return sc[lang] ?? (lang === "javascript" ? sc.node : lang === "python3" ? sc.python : undefined) ?? "";
    },
    [problem],
  );

  async function submit() {
    if (!problem || problem === "not-found" || problem === "error") return;
    if (!Auth.isLoggedIn()) {
      redirectToLogin(window.location.pathname + window.location.search);
      return;
    }
    const source = editor.current?.getValue().trim() ?? "";
    if (!source) return;

    setJudging(true);
    setError("");
    setResult(null);
    try {
      const answer = await withDeadline(LOAD_TIMEOUT_MS, async (signal) => {
        const res = await apiFetch("/submissions", {
          method: "POST",
          body: JSON.stringify({ problem_id: problem.id, language, source }),
          signal,
        });
        return res.ok ? { sub: (await res.json()) as SubmissionOut } : { error: await errorDetail(res, "Submission failed") };
      });
      const sub = answer.sub;
      if (!sub) {
        setError(answer.error ?? "Submission failed");
        setJudging(false);
        return;
      }
      if (!mounted.current) return;
      const problemId = problem.id;
      // One check at a time: the next is scheduled only after this one has finished.
      let failures = 0;
      const poll = async () => {
        if (polling.current !== sub.id) return;
        try {
          const s = await getJson<SubmissionOut>(`/submissions/${sub.id}`, CHECK_TIMEOUT_MS);
          if (polling.current !== sub.id) return;
          failures = 0;
          if (isFinished(s)) {
            polling.current = 0;
            setResult(s);
            setJudging(false);
            loadRecent(problemId);
            return;
          }
        } catch {
          if (polling.current !== sub.id) return;
          if (++failures >= MAX_POLL_FAILURES) {
            polling.current = 0;
            setJudging(false);
            setError("Lost contact with the server. Check My submissions for the result.");
            return;
          }
        }
        timer.current = setTimeout(poll, POLL_MS);
      };
      if (timer.current) clearTimeout(timer.current);
      polling.current = sub.id;
      poll();
    } catch (e) {
      // It may have reached the server even so, so check before sending it again.
      if (e instanceof TimedOut) setError("The server took too long to answer. Check My submissions before submitting again.");
      else setError(e instanceof Error ? e.message : "Submission failed");
      setJudging(false);
    }
  }

  if (!problem) {
    return (
      <div className="p-6">
        <Loading />
      </div>
    );
  }
  if (problem === "error") {
    return (
      <div className="flex flex-col gap-3 p-6 lg:p-10">
        <LoadError>Failed to load this problem. Reload the page to try again.</LoadError>
        <Link href="/" className="text-base font-semibold underline">
          Back to the dashboard
        </Link>
      </div>
    );
  }
  if (problem === "not-found") {
    return (
      <div className="flex flex-col gap-3 p-6 lg:p-10">
        <h1 className="m-0 text-[clamp(28px,3vw,40px)] font-extrabold tracking-[-0.03em]">Problem not found.</h1>
        <Link href="/" className="text-base font-semibold underline">
          Back to the dashboard
        </Link>
      </div>
    );
  }

  const parentHref =
    problem.parent_slug &&
    `/${problem.source_type === "conference" ? "conference" : "book"}/?slug=${encodeURIComponent(problem.parent_slug)}`;

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-x-8 gap-y-3.5 border-b border-line px-4 pb-4 pt-[18px] sm:px-7">
        <div className="flex min-w-0 flex-col gap-2">
          <nav aria-label="Breadcrumb" className="text-[14px] text-grey">
            <Link href="/">Dashboard</Link>
            {parentHref && problem.parent_name && (
              <>
                {" "}
                <span aria-hidden="true">/</span> <Link href={parentHref}>{problem.parent_name}</Link>
              </>
            )}
          </nav>
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
            <h1 className="m-0 text-[26px] font-extrabold leading-[1.05] tracking-[-0.025em] sm:text-[30px]">{problem.title}</h1>
            <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[14px] text-grey">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <ClockIcon />
                {problem.time_limit} s time limit
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <MemoryIcon />
                {problem.memory_limit} MB memory
              </span>
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Link href={`/submissions/?problem=${encodeURIComponent(problem.id)}`} className="text-[15px] font-semibold underline">
            My submissions
          </Link>
          <button
            type="button"
            onClick={submit}
            disabled={judging}
            className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border-2 border-ink bg-btc px-[22px] text-base font-extrabold text-ink disabled:opacity-50"
          >
            <PlayIcon />
            Submit
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section
          aria-labelledby="editor-h"
          className="flex min-h-0 min-w-0 flex-col border-line lg:flex-[1.35_1_0] lg:border-r"
        >
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-panel px-4 py-2 sm:px-5">
            <h2 id="editor-h" className="m-0 text-[15px] font-extrabold">
              Code editor
            </h2>
            <span className="flex items-center gap-2">
              <label htmlFor="lang" className="text-[14px] text-grey">
                Language
              </label>
              <select
                id="lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as Language)}
                className="min-h-10 rounded-[10px] border-2 border-ink bg-white px-2.5 text-[15px] font-semibold"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </span>
          </div>
          <div className="h-[420px] min-h-0 overflow-hidden lg:h-auto lg:flex-1">
            <CodeEditor ref={editor} language={language} initialFor={starterFor} />
          </div>
          {/* Always rendered, so screen readers announce the verdict when it arrives. */}
          <div
            className={`flex shrink-0 flex-col gap-3.5 overflow-auto border-line px-4 sm:px-5 lg:max-h-[42%] ${
              judging || error || result || recent.length > 0 ? "border-t pb-4 pt-3.5" : ""
            }`}
          >
            <div role="status" aria-live="polite">
              <ResultLine result={result} judging={judging} error={error} />
            </div>
            <RecentSubmissions subs={recent} problemId={problem.id} />
          </div>
        </section>

        <section
          aria-label="Problem"
          className="order-first min-h-0 min-w-0 overflow-auto px-4 pb-8 pt-6 sm:px-8 lg:order-none lg:flex-1"
        >
          <Markdown source={problem.description} />
          <Samples cases={problem.sample_cases} />
        </section>
      </div>
    </>
  );
}

/** A new id gets a fresh view (and a fresh editor), rather than resetting state by hand. */
function KeyedProblemView({ onKind }: { onKind: (k: Kind) => void }) {
  const id = useSearchParams().get("id");
  return <ProblemView key={id ?? ""} id={id} onKind={onKind} />;
}

export default function ProblemPage() {
  // The rail highlights Books or Conferences, depending on where the problem comes from.
  const [kind, setKind] = useState<Kind>("books");
  return (
    <AppShell active={kind} requireAuth compact>
      <Suspense fallback={<Loading />}>
        <KeyedProblemView onKind={setKind} />
      </Suspense>
    </AppShell>
  );
}
