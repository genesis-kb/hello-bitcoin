// Shapes of the FastAPI responses (see backend/schemas.py).

export type BookListItem = { id: number; title: string; slug: string; author: string; is_published: boolean };
export type BookChapterItem = { id: number; number: number; title: string };
export type BookDetail = BookListItem & { description: string; chapters: BookChapterItem[] };

export type ConferenceListItem = { id: number; name: string; slug: string; year: number | null; is_published: boolean };
// The API's conference response also has `problems`, but that list includes unpublished problems, so
// pages use GET /conferences/{slug}/problems instead and the field is left out here.
export type ConferenceDetail = ConferenceListItem & { description: string };

export type ProblemListItem = {
  id: string;
  title: string;
  source_type: string;
  conference_id: number | null;
  book_chapter_id: number | null;
  order_index: number;
  time_limit: number;
  memory_limit: number;
  is_published: boolean;
  tests_count: number;
  parent_name: string | null;
  parent_slug: string | null;
};

export type Verdict = "AC" | "WA" | "TLE" | "RE" | "CE";

export type SubmissionOut = {
  id: number;
  user_id: number;
  problem_id: string;
  language: string;
  status: string;
  verdict: Verdict | null;
  score: number;
  cases_total: number;
  cases_passed: number;
  compile_error: string | null;
  time_ms: number;
  memory_peak_kb: number;
  created_at: string;
};

export type TestCaseOut = {
  id: number;
  input: string;
  expected_output: string;
  is_sample: boolean;
  points: number;
  order_index: number;
};

/** One piece of code per language, e.g. { python3: "...", rust: "..." }. */
export type CodeMap = Record<string, string>;

export type AdminProblemDetail = {
  id: string;
  title: string;
  source_type: string;
  conference_id: number | null;
  book_chapter_id: number | null;
  order_index: number;
  description: string;
  starter_code: CodeMap;
  wrapper_code: CodeMap;
  checker_code: string;
  time_limit: number;
  memory_limit: number;
  is_published: boolean;
  test_cases: TestCaseOut[];
  created_at: string;
  updated_at: string;
};
