"use client";

// Admin problem editor (was admin/problem_edit.html). Same fields and the same saved data as before,
// split into three tabs: General, Code editors and Test cases.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { BackLink, BUTTON, BUTTON_PRIMARY, Loading, LoadError } from "@/components/ui";
import { ApiError, apiSend, errorDetail, getJson, TimedOut } from "@/lib/api";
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
/** Marks the extra history entry that lets Back ask before leaving (see the unsaved-changes effect). */
const GUARD_ENTRY = "hbUnsavedGuard";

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
// A new problem's id is made from its title the same way (backend generate_slug).
const TITLE_TOO_SHORT = "The title needs at least 3 letters or digits (a to z, 0 to 9), since it also makes the problem's id.";
// The id column holds 100 characters (backend models.Problem.id).
const ID_MAX = 100;
const TITLE_TOO_LONG = "The title is too long to make the problem's id (100 characters at most, counting the dashes). Shorten it.";

/** The server's test cases, with the ones `changedHere` reports taken from `local` instead (or left out). */
function mergeTests(local: TestCaseOut[], server: TestCaseOut[], changedHere: (id: number) => boolean) {
  return [...server.filter((t) => !changedHere(t.id)), ...local.filter((t) => changedHere(t.id))].sort(
    (a, b) => a.order_index - b.order_index || a.id - b.id,
  );
}

/** The whole number `s` stands for, or null. Number() rather than parseInt, which reads "1e2" as 1. */
const toInt = (s: string) => {
  const n = Number(s.trim());
  return s.trim() !== "" && Number.isInteger(n) ? n : null;
};

/** getJson (with its deadline), or `fallback` when the request fails or doesn't answer in time. */
function getJsonOr<T>(path: string, fallback: T): Promise<T> {
  return getJson<T>(path).catch(() => fallback);
}

const chaptersOf = async (book: BookListItem) =>
  (await getJsonOr<BookDetail | null>(`/books/${encodeURIComponent(book.slug)}`, null))?.chapters ?? [];
/** Like chaptersOf, but throws when the list can't be loaded (used while loading a problem). */
const chaptersOrThrow = async (book: BookListItem) =>
  (await getJson<BookDetail>(`/books/${encodeURIComponent(book.slug)}`)).chapters;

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
    } catch (e) {
      err =
        e instanceof TimedOut
          ? "The server took too long to answer. It may have been created anyway: check the list before trying again."
          : "Couldn't reach the server. Try again.";
    }
    setBusy(false);
    if (err) setError(err);
    else ref.current?.close();
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      // Escape doesn't close it while the create request is out: the item would be created anyway.
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      aria-busy={busy}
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
          <button type="button" onClick={() => ref.current?.close()} disabled={busy} className={BUTTON}>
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

const onGuardCopy = () => Boolean(history.state?.[GUARD_ENTRY]);
const addGuardCopy = () => history.pushState({ [GUARD_ENTRY]: true }, "", location.href);

/**
 * While `active`, asks before the browser's Back button leaves the page. Back inside the app changes
 * the page without unloading it, and Next.js can't stop that. So a copy of the current history entry
 * goes on top: Back first lands on the original, still on this page, and asks there. Leaving goes
 * back once more; staying puts the copy back. When `active` turns off (changes saved or undone), the
 * copy is taken off again, so Back works in one press as usual.
 * Returns `leaving`, whether the user has agreed to leave this way (so the page's other prompts stay
 * quiet); `replaceUrl`, to change the page's URL without a new history entry (the copy has to come
 * off first, or the URL would be set on the copy and the original would keep the old one); and
 * `leaveTo`, which takes the copy off before following a link the user agreed to, so Back from the
 * next page doesn't land on a stale copy of this one.
 */
function useBackGuard(active: boolean) {
  const router = useRouter();
  // added: this page put a copy on top. dropping: taking it off (history.back) hasn't finished yet.
  // url / goTo: a URL to put on the original entry, or a page to open, once the copy is off.
  // leaving: agreed to leave by Back; moved: that Back went somewhere; unloading: the page is going.
  const guard = useRef({
    active,
    added: false,
    dropping: false,
    leaving: false,
    moved: false,
    unloading: false,
    url: null as string | null,
    goTo: null as string | null,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });

  useEffect(() => {
    const g = guard.current;
    const onPopState = () => {
      if (g.dropping) {
        g.dropping = false;
        if (g.goTo !== null) {
          const to = g.goTo;
          g.goTo = null;
          router.push(to);
          return;
        }
        if (g.url !== null) {
          history.replaceState(null, "", g.url);
          g.url = null;
        }
        // New changes while the copy was coming off: put it back.
        if (g.active && !onGuardCopy()) {
          addGuardCopy();
          g.added = true;
        }
        return;
      }
      if (g.leaving) {
        // The Back the user agreed to has happened. Either another page opens, or this editor stays
        // and loads another problem; either way the leave is over, and new edits are protected again.
        g.leaving = false;
        g.moved = true;
        return;
      }
      if (!g.active) return;
      if (confirm(LEAVE_WARNING)) {
        g.leaving = true;
        g.moved = false;
        history.back();
        // With no page before this one, Back goes nowhere and no event says so. If neither a history
        // change nor an unload has happened shortly after, the page stayed: protect it again.
        clearTimeout(g.timer);
        g.timer = setTimeout(() => {
          if (g.moved || g.unloading) return;
          g.leaving = false;
          if (g.active && !onGuardCopy()) {
            addGuardCopy();
            g.added = true;
          }
        }, 600);
      } else {
        addGuardCopy();
      }
    };
    const onBeforeUnload = () => {
      if (g.leaving) g.unloading = true;
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("beforeunload", onBeforeUnload);
      clearTimeout(g.timer);
    };
  }, [router]);

  useEffect(() => {
    const g = guard.current;
    g.active = active;
    if (g.dropping || g.leaving) return; // the popstate handler finishes the job
    if (active && !onGuardCopy()) {
      addGuardCopy();
      g.added = true;
    } else if (!active && g.added && onGuardCopy()) {
      g.added = false;
      g.dropping = true;
      history.back();
    }
  }, [active]);

  const leaving = useCallback(() => guard.current.leaving, []);
  const replaceUrl = useCallback((url: string) => {
    const g = guard.current;
    if (!g.dropping && !(g.added && onGuardCopy())) {
      history.replaceState(null, "", url);
      return;
    }
    g.url = url;
    if (g.dropping) return; // already on its way off
    g.added = false;
    g.dropping = true;
    history.back();
  }, []);
  const leaveTo = useCallback((href: string) => {
    const g = guard.current;
    if (g.dropping || !(g.added && onGuardCopy())) return false; // no copy: the link can go as usual
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) return false;
    g.goTo = url.pathname + url.search + url.hash;
    g.leaving = true;
    g.added = false;
    g.dropping = true;
    history.back();
    return true;
  }, []);
  return { leaving, replaceUrl, leaveTo };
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
  // Counts loads. The code editors only read their text when they mount, so the Code tab is keyed by
  // this and starts afresh with each problem (opening another problem may not reload the page).
  const [loadCount, setLoadCount] = useState(0);
  // What the problem had when loaded, so empty languages it already had are kept (see codeToSave).
  const loaded = useRef<{ starter: CodeMap; wrapper: CodeMap }>({ starter: {}, wrapper: {} });
  // Set after saving a new problem, so putting its id in the URL doesn't load it all over again.
  const loadedId = useRef<string | null>(null);
  // The limits as loaded or last saved. Only a changed limit is held to the editor's ranges, so a
  // problem saved with other limits can still be unpublished or have its code fixed.
  const savedLimits = useRef({ time: "", memory: "" });
  // The source as loaded, and whether the problem had no chapter or conference then (see save).
  const loadedSource = useRef<{ type: Form["sourceType"]; missing: boolean }>({ type: "book", missing: false });
  // Counts loads, so a save that finishes after another problem was opened is ignored: its result is
  // for the problem it was sent for, not the one now in the editor.
  const loadNumber = useRef(0);
  // When the Test cases tab last added, saved or deleted each test case. A problem save that
  // overlapped such a change keeps that case as the tab has it and takes the others from the server.
  const testStep = useRef(0);
  const testChangedAt = useRef(new Map<number, number>());
  const changeTests = useCallback((update: (list: TestCaseOut[]) => TestCaseOut[]) => {
    setTests((list) => {
      const next = update(list);
      const step = ++testStep.current;
      const before = new Map(list.map((t) => [t.id, t]));
      for (const t of next) if (before.get(t.id) !== t) testChangedAt.current.set(t.id, step);
      const after = new Set(next.map((t) => t.id));
      for (const id of before.keys()) if (!after.has(id)) testChangedAt.current.set(id, step);
      return next;
    });
  }, []);
  const [books, setBooks] = useState<BookListItem[]>([]);
  const [chapters, setChapters] = useState<BookChapterItem[]>([]);
  // A book was picked and its chapters are still loading: no chapter is chosen yet, so Save waits.
  const [pickingChapters, setPickingChapters] = useState(false);
  // Books or conferences couldn't be loaded for an existing problem: it opens anyway (to unpublish it
  // or fix its code), but where it is listed can't be changed, and saving leaves that as it is.
  const [parentLocked, setParentLocked] = useState(false);
  const [conferences, setConferences] = useState<ConferenceListItem[]>([]);
  const [tab, setTab] = useState<Tab>("general");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<"book" | "chapter" | "conference" | null>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ general: null, code: null, tests: null });

  useEffect(() => {
    if (urlId && urlId === loadedId.current) return;
    let live = true;
    loadNumber.current++;
    // Until this load finishes, no problem counts as loaded: if it fails, coming back to the previous
    // problem's URL loads that problem again instead of keeping the error.
    loadedId.current = null;
    (async () => {
      // Opening another problem (Back or Forward to another ?id=) may keep this page mounted. Hide the
      // previous problem's editor until the new one has loaded, so it can't be edited or saved under
      // the new URL.
      setStatus("loading");
      setError("");
      setSaved(false);
      // A failure here shows a load error instead of an editor with empty book and conference lists.
      // Only a 404 for the problem itself means "not found"; a 404 from a list is still an error.
      const problem = urlId
        ? getJson<AdminProblemDetail>(`/admin/problems/${encodeURIComponent(urlId)}`).catch((e) => {
            if (e instanceof ApiError && e.status === 404) return "not-found" as const;
            throw e;
          })
        : null;
      const lists = Promise.all([getJson<BookListItem[]>("/books"), getJson<ConferenceListItem[]>("/conferences")]);
      lists.catch(() => {}); // a failure is handled below, after the problem's own answer
      const p = await problem;
      if (!live) return;
      if (p === "not-found") {
        setStatus("not-found");
        return;
      }
      let bs: BookListItem[] = [];
      let cs: ConferenceListItem[] = [];
      let lock = false;
      try {
        [bs, cs] = await lists;
      } catch (e) {
        if (!p) throw e; // a new problem needs somewhere to go
        lock = true;
      }
      if (!live) return;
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
        // A problem saved without a chapter or conference stays that way until the admin picks one:
        // filling in the first one would move it there on the next save.
        if (p.source_type === "conference") f.conferenceId = p.conference_id != null ? String(p.conference_id) : "";
        else if (p.book_chapter_id != null) {
          f.chapterId = String(p.book_chapter_id);
          // The problem only knows its chapter, so find the book that has it (as the old page did),
          // asking for every book's chapters at once rather than one book after another. If that
          // fails, the source is locked rather than guessed: falling back to the first chapter
          // would move the problem there on save.
          if (!lock) {
            try {
              const all = await Promise.all(bs.map(chaptersOrThrow));
              const i = all.findIndex((c) => c.some((ch) => ch.id === p.book_chapter_id));
              if (i < 0) lock = true;
              else {
                f.bookId = String(bs[i].id);
                chs = all[i];
              }
            } catch {
              lock = true;
            }
          }
        }
      }
      const keepNoChapter = !!p && p.source_type !== "conference" && p.book_chapter_id == null;
      if (!lock && !f.chapterId && bs[0]) chs = await chaptersOf(bs[0]);
      if (!lock && !f.chapterId && !keepNoChapter && chs[0]) f.chapterId = String(chs[0].id);
      if (!live) return;
      loaded.current = { starter: p?.starter_code ?? {}, wrapper: p?.wrapper_code ?? {} };
      loadedId.current = p?.id ?? null;
      savedLimits.current = { time: f.timeLimit, memory: f.memoryLimit };
      loadedSource.current = {
        type: f.sourceType,
        missing: !!p && (f.sourceType === "book" ? !f.chapterId : !f.conferenceId),
      };
      setProblemId(p?.id ?? null);
      setStarter(p?.starter_code ?? {});
      setWrapper(p?.wrapper_code ?? {});
      setChecker(p?.checker_code ?? "");
      setTests(p?.test_cases ?? []);
      setBooks(bs);
      setConferences(cs);
      setChapters(chs);
      setPickingChapters(false);
      setParentLocked(lock);
      setForm(f);
      setBaseline(snapshotOf(f, p?.starter_code ?? {}, p?.wrapper_code ?? {}, p?.checker_code ?? ""));
      setTestsUnsaved(false); // a fresh set of test cards (TestsTab is keyed by problem)
      setLoadCount((n) => n + 1);
      setStatus("ready");
      document.title = p ? `Edit ${p.id} · Hello Bitcoin` : "New problem · Hello Bitcoin";
    })().catch(() => live && setStatus("error"));
    return () => {
      live = false;
    };
  }, [urlId]);
  // Leaving the editor also ends the current problem, so a save that finishes afterwards doesn't set
  // the next page's title or URL. (Not in the cleanup above: that also runs when a new problem's first
  // save puts its id in the URL, and must not drop that save's result.)
  useEffect(
    () => () => {
      loadNumber.current++;
      clearTimeout(savedTimer.current);
    },
    [],
  );

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  // Counts book choices, so chapters that arrive after a later choice are dropped.
  const bookChoice = useRef(0);

  const dirty = status === "ready" && (testsUnsaved || snapshotOf(form, starter, wrapper, checker) !== baseline);

  // With unsaved changes, warn before leaving: closing or reloading the tab (the browser's own
  // prompt), following a link in the app (checked before Next.js handles the click), and the
  // browser's Back button (useBackGuard).
  const backGuard = useBackGuard(dirty);
  const leavingByBack = backGuard.leaving;
  const leaveTo = backGuard.leaveTo;
  useEffect(() => {
    if (!dirty) return;
    let confirmed = false;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (confirmed || leavingByBack()) return; // already agreed to leave through a link or Back
      e.preventDefault();
      e.returnValue = ""; // older browsers need this to show the prompt
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      if (confirm(LEAVE_WARNING)) {
        confirmed = true;
        // Takes this page's extra history entry off first, then opens the link.
        if (leaveTo(link.href)) {
          e.preventDefault();
          e.stopPropagation();
        }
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
  }, [dirty, leavingByBack, leaveTo]);

  /**
   * Picks `book` and loads its chapters, then picks `chapterId` (or the first). `load` is the problem
   * this is for: nothing happens if another one has opened since. `created`, a chapter just created,
   * stays in the list if the book's chapters can't be loaded.
   */
  async function showBook(
    book: BookListItem | undefined,
    chapterId?: number,
    load = loadNumber.current,
    created?: BookChapterItem,
  ) {
    if (load !== loadNumber.current) return;
    const choice = ++bookChoice.current;
    set("bookId", book ? String(book.id) : "");
    // The chapter chosen belongs to the previous book, so it can't stay chosen meanwhile.
    set("chapterId", "");
    setChapters([]);
    setPickingChapters(true);
    let chs = book ? await chaptersOf(book) : [];
    if (choice !== bookChoice.current || load !== loadNumber.current) return;
    if (created && !chs.some((c) => c.id === created.id)) chs = [...chs, created];
    setPickingChapters(false);
    setChapters(chs);
    set("chapterId", chapterId != null ? String(chapterId) : chs[0] ? String(chs[0].id) : "");
  }

  async function save() {
    if (!form.title.trim()) {
      setTab("general");
      setError("Title is required.");
      return;
    }
    if (!problemId && slugify(form.title).length < 3) {
      setTab("general");
      setError(TITLE_TOO_SHORT);
      return;
    }
    if (!problemId && slugify(form.title).length > ID_MAX) {
      setTab("general");
      setError(TITLE_TOO_LONG);
      return;
    }
    if (pickingChapters) return; // the chapter list for the chosen book is still loading
    const noParent = form.sourceType === "book" ? !form.chapterId : !form.conferenceId;
    const stillAsLoaded = loadedSource.current.missing && form.sourceType === loadedSource.current.type;
    if (!parentLocked && noParent && !stillAsLoaded) {
      setTab("general");
      setError(form.sourceType === "book" ? "Choose a chapter for this problem." : "Choose a conference for this problem.");
      return;
    }
    // The inputs say the same, but typed values aren't held to it, and the API doesn't check either.
    const timeLimit = Number(form.timeLimit);
    const memoryLimit = Number(form.memoryLimit);
    const timeChanged = form.timeLimit !== savedLimits.current.time;
    const memoryChanged = form.memoryLimit !== savedLimits.current.memory;
    if (timeChanged && !(timeLimit >= 1 && timeLimit <= 30)) {
      setTab("general");
      setError("Time limit must be from 1 to 30 seconds.");
      return;
    }
    if (memoryChanged && !(Number.isInteger(memoryLimit) && memoryLimit >= 64 && memoryLimit <= 1024)) {
      setTab("general");
      setError("Memory must be a whole number from 64 to 1024 MB.");
      return;
    }
    setSaving(true);
    setSaved(false);
    setError("");
    // What this save sends. Edits made while it is out stay in the editor and still count as unsaved.
    const sent = { form, starter, wrapper, checker };
    const load = loadNumber.current;
    const testStepAtStart = testStep.current;
    const isBook = form.sourceType === "book";
    const body = {
      title: form.title.trim(),
      // Left out while locked, so the API keeps where the problem is listed (it skips missing fields).
      ...(parentLocked
        ? {}
        : {
            source_type: form.sourceType,
            conference_id: isBook ? null : toInt(form.conferenceId),
            book_chapter_id: isBook ? toInt(form.chapterId) : null,
          }),
      time_limit: timeLimit,
      memory_limit: memoryLimit,
      is_published: form.published,
      description: form.description,
      starter_code: codeToSave(starter, loaded.current.starter),
      wrapper_code: codeToSave(wrapper, loaded.current.wrapper),
      checker_code: checker.trim(),
    };
    try {
      // With a deadline, so a server that never answers can't leave the editor in "Saving…".
      const res = problemId
        ? await apiSend("PUT", `/admin/problems/${encodeURIComponent(problemId)}`, body)
        : await apiSend("POST", "/admin/problems", body);
      if (load !== loadNumber.current) return;
      if (!res.ok) {
        setError(await errorDetail(res, "Save failed."));
        return;
      }
      const p = (await res.json()) as AdminProblemDetail;
      if (load !== loadNumber.current) return;
      loaded.current = { starter: p.starter_code, wrapper: p.wrapper_code };
      loadedId.current = p.id;
      setProblemId(p.id);
      savedLimits.current = { time: sent.form.timeLimit, memory: sent.form.memoryLimit };
      // Take the saved code (which leaves out emptied languages) only where nothing changed meanwhile.
      setStarter((cur) => (cur === sent.starter ? p.starter_code : cur));
      setWrapper((cur) => (cur === sent.wrapper ? p.wrapper_code : cur));
      // The server's current test cases, as the old page did, except ones the Test cases tab added,
      // saved or deleted while this save was out: for those the tab's version is newer.
      setTests((cur) => mergeTests(cur, p.test_cases, (id) => (testChangedAt.current.get(id) ?? 0) > testStepAtStart));
      // The title is saved trimmed: show it that way, unless it was edited while the save was out.
      setForm((cur) => (cur.title === sent.form.title ? { ...cur, title: p.title } : cur));
      setBaseline(snapshotOf({ ...sent.form, title: p.title }, p.starter_code, p.wrapper_code, sent.checker));
      setSaved(true);
      // A newer save restarts the three seconds, so an older one's timer can't hide its "Saved.".
      clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 3000);
      document.title = `Edit ${p.id} · Hello Bitcoin`;
      if (urlId !== p.id) backGuard.replaceUrl(`?id=${encodeURIComponent(p.id)}`);
    } catch (e) {
      if (load !== loadNumber.current) return;
      if (e instanceof TimedOut)
        setError("The server took too long to answer, so the save may or may not have gone through. Save again to be sure.");
      else setError(e instanceof Error ? e.message : "Save failed.");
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
          <button type="button" onClick={save} disabled={saving || pickingChapters} className={BUTTON_PRIMARY}>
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

      <div role="tabpanel" id="panel-general" aria-labelledby="tab-general" hidden={tab !== "general"}>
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

            <fieldset
              disabled={parentLocked}
              aria-describedby={parentLocked ? "source-locked" : undefined}
              className="m-0 min-w-0 rounded-[14px] border border-line bg-panel px-5 pb-5 pt-3.5"
            >
              <legend className="px-1.5 text-base font-extrabold">Source</legend>
              {parentLocked && (
                <p id="source-locked" className="mb-3 mt-0 text-[15px] font-semibold text-fail">
                  The book and conference lists couldn&apos;t be loaded, so where this problem is listed can&apos;t be
                  changed right now. Saving keeps it where it is. Reload the page to try again.
                </p>
              )}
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
                        {!form.chapterId && (
                          <option value="" disabled>
                            Choose a chapter
                          </option>
                        )}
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
                      {!form.conferenceId && (
                        <option value="" disabled>
                          Choose a conference
                        </option>
                      )}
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

      </div>
      {/* Always mounted (hidden when another tab is open), so the editors keep their undo history. */}
      <div role="tabpanel" id="panel-code" aria-labelledby="tab-code" hidden={tab !== "code"}>
        <CodeTab
          key={loadCount}
          starter={starter}
          wrapper={wrapper}
          checker={checker}
          onStarter={(k, v) => setStarter((m) => ({ ...m, [k]: v }))}
          onWrapper={(k, v) => setWrapper((m) => ({ ...m, [k]: v }))}
          onChecker={setChecker}
        />
      </div>
      {/* Always mounted (hidden when another tab is open), so unsaved test case edits survive a tab switch. */}
      <div role="tabpanel" id="panel-tests" aria-labelledby="tab-tests" hidden={tab !== "tests"}>
        <TestsTab
          key={problemId ?? "new"}
          problemId={problemId}
          tests={tests}
          setTests={changeTests}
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
            // The problem the dialog was opened for: a new choice applies only if it is still open.
            const load = loadNumber.current;
            const res = await apiSend("POST", "/admin/books", {
              title: v.title,
              slug,
              author: v.author,
              description: "",
              is_published: true,
            });
            if (!res.ok) return errorDetail(res, "Could not create the book.");
            const created = (await res.json()) as BookListItem;
            const list = await getJsonOr<BookListItem[] | null>("/books", null);
            setBooks((cur) => list ?? [...cur.filter((b) => b.id !== created.id), created]);
            await showBook(created, undefined, load);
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
            const number = toInt(v.number);
            if (number == null) return "The chapter number must be a whole number.";
            const load = loadNumber.current;
            const res = await apiSend("POST", `/admin/books/${book.id}/chapters`, {
              number,
              title: v.title,
              description: "",
            });
            if (!res.ok) return errorDetail(res, "Could not create the chapter.");
            const created = (await res.json()) as BookChapterItem;
            await showBook(book, created.id, load, created);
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
            const year = toInt(v.year);
            if (year == null) return "The year must be a whole number.";
            const load = loadNumber.current;
            const res = await apiSend("POST", "/admin/conferences", {
              name: v.name,
              slug,
              year,
              description: "",
              is_published: true,
            });
            if (!res.ok) return errorDetail(res, "Could not create the conference.");
            const created = (await res.json()) as ConferenceListItem;
            const list = await getJsonOr<ConferenceListItem[] | null>("/conferences", null);
            setConferences((cur) => list ?? [...cur.filter((c) => c.id !== created.id), created]);
            if (load === loadNumber.current) set("conferenceId", String(created.id));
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
