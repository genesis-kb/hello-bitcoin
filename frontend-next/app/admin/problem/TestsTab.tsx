"use client";

// "Test cases" tab: each case is saved or deleted on its own, as on the old page.
import { useCallback, useEffect, useRef, useState } from "react";
import { BUTTON_PRIMARY, EmptyMessage } from "@/components/ui";
import { apiSend, errorDetail, TimedOut } from "@/lib/api";
import type { TestCaseOut } from "@/lib/types";

const AREA =
  "w-full resize-y rounded-[10px] border-2 border-ink bg-white px-3 py-2.5 font-mono text-[14px] leading-normal disabled:opacity-60";
const SMALL_BUTTON = "min-h-9 rounded-[9px] border-2 bg-white px-3.5 text-[14px] font-bold disabled:opacity-50";

function TestCaseCard({
  tc,
  index,
  onSaved,
  onDeleted,
  onDirty,
}: {
  tc: TestCaseOut;
  index: number;
  onSaved: (tc: TestCaseOut) => void;
  onDeleted: (id: number) => void;
  /** Whether this card now has edits that aren't saved yet (for the leave-page warning). */
  onDirty: (id: number, dirty: boolean) => void;
}) {
  const [input, setInput] = useState(tc.input);
  const [expected, setExpected] = useState(tc.expected_output);
  const [sample, setSample] = useState(tc.is_sample);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // The saved test case can change underneath: a problem save brings back the server's current cases
  // (another admin may have changed one). Each field without an edit shows the new value, so a later
  // save can't send an old one back (such as making a case hidden by someone else a sample again);
  // edited fields keep the edit.
  const [shown, setShown] = useState(tc);
  if (tc !== shown) {
    setShown(tc);
    if (input === shown.input) setInput(tc.input);
    if (expected === shown.expected_output) setExpected(tc.expected_output);
    if (sample === shown.is_sample) setSample(tc.is_sample);
  }
  // A save or delete can finish after the card is gone (another problem opened). Its result is for the
  // old problem, so it mustn't touch the editor's lists or unsaved-changes state.
  const mounted = useRef(true);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(noteTimer.current);
    };
  }, []);

  // Whether this card differs from the saved test case, for the leave-page warning. Worked out again
  // after each edit and whenever the saved values change (a refresh can make the edits match them).
  // The fields are locked while a save runs, so the values saved are the values shown.
  const dirty = input !== tc.input || expected !== tc.expected_output || sample !== tc.is_sample;
  useEffect(() => {
    onDirty(tc.id, dirty);
  }, [onDirty, tc.id, dirty]);
  // A card that goes away (deleted, or no longer on the server after a refresh) has no unsaved edits.
  useEffect(() => {
    const id = tc.id;
    return () => onDirty(id, false);
  }, [onDirty, tc.id]);

  async function save() {
    setBusy(true);
    clearTimeout(noteTimer.current);
    setNote(null);
    try {
      // Points and order aren't edited here, but the API replaces the whole row (a missing field
      // would be reset to its default), so the values loaded are sent back.
      const res = await apiSend("PUT", `/admin/testcases/${tc.id}`, {
        input,
        expected_output: expected,
        is_sample: sample,
        points: tc.points,
        order_index: tc.order_index,
      });
      if (!mounted.current) return;
      if (res.ok) {
        const saved = (await res.json()) as TestCaseOut;
        if (!mounted.current) return;
        onSaved(saved);
        setNote({ ok: true, text: "Saved" });
        // Only the latest save's "Saved" clears it, not an earlier one's timer.
        clearTimeout(noteTimer.current);
        noteTimer.current = setTimeout(() => setNote(null), 2000);
      } else {
        setNote({ ok: false, text: await errorDetail(res, "Save failed") });
      }
    } catch (e) {
      if (mounted.current)
        setNote({
          ok: false,
          // The save may have gone through anyway; sending the same values again is harmless.
          text:
            e instanceof TimedOut
              ? "The server took too long to answer, so this may or may not have saved. Save again to be sure"
              : "Save failed: couldn't reach the server",
        });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function remove() {
    if (!confirm("Delete this test case?")) return;
    setBusy(true);
    try {
      const res = await apiSend("DELETE", `/admin/testcases/${tc.id}`);
      if (!mounted.current) return;
      // 404: already gone (an earlier delete that timed out went through, or another admin deleted it).
      if (res.ok || res.status === 404) return onDeleted(tc.id);
      setNote({ ok: false, text: await errorDetail(res, "Delete failed") });
    } catch (e) {
      if (mounted.current)
        setNote({
          ok: false,
          text:
            e instanceof TimedOut
              ? "The server took too long to answer, so it may already be deleted. Delete again to be sure"
              : "Delete failed: couldn't reach the server",
        });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const n = index + 1;
  return (
    <li className="flex flex-col gap-3 rounded-[14px] border border-line bg-panel px-[18px] pb-[18px] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
        <h2 className="m-0 text-[17px] font-extrabold">
          Test case {n}
          <span className="ml-2 text-[14px] font-medium text-grey">
            {sample ? "Sample, shown to users" : "Hidden, runs during judging"}
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <span role="status" className={`text-[14px] font-semibold ${note?.ok ? "text-pass" : "text-fail"}`}>
            {note?.text}
          </span>
          <label className="flex items-center gap-2 text-[15px] font-semibold">
            <input
              type="checkbox"
              disabled={busy}
              checked={sample}
              onChange={(e) => {
                setSample(e.target.checked);
              }}
              className="h-[18px] w-[18px] accent-ink"
            />
            Sample
          </label>
          <button type="button" onClick={save} disabled={busy} className={`${SMALL_BUTTON} border-ink text-ink`}>
            Save<span className="sr-only"> test case {n}</span>
          </button>
          <button type="button" onClick={remove} disabled={busy} className={`${SMALL_BUTTON} border-fail text-fail`}>
            Delete<span className="sr-only"> test case {n}</span>
          </button>
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`tc-in-${tc.id}`} className="text-[14px] font-bold">
            Input
          </label>
          <textarea
            id={`tc-in-${tc.id}`}
            rows={3}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
            }}
            disabled={busy}
            className={AREA}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`tc-out-${tc.id}`} className="text-[14px] font-bold">
            Expected output
          </label>
          <textarea
            id={`tc-out-${tc.id}`}
            rows={3}
            value={expected}
            onChange={(e) => {
              setExpected(e.target.value);
            }}
            disabled={busy}
            className={AREA}
          />
        </div>
      </div>
    </li>
  );
}

export function TestsTab({
  problemId,
  tests,
  setTests,
  onUnsavedChange,
}: {
  problemId: string | null;
  tests: TestCaseOut[];
  setTests: (update: (list: TestCaseOut[]) => TestCaseOut[]) => void;
  /** Called when the tab goes from no unsaved test case edits to some, or back. */
  onUnsavedChange: (unsaved: boolean) => void;
}) {
  const [error, setError] = useState("");
  // Ids of cards with unsaved edits.
  const unsaved = useRef(new Set<number>());
  // The tab is keyed by problem, so it unmounts when another problem opens: an add that finishes
  // after that belongs to the old problem and must not land in the new one's list.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // One add at a time, so two quick clicks can't give two cases the same order.
  const [adding, setAdding] = useState(false);

  // The same function on every render, since each card reports through it from an effect.
  const markUnsaved = useCallback(
    (id: number, on: boolean) => {
      const ids = unsaved.current;
      const before = ids.size > 0;
      if (on) ids.add(id);
      else ids.delete(id);
      if (ids.size > 0 !== before) onUnsavedChange(ids.size > 0);
    },
    [onUnsavedChange],
  );

  async function add() {
    if (!problemId || adding) return;
    setError("");
    setAdding(true);
    try {
      const res = await apiSend("POST", `/admin/problems/${encodeURIComponent(problemId)}/testcases`, {
        input: "",
        expected_output: "",
        is_sample: false,
        points: 1,
        // After the last one, even when earlier cases were deleted (the count could repeat an index).
        order_index: tests.reduce((max, t) => Math.max(max, t.order_index + 1), 0),
      });
      if (res.ok) {
        const tc = (await res.json()) as TestCaseOut;
        if (mounted.current) setTests((list) => [...list, tc]);
      } else {
        const msg = await errorDetail(res, "Could not add a test case.");
        if (mounted.current) setError(msg);
      }
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof TimedOut
            ? "Could not add a test case: the server took too long to answer. It may have been added anyway: reload before adding another."
            : "Could not add a test case: couldn't reach the server.",
        );
    } finally {
      if (mounted.current) setAdding(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <p className="m-0 text-base text-grey">Sample cases are shown to users. Hidden cases run during judging.</p>
        <button type="button" onClick={add} disabled={!problemId || adding} className={BUTTON_PRIMARY}>
          Add test case
        </button>
      </div>
      {error && (
        <p role="alert" className="m-0 font-semibold text-fail">
          {error}
        </p>
      )}
      {!problemId ? (
        <EmptyMessage>Save the problem first, then add test cases.</EmptyMessage>
      ) : tests.length === 0 ? (
        <EmptyMessage>No test cases yet. Use “Add test case”.</EmptyMessage>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
          {tests.map((tc, i) => (
            <TestCaseCard
              key={tc.id}
              tc={tc}
              index={i}
              onSaved={(saved) => setTests((list) => list.map((x) => (x.id === saved.id ? saved : x)))}
              onDeleted={(id) => {
                markUnsaved(id, false);
                setTests((list) => list.filter((x) => x.id !== id));
              }}
              onDirty={markUnsaved}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
