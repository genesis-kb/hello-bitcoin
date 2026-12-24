"use client";

// "Code editors" tab: starter code and wrapper per language, and the optional checker.
// The API stores starter and wrapper code as JSON objects keyed by language; the old page had
// admins edit that JSON by hand. Here each language gets its own editor, saved as the same JSON.
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { CodeEditor } from "@/components/CodeEditor";
import { LANGUAGES, languageLabel, type Language } from "@/components/Verdict";
import type { CodeMap } from "@/lib/types";

/** Older keys the judge falls back to when a language's own key is missing (backend judging.py). */
const FALLBACK_KEY: Partial<Record<string, string>> = { javascript: "node", python3: "python" };

/**
 * Older problems keep JavaScript under "node" and Python 3 under "python"; the judge reads either key,
 * so the editor shows and edits whichever is there.
 */
export function keyFor(map: CodeMap, lang: Language) {
  const fallback = FALLBACK_KEY[lang];
  return fallback !== undefined && !(lang in map) && fallback in map ? fallback : lang;
}

/**
 * The JSON to save: empty languages are dropped, unless the problem was loaded with that exact value
 * (so saving without changes sends back exactly what was loaded). A language the admin cleared is
 * dropped, except when the map also has its older key: then it is kept empty, since without it the
 * judge would use the older key's code while the editor shows nothing. Other keys are kept as they are.
 */
export function codeToSave(map: CodeMap, loaded: CodeMap): CodeMap {
  return Object.fromEntries(
    Object.entries(map).filter(([k, v]) => {
      if (v.trim() !== "" || loaded[k] === v) return true;
      const fallback = FALLBACK_KEY[k];
      return fallback !== undefined && fallback in map;
    }),
  );
}

function SectionHead({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h2 id={id} className="m-0 text-xl font-extrabold tracking-[-0.01em]">
        {title}
      </h2>
      <p className="m-0 mt-1 text-[15px] text-grey">{children}</p>
    </div>
  );
}

function PerLanguageCode({
  id,
  title,
  hint,
  map,
  onChange,
}: {
  id: string;
  title: string;
  hint: string;
  map: CodeMap;
  onChange: (key: string, value: string) => void;
}) {
  const [lang, setLang] = useState<Language>("python3");
  const key = keyFor(map, lang);

  // Tabs keyboard pattern: arrow keys, Home and End move between languages.
  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = LANGUAGES.findIndex((l) => l.value === lang);
    const last = LANGUAGES.length - 1;
    const to =
      e.key === "ArrowRight" ? (i + 1) % LANGUAGES.length
      : e.key === "ArrowLeft" ? (i + last) % LANGUAGES.length
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (to === null) return;
    e.preventDefault();
    setLang(LANGUAGES[to].value);
    document.getElementById(`${id}-tab-${LANGUAGES[to].value}`)?.focus();
  }
  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
        <SectionHead id={`${id}-h`} title={title}>
          {hint}
        </SectionHead>
        <div role="tablist" aria-label={`${title} language`} onKeyDown={onTabKey} className="flex gap-1">
          {LANGUAGES.map((l) => {
            const selected = l.value === lang;
            return (
              <button
                key={l.value}
                type="button"
                role="tab"
                id={`${id}-tab-${l.value}`}
                aria-selected={selected}
                aria-controls={`${id}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setLang(l.value)}
                className={`min-h-10 border-0 border-b-[3px] bg-transparent px-3 text-[15px] ${
                  selected ? "border-ink font-bold" : "border-transparent font-medium"
                }`}
              >
                {l.label}
              </button>
            );
          })}
        </div>
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${lang}`}
        className="h-[320px] overflow-hidden rounded-xl border-2 border-ink"
      >
        {/* One editor for all languages: it keeps each language's text and undo history itself. */}
        <CodeEditor
          language={lang}
          initialFor={(l) => map[keyFor(map, l)] ?? ""}
          label={`${title}, ${languageLabel(lang)}`}
          onChange={(v) => onChange(key, v)}
        />
      </div>
      {key !== lang && (
        <p className="m-0 text-[14px] text-grey">
          Saved under the older key <code>{key}</code>, which the judge also reads.
        </p>
      )}
    </section>
  );
}

export function CodeTab({
  starter,
  wrapper,
  checker,
  onStarter,
  onWrapper,
  onChecker,
}: {
  starter: CodeMap;
  wrapper: CodeMap;
  checker: string;
  onStarter: (key: string, value: string) => void;
  onWrapper: (key: string, value: string) => void;
  onChecker: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-8">
      <PerLanguageCode
        id="starter"
        title="Starter code"
        hint="What users see in the editor when they open the problem. One version per language, saved together as JSON."
        map={starter}
        onChange={onStarter}
      />
      <PerLanguageCode
        id="wrapper"
        title="Wrapper / harness"
        hint="Reads the test input and calls the user’s code. One version per language, saved together as JSON."
        map={wrapper}
        onChange={onWrapper}
      />
      <section aria-labelledby="checker-h" className="flex flex-col gap-2.5">
        <SectionHead id="checker-h" title="Checker program">
          Optional. Leave it empty to compare output exactly, or write{" "}
          <code className="text-[14px]">check(test_input, user_output, expected_output)</code> returning a dict such as{" "}
          <code className="text-[14px]">{'{"verdict": "AC", "score": 1.0, "message": "Correct"}'}</code>.
        </SectionHead>
        <div className="h-[220px] overflow-hidden rounded-xl border-2 border-ink">
          <CodeEditor language="python3" initialFor={() => checker} label="Checker program" onChange={onChecker} />
        </div>
      </section>
    </div>
  );
}
