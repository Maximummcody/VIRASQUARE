import { useMemo, useState } from "react";
import {
  creatorCarouselRendererVersion,
  renderCreatorCarouselSlide,
  type CreatorCarouselSlide,
  type CreatorCarouselBounds,
} from "@shared/creatorCarousel";
import {
  downloadCreatorCarouselSlidePng,
  downloadCreatorCarouselZip,
} from "@/lib/creatorCarouselExport";

type CreatorCarouselProps = {
  slides: CreatorCarouselSlide[];
  designSystem: (typeof import("@shared/creatorCarousel").designSystemValues)[number];
  rendererVersion: string;
  kitId: number;
  versionNumber: number;
};

const safeArea = { x: 108, y: 183, width: 864, height: 984 } as const;

function svgDataUri(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function SafeAreaOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1080 1350"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <rect
        x={safeArea.x}
        y={safeArea.y}
        width={safeArea.width}
        height={safeArea.height}
        fill="none"
        stroke="#1763d1"
        strokeWidth="4"
        strokeDasharray="14 10"
      />
      <text
        x="108"
        y="168"
        fill="#1763d1"
        fontSize="18"
        fontFamily="Arial, sans-serif"
      >
        Protected content area
      </text>
    </svg>
  );
}

function getBoundsDescription(bounds: CreatorCarouselBounds[]) {
  return bounds
    .filter(bound => bound.kind !== "safe-frame")
    .map(
      bound =>
        `${bound.kind}: x ${Math.round(bound.x)}, y ${Math.round(bound.y)}, width ${Math.round(bound.width)}, height ${Math.round(bound.height)}`
    )
    .join("; ");
}

export function CreatorCarousel({
  slides,
  designSystem,
  rendererVersion,
  kitId,
  versionNumber,
}: CreatorCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [showSafeArea, setShowSafeArea] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [exportStatus, setExportStatus] = useState<
    "idle" | "loading-slide" | "loading-zip"
  >("idle");
  const [error, setError] = useState("");

  const renderResult = useMemo(() => {
    try {
      if (rendererVersion !== creatorCarouselRendererVersion) {
        throw new Error(
          `This carousel uses renderer ${rendererVersion}; only ${creatorCarouselRendererVersion} is available here.`
        );
      }
      return {
        slides: slides.map((slide, index) =>
          renderCreatorCarouselSlide(
            slide,
            designSystem,
            index,
            slides.length,
            rendererVersion
          )
        ),
        error: "",
      };
    } catch (cause) {
      return {
        slides: [],
        error:
          cause instanceof Error
            ? cause.message
            : "This carousel preview could not be rendered safely.",
      };
    }
  }, [designSystem, rendererVersion, slides]);
  const renderedSlides = renderResult.slides;

  const boundedIndex = Math.min(
    Math.max(activeIndex, 0),
    Math.max(slides.length - 1, 0)
  );
  const activeSlide = slides[boundedIndex];
  const activeRender = renderedSlides[boundedIndex];

  const runExport = async (kind: "slide" | "zip") => {
    setError("");
    setExportStatus(kind === "slide" ? "loading-slide" : "loading-zip");
    try {
      if (kind === "slide") {
        if (!renderedSlides[boundedIndex]) {
          throw new Error(
            "This carousel version cannot be exported by the available renderer."
          );
        }
        await downloadCreatorCarouselSlidePng(
          renderedSlides[boundedIndex]!,
          kitId,
          versionNumber,
          boundedIndex
        );
      } else if (renderedSlides.length) {
        await downloadCreatorCarouselZip(renderedSlides, kitId, versionNumber);
      } else {
        throw new Error(
          "This carousel version cannot be exported by the available renderer."
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The carousel download could not be created."
      );
    } finally {
      setExportStatus("idle");
    }
  };

  const copyTranscript = async () => {
    const transcript = slides
      .map((slide, index) =>
        [
          `Slide ${index + 1} — ${slide.role}`,
          slide.eyebrow,
          slide.headline,
          slide.body,
          ...slide.items.map(item => `• ${item}`),
        ]
          .filter(Boolean)
          .join("\n")
      )
      .join("\n\n");
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(transcript);
      setCopyStatus("Transcript copied.");
    } catch (cause) {
      setCopyStatus(
        cause instanceof Error
          ? cause.message
          : "The transcript could not be copied."
      );
    }
  };

  if (slides.length === 0) {
    return (
      <section
        aria-label="Creator carousel preview"
        className="rounded-xl border p-6"
      >
        No carousel slides are available.
      </section>
    );
  }

  return (
    <section
      aria-label="Creator carousel preview"
      className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Carousel preview</h2>
          <p className="text-sm text-slate-600">
            {slides.length} slides · {designSystem.replaceAll("_", " ")} ·{" "}
            {rendererVersion}
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showSafeArea}
            onChange={event => setShowSafeArea(event.currentTarget.checked)}
          />
          Show protected safe area
        </label>
      </div>

      {renderResult.error && (
        <p
          role="alert"
          className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          Preview unavailable: {renderResult.error} The saved text transcript
          remains available below.
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.8fr)]">
        <div className="mx-auto w-full max-w-[430px]">
          <div
            className="relative overflow-hidden rounded-lg bg-slate-100"
            style={{ aspectRatio: "4 / 5" }}
          >
            {activeRender ? (
              <img
                src={svgDataUri(activeRender.svg)}
                alt={`Slide ${boundedIndex + 1} of ${slides.length}: ${activeSlide!.headline}`}
                className="block h-full w-full"
                draggable={false}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-5 text-center text-sm text-slate-600">
                Safe preview unavailable for this saved renderer version.
              </div>
            )}
            {activeRender && <SafeAreaOverlay visible={showSafeArea} />}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <button
              type="button"
              className="rounded-md border px-3 py-2 text-sm disabled:opacity-40"
              onClick={() => setActiveIndex(value => Math.max(0, value - 1))}
              disabled={boundedIndex === 0}
            >
              Previous slide
            </button>
            <span aria-live="polite" className="text-sm tabular-nums">
              {boundedIndex + 1} / {slides.length}
            </span>
            <button
              type="button"
              className="rounded-md border px-3 py-2 text-sm disabled:opacity-40"
              onClick={() =>
                setActiveIndex(value => Math.min(slides.length - 1, value + 1))
              }
              disabled={boundedIndex === slides.length - 1}
            >
              Next slide
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Slides</h3>
            <div
              className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-3"
              role="list"
              aria-label="Slide thumbnails"
            >
              {slides.map((slide, index) => (
                <button
                  key={`${index}-${slide.role}`}
                  type="button"
                  className={`overflow-hidden rounded-md border text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${index === boundedIndex ? "border-blue-700 ring-2 ring-blue-200" : "border-slate-200"}`}
                  aria-label={`Show slide ${index + 1}: ${slide.headline}`}
                  aria-current={index === boundedIndex ? "true" : undefined}
                  onClick={() => setActiveIndex(index)}
                >
                  <span className="block aspect-[4/5] bg-slate-100">
                    {renderedSlides[index] ? (
                      <img
                        src={svgDataUri(renderedSlides[index]!.svg)}
                        alt=""
                        aria-hidden="true"
                        className="block h-full w-full"
                        loading="lazy"
                      />
                    ) : (
                      <span className="flex h-full items-center justify-center p-1 text-center text-[10px] text-slate-500">
                        Preview unavailable
                      </span>
                    )}
                  </span>
                  <span className="block truncate px-2 py-1 text-xs">
                    {index + 1}. {slide.headline}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <details className="rounded-md border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold">
              Accessible text transcript
            </summary>
            <ol className="mt-3 list-decimal space-y-4 pl-5 text-sm">
              {slides.map((slide, index) => (
                <li key={`${index}-${slide.headline}`}>
                  <p className="font-semibold">
                    {slide.eyebrow ? `${slide.eyebrow}: ` : ""}
                    {slide.headline}
                  </p>
                  {slide.body && (
                    <p className="mt-1 whitespace-pre-wrap">{slide.body}</p>
                  )}
                  {slide.items.length > 0 && (
                    <ul className="mt-1 list-disc pl-5">
                      {slide.items.map((item, itemIndex) => (
                        <li key={`${itemIndex}-${item}`}>{item}</li>
                      ))}
                    </ul>
                  )}
                  {activeIndex === index && activeRender && (
                    <p className="sr-only">
                      Graphic element bounds:{" "}
                      {getBoundsDescription(activeRender.bounds)}
                    </p>
                  )}
                </li>
              ))}
            </ol>
            <button
              type="button"
              className="mt-3 rounded-md border px-3 py-2 text-sm"
              onClick={() => void copyTranscript()}
            >
              Copy transcript
            </button>
            {copyStatus && (
              <p role="status" className="mt-2 text-sm text-slate-600">
                {copyStatus}
              </p>
            )}
          </details>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-wait disabled:opacity-60"
              onClick={() => void runExport("slide")}
              disabled={exportStatus !== "idle" || !activeRender}
            >
              {exportStatus === "loading-slide"
                ? "Preparing PNG…"
                : "Download this slide (PNG)"}
            </button>
            <button
              type="button"
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium disabled:cursor-wait disabled:opacity-60"
              onClick={() => void runExport("zip")}
              disabled={
                exportStatus !== "idle" ||
                renderedSlides.length !== slides.length
              }
            >
              {exportStatus === "loading-zip"
                ? "Preparing ZIP…"
                : "Download all (ZIP)"}
            </button>
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"
            >
              {error}
            </p>
          )}
          {exportStatus !== "idle" && (
            <p role="status" className="text-sm text-slate-600">
              Exporting carousel…
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
