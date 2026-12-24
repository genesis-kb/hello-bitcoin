"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BookCover } from "@/components/Covers";
import { EmptyMessage, Loading, LoadError, PageTitle } from "@/components/ui";
import { getJson } from "@/lib/api";
import type { BookListItem } from "@/lib/types";

export default function BooksPage() {
  const [books, setBooks] = useState<BookListItem[] | null | "error">(null);

  useEffect(() => {
    getJson<BookListItem[]>("/books").then(setBooks, () => setBooks("error"));
  }, []);

  return (
    <AppShell active="books">
      <div className="flex flex-col gap-10">
        <PageTitle title="Books" sub="Select a book to view its problems." />
        {books === null ? (
          <Loading />
        ) : books === "error" ? (
          <LoadError>Failed to load books.</LoadError>
        ) : books.length === 0 ? (
          <EmptyMessage>No books found.</EmptyMessage>
        ) : (
          // A shelf: covers stand on a black line, and wrap onto more shelves when there are many.
          <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-10 p-0 sm:grid-cols-[repeat(auto-fill,minmax(220px,280px))] sm:gap-x-8">
            {books.map((b) => (
              <li key={b.id} className="flex border-b-[3px] border-ink">
                <BookCover book={b} className="w-full" />
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
