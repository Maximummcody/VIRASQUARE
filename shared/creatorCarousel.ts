import { z } from "zod";

export const designSystemValues = [
  "editorial_explainer",
  "action_path",
  "checklist",
  "comparison",
  "myth_fact",
  "story_arc",
] as const;

export const slideRoleValues = ["cover", "teach", "practice", "close"] as const;

export const slideLayoutValues = [
  "cover",
  "statement",
  "checklist",
  "steps",
  "split",
  "close",
] as const;

export const creatorCarouselRendererVersion = "v1" as const;
export type CreatorCarouselRendererVersion =
  typeof creatorCarouselRendererVersion;

export type CreatorCarouselSlide = {
  role: (typeof slideRoleValues)[number];
  layout: (typeof slideLayoutValues)[number];
  eyebrow: string;
  headline: string;
  body: string;
  items: string[];
};

export type CreatorCarouselOutput = {
  designSystem: (typeof designSystemValues)[number];
  caption: string;
  slides: CreatorCarouselSlide[];
};

const hasVisibleText = (value: string) => value.trim().length > 0;
const hasXmlSafeCharacters = (value: string) =>
  !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(value);

const boundedCopy = (maximum: number) =>
  z
    .string()
    .max(maximum)
    .refine(
      hasXmlSafeCharacters,
      "Contains characters that SVG cannot represent"
    );

export const creatorCarouselSlideSchema = z
  .object({
    role: z.enum(slideRoleValues),
    layout: z.enum(slideLayoutValues),
    eyebrow: boundedCopy(40),
    headline: z
      .string()
      .min(8)
      .max(100)
      .refine(hasVisibleText, "Headline cannot be empty")
      .refine(
        hasXmlSafeCharacters,
        "Contains characters that SVG cannot represent"
      ),
    body: boundedCopy(240),
    items: z
      .array(
        boundedCopy(100).refine(hasVisibleText, "List items cannot be empty")
      )
      .max(4),
  })
  .strict()
  .superRefine((slide, context) => {
    if (!hasVisibleText(slide.body) && slide.items.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["body"],
        message: "A slide must have body copy or at least one list item",
      });
    }
  });

const carouselSlidesSchema = z
  .array(creatorCarouselSlideSchema)
  .min(5)
  .max(8)
  .superRefine((slides, context) => {
    if (slides.length < 2) return;
    const first = slides[0]!;
    const last = slides[slides.length - 1]!;
    if (first.role !== "cover" || first.layout !== "cover") {
      context.addIssue({
        code: "custom",
        path: [0],
        message: "The first slide must use the cover role and layout",
      });
    }
    if (last.role !== "close" || last.layout !== "close") {
      context.addIssue({
        code: "custom",
        path: [slides.length - 1],
        message: "The final slide must use the close role and layout",
      });
    }

    const middleLayouts = new Set<string>();
    for (let index = 1; index < slides.length - 1; index += 1) {
      const slide = slides[index]!;
      if (slide.role !== "teach" && slide.role !== "practice") {
        context.addIssue({
          code: "custom",
          path: [index, "role"],
          message: "Middle slides must teach or practice",
        });
      }
      if (
        !["statement", "checklist", "steps", "split"].includes(slide.layout)
      ) {
        context.addIssue({
          code: "custom",
          path: [index, "layout"],
          message: "Middle slides require a teaching or practice layout",
        });
      }
      middleLayouts.add(slide.layout);
    }
    if (middleLayouts.size < 2) {
      context.addIssue({
        code: "custom",
        path: ["slides"],
        message: "At least two different middle layouts are required",
      });
    }

    const seenHeadlines = new Set<string>();
    slides.forEach((slide, index) => {
      const normalizedHeadline = slide.headline
        .trim()
        .replace(/\s+/g, " ")
        .toLocaleLowerCase();
      if (seenHeadlines.has(normalizedHeadline)) {
        context.addIssue({
          code: "custom",
          path: [index, "headline"],
          message: "Slide headlines must be distinct",
        });
      }
      seenHeadlines.add(normalizedHeadline);
    });
  });

export const carouselOutputSchema = z
  .object({
    designSystem: z.enum(designSystemValues),
    caption: z
      .string()
      .min(10)
      .max(3000)
      .refine(hasVisibleText, "Caption cannot be empty")
      .refine(
        hasXmlSafeCharacters,
        "Contains characters that SVG cannot represent"
      ),
    slides: carouselSlidesSchema,
  })
  .strict();

export const creatorCarouselSlidesSchema = carouselSlidesSchema;

export type CreatorCarouselBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: string;
};
export type RenderedCreatorCarouselSlide = {
  svg: string;
  bounds: CreatorCarouselBounds[];
};

export const CREATOR_CAROUSEL_CANVAS = { width: 1080, height: 1350 } as const;
export const CREATOR_CAROUSEL_SAFE_AREA = {
  x: 108,
  y: 183,
  width: 864,
  height: 984,
} as const;

const SAFE_RIGHT =
  CREATOR_CAROUSEL_SAFE_AREA.x + CREATOR_CAROUSEL_SAFE_AREA.width;
const SAFE_BOTTOM =
  CREATOR_CAROUSEL_SAFE_AREA.y + CREATOR_CAROUSEL_SAFE_AREA.height;
const SAFE_INSET = 24;
const CONTENT_LEFT = CREATOR_CAROUSEL_SAFE_AREA.x + SAFE_INSET;
const CONTENT_RIGHT = SAFE_RIGHT - SAFE_INSET;
const CONTENT_WIDTH = CONTENT_RIGHT - CONTENT_LEFT;

type Theme = {
  background: string;
  ink: string;
  muted: string;
  accent: string;
  accentSoft: string;
  panel: string;
  headingFont: string;
  bodyFont: string;
  motif: "rule" | "route" | "check" | "columns" | "contrast" | "orbit";
};

const themes: Record<(typeof designSystemValues)[number], Theme> = {
  editorial_explainer: {
    background: "#F5F0E8",
    ink: "#20283A",
    muted: "#596174",
    accent: "#C75239",
    accentSoft: "#F2DED4",
    panel: "#FBF9F5",
    headingFont: "Georgia, 'Times New Roman', serif",
    bodyFont: "Arial, Helvetica, sans-serif",
    motif: "rule",
  },
  action_path: {
    background: "#EDF4F1",
    ink: "#173B3A",
    muted: "#496663",
    accent: "#D27938",
    accentSoft: "#DDEBE5",
    panel: "#F8FBF9",
    headingFont: "Arial, Helvetica, sans-serif",
    bodyFont: "Arial, Helvetica, sans-serif",
    motif: "route",
  },
  checklist: {
    background: "#FCF7E8",
    ink: "#272C3B",
    muted: "#626675",
    accent: "#BB8120",
    accentSoft: "#F2E8C7",
    panel: "#FFFCF3",
    headingFont: "Arial, Helvetica, sans-serif",
    bodyFont: "Arial, Helvetica, sans-serif",
    motif: "check",
  },
  comparison: {
    background: "#F0F1F8",
    ink: "#232848",
    muted: "#5E627D",
    accent: "#7655A5",
    accentSoft: "#E5DFF0",
    panel: "#F9F9FC",
    headingFont: "Georgia, 'Times New Roman', serif",
    bodyFont: "Arial, Helvetica, sans-serif",
    motif: "columns",
  },
  myth_fact: {
    background: "#F8F0F2",
    ink: "#3B2836",
    muted: "#715968",
    accent: "#257A73",
    accentSoft: "#DCEDE8",
    panel: "#FCF8F9",
    headingFont: "Arial, Helvetica, sans-serif",
    bodyFont: "Arial, Helvetica, sans-serif",
    motif: "contrast",
  },
  story_arc: {
    background: "#15273A",
    ink: "#F6F4EA",
    muted: "#C5D1D5",
    accent: "#CBE36A",
    accentSoft: "#263C50",
    panel: "#1C3044",
    headingFont: "Georgia, 'Times New Roman', serif",
    bodyFont: "Arial, Helvetica, sans-serif",
    motif: "orbit",
  },
};

const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&apos;");

const codepointWidth = (character: string, fontSize: number) => {
  if (new RegExp("\\p{Mark}", "u").test(character)) return 0;
  if (/\s/.test(character)) return fontSize * 0.34;
  if (/[ilI|!.,:;'`]/.test(character)) return fontSize * 0.31;
  if (/[mwMW@%&]/.test(character)) return fontSize * 0.9;
  if (/[A-Z0-9]/.test(character)) return fontSize * 0.66;
  if (/[-–—()[\]{}]/.test(character)) return fontSize * 0.43;
  if (/^[\u0000-\u024F]$/.test(character)) return fontSize * 0.56;
  return fontSize * 1.05;
};

type WrappedLine = { text: string; width: number };

const wrapExactText = (
  text: string,
  fontSize: number,
  maxWidth: number
): WrappedLine[] => {
  const characters = Array.from(text);
  const lines: WrappedLine[] = [];
  let current = "";
  let currentWidth = 0;
  let index = 0;
  const push = () => {
    lines.push({ text: current, width: currentWidth });
    current = "";
    currentWidth = 0;
  };

  while (index < characters.length) {
    const character = characters[index]!;
    if (character === "\n" || character === "\r") {
      current += character;
      index += 1;
      if (character === "\r" && characters[index] === "\n") {
        current += "\n";
        index += 1;
      }
      push();
      continue;
    }

    if (/\s/.test(character)) {
      const width = codepointWidth(character, fontSize);
      if (current && currentWidth + width > maxWidth) push();
      current += character;
      currentWidth += width;
      index += 1;
      continue;
    }

    let wordEnd = index;
    let wordWidth = 0;
    while (wordEnd < characters.length && !/\s/.test(characters[wordEnd]!)) {
      wordWidth += codepointWidth(characters[wordEnd]!, fontSize);
      wordEnd += 1;
    }
    if (wordWidth <= maxWidth && currentWidth + wordWidth > maxWidth && current)
      push();

    if (wordWidth <= maxWidth) {
      current += characters.slice(index, wordEnd).join("");
      currentWidth += wordWidth;
      index = wordEnd;
      continue;
    }

    while (index < wordEnd) {
      const piece = characters[index]!;
      const pieceWidth = codepointWidth(piece, fontSize);
      if (current && currentWidth + pieceWidth > maxWidth) push();
      if (pieceWidth > maxWidth)
        throw new Error(
          "A single character cannot fit inside the protected carousel area"
        );
      current += piece;
      currentWidth += pieceWidth;
      index += 1;
    }
  }
  if (current || lines.length === 0) push();
  return lines;
};

const assertSafeBounds = (bounds: CreatorCarouselBounds) => {
  const epsilon = 0.01;
  if (
    bounds.x < CREATOR_CAROUSEL_SAFE_AREA.x - epsilon ||
    bounds.y < CREATOR_CAROUSEL_SAFE_AREA.y - epsilon ||
    bounds.x + bounds.width > SAFE_RIGHT + epsilon ||
    bounds.y + bounds.height > SAFE_BOTTOM + epsilon
  ) {
    throw new Error(
      `Carousel layout overflow: ${bounds.kind} exceeds the protected content area`
    );
  }
};

const formatNumber = (value: number) => Number(value.toFixed(2)).toString();

export function renderCreatorCarouselSlide(
  slide: CreatorCarouselSlide,
  system: (typeof designSystemValues)[number],
  index: number,
  total: number,
  rendererVersion = "v1"
): RenderedCreatorCarouselSlide {
  if (rendererVersion !== creatorCarouselRendererVersion)
    throw new Error(`Unknown carousel renderer version: ${rendererVersion}`);
  if (!designSystemValues.includes(system))
    throw new Error(`Unknown carousel design system: ${system}`);
  const checkedSlide = creatorCarouselSlideSchema.parse(slide);
  if (
    !Number.isInteger(total) ||
    total < 5 ||
    total > 8 ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= total
  ) {
    throw new Error(
      "Carousel slide index and total do not describe a valid 5–8 slide sequence"
    );
  }
  if (
    index === 0 &&
    (checkedSlide.role !== "cover" || checkedSlide.layout !== "cover")
  )
    throw new Error("Slide zero must be the cover");
  if (
    index === total - 1 &&
    (checkedSlide.role !== "close" || checkedSlide.layout !== "close")
  )
    throw new Error("The final slide must be the close");
  if (
    index > 0 &&
    index < total - 1 &&
    !["teach", "practice"].includes(checkedSlide.role)
  )
    throw new Error("Middle slides must teach or practice");
  if (
    index > 0 &&
    index < total - 1 &&
    !["statement", "checklist", "steps", "split"].includes(checkedSlide.layout)
  )
    throw new Error("Middle slide layout is not permitted");

  const theme = themes[system];
  const bounds: CreatorCarouselBounds[] = [];
  const drawing: string[] = [];
  const addRect = (
    x: number,
    y: number,
    width: number,
    height: number,
    fill: string,
    radius = 0,
    kind = "shape"
  ) => {
    const box = { x, y, width, height, kind };
    assertSafeBounds(box);
    bounds.push(box);
    drawing.push(
      `<rect x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(width)}" height="${formatNumber(height)}" rx="${formatNumber(radius)}" fill="${fill}"/>`
    );
  };
  const addCircle = (
    cx: number,
    cy: number,
    radius: number,
    fill: string,
    kind = "shape"
  ) => {
    const box = {
      x: cx - radius,
      y: cy - radius,
      width: radius * 2,
      height: radius * 2,
      kind,
    };
    assertSafeBounds(box);
    bounds.push(box);
    drawing.push(
      `<circle cx="${formatNumber(cx)}" cy="${formatNumber(cy)}" r="${formatNumber(radius)}" fill="${fill}"/>`
    );
  };
  const addTextBlock = (
    text: string,
    options: {
      x: number;
      baseline: number;
      width: number;
      size: number;
      lineHeight: number;
      fill: string;
      weight?: number;
      family?: string;
      anchor?: "start" | "middle";
      kind: string;
      maxBottom?: number;
    }
  ) => {
    if (!text) return { nextBaseline: options.baseline, lineCount: 0 };
    const wrapped = wrapExactText(text, options.size, options.width);
    let baseline = options.baseline;
    wrapped.forEach(line => {
      const visibleWidth = Math.max(line.width, options.size * 0.3);
      const x =
        options.anchor === "middle" ? options.x - visibleWidth / 2 : options.x;
      const top = baseline - options.size * 0.9;
      const height = options.size * 1.2;
      const box = {
        x,
        y: top,
        width: visibleWidth,
        height,
        kind: options.kind,
      };
      assertSafeBounds(box);
      if (options.maxBottom !== undefined && top + height > options.maxBottom) {
        throw new Error(
          `Carousel layout overflow: ${options.kind} cannot fit at a readable size`
        );
      }
      bounds.push(box);
      const weight = options.weight ?? 400;
      drawing.push(
        `<text x="${formatNumber(options.x)}" y="${formatNumber(baseline)}" text-anchor="${options.anchor ?? "start"}" textLength="${formatNumber(visibleWidth)}" lengthAdjust="spacingAndGlyphs" font-family="${options.family ?? theme.bodyFont}" font-size="${options.size}" font-weight="${weight}" fill="${options.fill}" xml:space="preserve" data-kind="${escapeXml(options.kind)}"><tspan x="${formatNumber(options.x)}" y="${formatNumber(baseline)}">${escapeXml(line.text)}</tspan></text>`
      );
      baseline += options.lineHeight;
    });
    return { nextBaseline: baseline, lineCount: wrapped.length };
  };

  const safe = CREATOR_CAROUSEL_SAFE_AREA;
  // Canvas background may bleed; all content and focal geometry is drawn inside the protected rectangle.
  drawing.push(
    `<rect x="0" y="0" width="1080" height="1350" fill="${theme.background}"/>`
  );
  const frame = {
    x: safe.x,
    y: safe.y,
    width: safe.width,
    height: safe.height,
    kind: "safe-frame",
  };
  bounds.push(frame);
  drawing.push(
    `<rect x="${safe.x + 1}" y="${safe.y + 1}" width="${safe.width - 2}" height="${safe.height - 2}" rx="21" fill="${theme.panel}" stroke="${theme.accentSoft}" stroke-width="2"/>`
  );

  const isCover = checkedSlide.layout === "cover";
  const isClose = checkedSlide.layout === "close";
  const headlineSize = isCover ? 58 : isClose ? 54 : 46;
  const headlineLine = Math.ceil(headlineSize * 1.13);
  let y = 232;
  const eyebrow = checkedSlide.eyebrow;
  if (eyebrow) {
    const eyebrowWidth = system === "story_arc" ? CONTENT_WIDTH : CONTENT_WIDTH;
    const label = addTextBlock(eyebrow, {
      x: CONTENT_LEFT,
      baseline: y,
      width: eyebrowWidth,
      size: 16,
      lineHeight: 23,
      fill: theme.accent,
      weight: 700,
      family: theme.bodyFont,
      kind: "eyebrow",
      maxBottom: SAFE_BOTTOM - 18,
    });
    y = label.nextBaseline + 27;
    if (theme.motif === "rule")
      addRect(CONTENT_LEFT, y - 12, 46, 4, theme.accent, 2, "editorial-rule");
    else if (theme.motif === "route") {
      addCircle(CONTENT_LEFT + 5, y - 10, 5, theme.accent, "route-node");
      addRect(
        CONTENT_LEFT + 14,
        y - 12,
        48,
        3,
        theme.accent,
        1.5,
        "route-line"
      );
    } else if (theme.motif === "check") {
      addRect(CONTENT_LEFT, y - 15, 21, 21, theme.accent, 5, "check-motif-box");
      addRect(
        CONTENT_LEFT + 7,
        y - 6,
        8,
        3,
        theme.panel,
        1,
        "check-motif-stroke"
      );
    } else if (theme.motif === "columns") {
      addRect(
        CONTENT_LEFT,
        y - 13,
        25,
        5,
        theme.accent,
        2,
        "comparison-rule-left"
      );
      addRect(
        CONTENT_LEFT + 31,
        y - 13,
        25,
        5,
        theme.accentSoft,
        2,
        "comparison-rule-right"
      );
    } else if (theme.motif === "contrast") {
      addRect(CONTENT_LEFT, y - 13, 12, 12, theme.accent, 6, "contrast-dot");
      addRect(
        CONTENT_LEFT + 18,
        y - 13,
        42,
        4,
        theme.accentSoft,
        2,
        "contrast-rule"
      );
    } else {
      addCircle(CONTENT_LEFT + 9, y - 9, 8, theme.accent, "story-orbit");
      addCircle(
        CONTENT_LEFT + 9,
        y - 9,
        3,
        theme.background,
        "story-orbit-core"
      );
    }
    y += 16;
  }

  const headline = addTextBlock(checkedSlide.headline, {
    x: CONTENT_LEFT,
    baseline: y + headlineSize * 0.85,
    width: CONTENT_WIDTH,
    size: headlineSize,
    lineHeight: headlineLine,
    fill: theme.ink,
    weight:
      system === "editorial_explainer" ||
      system === "comparison" ||
      system === "story_arc"
        ? 700
        : 750,
    family: theme.headingFont,
    kind: "headline",
    maxBottom: SAFE_BOTTOM - 24,
  });
  y = headline.nextBaseline + 13;

  const addBody = (
    x: number,
    baseline: number,
    width: number,
    kind = "body",
    size = 25
  ) =>
    addTextBlock(checkedSlide.body, {
      x,
      baseline,
      width,
      size,
      lineHeight: Math.ceil(size * 1.36),
      fill: theme.muted,
      weight: 400,
      family: theme.bodyFont,
      kind,
      maxBottom: SAFE_BOTTOM - 25,
    });

  const addItems = (
    x: number,
    startY: number,
    width: number,
    mode: "checklist" | "steps" | "plain",
    maxBottom = SAFE_BOTTOM - 25
  ) => {
    let itemY = startY;
    const size = 23;
    const lineHeight = 31;
    checkedSlide.items.forEach((item, itemIndex) => {
      if (mode === "checklist") {
        addRect(
          x,
          itemY - 17,
          22,
          22,
          theme.accentSoft,
          6,
          `check-${itemIndex + 1}`
        );
        addRect(
          x + 6,
          itemY - 7,
          9,
          3,
          theme.accent,
          1.5,
          `check-mark-${itemIndex + 1}`
        );
        addRect(
          x + 12,
          itemY - 11,
          3,
          8,
          theme.accent,
          1.5,
          `check-mark-${itemIndex + 1}-upstroke`
        );
      } else if (mode === "steps") {
        addCircle(
          x + 15,
          itemY - 8,
          15,
          theme.accentSoft,
          `step-marker-${itemIndex + 1}`
        );
        const number = String(itemIndex + 1);
        addTextBlock(number, {
          x: x + 15,
          baseline: itemY - 2,
          width: 18,
          size: 14,
          lineHeight: 18,
          fill: theme.ink,
          weight: 700,
          family: theme.bodyFont,
          anchor: "middle",
          kind: `step-number-${itemIndex + 1}`,
          maxBottom,
        });
      } else if (mode === "plain") {
        addCircle(
          x + 7,
          itemY - 8,
          5,
          theme.accent,
          `item-dot-${itemIndex + 1}`
        );
      }
      const labelX =
        mode === "plain" ? x + 22 : x + (mode === "steps" ? 43 : 38);
      const itemResult = addTextBlock(item, {
        x: labelX,
        baseline: itemY,
        width: width - (labelX - x),
        size,
        lineHeight,
        fill: theme.ink,
        weight: 500,
        family: theme.bodyFont,
        kind: `item-${itemIndex + 1}`,
        maxBottom,
      });
      itemY = itemResult.nextBaseline + 16;
    });
    return itemY;
  };

  if (checkedSlide.layout === "split") {
    const panelY = y + 18;
    const panelHeight = SAFE_BOTTOM - 25 - panelY;
    const gap = 20;
    const panelWidth = (CONTENT_WIDTH - gap) / 2;
    const leftX = CONTENT_LEFT;
    const rightX = leftX + panelWidth + gap;
    addRect(
      leftX,
      panelY,
      panelWidth,
      panelHeight,
      theme.accentSoft,
      18,
      "split-left-panel"
    );
    addRect(
      rightX,
      panelY,
      panelWidth,
      panelHeight,
      theme.panel,
      18,
      "split-right-panel"
    );
    const bodyText = addBody(
      leftX + 19,
      panelY + 49,
      panelWidth - 38,
      "split-body",
      23
    );
    if (checkedSlide.items.length)
      addItems(
        rightX + 18,
        panelY + 49,
        panelWidth - 36,
        "plain",
        SAFE_BOTTOM - 36
      );
    else if (bodyText.nextBaseline > SAFE_BOTTOM - 25)
      throw new Error(
        "Carousel layout overflow: split body cannot fit at a readable size"
      );
  } else {
    let bodyResult = { nextBaseline: y, lineCount: 0 };
    if (checkedSlide.body) {
      if (checkedSlide.layout === "statement") {
        const statementY = y + 6;
        const statementHeight = Math.min(
          150,
          Math.max(82, checkedSlide.body.length * 0.55)
        );
        addRect(
          CONTENT_LEFT,
          statementY - 19,
          7,
          statementHeight,
          theme.accent,
          3,
          "statement-accent-bar"
        );
        bodyResult = addBody(
          CONTENT_LEFT + 25,
          statementY,
          CONTENT_WIDTH - 25,
          "statement-body",
          26
        );
      } else {
        bodyResult = addBody(CONTENT_LEFT, y, CONTENT_WIDTH, "body", 25);
      }
    }
    const listStart = checkedSlide.body
      ? bodyResult.nextBaseline + (bodyResult.lineCount ? 24 : 0)
      : y + 8;
    if (checkedSlide.items.length) {
      const mode =
        checkedSlide.layout === "checklist"
          ? "checklist"
          : checkedSlide.layout === "steps"
            ? "steps"
            : "plain";
      addItems(CONTENT_LEFT, listStart, CONTENT_WIDTH, mode);
    }
    if (isCover || isClose) {
      const accentY = Math.min(SAFE_BOTTOM - 14, Math.max(y + 5, 1082));
      if (theme.motif === "route") {
        addCircle(
          CONTENT_RIGHT - 25,
          accentY - 10,
          8,
          theme.accent,
          "closing-route-node"
        );
        addRect(
          CONTENT_RIGHT - 82,
          accentY - 12,
          42,
          4,
          theme.accentSoft,
          2,
          "closing-route-line"
        );
      } else if (theme.motif === "columns") {
        addRect(
          CONTENT_RIGHT - 80,
          accentY - 13,
          30,
          5,
          theme.accent,
          2,
          "closing-column-left"
        );
        addRect(
          CONTENT_RIGHT - 43,
          accentY - 13,
          30,
          5,
          theme.accentSoft,
          2,
          "closing-column-right"
        );
      } else if (theme.motif === "orbit") {
        addCircle(
          CONTENT_RIGHT - 20,
          accentY - 11,
          9,
          theme.accent,
          "closing-orbit"
        );
        addCircle(
          CONTENT_RIGHT - 20,
          accentY - 11,
          3,
          theme.background,
          "closing-orbit-core"
        );
      } else {
        addRect(
          CONTENT_RIGHT - 72,
          accentY - 13,
          48,
          4,
          theme.accent,
          2,
          "closing-rule"
        );
      }
    }
  }

  const progressLabel = `${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
  addTextBlock(progressLabel, {
    x: SAFE_RIGHT - SAFE_INSET - 82,
    baseline: SAFE_BOTTOM - 16,
    width: 82,
    size: 13,
    lineHeight: 16,
    fill: theme.muted,
    weight: 600,
    family: theme.bodyFont,
    anchor: "start",
    kind: "slide-position",
    maxBottom: SAFE_BOTTOM - 2,
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350" role="img" aria-label="${escapeXml(checkedSlide.headline)}"><g>${drawing.join("")}</g></svg>`;
  return { svg, bounds };
}
