import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  creatorPublicationPlatformLabels,
  creatorPublicationPlatformValues,
  isSafeCreatorPublicationUrl,
} from "@shared/creatorPublications";

const card = "rounded-xl border border-[#D8E1EE] bg-white p-4 sm:p-5";

function platformLabel(platform: string): string {
  if (
    creatorPublicationPlatformValues.includes(
      platform as (typeof creatorPublicationPlatformValues)[number]
    )
  ) {
    return creatorPublicationPlatformLabels[
      platform as (typeof creatorPublicationPlatformValues)[number]
    ];
  }
  return "Other";
}

function safeHttpsUrl(value: string | null): string | null {
  return value && isSafeCreatorPublicationUrl(value)
    ? new URL(value).href
    : null;
}

function displayPublicationDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString();
}

export function CreatorPostedLog() {
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState<
    (typeof creatorPublicationPlatformValues)[number] | "all"
  >("all");
  const [cursorStack, setCursorStack] = useState<Array<number | undefined>>([
    undefined,
  ]);
  const cursor = cursorStack[cursorStack.length - 1];

  useEffect(() => {
    const timer = setTimeout(
      () => setSearch(searchText.trim().slice(0, 200)),
      250
    );
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    setCursorStack([undefined]);
  }, [search, platform]);

  const posted = trpc.creator.publications.list.useQuery({
    ...(search ? { search } : {}),
    ...(platform === "all" ? {} : { platform }),
    limit: 20,
    cursor,
  });
  const items = posted.data?.items ?? [];
  const hasFilters = searchText.trim().length > 0 || platform !== "all";
  const clearFilters = () => {
    setSearchText("");
    setSearch("");
    setPlatform("all");
  };

  return (
    <section aria-labelledby="posted-heading" className="mt-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
            MANUAL POSTED LOG
          </p>
          <h2 id="posted-heading" className="mt-1 font-serif text-2xl">
            Posts you’ve logged
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#68778D]">
            These are manually confirmed records linked to the kit version you
            chose as a starting point. They do not verify externally edited
            content or mean ViraSquare published it.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
        <label className="relative block">
          <span className="sr-only">Search kit titles</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#718097]" />
          <Input
            value={searchText}
            onChange={event => setSearchText(event.target.value)}
            placeholder="Search kit titles"
            maxLength={200}
            className="pl-9"
          />
        </label>
        <label>
          <span className="sr-only">Filter by platform</span>
          <select
            aria-label="Filter by platform"
            value={platform}
            onChange={event =>
              setPlatform(
                event.target.value as
                  | (typeof creatorPublicationPlatformValues)[number]
                  | "all"
              )
            }
            className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-[#15243B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            <option value="all">All platforms</option>
            {creatorPublicationPlatformValues.map(value => (
              <option key={value} value={value}>
                {creatorPublicationPlatformLabels[value]}
              </option>
            ))}
          </select>
        </label>
        {hasFilters && (
          <Button type="button" variant="outline" onClick={clearFilters}>
            <X className="h-4 w-4" /> Clear filters
          </Button>
        )}
      </div>

      {posted.isLoading ? (
        <div
          role="status"
          className="mt-5 flex items-center gap-2 text-sm text-[#718097]"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading your posted log…
        </div>
      ) : posted.isError ? (
        <section
          role="alert"
          className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4"
        >
          <p className="font-semibold text-rose-900">
            Your Posted log could not be loaded.
          </p>
          <p className="mt-1 text-sm leading-6 text-rose-800">
            {posted.error.message}
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => void posted.refetch()}
          >
            <RefreshCw className="h-4 w-4" /> Try again
          </Button>
        </section>
      ) : items.length === 0 ? (
        <section className={cn(card, "mt-5 border-dashed bg-[#FBFCFE]")}>
          <h3 className="font-serif text-xl">
            {hasFilters || search
              ? "No matching posts."
              : "No posts logged yet."}
          </h3>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#68778D]">
            {hasFilters || search
              ? "Try a different kit title or platform, or clear your filters."
              : "When you have already posted content based on a ready kit version, you can choose to log it here. Logging is manual and does not publish anything."}
          </p>
          {hasFilters && (
            <Button
              type="button"
              variant="outline"
              className="mt-3"
              onClick={clearFilters}
            >
              <X className="h-4 w-4" /> Clear filters
            </Button>
          )}
        </section>
      ) : (
        <>
          <div className="mt-4 grid gap-3">
            {items.map(item => {
              const safeUrl = safeHttpsUrl(item.postUrl);
              return (
                <article key={item.id} className={card}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-xs font-semibold text-[#52627A]">
                        {platformLabel(item.platform)}
                        {item.accountLabel ? ` · ${item.accountLabel}` : ""}
                        {" · "}
                        <time dateTime={item.publicationDate}>
                          {displayPublicationDate(item.publicationDate)}
                        </time>
                      </p>
                      <h3 className="mt-1 break-words font-serif text-xl leading-snug">
                        {item.kitTitle}
                      </h3>
                      <p className="mt-1 text-sm text-[#68778D]">
                        {item.format === "carousel_kit"
                          ? "Carousel kit"
                          : "Short-video kit"}
                        {" · Version "}
                        {item.versionNumber}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#EFF6FF] px-2.5 py-1 text-xs font-semibold text-[#1E40AF]">
                      Manually confirmed
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <a
                      href={`/creator/kit/${item.kitId}?version=${item.versionId}`}
                      className="text-sm font-semibold text-[#1D4ED8] underline decoration-[#93B4E8] underline-offset-2 hover:text-[#173B79]"
                    >
                      Open starting version
                    </a>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sm font-medium text-[#52627A] underline underline-offset-2 hover:text-[#173B79]"
                      >
                        View post <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#718097]">
              Manual records only · no platform verification or automatic
              posting
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={cursorStack.length <= 1 || posted.isFetching}
                onClick={() => setCursorStack(current => current.slice(0, -1))}
              >
                <ChevronLeft className="h-4 w-4" /> Previous
              </Button>
              {posted.data?.nextCursor != null && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={posted.isFetching}
                  onClick={() =>
                    setCursorStack(current => [
                      ...current,
                      posted.data!.nextCursor!,
                    ])
                  }
                >
                  More posts <ChevronRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
