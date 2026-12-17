"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ConferenceBadge } from "@/components/Covers";
import { BackLink, EmptyMessage, Loading, LoadError, ProblemList, useProblemStates, useTitle } from "@/components/ui";
import { ApiError, getJson } from "@/lib/api";
import type { ConferenceDetail, ProblemListItem } from "@/lib/types";

type Loaded = { conf: ConferenceDetail; problems: ProblemListItem[] } | "not-found" | "error";

function ConferenceView() {
  const slug = useSearchParams().get("slug");
  const [data, setData] = useState<{ slug: string | null; value: Loaded } | null>(null);
  const states = useProblemStates();

  useEffect(() => {
    let live = true;
    (async (): Promise<Loaded> => {
      if (!slug) return "not-found";
      const path = `/conferences/${encodeURIComponent(slug)}`;
      // The problems come from their own endpoint, which leaves out unpublished problems; the
      // conference response's own `problems` list doesn't, so it isn't used.
      const [conf, problems] = await Promise.all([
        getJson<ConferenceDetail>(path),
        getJson<ProblemListItem[]>(`${path}/problems`),
      ]);
      return { conf, problems };
    })()
      // 404 is a missing conference; anything else (server error, no connection) is a failed load.
      .catch((e): Loaded => (e instanceof ApiError && e.status === 404 ? "not-found" : "error"))
      .then((value) => {
        if (!live) return;
        setData({ slug, value });
      });
    return () => {
      live = false;
    };
  }, [slug]);

  const loaded = data && data.slug === slug ? data.value : null;
  useTitle(!loaded || loaded === "error" ? null : loaded === "not-found" ? "Conference not found" : loaded.conf.name);

  if (!loaded) return <Loading />;
  if (loaded === "error") {
    return (
      <div className="flex flex-col gap-6">
        <BackLink href="/conferences/">Back to conferences</BackLink>
        <LoadError>Failed to load this conference. Reload the page to try again.</LoadError>
      </div>
    );
  }
  if (loaded === "not-found") {
    return (
      <div className="flex flex-col gap-6">
        <BackLink href="/conferences/">Back to conferences</BackLink>
        <h1 className="m-0 text-[clamp(32px,3.4vw,48px)] font-extrabold tracking-[-0.03em]">Conference not found</h1>
      </div>
    );
  }

  const { conf, problems } = loaded;
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/conferences/">Back to conferences</BackLink>
      <div className="flex flex-wrap items-start gap-x-16 gap-y-10">
        <ConferenceBadge conf={conf} standalone className="hidden flex-[0_1_260px] sm:flex" />
        <div className="flex min-w-0 flex-[1_1_520px] flex-col gap-10">
          <header className="flex flex-col gap-2.5">
            <h1 className="m-0 text-[clamp(32px,3.6vw,52px)] font-extrabold leading-none tracking-[-0.03em]">{conf.name}</h1>
            {conf.year && <p className="m-0 text-[19px] font-semibold text-grey">{conf.year}</p>}
            {conf.description && <p className="mb-0 mt-2 max-w-[60ch] text-[17px] leading-normal sm:text-[19px]">{conf.description}</p>}
          </header>
          <section aria-labelledby="problems-h">
            <div className="border-b-[3px] border-ink pb-3.5">
              <h2 id="problems-h" className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">
                Problems
              </h2>
            </div>
            {problems.length === 0 ? (
              <EmptyMessage>No problems found.</EmptyMessage>
            ) : (
              <ProblemList problems={problems} states={states} />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default function ConferencePage() {
  return (
    <AppShell active="conferences">
      <Suspense fallback={<Loading />}>
        <ConferenceView />
      </Suspense>
    </AppShell>
  );
}
