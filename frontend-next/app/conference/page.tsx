"use client";

import { Suspense, useMemo } from "react";
import { AppShell } from "@/components/AppShell";
import { ConferenceBadge } from "@/components/Covers";
import { BackLink, DetailFallback, EmptyMessage, Loading, ProblemList, useProblemStates, useSlugLoad, useTitle } from "@/components/ui";
import { getJson } from "@/lib/api";
import type { ConferenceDetail, ProblemListItem } from "@/lib/types";

// The problems come from their own endpoint, which the server filters by the signed-in user's role
// (unpublished problems only for admins). The conference response's own `problems` list isn't
// filtered, so it isn't used.
async function loadConference(slug: string) {
  const path = `/conferences/${encodeURIComponent(slug)}`;
  const [conf, problems] = await Promise.all([getJson<ConferenceDetail>(path), getJson<ProblemListItem[]>(`${path}/problems`)]);
  return { conf, problems };
}

function ConferenceView() {
  const { loaded } = useSlugLoad(loadConference);
  const ok = loaded && loaded !== "not-found" && loaded !== "error" ? loaded : null;
  const states = useProblemStates(useMemo(() => (ok ? ok.problems.map((p) => p.id) : null), [ok]));
  useTitle(!loaded || loaded === "error" ? null : loaded === "not-found" ? "Conference not found" : loaded.conf.name);

  if (!loaded) return <Loading />;
  if (loaded === "error" || loaded === "not-found") {
    return <DetailFallback loaded={loaded} noun="conference" back={{ href: "/conferences/", label: "Back to conferences" }} />;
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
