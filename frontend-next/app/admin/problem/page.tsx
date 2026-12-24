"use client";

// Admin problem editor (was admin/problem_edit.html). Same fields and the same saved data as before,
// split into three tabs: General, Code editors and Test cases.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { BackLink, BUTTON, BUTTON_PRIMARY, Loading, LoadError } from "@/components/ui";
import { apiGet, apiPost, apiPut, ApiError, errorDetail, getJson } from "@/lib/api";
import type {
  AdminProblemDetail,
  BookChapterItem,
  BookDetail,
  BookListItem,
  CodeMap,
  ConferenceListItem,
  TestCaseOut,
} from "@/lib/types";
import { CodeTab, codeToSave } from "./CodeTab";
import { TestsTab } from "./TestsTab";

type Tab = "general" | "code" | "tests";
const TABS: { key: Tab; label: string }[] = [
  { key: "general", label: "General" },
  { key: "code", label: "Code editors" },
  { key: "tests", label: "Test cases" },
];

type Form = {
  title: string;
  sourceType: "book" | "conference";
  bookId: string;
  chapterId: string;
  conferenceId: string;
  timeLimit: string;
  memoryLimit: string;
  published: boolean;
  description: string;
};
/**
 * The saved state that "unsaved changes" is measured against. Empty code entries don't count, so
 * opening a language's editor and clearing it again isn't a change.
 */
function snapshotOf(form: Form, starter: CodeMap, wrapper: CodeMap, checker: string) {
  const code = (m: CodeMap) =>
    Object.fromEntries(Object.entries(m).filter(([, v]) => v !== "").sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ form, starter: code(starter), wrapper: code(wrapper), checker: checker.trim() });
}

const LEAVE_WARNING = "You have unsaved changes. Leave this page and lose them?";

const NEW_FORM: Form = {
  title: "",
  sourceType: "book",
  bookId: "",
  chapterId: "",
  conferenceId: "",
  timeLimit: "5",
  memoryLimit: "256",
  published: false,
  description: "",
};

const INPUT = "min-h-[46px] w-full rounded-[10px] border-2 border-ink bg-white px-3 text-base";
const LABEL = "text-[15px] font-bold";
const LINK_BUTTON = "border-0 bg-transparent p-0 text-[14px] font-bold underline underline-offset-[3px] disabled:opacity-45";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

// The API wants slugs of at least 3 characters, a-z, 0-9, "-" and "_".
const SLUG_TOO_SHORT = "The name needs at least 3 letters or digits, since it also makes the link.";

const toInt = (s: string) => {
  const n = parseInt(s, 10);
  return Number.isNaN(n) ? null : n;
};

/** GET JSON, or `fallback` if the request fails (for lists that can be refreshed later). */
async function getJsonOr<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await apiGet(path);
    return res.ok ? ((await res.json()) as T) : fallback;
  } catch {
    return fallback;
  }
}

const chaptersOf = async (book: BookListItem) =>
  (await getJsonOr<BookDetail | null>(`/books/${encodeURIComponent(book.slug)}`, null))?.chapters ?? [];

function Field({ id, label, extra, children }: { id: string; label: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className={LABEL}>
          {label}
        </label>
        {extra}
      </div>
      {children}
    </div>
  );
}

type DialogField = { name: string; label: string; type: "text" | "number"; required?: boolean; defaultValue?: string };

/** Small form in a modal, for adding a book, chapter or conference without leaving the editor. */
function NewItemDialog({
  title,
  fields,
  onSubmit,
  onClose,
}: {
  title: string;
  fields: DialogField[];
  /** Returns an error message, or null when done. */
  onSubmit: (values: Record<string, string>) => Promise<string | null>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values: Record<string, string> = {};
    new FormData(e.currentTarget).forEach((v, k) => (values[k] = String(v).trim()));
    setBusy(true);
    setError("");
    let err: string | null;
    try {
      err = await onSubmit(values);
    } catch {
      err = "Couldn't reach the server. Try again.";
    }
    setBusy(false);
    if (err) setError(err);
    else ref.current?.close();
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="dlg-h"
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-[14px] border-2 border-ink bg-white p-0 text-ink backdrop:bg-ink/40"
    >
      <form onSubmit={submit} className="flex flex-col">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="dlg-h" className="m-0 text-lg font-extrabold">
            {title}
          </h2>
        </div>
        <div className="flex flex-col gap-4 p-5">
          {fields.map((f) => (
            <Field
              key={f.name}
              id={`dlg-${f.name}`}
              label={
                <>
                  {f.label}
                  {f.required && <span className="font-medium text-grey"> (required)</span>}
                </>
              }
            >
              <input
                id={`dlg-${f.name}`}
                name={f.name}
                type={f.type}
                required={f.required}
                defaultValue={f.defaultValue}
                className={INPUT}
              />
            </Field>
          ))}
          {error && (
            <p role="alert" className="m-0 font-semibold text-fail">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2.5 border-t border-line bg-panel px-5 py-3.5">
          <button type="button" onClick={() => ref.current?.close()} className={BUTTON}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}

function ProblemEditor() {
  const urlId = useSearchParams().get("id");
  const [problemId, setProblemId] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "not-found" | "error">("loading");
  const [form, setForm] = useState<Form>(NEW_FORM);
  const [starter, setStarter] = useState<CodeMap>({});
  const [wrapper, setWrapper] = useState<CodeMap>({});
  const [checker, setChecker] = useState("");
  const [tests, setTests] = useState<TestCaseOut[]>([]);
  // Snapshot of the last loaded or saved state, and whether any test case card has unsaved edits.
  const [baseline, setBaseline] = useState("");
  const [testsUnsaved, setTestsUnsaved] = useState(false);
  // What the problem had when loaded, so empty languages it already had are kept (see codeToSave).
  const loaded = useRef<{ starter: CodeMap; wrapper: CodeMap }>({ starter: {}, wrapper: {} });
  // Set after saving a new problem, so putting its id in the URL doesn't load it all over again.
  const loadedId = useRef<string | null>(null);
  const [books, setBooks] = useState<BookListItem[]>([]);
  const [chapters, setChapters] = useState<BookChapterItem[]>([]);
  const [conferences, setConferences] = useState<ConferenceListItem[]>([]);
  const [tab, setTab] = useState<Tab>("general");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<"book" | "chapter" | "conference" | null>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ general: null, code: null, tests: null });

  useEffect(() => {
    if (urlId && urlId === loadedId.current) return;
    let live = true;
    (async () => {
      // A failure here shows a load error instead of an editor with empty book and conference lists.
      // Only a 404 for the problem itself means "not found"; a 404 from a list is still an error.
      const problem = urlId
        ? getJson<AdminProblemDetail>(`/admin/problems/${encodeURIComponent(urlId)}`).catch((e) => {
            if (e instanceof ApiError && e.status === 404) return "not-found" as const;
            throw e;
          })
        : null;
      const [bs, cs, p] = await Promise.all([
        getJson<BookListItem[]>("/books"),
        getJson<ConferenceListItem[]>("/conferences"),
        problem,
      ]);
      if (!live) return;
      if (p === "not-found") {
        setStatus("not-found");
        return;
      }
      let f: Form = { ...NEW_FORM, bookId: bs[0] ? String(bs[0].id) : "", conferenceId: cs[0] ? String(cs[0].id) : "" };
      let chs: BookChapterItem[] = [];
      if (p) {
        f = {
          ...f,
          title: p.title,
          sourceType: p.source_type === "conference" ? "conference" : "book",
          timeLimit: String(p.time_limit),
          memoryLimit: String(p.memory_limit),
          published: p.is_published,
          description: p.description ?? "",
        };
        if (p.source_type === "conference" && p.conference_id != null) f.conferenceId = String(p.conference_id);
        else if (p.book_chapter_id != null) {
          // The problem only knows its chapter, so find the book that has it (as the old page did),
          // asking for every book's chapters at once rather than one book after another.
          const all = await Promise.all(bs.map(chaptersOf));
          const i = all.findIndex((c) => c.some((ch) => ch.id === p.book_chapter_id));
          if (i >= 0) {
            f.bookId = String(bs[i].id);
            f.chapterId = String(p.book_chapter_id);
            chs = all[i];
          }
        }
      }
      if (!f.chapterId && bs[0]) chs = await chaptersOf(bs[0]);
      if (!f.chapterId && chs[0]) f.chapterId = String(chs[0].id);
      if (!live) return;
      loaded.current = { starter: p?.starter_code ?? {}, wrapper: p?.wrapper_code ?? {} };
      loadedId.current = p?.id ?? null;
      setProblemId(p?.id ?? null);
      setStarter(p?.starter_code ?? {});
      setWrapper(p?.wrapper_code ?? {});
      setChecker(p?.checker_code ?? "");
      setTests(p?.test_cases ?? []);
      setBooks(bs);
      setConferences(cs);
      setChapters(chs);
      setForm(f);
      setBaseline(snapshotOf(f, p?.starter_code ?? {}, p?.wrapper_code ?? {}, p?.checker_code ?? ""));
      setTestsUnsaved(false); // a fresh set of test cards (TestsTab is keyed by problem)
      setStatus("ready");
      document.title = p ? `Edit ${p.id} · Hello Bitcoin` : "New problem · Hello Bitcoin";
    })().catch(() => live && setStatus("error"));
    return () => {
      live = false;
    };
  }, [urlId]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  // Counts book choices, so chapters that arrive after a later choice are dropped.
  const bookChoice = useRef(0);

  const dirty = status === "ready" && (testsUnsaved || snapshotOf(form, starter, wrapper, checker) !== baseline);

  // With unsaved changes, warn before leaving: closing or reloading the tab (the browser's own
  // prompt), and following a link in the app (checked before Next.js handles the click). Next.js has
  // no way to stop the browser's Back button inside the app, so that isn't covered.
  useEffect(() => {
    if (!dirty) return;
    let confirmed = false;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (confirmed) return; // already agreed to leave through a link
      e.preventDefault();
      e.returnValue = ""; // older browsers need this to show the prompt
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      if (confirm(LEAVE_WARNING)) {
        confirmed = true;
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  async function showBook(book: BookListItem | undefined, chapterId?: number) {
    const choice = ++bookChoice.current;
    set("bookId", book ? String(book.id) : "");
    const chs = book ? await chaptersOf(book) : [];
    if (choice !== bookChoice.current) return;
    setChapters(chs);
    set("chapterId", chapterId != null ? String(chapterId) : chs[0] ? String(chs[0].id) : "");
  }

  async function save() {
    if (!form.title.trim()) {
      setTab("general");
      setError("Title is required.");
      return;
    }
    // The inputs say the same, but typed values aren't held to it, and the API doesn't check either.
    const timeLimit = Number(form.timeLimit);
    const memoryLimit = Number(form.memoryLimit);
    if (!(timeLimit >= 1 && timeLimit <= 30)) {
      setTab("general");
      setError("Time limit must be from 1 to 30 seconds.");
      return;
    }
    if (!(Number.isInteger(memoryLimit) && memoryLimit >= 64 && memoryLimit <= 1024)) {
      setTab("general");
      setError("Memory must be a whole number from 64 to 1024 MB.");
      return;
    }
    setSaving(true);
    setSaved(false);
    setError("");
    const isBook = form.sourceType === "book";
    const body = {
      title: form.title.trim(),
      source_type: form.sourceType,
      conference_id: isBook ? null : toInt(form.conferenceId),
      book_chapter_id: isBook ? toInt(form.chapterId) : null,
      time_limit: timeLimit,
      memory_limit: memoryLimit,
      is_published: form.published,
      description: form.description,
      starter_code: codeToSave(starter, loaded.current.starter),
      wrapper_code: codeToSave(wrapper, loaded.current.wrapper),
      checker_code: checker.trim(),
    };
    try {
      const res = problemId
        ? await apiPut(`/admin/problems/${encodeURIComponent(problemId)}`, body)
        : await apiPost("/admin/problems", body);
      if (!res.ok) {
        setError(await errorDetail(res, "Save failed."));
        return;
      }
      const p = (await res.json()) as AdminProblemDetail;
      loaded.current = { starter: p.starter_code, wrapper: p.wrapper_code };
      loadedId.current = p.id;
      setProblemId(p.id);
      setStarter(p.starter_code);
      setWrapper(p.wrapper_code);
      setTests(p.test_cases);
      setBaseline(snapshotOf(form, p.starter_code, p.wrapper_code, checker));
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      document.title = `Edit ${p.id} · Hello Bitcoin`;
      if (urlId !== p.id) window.history.replaceState(null, "", `?id=${encodeURIComponent(p.id)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  function onTabKey(e: KeyboardEvent, i: number) {
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length].key;
    setTab(t);
    tabRefs.current[t]?.focus();
  }

  if (status === "loading") return <Loading />;
  if (status === "error") {
    return (
      <div className="flex flex-col gap-3">
        <LoadError>Failed to load the editor. Reload the page to try again.</LoadError>
        <Link href="/admin/" className="text-base font-semibold underline">
          Back to the admin dashboard
        </Link>
      </div>
    );
  }
  if (status === "not-found") {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="m-0 text-[clamp(28px,3vw,40px)] font-extrabold tracking-[-0.03em]">Problem not found.</h1>
        <Link href="/admin/" className="text-base font-semibold underline">
          Back to the admin dashboard
        </Link>
      </div>
    );
  }

  const book = books.find((b) => String(b.id) === form.bookId);

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/">Dashboard</BackLink>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h1 className="m-0 text-[clamp(32px,3.4vw,46px)] font-extrabold leading-none tracking-[-0.03em]">
          {problemId ? "Edit problem" : "New problem"}
        </h1>
        <div className="flex flex-wrap items-center gap-2.5">
          <span role="status" className="text-[15px] font-semibold text-pass">
            {saved ? "Saved." : ""}
          </span>
          {problemId ? (
            <a href={`/problem/?id=${encodeURIComponent(problemId)}`} target="_blank" rel="noopener" className={BUTTON}>
              Preview
            </a>
          ) : (
            <button type="button" disabled className={BUTTON} title="Save the problem first">
              Preview
            </button>
          )}
          <button type="button" onClick={save} disabled={saving} className={BUTTON_PRIMARY}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="m-0 font-semibold text-fail">
          {error}
        </p>
      )}

      <div role="tablist" aria-label="Problem sections" className="flex flex-wrap gap-1.5 border-b-[3px] border-ink pb-3.5">
        {TABS.map((t, i) => {
          const selected = t.key === tab;
          return (
            <button
              key={t.key}
              ref={(el) => {
                tabRefs.current[t.key] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.key}`}
              aria-selected={selected}
              aria-controls={`panel-${t.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(t.key)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={`min-h-10 rounded-full border-2 border-ink px-4 text-[15px] ${
                selected ? "bg-ink font-bold text-white" : "bg-white font-semibold text-ink"
              }`}
            >
              {t.label}
              {t.key === "tests" && problemId && <span className={selected ? "text-white/70" : "text-grey"}> {tests.length}</span>}
            </button>
          );
        })}
      </div>

      {/* General and Code editors; the Test cases panel is below. */}
      <div
        role="tabpanel"
        id={tab === "tests" ? undefined : `panel-${tab}`}
        aria-labelledby={tab === "tests" ? undefined : `tab-${tab}`}
        hidden={tab === "tests"}
      >
        {tab === "general" && (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-5">
              <Field id="f-id" label="Problem ID">
                <input
                  id="f-id"
                  value={problemId ?? "Auto-generated from title"}
                  disabled
                  className={`${INPUT} border-line bg-panel font-mono text-grey`}
                />
              </Field>
              <Field id="f-time" label="Time limit (s)">
                <input
                  id="f-time"
                  type="number"
                  step="0.5"
                  min="1"
                  max="30"
                  value={form.timeLimit}
                  onChange={(e) => set("timeLimit", e.target.value)}
                  className={INPUT}
                />
              </Field>
              <Field id="f-memory" label="Memory (MB)">
                <input
                  id="f-memory"
                  type="number"
                  min="64"
                  max="1024"
                  value={form.memoryLimit}
                  onChange={(e) => set("memoryLimit", e.target.value)}
                  className={INPUT}
                />
              </Field>
            </div>

            <fieldset className="m-0 min-w-0 rounded-[14px] border border-line bg-panel px-5 pb-5 pt-3.5">
              <legend className="px-1.5 text-base font-extrabold">Source</legend>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-5">
                <Field id="f-source-type" label="Type">
                  <select
                    id="f-source-type"
                    value={form.sourceType}
                    onChange={(e) => set("sourceType", e.target.value as Form["sourceType"])}
                    className={INPUT}
                  >
                    <option value="book">Book chapter</option>
                    <option value="conference">Conference</option>
                  </select>
                </Field>
                {form.sourceType === "book" ? (
                  <>
                    <Field
                      id="f-book"
                      label="Book"
                      extra={
                        <button type="button" onClick={() => setDialog("book")} className={LINK_BUTTON}>
                          New book
                        </button>
                      }
                    >
                      <select
                        id="f-book"
                        value={form.bookId}
                        onChange={(e) => showBook(books.find((b) => String(b.id) === e.target.value))}
                        className={INPUT}
                      >
                        {books.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.title}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field
                      id="f-chapter"
                      label="Chapter"
                      extra={
                        <button type="button" onClick={() => setDialog("chapter")} disabled={!book} className={LINK_BUTTON}>
                          New chapter
                        </button>
                      }
                    >
                      <select
                        id="f-chapter"
                        value={form.chapterId}
                        onChange={(e) => set("chapterId", e.target.value)}
                        className={INPUT}
                      >
                        {chapters.map((c) => (
                          <option key={c.id} value={c.id}>
                            Ch {c.number}: {c.title}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </>
                ) : (
                  <Field
                    id="f-conference"
                    label="Conference"
                    extra={
                      <button type="button" onClick={() => setDialog("conference")} className={LINK_BUTTON}>
                        New conference
                      </button>
                    }
                  >
                    <select
                      id="f-conference"
                      value={form.conferenceId}
                      onChange={(e) => set("conferenceId", e.target.value)}
                      className={INPUT}
                    >
                      {conferences.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
            </fieldset>

            <Field
              id="f-title"
              label={
                <>
                  Title <span className="font-medium text-grey">(required)</span>
                </>
              }
            >
              <input
                id="f-title"
                required
                value={form.title}
                placeholder="Finite Field: Addition"
                onChange={(e) => set("title", e.target.value)}
                className={INPUT}
              />
            </Field>
            <Field id="f-desc" label="Description (Markdown)">
              <textarea
                id="f-desc"
                rows={14}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                className="w-full resize-y rounded-[10px] border-2 border-ink bg-white p-3 font-mono text-[14px] leading-normal"
              />
            </Field>
            <label className="flex items-center gap-2.5 self-start text-base font-semibold">
              <input
                type="checkbox"
                checked={form.published}
                onChange={(e) => set("published", e.target.checked)}
                className="h-5 w-5 accent-ink"
              />
              Published (visible to all users)
            </label>
          </div>
        )}

        {tab === "code" && (
          <CodeTab
            starter={starter}
            wrapper={wrapper}
            checker={checker}
            onStarter={(k, v) => setStarter((m) => ({ ...m, [k]: v }))}
            onWrapper={(k, v) => setWrapper((m) => ({ ...m, [k]: v }))}
            onChecker={setChecker}
          />
        )}

      </div>
      {/* Always mounted (hidden when another tab is open), so unsaved test case edits survive a tab switch. */}
      <div role="tabpanel" id="panel-tests" aria-labelledby="tab-tests" hidden={tab !== "tests"}>
        <TestsTab
          key={problemId ?? "new"}
          problemId={problemId}
          tests={tests}
          setTests={setTests}
          onUnsavedChange={setTestsUnsaved}
        />
      </div>

      {dialog === "book" && (
        <NewItemDialog
          title="New book"
          fields={[
            { name: "title", label: "Title", type: "text", required: true },
            { name: "author", label: "Author", type: "text" },
          ]}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const slug = slugify(v.title);
            if (slug.length < 3) return SLUG_TOO_SHORT;
            const res = await apiPost("/admin/books", {
              title: v.title,
              slug,
              author: v.author,
              description: "",
              is_published: true,
            });
            if (!res.ok) return errorDetail(res, "Could not create the book.");
            const created = (await res.json()) as BookListItem;
            setBooks(await getJsonOr<BookListItem[]>("/books", []));
            await showBook(created);
            return null;
          }}
        />
      )}
      {dialog === "chapter" && book && (
        <NewItemDialog
          title={`New chapter in ${book.title}`}
          fields={[
            { name: "number", label: "Chapter number", type: "number", required: true },
            { name: "title", label: "Chapter title", type: "text" },
          ]}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const res = await apiPost(`/admin/books/${book.id}/chapters`, {
              number: toInt(v.number),
              title: v.title,
              description: "",
            });
            if (!res.ok) return errorDetail(res, "Could not create the chapter.");
            const created = (await res.json()) as BookChapterItem;
            await showBook(book, created.id);
            return null;
          }}
        />
      )}
      {dialog === "conference" && (
        <NewItemDialog
          title="New conference"
          fields={[
            { name: "name", label: "Name", type: "text", required: true },
            { name: "year", label: "Year", type: "number", required: true, defaultValue: String(new Date().getFullYear()) },
          ]}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const slug = slugify(v.name);
            if (slug.length < 3) return SLUG_TOO_SHORT;
            const res = await apiPost("/admin/conferences", {
              name: v.name,
              slug,
              year: toInt(v.year),
              description: "",
              is_published: true,
            });
            if (!res.ok) return errorDetail(res, "Could not create the conference.");
            const created = (await res.json()) as ConferenceListItem;
            setConferences(await getJsonOr<ConferenceListItem[]>("/conferences", []));
            set("conferenceId", String(created.id));
            return null;
          }}
        />
      )}
    </div>
  );
}

export default function AdminProblemPage() {
  return (
    <AppShell active="admin" requireAdmin>
      <Suspense fallback={<Loading />}>
        <ProblemEditor />
      </Suspense>
    </AppShell>
  );
}
