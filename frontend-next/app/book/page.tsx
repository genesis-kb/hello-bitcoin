"use client";

import { Suspense, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BookCover } from "@/components/Covers";
import { BackLink, Chip, DetailFallback, EmptyMessage, Loading, ProblemList, useProblemStates, useSlugLoad, useTitle } from "@/components/ui";
import { getJson } from "@/lib/api";
import type { BookDetail, ProblemListItem } from "@/lib/types";

async function loadBook(slug: string) {
  const path = `/books/${encodeURIComponent(slug)}`;
  const [book, problems] = await Promise.all([getJson<BookDetail>(path), getJson<ProblemListItem[]>(`${path}/problems`)]);
  return { book, problems };
}

function BookView() {
  const { slug, loaded } = useSlugLoad(loadBook);
  // The chosen chapter, kept with the book it was chosen in, so opening another book starts at "All".
  const [pick, setPick] = useState<{ slug: string | null; chapter: number | "all" }>({ slug: null, chapter: "all" });
  const chapter = pick.slug === slug ? pick.chapter : "all";
  const setChapter = (c: number | "all") => setPick({ slug, chapter: c });
  const ok = loaded && loaded !== "not-found" && loaded !== "error" ? loaded : null;
  const states = useProblemStates(useMemo(() => (ok ? ok.problems.map((p) => p.id) : null), [ok]));
  useTitle(!loaded || loaded === "error" ? null : loaded === "not-found" ? "Book not found" : loaded.book.title);

  // Chapters that have problems, each with its problems, in the book's order.
  const groups = useMemo(() => {
    if (!ok) return [];
    const { book, problems } = ok;
    const byChapter = book.chapters
      .map((ch) => ({ chapter: ch, problems: problems.filter((p) => p.book_chapter_id === ch.id) }))
      .filter((g) => g.problems.length > 0);
    const known = new Set(book.chapters.map((c) => c.id));
    const loose = problems.filter((p) => p.book_chapter_id == null || !known.has(p.book_chapter_id));
    return loose.length ? [...byChapter, { chapter: null, problems: loose }] : byChapter;
  }, [ok]);

  if (!loaded) return <Loading />;
  if (loaded === "error" || loaded === "not-found") {
    return <DetailFallback loaded={loaded} noun="book" back={{ href: "/books/", label: "Back to books" }} />;
  }

  const { book } = loaded;
  const shown = chapter === "all" ? groups : groups.filter((g) => g.chapter?.id === chapter);

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/books/">Back to books</BackLink>
      <div className="flex flex-wrap items-start gap-x-16 gap-y-10">
        <div className="hidden min-w-0 flex-[0_1_280px] sm:sticky sm:top-8 sm:flex">
          <BookCover book={book} standalone className="w-full" />
        </div>
        <div className="flex min-w-0 flex-[1_1_520px] flex-col gap-10">
          <header className="flex flex-col gap-2.5">
            <h1 className="m-0 text-[clamp(32px,3.6vw,52px)] font-extrabold leading-none tracking-[-0.03em]">{book.title}</h1>
            {book.author && <p className="m-0 text-[19px] font-semibold text-grey">by {book.author}</p>}
            {book.description && <p className="mb-0 mt-2 max-w-[60ch] text-[17px] leading-normal sm:text-[19px]">{book.description}</p>}
          </header>

          <section aria-labelledby="problems-h">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b-[3px] border-ink pb-3.5">
              <h2 id="problems-h" className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">
                Problems
              </h2>
              {groups.some((g) => g.chapter) && (
                <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
                  <legend className="sr-only">Filter by chapter</legend>
                  <Chip pressed={chapter === "all"} onClick={() => setChapter("all")}>
                    All
                  </Chip>
                  {groups.map(
                    (g) =>
                      g.chapter && (
                        <Chip key={g.chapter.id} pressed={chapter === g.chapter.id} onClick={() => setChapter(g.chapter!.id)}>
                          Chapter {g.chapter.number}
                        </Chip>
                      ),
                  )}
                </fieldset>
              )}
            </div>
            {shown.length === 0 ? (
              <EmptyMessage>No problems found.</EmptyMessage>
            ) : (
              shown.map((g) => (
                <div key={g.chapter?.id ?? "other"}>
                  <h3 className="mb-0.5 mt-[26px] text-[15px] font-bold text-grey">
                    {g.chapter ? `Chapter ${g.chapter.number}` : "Other problems"}
                  </h3>
                  <ProblemList problems={g.problems} states={states} />
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default function BookPage() {
  return (
    <AppShell active="books">
      <Suspense fallback={<Loading />}>
        <BookView />
      </Suspense>
    </AppShell>
  );
}
