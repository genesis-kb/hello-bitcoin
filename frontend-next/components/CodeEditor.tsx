"use client";

// CodeMirror 6, as on the old page, now from npm instead of a CDN import map, with a light theme
// that matches the redesign. Line numbers, active-line highlight and undo/redo are on.
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { bracketMatching, defaultHighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import type { Language } from "./Verdict";

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "14px", backgroundColor: "#ffffff" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "24px", fontVariantLigatures: "none" },
  ".cm-content": { padding: "12px 0" },
  ".cm-gutters": { backgroundColor: "#ffffff", color: "var(--color-num)", border: "none", paddingLeft: "8px" },
  ".cm-activeLine": { backgroundColor: "var(--color-tint)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--color-tint)", color: "#000000" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor": { borderLeftColor: "#000000", borderLeftWidth: "2px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "#ffd9a8" },
});

function langExtension(lang: Language) {
  if (lang === "javascript") return javascript();
  if (lang === "rust") return rust();
  return python();
}

function makeState(doc: string, lang: Language, label: string, readOnly: boolean, onChange: (value: string) => void) {
  return EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [highlightActiveLineGutter(), highlightActiveLine()],
      history(),
      indentOnInput(),
      bracketMatching(),
      syntaxHighlighting(defaultHighlightStyle),
      langExtension(lang),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.lineWrapping,
      // Read-only content isn't editable, so it isn't in the Tab order on its own; tabindex puts it back,
      // so keyboard users can reach the code to select and copy it.
      EditorView.contentAttributes.of(readOnly ? { "aria-label": label, tabindex: "0" } : { "aria-label": label }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) onChange(u.state.doc.toString());
      }),
      theme,
    ],
  });
}

export type CodeEditorHandle = { getValue: () => string };

type Props = {
  language: Language;
  /**
   * Code to show the first time each language is opened (the starter code). Read only then: after
   * that the editor owns the text, so later changes to this are ignored. To show other code for the
   * same language, remount the editor with a new `key` (the admin editor's Code tab is keyed by load).
   */
  initialFor: (lang: Language) => string;
  /** Accessible name, when a page has more than one editor. */
  label?: string;
  /** Show code without letting it be edited (the submission page). */
  readOnly?: boolean;
  /** Called with the whole text after each edit (the admin problem editor keeps it in state). */
  onChange?: (value: string) => void;
};

/**
 * Keeps each language's editor state separately, so switching languages and back keeps the code and
 * its undo history.
 */
export const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor(
  { language, initialFor, label = "Code editor", readOnly = false, onChange },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const saved = useRef<Partial<Record<Language, EditorState>>>({});
  const current = useRef<Language>(language);
  // The editor is built once, so it calls the latest onChange through a ref.
  const changed = useRef(onChange);
  useEffect(() => {
    changed.current = onChange;
  });
  const emit = useCallback((value: string) => changed.current?.(value), []);

  useImperativeHandle(ref, () => ({ getValue: () => view.current?.state.doc.toString() ?? "" }), []);

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({ state: makeState(initialFor(current.current), current.current, label, readOnly, emit), parent: host.current });
    view.current = v;
    // Line heights are measured with the fallback font if Fragment Mono hasn't loaded yet,
    // which puts line numbers out of step with wrapped lines. Measure again once fonts are in.
    document.fonts?.ready.then(() => view.current?.requestMeasure());
    return () => {
      v.destroy();
      view.current = null;
    };
    // The editor is created once; language changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v || language === current.current) return;
    saved.current[current.current] = v.state;
    current.current = language;
    v.setState(saved.current[language] ?? makeState(initialFor(language), language, label, readOnly, emit));
  }, [language, initialFor, label, readOnly, emit]);

  return <div ref={host} className="h-full min-h-0" />;
});
