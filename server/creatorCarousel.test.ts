import { Resvg } from "@resvg/resvg-js";
import JSZip from "jszip";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  creatorCarouselSlideFilename,
  downloadCreatorCarouselSlidePng,
  downloadCreatorCarouselZip,
} from "../client/src/lib/creatorCarouselExport";
import {
  carouselOutputSchema,
  creatorCarouselRendererVersion,
  designSystemValues,
  renderCreatorCarouselSlide,
  slideLayoutValues,
  type CreatorCarouselOutput,
  type CreatorCarouselSlide,
} from "../shared/creatorCarousel";

const makeSlide = (
  role: CreatorCarouselSlide["role"],
  layout: CreatorCarouselSlide["layout"],
  headline: string,
  overrides: Partial<CreatorCarouselSlide> = {}
): CreatorCarouselSlide => ({
  role,
  layout,
  eyebrow: "A practical guide",
  headline,
  body: "A clear, useful explanation for the reader to apply at their own pace.",
  items: [],
  ...overrides,
});

const sampleOutput = (
  designSystem: CreatorCarouselOutput["designSystem"] = "editorial_explainer"
): CreatorCarouselOutput => ({
  designSystem,
  caption:
    "Save this practical sequence and return to it when you need a calm reminder.",
  slides: [
    makeSlide("cover", "cover", "A calmer way to begin"),
    makeSlide("teach", "statement", "Start with one small cue", {
      body: "Notice the moment you usually hurry. That is a useful place to add a pause.",
    }),
    makeSlide("practice", "checklist", "Try a short reset", {
      body: "Keep the routine simple and repeatable.",
      items: ["Pause for one breath", "Choose the next small step"],
    }),
    makeSlide("teach", "steps", "Build a steady sequence", {
      items: [
        "Set one clear intention",
        "Do the easiest useful action",
        "Check what helped",
      ],
    }),
    makeSlide("close", "close", "Keep what works for you", {
      body: "Use the parts that fit your day, and adjust the rest without pressure.",
    }),
  ],
});

const insideSafeArea = (bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}) =>
  bounds.x >= 108 - 0.01 &&
  bounds.y >= 183 - 0.01 &&
  bounds.x + bounds.width <= 972 + 0.01 &&
  bounds.y + bounds.height <= 1167 + 0.01;

function mockBrowser(options: { rejectPng?: boolean } = {}) {
  const anchors: Array<{ download: string; click: ReturnType<typeof vi.fn> }> =
    [];
  const drawImage = vi.fn();
  vi.stubGlobal("window", {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  vi.stubGlobal(
    "Image",
    class {
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      set src(_value: string) {
        globalThis.setTimeout(() => this.onload?.(), 0);
      }
      removeAttribute() {}
    }
  );
  vi.stubGlobal("document", {
    body: { appendChild: vi.fn() },
    createElement: (tag: string) => {
      if (tag === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage }),
          toBlob: (callback: (blob: Blob | null) => void) =>
            callback(
              options.rejectPng
                ? null
                : new Blob([new Uint8Array([137, 80, 78, 71])], {
                    type: "image/png",
                  })
            ),
        };
      }
      const anchor = {
        href: "",
        download: "",
        style: {},
        click: vi.fn(),
        remove: vi.fn(),
      };
      anchors.push(anchor);
      return anchor;
    },
  });
  vi.spyOn(URL, "createObjectURL").mockImplementation(
    () => `blob:carousel-${Math.random()}`
  );
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  return { anchors, drawImage };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Creator carousel contract and vector renderer", () => {
  it("accepts the complete role-based 5-slide sequence and rejects extra keys or layout/role drift", () => {
    const valid = sampleOutput();
    expect(carouselOutputSchema.parse(valid)).toEqual(valid);
    expect(
      carouselOutputSchema.safeParse({ ...valid, invented: true }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index === 0 ? { ...slide, layout: "statement" } : slide
        ),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index === 1 ? { ...slide, role: "close", layout: "close" } : slide
        ),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index === 4 ? { ...slide, layout: "statement" } : slide
        ),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map(slide => ({
          ...slide,
          items: [],
          body: "   ",
        })),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map(slide => ({
          ...slide,
          items: ["x", "x", "x", "x", "extra"],
        })),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map(slide => ({
          ...slide,
          headline: "Same headline",
        })),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index > 0 && index < valid.slides.length - 1
            ? { ...slide, layout: "statement" }
            : slide
        ),
      }).success
    ).toBe(false);
  });

  it("enforces caption, slide-count, copy-length, and nonempty-content limits", () => {
    const valid = sampleOutput();
    const boundaries = {
      ...valid,
      caption: "c".repeat(3000),
      slides: valid.slides.map((slide, index) => ({
        ...slide,
        eyebrow: "e".repeat(40),
        headline:
          index === 0
            ? "h".repeat(100)
            : `${String(index).padStart(2, "0")}${"h".repeat(98)}`,
        body: "b".repeat(240),
        items: [
          "i".repeat(100),
          "a".repeat(100),
          "b".repeat(100),
          "c".repeat(100),
        ],
      })),
    };
    expect(carouselOutputSchema.safeParse(boundaries).success).toBe(true);
    expect(
      carouselOutputSchema.safeParse({ ...valid, caption: "short" }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({ ...valid, caption: "c".repeat(3001) })
        .success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.slice(0, 4),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: [
          ...valid.slides,
          makeSlide("teach", "statement", "An extra clear slide"),
        ],
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index === 2 ? { ...slide, eyebrow: "e".repeat(41) } : slide
        ),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index === 2 ? { ...slide, headline: "h".repeat(101) } : slide
        ),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index === 2 ? { ...slide, body: "b".repeat(241) } : slide
        ),
      }).success
    ).toBe(false);
    expect(
      carouselOutputSchema.safeParse({
        ...valid,
        slides: valid.slides.map((slide, index) =>
          index === 2 ? { ...slide, items: ["i".repeat(101)] } : slide
        ),
      }).success
    ).toBe(false);
  });

  it("renders all allowlisted design systems and all six layout purposes inside the safe rectangle", () => {
    const middleLayouts = slideLayoutValues.filter(
      layout => !["cover", "close"].includes(layout)
    );
    for (const system of designSystemValues) {
      for (const layout of slideLayoutValues) {
        const slide =
          layout === "cover"
            ? makeSlide("cover", "cover", "Begin with a grounded idea")
            : layout === "close"
              ? makeSlide("close", "close", "Choose your next useful step")
              : makeSlide(
                  "practice",
                  layout as CreatorCarouselSlide["layout"],
                  `A distinct ${layout} technique`,
                  {
                    body:
                      layout === "steps"
                        ? "Follow a short sequence to make this action feel manageable."
                        : "Use this clear explanation and make the next step fit your context.",
                    items:
                      layout === "checklist" ||
                      layout === "steps" ||
                      layout === "split"
                        ? [
                            "Notice the starting point",
                            "Choose one small useful action",
                          ]
                        : [],
                  }
                );
        const index = layout === "cover" ? 0 : layout === "close" ? 4 : 1;
        const rendered = renderCreatorCarouselSlide(
          slide,
          system,
          index,
          5,
          creatorCarouselRendererVersion
        );
        expect(rendered.svg).toContain('width="1080" height="1350"');
        expect(rendered.bounds.length).toBeGreaterThan(3);
        expect(rendered.bounds.every(insideSafeArea)).toBe(true);
        expect(() => new Resvg(rendered.svg).render().asPng()).not.toThrow();
      }
      expect(middleLayouts.length).toBe(4);
    }
  });

  it("validates each complete slide sequence and preserves every text codepoint through wrapping", () => {
    const output = sampleOutput("story_arc");
    expect(carouselOutputSchema.parse(output).slides).toHaveLength(5);
    const unusual = makeSlide(
      "cover",
      "cover",
      "A useful guide — café, 漢字, 👋",
      {
        eyebrow: "A label • with symbols",
        body: "Keep exact punctuation: “pause,” then continue—without losing é or 🪴.",
      }
    );
    const rendered = renderCreatorCarouselSlide(unusual, "story_arc", 0, 5);
    const extracted = [
      ...rendered.svg.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/gu),
    ].map(match => match[1]);
    const visibleText = extracted.join("").replace(/\s/g, "");
    for (const fragment of [
      "A useful guide — café, 漢字, 👋",
      "A label • with symbols",
      "Keep exact punctuation: “pause,” then continue—without losing é or 🪴.",
    ]) {
      expect(visibleText).toContain(fragment.replace(/\s/g, ""));
    }
  });

  it("escapes all untrusted text as SVG text and never introduces executable markup", () => {
    const slide = makeSlide("cover", "cover", "Explain <calm> & steady moves", {
      eyebrow: `Creator's <guide>`,
      body: `Use "quotes", apostrophes ' and <tag onload="alert(1)"> as literal copy.`,
    });
    const { svg } = renderCreatorCarouselSlide(
      slide,
      "editorial_explainer",
      0,
      5
    );
    expect(svg).toContain("&lt;calm&gt; &amp; steady moves");
    expect(svg).toContain("&lt;tag onload=&quot;alert(1)&quot;&gt;");
    expect(svg).not.toMatch(/<script|<image|<text[^>]*\s+onload\s*=/iu);
    expect(svg).not.toContain("<tag");
    expect(svg).toContain("Creator&apos;s &lt;guide&gt;");
  });

  it("returns 1080×1350 PNG bytes in the optional Resvg check", () => {
    const rendered = renderCreatorCarouselSlide(
      sampleOutput().slides[0]!,
      "checklist",
      0,
      5
    );
    const png = new Resvg(rendered.svg).render().asPng();
    expect(png.readUInt32BE(16)).toBe(1080);
    expect(png.readUInt32BE(20)).toBe(1350);
  });

  it("exports a single browser PNG with stable names and rejects codec failures", async () => {
    const browser = mockBrowser();
    const slide = renderCreatorCarouselSlide(
      sampleOutput().slides[0]!,
      "editorial_explainer",
      0,
      5
    );
    const result = await downloadCreatorCarouselSlidePng(slide, 7, 2, 0);
    expect(result.filename).toBe("kit-7-v2-slide-01.png");
    expect(result.blob.type).toBe("image/png");
    expect(browser.drawImage).toHaveBeenCalledTimes(1);
    expect(browser.anchors[0]?.download).toBe("kit-7-v2-slide-01.png");
    expect(creatorCarouselSlideFilename(7, 2, 5)).toBe("kit-7-v2-slide-05.png");

    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    mockBrowser({ rejectPng: true });
    await expect(
      downloadCreatorCarouselSlidePng(slide, 7, 2, 0)
    ).rejects.toThrow(/PNG encoder/);
  });

  it("builds a sequentially named 5–8 slide ZIP and preserves archive order", async () => {
    const browser = mockBrowser();
    const output = sampleOutput();
    const rendered = output.slides.map((slide, index) =>
      renderCreatorCarouselSlide(
        slide,
        output.designSystem,
        index,
        output.slides.length
      )
    );
    const result = await downloadCreatorCarouselZip(rendered, 42, 3);
    expect(result.filename).toBe("kit-42-v3-carousel.zip");
    const archive = await JSZip.loadAsync(
      new Uint8Array(await result.blob.arrayBuffer())
    );
    const names = Object.keys(archive.files).filter(
      name => !archive.files[name]!.dir
    );
    expect(names).toEqual([
      "kit-42-v3-slide-01.png",
      "kit-42-v3-slide-02.png",
      "kit-42-v3-slide-03.png",
      "kit-42-v3-slide-04.png",
      "kit-42-v3-slide-05.png",
    ]);
    expect(browser.drawImage).toHaveBeenCalledTimes(5);
    expect(browser.anchors[0]?.download).toBe("kit-42-v3-carousel.zip");
  });

  it("fails closed for unsafe text, copy too large to fit, and unknown renderers or sequence positions", () => {
    const valid = sampleOutput().slides[1]!;
    expect(() =>
      renderCreatorCarouselSlide(
        { ...valid, headline: "H".repeat(10_000) },
        "editorial_explainer",
        1,
        5
      )
    ).toThrow();
    expect(() =>
      renderCreatorCarouselSlide(
        { ...valid, headline: "A valid title\u0001here" },
        "editorial_explainer",
        1,
        5
      )
    ).toThrow();
    expect(() =>
      renderCreatorCarouselSlide(
        {
          ...valid,
          layout: "split",
          eyebrow: "",
          headline: "A compact title that uses multiple lines safely",
          body: "漢".repeat(240),
          items: [
            "漢".repeat(100),
            "字".repeat(100),
            "語".repeat(100),
            "文".repeat(100),
          ],
        },
        "editorial_explainer",
        1,
        5
      )
    ).toThrow(/overflow|fit|body|item/iu);
    expect(() =>
      renderCreatorCarouselSlide(
        valid,
        "editorial_explainer",
        1,
        5,
        "future-v2"
      )
    ).toThrow(/unknown carousel renderer/i);
    expect(() =>
      renderCreatorCarouselSlide(valid, "editorial_explainer", 5, 5)
    ).toThrow(/index and total/i);
  });
});
