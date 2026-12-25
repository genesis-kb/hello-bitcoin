// Renders problem descriptions. Same small markdown subset the old page handled (## to #### headings,
// **bold**, `code`, code fences, | tables, ---), plus *italics* and "- " lists that the descriptions use.
// It builds React elements, never raw HTML, so description text can't inject markup.
import type { ReactNode } from "react";

// Bold and italic text may contain `code`, and a "*" inside that code doesn't end the emphasis.
// Each character inside emphasis can be read only one way: a backtick with a partner later on the
// line starts `code`, one without is a plain character, and anything else is plain. With overlapping
// choices, text whose closing ** is missing would make the matcher try every split (very slow).
// Inside emphasis an empty pair (``) counts as a pair too, or no reading would fit it and the emphasis
// would be lost; on its own (CODE) it stays plain text, as it isn't a code span.
const CODE = "`[^`\\n]+`";
const PAIR = "`[^`\\n]*`";
const LONE_TICK = "`(?![^`\\n]*`)";
const INSIDE = `(?:${PAIR}|${LONE_TICK}|[^*\\n\`])`;
const INLINE = new RegExp(
  `(${CODE}|\\*\\*${INSIDE}+\\*\\*|\\*(?:${PAIR}|${LONE_TICK}|[^*\\s\`])${INSIDE}*\\*)`,
  "g",
);

function inline(text: string): ReactNode[] {
  // split() with one capture group puts the matches at the odd indexes; the even ones are plain text,
  // so plain text that merely starts and ends with "*" stays as it is.
  return text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("`")) {
      return (
        <code key={i} className="rounded-[5px] bg-[#f1eeea] px-[5px] py-px text-[14px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    // Bold and italic text can hold `code`, as on the old page.
    if (part.startsWith("**")) return <strong key={i}>{inline(part.slice(2, -2))}</strong>;
    return <em key={i}>{inline(part.slice(1, -1))}</em>;
  });
}

const HEADING = /^(#{1,4}) (.*)$/;
// A table row starts with "|" ("| a | b |" or "|a|b|").
const TABLE_ROW = /^\|/;

// Splits a table row into cells. A "|" inside `code` (a backtick with a partner later in the row) or
// written as \| is part of the cell (an odd run of backslashes escapes it; \\ is a backslash). Rows written with spaces ("| a | b |") split only on " | ", as on
// the old page; rows without any " | " ("|a|b|", "| a|b|") split on every single "|". A doubled "||"
// is never a split, so "a || b" stays one cell either way.
// In a cell, \| is a "|" (inside code too), and outside code \\ is one backslash.
function unescapeCell(cell: string) {
  return cell
    .split(/(`[^`\n]+`)/)
    .map((part, i) =>
      i % 2 ? part.replace(/(?<!\\)((?:\\\\)*)\\\|/g, "$1|") : part.replace(/\\([\\|])/g, "$1"),
    )
    .join("");
}

function tableCells(line: string) {
  const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)((?:\\\\)*)\|$/, "$1");
  const pipes: number[] = [];
  let inCode = false;
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && (row[i + 1] === "|" || row[i + 1] === "\\")) i++;
    else if (row[i] === "`" && (inCode || row.indexOf("`", i + 1) !== -1)) inCode = !inCode;
    else if (row[i] === "|" && !inCode) pipes.push(i);
  }
  const spacedPipes = pipes.filter((i) => row[i - 1] === " " && row[i + 1] === " ");
  // Next to another separator pipe (not an escaped \| or one inside code) makes it a doubled "||".
  const isPipe = new Set(pipes);
  const single = pipes.filter((i) => !isPipe.has(i - 1) && !isPipe.has(i + 1));
  const cuts = spacedPipes.length ? spacedPipes : single;
  const cells: string[] = [];
  let start = 0;
  for (const end of [...cuts, row.length]) {
    cells.push(unescapeCell(row.slice(start, end)).trim());
    start = end + 1;
  }
  return cells;
}

const HEADING_CLASS = [
  "",
  "mb-2 mt-0 text-[22px] font-extrabold tracking-[-0.02em]",
  "mb-2 mt-0 text-[22px] font-extrabold tracking-[-0.02em]",
  "mb-2 mt-[26px] text-[18px] font-extrabold tracking-[-0.01em]",
  "mb-1.5 mt-5 text-base font-extrabold",
];

const PRE =
  "m-0 mb-4 whitespace-pre-wrap rounded-[10px] border border-line bg-panel px-3.5 py-3 text-[14px] leading-relaxed [overflow-wrap:anywhere]";

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = out.length;

    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
      i++; // closing fence
      out.push(
        <pre key={key} className={PRE}>
          {code.join("\n")}
        </pre>,
      );
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      i++;
      // A "#" with no text after it is skipped (the paragraph rule below stops at it too).
      if (!heading[2].trim()) continue;
      const level = heading[1].length;
      // # and ## are h2 (the page title is the h1), ### is h3 and #### is h4, as on the old page.
      const Tag = level <= 2 ? "h2" : level === 3 ? "h3" : "h4";
      out.push(
        <Tag key={key} className={HEADING_CLASS[level]}>
          {inline(heading[2])}
        </Tag>,
      );
      continue;
    }

    if (/^---+$/.test(line)) {
      out.push(<hr key={key} className="my-6 border-0 border-t border-line" />);
      i++;
      continue;
    }

    if (/^\s*[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*] /, ""));
      out.push(
        <ul key={key} className="mb-3.5 mt-0 list-disc pl-[22px]">
          {items.map((it, n) => (
            <li key={n} className="mb-1.5">
              {inline(it)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (TABLE_ROW.test(line)) {
      const rows: string[][] = [];
      let header: string[] | null = null;
      while (i < lines.length && TABLE_ROW.test(lines[i])) {
        const cells = tableCells(lines[i++]);
        if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
        // A |---| separator right under the first row makes that row the column headings.
        else if (rows.length === 1 && !header) header = rows.pop()!;
      }
      out.push(
        <div key={key} className="mb-4 overflow-x-auto">
          <table className="border-collapse text-[15px]">
            {header && (
              <thead>
                <tr className="border-b-2 border-line">
                  {header.map((c, m) => (
                    <th key={m} scope="col" className="px-3 py-1.5 text-left align-top font-bold">
                      {inline(c)}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {rows.map((r, n) => (
                <tr key={n} className="border-b border-line">
                  {r.map((c, m) => (
                    <td key={m} className="px-3 py-1.5 align-top">
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (line.trim() === "") {
      i++;
      continue;
    }

    // Paragraph: consecutive plain lines.
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(```|#{1,4} |---+$|\s*[-*] |\|)/.test(lines[i])
    ) {
      para.push(lines[i++]);
    }
    // Every pass must use up at least one line, or a line no rule takes would loop forever.
    if (para.length === 0) para.push(lines[i++]);
    out.push(
      <p key={key} className="mb-3.5 mt-0">
        {inline(para.join(" "))}
      </p>,
    );
  }

  return <div className="max-w-[64ch] text-base leading-relaxed">{out}</div>;
}
