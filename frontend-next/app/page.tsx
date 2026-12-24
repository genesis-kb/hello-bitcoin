"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BookCover, ConferenceBadge } from "@/components/Covers";
import { Spinner } from "@/components/Icons";
import { LoadError } from "@/components/ui";
import { getJson } from "@/lib/api";

type BookItem = { id: number; slug: string; title: string; author: string };
type ConferenceItem = { id: number; slug: string; name: string; year: number | null };
/** null while loading, "error" if the request failed. */
type Loaded<T> = T[] | null | "error";


function SectionHead({ id, title, href, link }: { id: string; title: string; href: string; link: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
      <h2 id={id} className="m-0 text-[22px] font-extrabold tracking-[-0.02em] sm:text-[26px]">
        {title}
      </h2>
      <Link href={href} className="text-base font-semibold underline">
        {link}
      </Link>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="m-0 py-8 text-grey">{text}</p>;
}

export default function DashboardPage() {
  const [books, setBooks] = useState<Loaded<BookItem>>(null);
  const [conferences, setConferences] = useState<Loaded<ConferenceItem>>(null);

  useEffect(() => {
    // Separate requests, so one failing list doesn't hide the other.
    getJson<BookItem[]>("/books").then(
      (list) => setBooks(list.slice(0, 5)),
      () => setBooks("error"),
    );
    getJson<ConferenceItem[]>("/conferences").then(
      (list) => setConferences(list.slice(0, 5)),
      () => setConferences("error"),
    );
  }, []);

  return (
    <AppShell active="dashboard">
      <div className="flex flex-col gap-[26px] sm:gap-14">
        <div className="flex max-w-[820px] flex-col gap-3 sm:gap-4">
          <h1 className="m-0 text-[34px] font-extrabold leading-[1.02] tracking-[-0.035em] sm:text-[clamp(38px,4.2vw,62px)] sm:leading-none">
            Learn Bitcoin by coding
          </h1>
          <p className="m-0 max-w-[46ch] text-base leading-normal text-grey sm:text-[19px]">
            Hands-on exercises from books and conferences. Submit solutions and get instant feedback.
          </p>
        </div>

        <div className="flex flex-wrap items-start gap-x-[72px] gap-y-[26px] sm:gap-y-12">
          <section aria-labelledby="books-h" className="flex min-w-0 flex-[1_1_520px] flex-col gap-3.5 sm:gap-5">
            <SectionHead id="books-h" title="Books" href="/books/" link="All books" />
            {/* On phones the cards keep a readable width and the row scrolls sideways. The scroll box is
                padded all round (with a matching negative margin) so it doesn't clip the focus outline;
                the inner row carries the shelf line, so the line stays against the cards. */}
            {books === null ? (
              <Spinner label="Loading books" />
            ) : books === "error" ? (
              <LoadError>Failed to load books.</LoadError>
            ) : books.length === 0 ? (
              <Empty text="No books found." />
            ) : (
              <div className="-m-1.5 overflow-x-auto p-1.5 sm:m-0 sm:overflow-visible sm:p-0">
                <div className="flex w-max min-w-full items-end gap-3.5 border-b-[3px] border-ink sm:w-auto sm:gap-6">
                  {books.map((b) => (
                    <BookCover key={b.id} book={b} className="flex-[0_0_150px] sm:flex-[0_1_260px]" />
                  ))}
                </div>
              </div>
            )}
          </section>

          <section aria-labelledby="conf-h" className="flex min-w-0 flex-[1_1_420px] flex-col gap-3.5 sm:gap-5">
            <SectionHead id="conf-h" title="Conferences" href="/conferences/" link="All conferences" />
            {conferences === null ? (
              <Spinner label="Loading conferences" />
            ) : conferences === "error" ? (
              <LoadError>Failed to load conferences.</LoadError>
            ) : conferences.length === 0 ? (
              <Empty text="No conferences found." />
            ) : (
              <div className="-m-1.5 overflow-x-auto p-1.5 sm:m-0 sm:overflow-visible sm:p-0">
                <div className="flex w-max min-w-full items-start gap-3.5 border-t-[3px] border-ink sm:w-auto sm:gap-6">
                  {conferences.map((c) => (
                    <ConferenceBadge key={c.id} conf={c} className="flex-[0_0_140px] sm:flex-[0_1_200px]" />
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
