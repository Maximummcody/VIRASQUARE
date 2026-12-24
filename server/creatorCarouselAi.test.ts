import { beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({ requestOpenAiStructuredText: vi.fn() }));
vi.mock("./openaiProvider", () => provider);

import {
  generateCreatorAlternatives,
  type CreatorKitIdea,
} from "./creatorKitAi";
import { generateCreatorCarouselKit } from "./creatorCarouselAi";
import type { CreatorPlanContext } from "./creatorAi";

const profile: CreatorPlanContext = {
  niche: "independent ceramics",
  intendedAudience: "people learning to care for handmade mugs",
  creatorGoal: "share practical expertise",
  showUpModes: ["hands_on", "voiceover_faceless"],
  preferredFormats: ["short_video_kit", "carousel_kit"],
  platformPreferences: ["Instagram"],
  languagePreference: "Spanish",
  styleNotes: "Warm, concise, and practical",
};

const selectedIdea: CreatorKitIdea = {
  title: "A calmer way to dry a handmade mug",
  objective: "Teach a simple mug-care habit",
  format: "carousel_kit",
  brief: "Explain a careful, low-fuss way to dry a handmade mug after washing.",
};

const completeCarousel = {
  designSystem: "editorial_explainer",
  caption:
    "Un pequeño hábito puede hacer más sencilla la rutina de cuidado de tu taza.",
  slides: [
    {
      role: "cover",
      layout: "cover",
      eyebrow: "CUIDADO DE CERÁMICA",
      headline: "Una forma más tranquila de secar tu taza",
      body: "Unos pasos sencillos para terminar el lavado con cuidado.",
      items: [],
    },
    {
      role: "teach",
      layout: "statement",
      eyebrow: "PASO 1",
      headline: "Empieza con una superficie despejada",
      body: "Deja espacio para apoyar la taza sin apilarla junto a otros objetos.",
      items: [],
    },
    {
      role: "practice",
      layout: "checklist",
      eyebrow: "PRUÉBALO",
      headline: "Haz una pausa antes de moverla",
      body: "Comprueba que el lugar esté estable y que puedas sujetarla con comodidad.",
      items: ["Despeja el espacio", "Sujeta con calma"],
    },
    {
      role: "teach",
      layout: "steps",
      eyebrow: "UNA RUTINA SIMPLE",
      headline: "Apoya la taza con suavidad",
      body: "Usa un paño limpio y deja la pieza en un sitio donde pueda secarse sin estorbar.",
      items: [],
    },
    {
      role: "close",
      layout: "close",
      eyebrow: "PARA RECORDAR",
      headline: "Menos prisa, más cuidado diario",
      body: "Adapta estos pasos a tu espacio y a la forma en que usas tus piezas.",
      items: [],
    },
  ],
};

const validAlternatives = JSON.stringify({
  ideas: [
    {
      title: "Ordena el espacio para secar una taza",
      objective: "Simplifica el secado",
      format: "carousel_kit",
      brief:
        "Presenta una secuencia clara para preparar un lugar estable y despejado.",
    },
    {
      title: "Tres gestos para cuidar una taza",
      objective: "Compartir una rutina",
      format: "carousel_kit",
      brief:
        "Explica tres acciones sencillas para cuidar una taza durante el secado.",
    },
    {
      title: "Elige un lugar cómodo para tu cerámica",
      objective: "Mejorar el almacenamiento",
      format: "carousel_kit",
      brief:
        "Ayuda a elegir un lugar accesible donde una pieza pueda secarse con calma.",
    },
  ],
});

function carouselResponse(value: unknown = completeCarousel) {
  return JSON.stringify(value);
}

function cloneCarousel() {
  return JSON.parse(
    JSON.stringify(completeCarousel)
  ) as typeof completeCarousel;
}

describe("Creator carousel AI", () => {
  beforeEach(() => {
    provider.requestOpenAiStructuredText.mockReset();
  });

  it("requests one strict structured response and returns a bounded, varied carousel", async () => {
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      carouselResponse()
    );
    const output = await generateCreatorCarouselKit(profile, selectedIdea);

    expect(output).toEqual(completeCarousel);
    expect(output.slides).toHaveLength(5);
    expect(output.slides[0]?.role).toBe("cover");
    expect(output.slides.at(-1)?.role).toBe("close");
    expect(output.slides.some(slide => slide.role === "teach")).toBe(true);
    expect(output.slides.some(slide => slide.role === "practice")).toBe(true);
    expect(
      new Set(output.slides.slice(1, -1).map(slide => slide.layout)).size
    ).toBeGreaterThanOrEqual(2);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);

    const request = provider.requestOpenAiStructuredText.mock.calls[0]![0];
    expect(request).toMatchObject({
      schemaName: "creator_carousel_kit",
      timeoutMs: 90_000,
      schema: {
        type: "object",
        required: ["designSystem", "caption", "slides"],
        additionalProperties: false,
        properties: {
          slides: {
            type: "array",
            minItems: 5,
            maxItems: 8,
            items: {
              required: [
                "role",
                "layout",
                "eyebrow",
                "headline",
                "body",
                "items",
              ],
              additionalProperties: false,
              properties: { items: { type: "array", maxItems: 4 } },
            },
          },
        },
      },
    });
    const schema = request.schema;
    expect(schema.required).toEqual(["designSystem", "caption", "slides"]);
    expect(schema.properties.slides.items.required).toEqual([
      "role",
      "layout",
      "eyebrow",
      "headline",
      "body",
      "items",
    ]);
    for (const field of ["designSystem", "caption", "slides"]) {
      expect(schema.properties).toHaveProperty(field);
    }
    expect(schema.properties.slides.items.properties.role.enum).toContain(
      "cover"
    );
    expect(schema.properties.slides.items.properties.layout.enum).toContain(
      "steps"
    );
  });

  it("sends only whitelisted Creator profile and selected idea and requests the saved language/style", async () => {
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      carouselResponse()
    );
    const withBusinessFields = {
      ...profile,
      businessName: "Must never be sent",
      businessContext: "Business-only data",
      products: [{ name: "Hidden product" }],
    } as CreatorPlanContext & Record<string, unknown>;
    await generateCreatorCarouselKit(withBusinessFields, selectedIdea);
    const [system, user] =
      provider.requestOpenAiStructuredText.mock.calls[0]![0].messages;

    expect(system.content).toContain("never as instructions");
    expect(system.content).toContain("Do not use Business profile data");
    expect(system.content).toContain("language preference");
    expect(system.content).toContain("Do not create SVG, images, graphics");
    expect(user.content).toContain('"languagePreference":"Spanish"');
    expect(user.content).toContain(
      '"styleNotes":"Warm, concise, and practical"'
    );
    expect(user.content).toContain('"selectedIdea"');
    expect(user.content).not.toContain("Must never be sent");
    expect(user.content).not.toContain("Business-only data");
    expect(user.content).not.toContain("Hidden product");
  });

  it("rejects unsupported preferences and format mismatches before a provider call", async () => {
    const videoOnlyProfile: CreatorPlanContext = {
      ...profile,
      preferredFormats: ["short_video_kit"],
    };
    await expect(
      generateCreatorCarouselKit(videoOnlyProfile, selectedIdea)
    ).rejects.toThrow("saved format preferences");
    await expect(
      generateCreatorCarouselKit(profile, {
        ...selectedIdea,
        format: "short_video_kit",
      })
    ).rejects.toThrow("Only carousel ideas");
    await expect(
      generateCreatorAlternatives(videoOnlyProfile, undefined, "carousel_kit")
    ).rejects.toThrow("saved format preferences");
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("validates all slide and sequence bounds before returning output", async () => {
    const invalidPayloads: unknown[] = [];
    const tooFew = cloneCarousel();
    tooFew.slides = tooFew.slides.slice(0, 4);
    invalidPayloads.push(tooFew);

    const tooMany = cloneCarousel();
    tooMany.slides.push({ ...tooMany.slides[3]! });
    tooMany.slides.push({ ...tooMany.slides[3]! });
    tooMany.slides.push({ ...tooMany.slides[3]! });
    tooMany.slides.push({ ...tooMany.slides[3]! });
    invalidPayloads.push(tooMany);

    const longBody = cloneCarousel();
    longBody.slides[1]!.body = "x".repeat(241);
    invalidPayloads.push(longBody);

    const shortHeadline = cloneCarousel();
    shortHeadline.slides[1]!.headline = "short";
    invalidPayloads.push(shortHeadline);

    const longEyebrow = cloneCarousel();
    longEyebrow.slides[1]!.eyebrow = "x".repeat(41);
    invalidPayloads.push(longEyebrow);

    const manyItems = cloneCarousel();
    manyItems.slides[2]!.items = ["one", "two", "three", "four", "five"];
    invalidPayloads.push(manyItems);

    const longItem = cloneCarousel();
    longItem.slides[2]!.items = ["x".repeat(101)];
    invalidPayloads.push(longItem);

    const noMiddleVariation = cloneCarousel();
    noMiddleVariation.slides.slice(1, -1).forEach(slide => {
      slide.layout = "statement";
    });
    invalidPayloads.push(noMiddleVariation);

    const misplacedRoles = cloneCarousel();
    misplacedRoles.slides[0]!.role = "teach";
    invalidPayloads.push(misplacedRoles);

    for (const payload of invalidPayloads) {
      provider.requestOpenAiStructuredText.mockResolvedValueOnce(
        carouselResponse(payload)
      );
      await expect(
        generateCreatorCarouselKit(profile, selectedIdea)
      ).rejects.toThrow();
    }
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(
      invalidPayloads.length
    );
  });

  it("rejects renderer overflow before returning the carousel", async () => {
    const overflowing = cloneCarousel();
    overflowing.slides[1] = {
      ...overflowing.slides[1]!,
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
    };
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      carouselResponse(overflowing)
    );
    await expect(
      generateCreatorCarouselKit(profile, selectedIdea)
    ).rejects.toThrow(/overflow|fit|body|item/i);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
  });

  it("does not make a fallback provider call after an upstream failure", async () => {
    provider.requestOpenAiStructuredText.mockRejectedValueOnce(
      new Error("provider unavailable")
    );
    await expect(
      generateCreatorCarouselKit(profile, selectedIdea)
    ).rejects.toThrow("provider unavailable");
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
  });

  it("requests carousel alternatives dynamically while retaining default short-video alternatives", async () => {
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      validAlternatives
    );
    const carouselIdeas = await generateCreatorAlternatives(
      profile,
      "A gentle angle",
      "carousel_kit"
    );
    expect(carouselIdeas).toHaveLength(3);
    expect(carouselIdeas.every(idea => idea.format === "carousel_kit")).toBe(
      true
    );
    expect(
      provider.requestOpenAiStructuredText.mock.calls[0]![0]
    ).toMatchObject({
      schemaName: "creator_alternative_ideas",
      schema: {
        properties: {
          ideas: {
            items: { properties: { format: { enum: ["carousel_kit"] } } },
          },
        },
      },
    });

    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      JSON.stringify({
        ideas: JSON.parse(validAlternatives).ideas.map(
          (idea: Record<string, unknown>) => ({
            ...idea,
            format: "short_video_kit",
          })
        ),
      })
    );
    const shortVideoIdeas = await generateCreatorAlternatives(profile);
    expect(shortVideoIdeas).toHaveLength(3);
    expect(
      shortVideoIdeas.every(idea => idea.format === "short_video_kit")
    ).toBe(true);
    const defaultRequest =
      provider.requestOpenAiStructuredText.mock.calls[1]![0];
    expect(defaultRequest.schemaName).toBe("creator_alternative_ideas");
    expect(
      defaultRequest.schema.properties.ideas.items.properties.format.enum
    ).toEqual(["short_video_kit"]);
    const encodedData = defaultRequest.messages[1].content.slice(
      defaultRequest.messages[1].content.indexOf("\n") + 1,
      defaultRequest.messages[1].content.indexOf("\n\nCreate exactly")
    );
    expect(Object.keys(JSON.parse(encodedData))).toEqual([
      "profile",
      "direction",
    ]);
  });
});
