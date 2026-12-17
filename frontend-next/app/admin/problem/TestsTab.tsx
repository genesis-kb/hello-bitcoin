"use client";

// "Test cases" tab: each case is saved or deleted on its own, as on the old page.
import { useState } from "react";
import { BUTTON_PRIMARY, EmptyMessage } from "@/components/ui";
import { apiDelete, apiPost, apiPut, errorDetail } from "@/lib/api";
import type { TestCaseOut } from "@/lib/types";

const AREA =
  "w-full resize-y rounded-[10px] border-2 border-ink bg-white px-3 py-2.5 font-mono text-[14px] leading-normal";
const SMALL_BUTTON = "min-h-9 rounded-[9px] border-2 bg-white px-3.5 text-[14px] font-bold disabled:opacity-50";

function TestCaseCard({
  tc,
  index,
  onSaved,
  onDeleted,
}: {
  tc: TestCaseOut;
  index: number;
  onSaved: (tc: TestCaseOut) => void;
  onDeleted: (id: number) => void;
}) {
  const [input, setInput] = useState(tc.input);
  const [expected, setExpected] = useState(tc.expected_output);
  const [sample, setSample] = useState(tc.is_sample);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await apiPut(`/admin/testcases/${tc.id}`, {
        input,
        expected_output: expected,
        is_sample: sample,
        points: tc.points,
        order_index: tc.order_index,
      });
      if (res.ok) {
        onSaved((await res.json()) as TestCaseOut);
        setNote({ ok: true, text: "Saved" });
        setTimeout(() => setNote(null), 2000);
      } else {
        setNote({ ok: false, text: await errorDetail(res, "Save failed") });
      }
    } catch {
      setNote({ ok: false, text: "Save failed: couldn't reach the server" });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm("Delete this test case?")) return;
    setBusy(true);
    try {
      const res = await apiDelete(`/admin/testcases/${tc.id}`);
      if (res.ok) return onDeleted(tc.id);
      setNote({ ok: false, text: await errorDetail(res, "Delete failed") });
    } catch {
      setNote({ ok: false, text: "Delete failed: couldn't reach the server" });
    } finally {
      setBusy(false);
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
              checked={sample}
              onChange={(e) => setSample(e.target.checked)}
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
          <textarea id={`tc-in-${tc.id}`} rows={3} value={input} onChange={(e) => setInput(e.target.value)} className={AREA} />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`tc-out-${tc.id}`} className="text-[14px] font-bold">
            Expected output
          </label>
          <textarea
            id={`tc-out-${tc.id}`}
            rows={3}
            value={expected}
            onChange={(e) => setExpected(e.target.value)}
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
}: {
  problemId: string | null;
  tests: TestCaseOut[];
  setTests: (update: (list: TestCaseOut[]) => TestCaseOut[]) => void;
}) {
  const [error, setError] = useState("");

  async function add() {
    if (!problemId) return;
    setError("");
    try {
      const res = await apiPost(`/admin/problems/${encodeURIComponent(problemId)}/testcases`, {
        input: "",
        expected_output: "",
        is_sample: false,
        points: 1,
        // After the last one, even when earlier cases were deleted (the count could repeat an index).
        order_index: tests.reduce((max, t) => Math.max(max, t.order_index + 1), 0),
      });
      if (res.ok) {
        const tc = (await res.json()) as TestCaseOut;
        setTests((list) => [...list, tc]);
      } else {
        setError(await errorDetail(res, "Could not add a test case."));
      }
    } catch {
      setError("Could not add a test case: couldn't reach the server.");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <p className="m-0 text-base text-grey">Sample cases are shown to users. Hidden cases run during judging.</p>
        <button type="button" onClick={add} disabled={!problemId} className={BUTTON_PRIMARY}>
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
              onDeleted={(id) => setTests((list) => list.filter((x) => x.id !== id))}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
