import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Lightbulb,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import { CreatorCarousel } from "./CreatorCarousel";
import { CreatorPostedLog } from "./CreatorPostedLog";
import { CreatorPublicationForm } from "./CreatorPublicationForm";
import {
  creatorCarouselRendererVersion,
  creatorCarouselSlidesSchema,
  creatorCarouselSlideSchema,
  designSystemValues,
  renderCreatorCarouselSlide,
  type CreatorCarouselSlide,
} from "@shared/creatorCarousel";

type KitStatus = "generating" | "ready" | "retry_needed";
type KitFormat = "short_video_kit" | "carousel_kit";
type DesignSystem = (typeof designSystemValues)[number];
type KitSummary = {
  id: number;
  workspaceId: number;
  userId: number;
  source: "calendar" | "alternative" | "idea_bank";
  sourceKey: string;
  calendarIdeaId: number | null;
  title: string;
  objective: string;
  format: KitFormat;
  brief: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  latestVersion: {
    id: number;
    versionNumber: number;
    status: KitStatus;
    errorCode: string | null;
    leaseExpiresAt: Date | string | null;
  } | null;
  latestReadyVersion: { id: number; versionNumber: number } | null;
};
type KitDetail = KitSummary & {
  versions: Array<{
    id: number;
    kitId: number;
    workspaceId: number;
    versionNumber: number;
    status: KitStatus;
    hook: string | null;
    script: string | null;
    filmingGuidance: string | null;
    caption: string | null;
    designSystem: DesignSystem | null;
    rendererVersion: string | null;
    slides: CreatorCarouselSlide[];
    errorCode: string | null;
    leaseExpiresAt: Date | string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
  }>;
};

const shell = "min-h-screen bg-[#F4F7FC] pb-10 text-[#15243B]";
const card = "rounded-xl border border-[#D8E1EE] bg-white p-4 sm:p-5";
function CreatorLibraryTabs({ selected }: { selected: "kits" | "posted" }) {
  return (
    <nav
      aria-label="Creator Library views"
      className="mt-5 flex gap-1 border-b border-[#D8E1EE]"
    >
      <a
        href="/creator/library"
        aria-current={selected === "kits" ? "page" : undefined}
        className={cn(
          "border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors",
          selected === "kits"
            ? "border-[#2563EB] text-[#173B79]"
            : "border-transparent text-[#68778D] hover:text-[#173B79]"
        )}
      >
        Kits
      </a>
      <a
        href="/creator/library?view=posted"
        aria-current={selected === "posted" ? "page" : undefined}
        className={cn(
          "border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors",
          selected === "posted"
            ? "border-[#2563EB] text-[#173B79]"
            : "border-transparent text-[#68778D] hover:text-[#173B79]"
        )}
      >
        Posted
      </a>
    </nav>
  );
}
function statusLabel(status?: KitStatus | null) {
  if (status === "ready") return "Ready";
  if (status === "generating") return "Preparing";
  if (status === "retry_needed") return "Needs retry";
  return "No version yet";
}
function formatLabel(format: KitFormat) {
  return format === "carousel_kit" ? "Carousel kit" : "Short-video kit";
}
function validatedCarouselSlides(
  version: KitDetail["versions"][number]
): CreatorCarouselSlide[] | null {
  if (
    version.designSystem === null ||
    !designSystemValues.includes(version.designSystem) ||
    version.rendererVersion !== creatorCarouselRendererVersion ||
    typeof version.caption !== "string" ||
    !version.caption.trim() ||
    !Array.isArray(version.slides) ||
    version.slides.length < 5 ||
    version.slides.length > 8
  ) {
    return null;
  }
  const normalized = version.slides.map(slide => ({
    role: slide.role,
    layout: slide.layout,
    eyebrow: slide.eyebrow,
    headline: slide.headline,
    body: slide.body,
    items: slide.items,
  }));
  const parsed = normalized.map(slide =>
    creatorCarouselSlideSchema.safeParse(slide)
  );
  if (!parsed.every(result => result.success)) return null;
  const slides = parsed.map(result =>
    result.success ? result.data : ({} as CreatorCarouselSlide)
  );
  if (!creatorCarouselSlidesSchema.safeParse(slides).success) return null;
  try {
    slides.forEach((slide, index) =>
      renderCreatorCarouselSlide(
        slide,
        version.designSystem!,
        index,
        slides.length,
        version.rendererVersion!
      )
    );
  } catch {
    return null;
  }
  return slides;
}
function isExpired(value?: Date | string | null) {
  return Boolean(value && new Date(value).getTime() <= Date.now());
}
function CreatorLibrary() {
  const [cursorStack, setCursorStack] = useState<Array<number | undefined>>([
    undefined,
  ]);
  const cursor = cursorStack[cursorStack.length - 1];
  const library = trpc.creator.library.useQuery({ limit: 20, cursor });
  const [, setLocation] = useLocation();
  const items = (library.data?.items ?? []) as KitSummary[];
  return (
    <>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
            CREATOR LIBRARY
          </p>
          <h1 className="mt-1 font-serif text-3xl">Your saved kits</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#68778D]">
            Short-video preparation and designed carousel slides you chose to
            create. Carousel slides can be downloaded; nothing is published.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation("/creator/ideas")}
          >
            <Lightbulb className="h-4 w-4" /> Idea Bank
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void library.refetch()}
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      </div>
      <CreatorLibraryTabs selected="kits" />
      {library.isLoading ? (
        <div
          role="status"
          className="mt-5 flex items-center gap-2 text-sm text-[#718097]"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading your saved kits…
        </div>
      ) : library.isError ? (
        <section
          role="alert"
          className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4"
        >
          <p className="font-semibold text-rose-900">
            Your Creator Library could not be loaded.
          </p>
          <p className="mt-1 text-sm leading-6 text-rose-800">
            {library.error.message}
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => void library.refetch()}
          >
            <RefreshCw className="h-4 w-4" /> Try again
          </Button>
        </section>
      ) : items.length === 0 && cursorStack.length === 1 ? (
        <section className={cn(card, "mt-5 border-dashed bg-[#FBFCFE]")}>
          <h2 className="font-serif text-2xl">No kits saved yet.</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#68778D]">
            When you choose to prepare a short-video or carousel idea, its kit
            and versions will be kept here. Nothing is generated until you ask.
          </p>
          <Button
            type="button"
            className="mt-4 bg-[#173B79]"
            onClick={() => setLocation("/creator/calendar")}
          >
            Explore your Calendar
          </Button>
        </section>
      ) : (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {items.map(item => (
              <article key={item.id} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                    {formatLabel(item.format)} ·{" "}
                    {item.source === "calendar"
                      ? "Calendar idea"
                      : item.source === "idea_bank"
                        ? "Saved idea"
                        : "Chosen alternative"}
                  </p>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {item.latestReadyVersion && (
                      <span className="rounded-full bg-[#EAF7F0] px-2.5 py-1 text-xs font-semibold text-[#17603A]">
                        Latest ready · v{item.latestReadyVersion.versionNumber}
                      </span>
                    )}
                    {item.latestVersion &&
                      item.latestVersion.status !== "ready" && (
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-1 text-xs font-semibold",
                            item.latestVersion.status === "generating"
                              ? "bg-[#EFF6FF] text-[#1E40AF]"
                              : "bg-amber-50 text-amber-900"
                          )}
                        >
                          Latest v{item.latestVersion.versionNumber} ·{" "}
                          {statusLabel(item.latestVersion.status)}
                        </span>
                      )}
                    {!item.latestReadyVersion && !item.latestVersion && (
                      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                        {statusLabel(null)}
                      </span>
                    )}
                  </div>
                </div>
                <h2 className="mt-2 break-words font-serif text-xl leading-snug">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm font-medium text-[#52627A]">
                  {item.objective}
                </p>
                <p className="mt-2 break-words text-sm leading-6 text-[#68778D]">
                  {item.brief}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  onClick={() => setLocation(`/creator/kit/${item.id}`)}
                >
                  Open kit <ChevronRight className="h-4 w-4" />
                </Button>
              </article>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#718097]">
              Saved Creator kits · carousel downloads available · no publishing
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={cursorStack.length <= 1 || library.isFetching}
                onClick={() => setCursorStack(current => current.slice(0, -1))}
              >
                <ChevronLeft className="h-4 w-4" /> Previous
              </Button>
              {library.data?.nextCursor != null && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={library.isFetching}
                  onClick={() =>
                    setCursorStack(current => [
                      ...current,
                      library.data!.nextCursor!,
                    ])
                  }
                >
                  More kits <ChevronRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function CreatorKitDetail({
  kitId,
  search,
}: {
  kitId: number;
  search: string;
}) {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const kit = trpc.creator.kit.useQuery({ kitId });
  const newRequestKey = useRef<string | null>(null);
  const newVersion = trpc.creator.newKitVersion.useMutation({
    onSuccess: value => {
      newRequestKey.current = null;
      utils.creator.kit.invalidate({ kitId });
      utils.creator.library.invalidate();
      kit.refetch();
      setSelectedVersionId(null);
      if (value.latestVersion?.status === "ready") {
        toast.success(
          `Version ${value.latestVersion.versionNumber} is ready and saved.`
        );
      } else if (value.latestVersion?.status === "generating") {
        toast.info(
          "This version is still preparing. Your earlier output remains saved."
        );
      } else {
        toast.error(
          "This version was saved but needs a retry. Your earlier ready output remains available."
        );
      }
    },
    onError: error =>
      toast.error(`New version could not be prepared: ${error.message}`),
  });
  const retryVersion = trpc.creator.retryKitVersion.useMutation({
    onSuccess: value => {
      void utils.creator.kit.invalidate({ kitId });
      void utils.creator.library.invalidate();
      void kit.refetch();
      if (value.latestVersion?.status === "ready") {
        toast.success(
          "The retried version is ready. Your saved versions are unchanged."
        );
      } else if (value.latestVersion?.status === "generating") {
        toast.info(
          "This version is already preparing. Your saved versions are unchanged."
        );
      } else {
        toast.error(
          "Retry finished without a ready output. Your saved versions are unchanged; try again when you choose."
        );
      }
    },
    onError: error =>
      toast.error(`This version could not be retried: ${error.message}`),
  });
  const [selectedVersionId, setSelectedVersionId] = useState<number | null>(
    null
  );
  const [selectedVersionSearch, setSelectedVersionSearch] = useState(search);
  const query = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  const hasRequestedVersion = query.has("version");
  const requestedVersionValue = query.get("version");
  const requestedVersionId =
    requestedVersionValue && /^\d+$/.test(requestedVersionValue)
      ? Number(requestedVersionValue)
      : null;
  const [publicationFormOpen, setPublicationFormOpen] = useState(false);
  const data = kit.data as KitDetail | undefined;
  const latestReadyId = data?.latestReadyVersion?.id;
  const latestId = data?.latestVersion?.id;
  const selected =
    selectedVersionSearch === search
      ? data?.versions.find(version => version.id === selectedVersionId)
      : undefined;
  const requestedVersion = data?.versions.find(
    version => version.id === requestedVersionId
  );
  const explicitVersionUnavailable =
    selected === undefined &&
    hasRequestedVersion &&
    requestedVersion === undefined;
  const activeVersion =
    (explicitVersionUnavailable
      ? null
      : (selected ??
        (hasRequestedVersion
          ? requestedVersion
          : (data?.versions.find(version => version.id === latestReadyId) ??
            data?.versions.find(version => version.id === latestId))))) ?? null;
  const latest = data?.latestVersion;
  const isGenerating = latest?.status === "generating";
  const leaseExpiryMs = latest?.leaseExpiresAt
    ? new Date(latest.leaseExpiresAt).getTime()
    : null;
  const shouldOfferRetry =
    latest?.status === "retry_needed" ||
    (isGenerating && isExpired(latest.leaseExpiresAt));

  useEffect(() => {
    newRequestKey.current = null;
    setSelectedVersionId(null);
  }, [kitId]);

  useEffect(() => {
    if (!isGenerating) return;
    let active = true;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    const stopAt = Math.min(Date.now() + 20_000, leaseExpiryMs ?? Infinity);
    const poll = async () => {
      if (!active || Date.now() >= stopAt) return;
      await kit.refetch();
      if (active && Date.now() < stopAt) pollTimer = setTimeout(poll, 2200);
    };
    pollTimer = setTimeout(poll, 2200);
    if (leaseExpiryMs && leaseExpiryMs > Date.now()) {
      const delay = leaseExpiryMs - Date.now() + 100;
      expiryTimer = setTimeout(() => {
        if (active) void kit.refetch();
      }, delay);
    }
    return () => {
      active = false;
      if (pollTimer) clearTimeout(pollTimer);
      if (expiryTimer) clearTimeout(expiryTimer);
    };
  }, [isGenerating, latest?.id, leaseExpiryMs, kit.refetch]);

  const startNewVersion = () => {
    try {
      if (!newRequestKey.current) newRequestKey.current = crypto.randomUUID();
      newVersion.mutate({ kitId, requestKey: newRequestKey.current });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "A secure request key could not be created."
      );
    }
  };

  if (kit.isLoading)
    return (
      <div
        role="status"
        className="mt-6 flex items-center gap-2 text-sm text-[#718097]"
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading kit and version history…
      </div>
    );
  if (kit.isError || !data)
    return (
      <section
        role="alert"
        className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4"
      >
        <h1 className="font-semibold text-rose-900">
          This kit could not be loaded.
        </h1>
        <p className="mt-1 text-sm text-rose-800">
          {kit.error?.message || "No kit details were returned."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void kit.refetch()}
          >
            <RefreshCw className="h-4 w-4" /> Refresh kit
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation("/creator/library")}
          >
            <ArrowLeft className="h-4 w-4" /> Library
          </Button>
        </div>
      </section>
    );

  const activeCarouselSlides =
    data.format === "carousel_kit" && activeVersion?.status === "ready"
      ? validatedCarouselSlides(activeVersion)
      : null;

  return (
    <>
      <div className="mt-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
            CREATOR KIT · {formatLabel(data.format)} ·{" "}
            {data.source === "calendar"
              ? "CALENDAR IDEA"
              : data.source === "idea_bank"
                ? "SAVED IDEA"
                : "CHOSEN ALTERNATIVE"}
          </p>
          <h1 className="mt-1 max-w-3xl break-words font-serif text-3xl">
            {data.title}
          </h1>
          <p className="mt-2 max-w-3xl break-words text-sm leading-6 text-[#68778D]">
            {data.objective}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation("/creator/ideas")}
          >
            <Lightbulb className="h-4 w-4" /> Idea Bank
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation("/creator/library")}
          >
            <ArrowLeft className="h-4 w-4" /> Library
          </Button>
        </div>
      </div>
      <section className={cn(card, "mt-5")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
              IDEA SNAPSHOT
            </p>
            <p className="mt-2 break-words text-sm leading-6 text-[#52627A]">
              {data.brief}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-[#F1F5FA] px-3 py-1 text-xs font-semibold text-[#52627A]">
            {statusLabel(latest?.status)}
          </span>
        </div>
        {isGenerating && (
          <p
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl bg-[#EFF6FF] p-3 text-sm text-[#1E40AF]"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            Preparing this version. Your previous ready output remains saved.
          </p>
        )}
        {latest?.status === "retry_needed" && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-950"
          >
            This version needs a retry. Any earlier ready output is still
            available below.
          </p>
        )}
        {shouldOfferRetry && latest && (
          <Button
            type="button"
            disabled={retryVersion.isPending}
            className="mt-4 bg-[#173B79]"
            onClick={() => retryVersion.mutate({ kitId, versionId: latest.id })}
          >
            {retryVersion.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="h-4 w-4" />
            )}
            {isGenerating ? "Retry expired version" : "Retry this version"}
          </Button>
        )}
      </section>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <section className="min-w-0 space-y-3">
          {explicitVersionUnavailable ? (
            <section
              role="alert"
              className={cn(card, "border-amber-200 bg-amber-50")}
            >
              <p className="font-semibold text-amber-950">
                This exact kit version is unavailable.
              </p>
              <p className="mt-2 text-sm leading-6 text-amber-900">
                The requested saved version could not be found for this kit. No
                newer version has been substituted.
              </p>
            </section>
          ) : activeVersion ? (
            activeVersion.status === "ready" ? (
              data.format === "carousel_kit" ? (
                activeCarouselSlides ? (
                  <>
                    <CreatorCarousel
                      slides={activeCarouselSlides}
                      designSystem={activeVersion.designSystem!}
                      rendererVersion={activeVersion.rendererVersion!}
                      kitId={data.id}
                      versionNumber={activeVersion.versionNumber}
                    />
                    <article className={cn(card, "min-w-0 break-words")}>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                        CAPTION · VERSION {activeVersion.versionNumber}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-[#293951]">
                        {activeVersion.caption}
                      </p>
                    </article>
                    <p role="status" className="text-xs text-[#17603A]">
                      Saved in your Creator Library. Slides are preparation
                      assets only—not a publication.
                    </p>
                  </>
                ) : (
                  <section role="alert" className={card}>
                    <p className="flex items-center gap-2 font-semibold text-amber-950">
                      <CircleAlert className="h-4 w-4" />
                      Carousel preview unavailable.
                    </p>
                    <p className="mt-2 text-sm leading-6 text-[#68778D]">
                      This saved carousel version has missing or unsupported
                      design metadata. It cannot be rendered safely; no
                      short-video output will be shown instead.
                    </p>
                  </section>
                )
              ) : (
                <>
                  <article className={cn(card, "min-w-0 break-words")}>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                      HOOK · VERSION {activeVersion.versionNumber}
                    </p>
                    <p className="mt-2 break-words text-lg font-semibold leading-7">
                      {activeVersion.hook}
                    </p>
                  </article>
                  <article className={cn(card, "min-w-0 break-words")}>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                      SCRIPT
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-[#293951]">
                      {activeVersion.script}
                    </p>
                  </article>
                  <article className={cn(card, "min-w-0 break-words")}>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                      FILMING GUIDANCE
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-[#293951]">
                      {activeVersion.filmingGuidance}
                    </p>
                  </article>
                  <article className={cn(card, "min-w-0 break-words")}>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                      CAPTION
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-[#293951]">
                      {activeVersion.caption}
                    </p>
                  </article>
                  <p role="status" className="text-xs text-[#17603A]">
                    Saved in your Creator Library. This output is preparation
                    text only—not a video or publication.
                  </p>
                </>
              )
            ) : (
              <section className={card}>
                <p className="flex items-center gap-2 font-semibold text-amber-950">
                  <CircleAlert className="h-4 w-4" />
                  This version has no ready output.
                </p>
                <p className="mt-2 text-sm leading-6 text-[#68778D]">
                  Select a ready version from the history, or retry the pending
                  version when available.
                </p>
              </section>
            )
          ) : (
            <section className={card}>
              <p className="font-semibold">No ready output yet.</p>
              <p className="mt-2 text-sm leading-6 text-[#68778D]">
                Your kit stays here while you choose whether to retry.
              </p>
            </section>
          )}
        </section>
        <aside className="space-y-4">
          <section className={card}>
            <h2 className="font-semibold">Version history</h2>
            <p className="mt-1 text-xs leading-5 text-[#718097]">
              Older versions stay saved and can be opened at any time. Carousel
              previews and downloads use the saved slides for that version.
            </p>
            <div className="mt-3 space-y-2">
              {data.versions.map(version => (
                <button
                  type="button"
                  key={version.id}
                  aria-pressed={(activeVersion?.id ?? null) === version.id}
                  onClick={() => {
                    setSelectedVersionSearch(search);
                    setSelectedVersionId(version.id);
                  }}
                  className={cn(
                    "w-full rounded-lg border p-3 text-left transition",
                    (activeVersion?.id ?? null) === version.id
                      ? "border-[#3B82F6] bg-[#EFF6FF]"
                      : "border-[#D8E1EE] hover:border-[#93B4E8]"
                  )}
                >
                  <span className="flex flex-wrap items-center justify-between gap-1 text-sm font-semibold">
                    <span>Version {version.versionNumber}</span>
                    <span className="text-xs text-[#52627A]">
                      {statusLabel(version.status)}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-[#718097]">
                    {new Date(version.createdAt).toLocaleDateString()}
                  </span>
                </button>
              ))}
              {!data.versions.length && (
                <p className="text-sm text-[#718097]">No versions yet.</p>
              )}
            </div>
          </section>
          {activeVersion?.status === "ready" && (
            <Button
              type="button"
              variant="outline"
              className="w-full border-[#9BB8E8] text-[#173B79] hover:bg-[#EFF6FF]"
              onClick={() => setPublicationFormOpen(true)}
            >
              Log a post
            </Button>
          )}
          <Button
            type="button"
            className="w-full bg-[#173B79] hover:bg-[#204A8D]"
            disabled={
              !data.latestReadyVersion ||
              latest?.status !== "ready" ||
              newVersion.isPending
            }
            onClick={startNewVersion}
          >
            {newVersion.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}{" "}
            Create new version
          </Button>
          <p className="text-xs leading-5 text-[#718097]">
            A new version is created only when you ask. Saved versions cannot be
            edited, deleted, or published here. A post log is a separate manual
            confirmation and never publishes for you. Carousel slides can be
            downloaded individually or together.
          </p>
        </aside>
      </div>
      {activeVersion?.status === "ready" && (
        <CreatorPublicationForm
          key={`${data.id}:${activeVersion.id}`}
          kitId={data.id}
          versionId={activeVersion.id}
          kitTitle={data.title}
          versionNumber={activeVersion.versionNumber}
          open={publicationFormOpen}
          onOpenChange={setPublicationFormOpen}
        />
      )}
    </>
  );
}

export function CreatorKits({ kitId }: { kitId?: number }) {
  const search = useSearch();
  const query = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  const postedView = query.get("view") === "posted";
  return (
    <div className="mt-6">
      {kitId === undefined ? (
        postedView ? (
          <>
            <div className="mt-1">
              <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
                CREATOR LIBRARY
              </p>
              <h1 className="mt-1 font-serif text-3xl">Your saved work</h1>
            </div>
            <CreatorLibraryTabs selected="posted" />
            <CreatorPostedLog />
          </>
        ) : (
          <CreatorLibrary />
        )
      ) : (
        <CreatorKitDetail kitId={kitId} search={search} />
      )}
    </div>
  );
}
