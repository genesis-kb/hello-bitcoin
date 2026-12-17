"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ConferenceBadge } from "@/components/Covers";
import { EmptyMessage, Loading, LoadError, PageTitle } from "@/components/ui";
import { getJson } from "@/lib/api";
import type { ConferenceListItem } from "@/lib/types";

export default function ConferencesPage() {
  const [conferences, setConferences] = useState<ConferenceListItem[] | null | "error">(null);

  useEffect(() => {
    getJson<ConferenceListItem[]>("/conferences").then(setConferences, () => setConferences("error"));
  }, []);

  return (
    <AppShell active="conferences">
      <div className="flex flex-col gap-10">
        <PageTitle title="Conferences" sub="Select a conference to view its problems." />
        {conferences === null ? (
          <Loading />
        ) : conferences === "error" ? (
          <LoadError>Failed to load conferences.</LoadError>
        ) : conferences.length === 0 ? (
          <EmptyMessage>No conferences found.</EmptyMessage>
        ) : (
          // Badges hang from a black rail.
          <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 border-t-[3px] border-ink p-0 sm:grid-cols-[repeat(auto-fill,minmax(180px,220px))] sm:gap-x-8">
            {conferences.map((c) => (
              <li key={c.id} className="flex">
                <ConferenceBadge conf={c} strap="h-6 sm:h-[60px]" className="w-full" />
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
