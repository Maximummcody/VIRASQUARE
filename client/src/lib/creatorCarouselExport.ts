import type { RenderedCreatorCarouselSlide } from "@shared/creatorCarousel";

export type CarouselPngDownload = { filename: string; blob: Blob };

const assertBrowser = () => {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    throw new Error(
      "Carousel PNG export requires a browser with Canvas and object URL support."
    );
  }
};

const safeFilePart = (value: number | string, label: string) => {
  const text = String(value);
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(text))
    throw new Error(`Invalid ${label} for carousel export.`);
  return text;
};

export function creatorCarouselSlideFilename(
  kitId: number,
  versionNumber: number,
  slideNumber: number
) {
  if (
    !Number.isInteger(kitId) ||
    kitId <= 0 ||
    !Number.isInteger(versionNumber) ||
    versionNumber <= 0 ||
    !Number.isInteger(slideNumber) ||
    slideNumber <= 0
  ) {
    throw new Error(
      "Carousel kit, version, and slide numbers must be positive integers."
    );
  }
  const kit = safeFilePart(kitId, "kit ID");
  const version = safeFilePart(versionNumber, "version number");
  return `kit-${kit}-v${version}-slide-${String(slideNumber).padStart(2, "0")}.png`;
}

async function rasterizeSvg(svg: string): Promise<Blob> {
  assertBrowser();
  if (
    !svg.startsWith("<svg ") ||
    !svg.includes('width="1080"') ||
    !svg.includes('height="1350"')
  ) {
    throw new Error(
      "Carousel export requires a renderer-generated 1080×1350 SVG."
    );
  }
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);
  let image: HTMLImageElement | undefined;
  try {
    image = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(
        () =>
          reject(
            new Error("The browser timed out while decoding the carousel SVG.")
          ),
        15_000
      );
      image!.onload = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      image!.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error("The browser could not decode the carousel SVG."));
      };
      image!.src = svgUrl;
    });
    await loaded;
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context)
      throw new Error(
        "The browser could not create a Canvas 2D context for carousel export."
      );
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => {
        if (result) resolve(result);
        else
          reject(new Error("The browser PNG encoder returned no image data."));
      }, "image/png");
    });
    if (png.type !== "image/png" || png.size === 0)
      throw new Error(
        "The browser produced an invalid PNG for carousel export."
      );
    return png;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("The browser"))
      throw error;
    throw new Error(
      `Carousel slide rasterization failed: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    if (image) {
      image.onload = null;
      image.onerror = null;
      image.removeAttribute("src");
    }
    URL.revokeObjectURL(svgUrl);
  }
}

function triggerDownload(blob: Blob, filename: string) {
  assertBrowser();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Keep the object URL alive through the browser's download dispatch.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function downloadCreatorCarouselSlidePng(
  slide: RenderedCreatorCarouselSlide,
  kitId: number,
  versionNumber: number,
  slideIndex: number
): Promise<CarouselPngDownload> {
  const filename = creatorCarouselSlideFilename(
    kitId,
    versionNumber,
    slideIndex + 1
  );
  const blob = await rasterizeSvg(slide.svg);
  triggerDownload(blob, filename);
  return { filename, blob };
}

export async function downloadCreatorCarouselZip(
  slides: RenderedCreatorCarouselSlide[],
  kitId: number,
  versionNumber: number
): Promise<{ filename: string; blob: Blob }> {
  assertBrowser();
  if (slides.length < 5 || slides.length > 8)
    throw new Error("A carousel ZIP must contain 5–8 ordered slides.");
  const kit = safeFilePart(kitId, "kit ID");
  const version = safeFilePart(versionNumber, "version number");
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  // Rasterize and add one PNG at a time to keep peak browser memory bounded.
  for (let index = 0; index < slides.length; index += 1) {
    const png = await rasterizeSvg(slides[index]!.svg);
    const pngBytes = new Uint8Array(await png.arrayBuffer());
    zip.file(
      creatorCarouselSlideFilename(kitId, versionNumber, index + 1),
      pngBytes,
      { binary: true }
    );
  }
  let blob: Blob;
  try {
    blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 4 },
    });
  } catch (error) {
    throw new Error(
      `Carousel ZIP creation failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  if (blob.size === 0)
    throw new Error("The browser produced an empty carousel ZIP.");
  const filename = `kit-${kit}-v${version}-carousel.zip`;
  triggerDownload(blob, filename);
  return { filename, blob };
}
