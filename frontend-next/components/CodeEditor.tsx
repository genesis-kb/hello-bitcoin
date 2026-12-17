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
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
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

function makeState(doc: string, lang: Language) {
  return EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      indentOnInput(),
      bracketMatching(),
      syntaxHighlighting(defaultHighlightStyle),
      langExtension(lang),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "Code editor" }),
      theme,
    ],
  });
}

export type CodeEditorHandle = { getValue: () => string };

type Props = {
  language: Language;
  /** Code to show the first time each language is opened (the starter code). */
  initialFor: (lang: Language) => string;
};

/**
 * Keeps each language's editor state separately, so switching languages and back keeps the code and
 * its undo history.
 */
export const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor({ language, initialFor }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const saved = useRef<Partial<Record<Language, EditorState>>>({});
  const current = useRef<Language>(language);

  useImperativeHandle(ref, () => ({ getValue: () => view.current?.state.doc.toString() ?? "" }), []);

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({ state: makeState(initialFor(current.current), current.current), parent: host.current });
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
    v.setState(saved.current[language] ?? makeState(initialFor(language), language));
  }, [language, initialFor]);

  return <div ref={host} className="h-full min-h-0" />;
});
