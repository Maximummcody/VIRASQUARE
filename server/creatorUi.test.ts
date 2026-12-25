import React from "react";
import { PassThrough } from "node:stream";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: { loading: false, isAuthenticated: true },
  location: "/creator",
  locationSearch: "",
  creatorProfile: {
    isLoading: true,
    isError: false,
    error: undefined as { message: string } | undefined,
    data: undefined as any,
    refetch: () => Promise.resolve(undefined),
  },
  businessProfile: {
    isLoading: false,
    isError: false,
    error: undefined as { message: string } | undefined,
    data: { isOnboarded: true },
    refetch: () => Promise.resolve(undefined),
  },
  summaries: {
    isLoading: false,
    isError: false,
    error: { message: "Workspace summaries are unavailable." },
    data: [] as any[],
  },
  creatorWeek: {
    isLoading: false,
    isError: false,
    error: { message: "Week unavailable." },
    data: undefined as any,
    refetch: () => Promise.resolve(undefined),
  },
  creatorLibrary: {
    isLoading: false,
    isError: false,
    error: undefined as { message: string } | undefined,
    data: { items: [] as any[], nextCursor: null as number | null },
    refetch: () => Promise.resolve(undefined),
  },
  ideaBank: {
    isLoading: false,
    isError: false,
    error: undefined as { message: string } | undefined,
    data: { items: [] as any[], nextCursor: null as number | null },
    refetch: () => Promise.resolve(undefined),
  },
  audienceSignals: {
    isLoading: false,
    isError: false,
    error: undefined as { message: string } | undefined,
    data: { items: [] as any[], nextCursor: null as number | null },
    refetch: () => Promise.resolve(undefined),
  },
  creatorKit: {
    isLoading: false,
    isError: false,
    error: undefined as { message: string } | undefined,
    data: undefined as any,
    refetch: () => Promise.resolve(undefined),
  },
  creatorPublications: {
    isLoading: false,
    isError: false,
    error: undefined as { message: string } | undefined,
    data: { items: [] as any[], nextCursor: null as number | null },
    refetch: () => Promise.resolve(undefined),
  },
  calls: [] as Array<{ key: string; args: unknown[] }>,
}));

vi.mock("@/lib/trpc", () => {
  const noop = () => undefined;
  const mutation = () => ({
    mutate: noop,
    mutateAsync: async () => ({ revision: 1 }),
    isPending: false,
    variables: undefined,
    error: null,
  });
  const utils = {
    creator: {
      profile: {
        invalidate: noop,
        setData: noop,
        fetch: async () => undefined,
      },
      week: { invalidate: noop, setData: noop, refetch: noop },
      library: { invalidate: noop },
      kit: { invalidate: noop },
      publications: { list: { invalidate: noop } },
      ideaBank: { list: { invalidate: noop } },
      audienceSignals: { list: { invalidate: noop } },
    },
    workspaces: { summaries: { invalidate: noop } },
    virasquare: {
      profile: { invalidate: noop },
      workspace: { invalidate: noop },
      library: { invalidate: noop },
    },
  };
  const record = (key: string, args: unknown[]) => {
    mocks.calls.push({ key, args });
  };
  return {
    trpc: {
      useUtils: () => utils,
      creator: {
        profile: {
          useQuery: (...args: unknown[]) => {
            record("creator.profile", args);
            return mocks.creatorProfile;
          },
        },
        week: {
          useQuery: (...args: unknown[]) => {
            record("creator.week", args);
            return mocks.creatorWeek;
          },
        },
        alternatives: { useMutation: mutation },
        createKit: { useMutation: mutation },
        ideaBank: {
          list: {
            useQuery: (...args: unknown[]) => {
              record("creator.ideaBank.list", args);
              return mocks.ideaBank;
            },
          },
          save: { useMutation: mutation },
          update: { useMutation: mutation },
          setStatus: { useMutation: mutation },
          saveThought: { useMutation: mutation },
          updateThought: { useMutation: mutation },
          develop: { useMutation: mutation },
          selectDeveloped: { useMutation: mutation },
          refineDeveloped: { useMutation: mutation },
        },
        audienceSignals: {
          list: {
            useQuery: (...args: unknown[]) => {
              record("creator.audienceSignals.list", args);
              return mocks.audienceSignals;
            },
          },
          save: { useMutation: mutation },
          update: { useMutation: mutation },
          setStatus: { useMutation: mutation },
          delete: { useMutation: mutation },
        },
        library: {
          useQuery: (...args: unknown[]) => {
            record("creator.library", args);
            return mocks.creatorLibrary;
          },
        },
        kit: {
          useQuery: (...args: unknown[]) => {
            record("creator.kit", args);
            return mocks.creatorKit;
          },
        },
        publications: {
          list: {
            useQuery: (...args: unknown[]) => {
              record("creator.publications.list", args);
              return mocks.creatorPublications;
            },
          },
          log: { useMutation: mutation },
        },
        newKitVersion: { useMutation: mutation },
        retryKitVersion: { useMutation: mutation },
        saveDraft: { useMutation: mutation },
        complete: { useMutation: mutation },
        planWeek: { useMutation: mutation },
      },
      workspaces: {
        summaries: {
          useQuery: (...args: unknown[]) => {
            record("workspaces.summaries", args);
            return mocks.summaries;
          },
        },
        chooseSetup: { useMutation: mutation },
        linkBusiness: { useMutation: mutation },
      },
      virasquare: {
        profile: {
          useQuery: (...args: unknown[]) => {
            record("virasquare.profile", args);
            return mocks.businessProfile;
          },
        },
      },
    },
  };
});

vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("wouter", () => ({
  useLocation: () => [mocks.location, () => undefined],
  useSearch: () => mocks.locationSearch,
}));
// Home's established Business shell is a downstream lazy child; keep the branch observable
// without pulling its many unrelated data queries into this UI regression test.
vi.mock("@/components/WorkspaceShell", () => ({
  WorkspaceShell: () => "BUSINESS_WORKSPACE_SHELL",
}));

import { CreatorWorkspace } from "@/components/CreatorWorkspace";
import { CreatorKits } from "@/components/CreatorKits";
import { CreatorPublicationForm } from "@/components/CreatorPublicationForm";
import { WorkspaceSelector } from "@/components/WorkspaceSelector";
import Home from "@/pages/Home";

type CreatorStatus = "in_progress" | "completed";

function setCreatorState(status: CreatorStatus) {
  mocks.creatorProfile.isLoading = false;
  mocks.creatorProfile.isError = false;
  mocks.creatorProfile.error = undefined;
  mocks.creatorProfile.data = {
    workspaceId: 12,
    onboardingStatus: status,
    onboardingStep: 0,
    revision: 0,
    niche: "",
    intendedAudience: "",
    creatorGoal: "",
    showUpModes: [],
    preferredFormats: [],
    creationDays: [],
    weeklyContentGoal: 3,
    weeklyPublishingGoal: 0,
    platformPreferences: [],
    languagePreference: "",
    styleNotes: "",
  };
}

function buttonLabels(markup: string): string[] {
  return Array.from(
    markup.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)
  ).map(([, contents]) =>
    (contents ?? "")
      .replace(/<[^>]*>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim()
  );
}

const carouselSlides = [
  {
    role: "cover",
    layout: "cover",
    eyebrow: "A practical guide",
    headline: "A clear first step",
    body: "Start with one useful idea.",
    items: [],
  },
  {
    role: "teach",
    layout: "statement",
    eyebrow: "The principle",
    headline: "Make the idea specific",
    body: "One focused point is easier to explain.",
    items: [],
  },
  {
    role: "teach",
    layout: "checklist",
    eyebrow: "A quick check",
    headline: "Look for useful details",
    body: "Use these prompts before you begin.",
    items: ["Name the audience", "Choose one example"],
  },
  {
    role: "practice",
    layout: "steps",
    eyebrow: "Try it",
    headline: "Turn the thought into action",
    body: "Keep the first attempt manageable.",
    items: ["Write one sentence"],
  },
  {
    role: "close",
    layout: "close",
    eyebrow: "Takeaway",
    headline: "Keep practicing the basics",
    body: "Return to the idea and refine it.",
    items: [],
  },
];

function renderHomeAfterLazyChildren(
  element: React.ReactElement
): Promise<string> {
  return new Promise((resolve, reject) => {
    const output = new PassThrough();
    let markup = "";
    output.setEncoding("utf8");
    output.on("data", chunk => {
      markup += chunk;
    });
    output.on("end", () => resolve(markup));
    let stream: ReturnType<typeof renderToPipeableStream>;
    stream = renderToPipeableStream(element, {
      onAllReady: () => stream.pipe(output),
      onShellError: reject,
      onError: error => reject(error),
    });
  });
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  mocks.auth = { loading: false, isAuthenticated: true };
  mocks.location = "/creator";
  mocks.locationSearch = "";
  mocks.creatorProfile.isLoading = true;
  mocks.creatorProfile.isError = false;
  mocks.creatorProfile.error = undefined;
  mocks.creatorProfile.data = undefined;
  mocks.businessProfile.isLoading = false;
  mocks.businessProfile.isError = false;
  mocks.businessProfile.error = undefined;
  mocks.businessProfile.data = { isOnboarded: true };
  mocks.summaries.isLoading = false;
  mocks.summaries.isError = false;
  mocks.summaries.error = { message: "Workspace summaries are unavailable." };
  mocks.summaries.data = [];
  mocks.creatorWeek.isLoading = false;
  mocks.creatorWeek.isError = false;
  mocks.creatorWeek.error = { message: "Week unavailable." };
  mocks.creatorWeek.data = undefined;
  mocks.creatorLibrary.isLoading = false;
  mocks.creatorLibrary.isError = false;
  mocks.creatorLibrary.error = undefined;
  mocks.creatorLibrary.data = { items: [], nextCursor: null };
  mocks.ideaBank.isLoading = false;
  mocks.ideaBank.isError = false;
  mocks.ideaBank.error = undefined;
  mocks.ideaBank.data = { items: [], nextCursor: null };
  mocks.audienceSignals.isLoading = false;
  mocks.audienceSignals.isError = false;
  mocks.audienceSignals.error = undefined;
  mocks.audienceSignals.data = { items: [], nextCursor: null };
  mocks.creatorKit.isLoading = false;
  mocks.creatorKit.isError = false;
  mocks.creatorKit.error = undefined;
  mocks.creatorKit.data = undefined;
  mocks.creatorPublications.isLoading = false;
  mocks.creatorPublications.isError = false;
  mocks.creatorPublications.error = undefined;
  mocks.creatorPublications.data = { items: [], nextCursor: null };
  mocks.calls.length = 0;
});

describe("Creator and workspace UI regressions", () => {
  it("renders the incomplete Creator onboarding and keeps the week query present but disabled", () => {
    setCreatorState("in_progress");

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));

    expect(markup).toContain("Start with what you want to make.");
    expect(markup).toContain(
      "Your Creator answers are separate from your Business profile."
    );
    expect(markup).toContain("Continue");
    expect(markup).not.toContain("Make Something Different");
    expect(markup).not.toContain("Create / open kit");
    expect(mocks.calls.some(call => call.key === "creator.library")).toBe(
      false
    );
    const weekCalls = mocks.calls.filter(call => call.key === "creator.week");
    expect(weekCalls).toHaveLength(1);
    expect(weekCalls[0]?.args[1]).toEqual({ enabled: false });
  });

  it("invokes the gated week query while the Creator profile is loading, before rendering its loading view", () => {
    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));

    expect(markup).toContain("<svg");
    expect(
      mocks.calls.filter(call => call.key === "creator.week")
    ).toHaveLength(1);
    expect(
      mocks.calls.find(call => call.key === "creator.week")?.args[1]
    ).toEqual({ enabled: false });
  });

  it("renders completed Creator Today and Calendar navigation without publishing controls", () => {
    setCreatorState("completed");

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    const labels = buttonLabels(markup);

    expect(markup).toContain("Your creation focus");
    expect(labels).toContain("Today");
    expect(labels).toContain("Calendar");
    expect(labels).toContain("Library");
    expect(labels.some(label => /publish|schedule/i.test(label))).toBe(false);
    const weekCalls = mocks.calls.filter(call => call.key === "creator.week");
    expect(weekCalls.length).toBeGreaterThanOrEqual(2);
    expect(weekCalls[0]?.args[1]).toEqual({ enabled: true });
  });

  it("opens Idea Bank through the authenticated Home gate without falling into Business", async () => {
    setCreatorState("completed");
    mocks.creatorProfile.data.preferredFormats = [
      "short_video_kit",
      "carousel_kit",
    ];
    mocks.location = "/creator/ideas";

    const markup = await renderHomeAfterLazyChildren(React.createElement(Home));

    expect(markup).toMatch(/Idea Bank/i);
    expect(markup).not.toContain("BUSINESS_WORKSPACE_SHELL");
    expect(mocks.calls.some(call => call.key === "creator.ideaBank.list")).toBe(
      true
    );
    expect(mocks.calls.some(call => call.key === "creator.library")).toBe(
      false
    );
    expect(
      buttonLabels(markup).some(label =>
        /publish|schedule|delete permanently/i.test(label)
      )
    ).toBe(false);
  });

  it("renders an owned saved Bank idea with kit opening and reversible management controls", () => {
    setCreatorState("completed");
    mocks.creatorProfile.data.preferredFormats = ["short_video_kit"];
    mocks.location = "/creator/ideas";
    mocks.ideaBank.data = {
      items: [
        {
          id: 72,
          workspaceId: 12,
          source: "manual",
          sourceKey: "manual:request-72",
          title: "A saved ceramics idea",
          objective: "Explain a gentle routine",
          brief: "Show one useful step without changing the planned week.",
          format: "short_video_kit",
          status: "active",
          revision: 0,
          contentRevision: 0,
          kitId: 44,
          createdAt: "2026-12-24T10:00:00.000Z",
          updatedAt: "2026-12-24T10:00:00.000Z",
        },
      ],
      nextCursor: null,
    };

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));

    expect(markup).toContain("A saved ceramics idea");
    expect(markup).toContain("Explain a gentle routine");
    expect(markup).toContain(
      "Show one useful step without changing the planned week."
    );
    expect(buttonLabels(markup).some(label => /Open kit/i.test(label))).toBe(
      true
    );
    expect(buttonLabels(markup).some(label => /Edit/i.test(label))).toBe(true);
    expect(buttonLabels(markup).some(label => /^Archive$/i.test(label))).toBe(
      true
    );
    expect(markup).not.toContain("Create / open kit");
  });

  it("renders a saved raw thought with explicit development but no direct kit action", () => {
    setCreatorState("completed");
    mocks.creatorProfile.data.preferredFormats = ["short_video_kit"];
    mocks.location = "/creator/ideas";
    mocks.ideaBank.data = {
      items: [
        {
          id: 73,
          workspaceId: 12,
          entryType: "raw_thought",
          rawThought: "A quiet journey gave me an idea.",
          title: null,
          objective: null,
          brief: null,
          format: null,
          status: "active",
          revision: 0,
          contentRevision: 0,
          kitId: null,
          createdAt: "2026-12-24T10:00:00.000Z",
          updatedAt: "2026-12-24T10:00:00.000Z",
        },
      ],
      nextCursor: null,
    };
    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    expect(markup).toContain("A quiet journey gave me an idea.");
    expect(buttonLabels(markup)).toContain("Develop with ViraSquare");
    expect(
      buttonLabels(markup).some(label => /Create.*kit|Open kit/i.test(label))
    ).toBe(false);
  });

  it("opens Audience Signals in the authenticated Creator gate with manual privacy guidance", async () => {
    setCreatorState("completed");
    mocks.location = "/creator/signals";
    const markup = await renderHomeAfterLazyChildren(React.createElement(Home));
    expect(markup).toMatch(/Audience Signals/i);
    expect(markup).not.toContain("BUSINESS_WORKSPACE_SHELL");
    expect(markup).toMatch(/summar/i);
    expect(markup).toMatch(/identif|handles|names/i);
    expect(
      mocks.calls.some(call => call.key === "creator.audienceSignals.list")
    ).toBe(true);
    expect(mocks.calls.some(call => call.key === "creator.library")).toBe(
      false
    );
    expect(
      buttonLabels(markup).some(label => /publish|collect|import/i.test(label))
    ).toBe(false);
  });

  it("renders an owned manual signal with reversible management and a separate delete action", () => {
    setCreatorState("completed");
    mocks.location = "/creator/signals";
    mocks.audienceSignals.data = {
      items: [
        {
          id: 84,
          workspaceId: 12,
          summary: "Viewers asked for a clear mug-care checklist.",
          category: "question",
          observationDate: "2026-12-20",
          status: "active",
          revision: 0,
          createdAt: "2026-12-24T10:00:00.000Z",
          updatedAt: "2026-12-24T10:00:00.000Z",
        },
      ],
      nextCursor: null,
    };
    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    expect(markup).toContain("Viewers asked for a clear mug-care checklist.");
    const labels = buttonLabels(markup);
    expect(labels.some(label => /^Edit$/i.test(label))).toBe(true);
    expect(labels.some(label => /^Archive$/i.test(label))).toBe(true);
    expect(labels.some(label => /Delete/i.test(label))).toBe(true);
    expect(
      labels.some(label => /Create.*kit|Develop|publish/i.test(label))
    ).toBe(false);
  });

  it("shows an empty Creator Library without starting generation", () => {
    setCreatorState("completed");
    mocks.location = "/creator/library";

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));

    expect(markup).toContain("Your saved kits");
    expect(markup).toContain("No kits saved yet.");
    expect(markup).toContain("Nothing is generated until you ask.");
    expect(
      mocks.calls.find(call => call.key === "creator.library")?.args[0]
    ).toEqual({ limit: 20, cursor: undefined });
    expect(
      buttonLabels(markup).some(label =>
        /publish|schedule|export|delete/i.test(label)
      )
    ).toBe(false);
  });

  it("opens the Posted Library tab with honest empty, loading, and error states", () => {
    setCreatorState("completed");
    mocks.location = "/creator/library";
    mocks.locationSearch = "view=posted";

    let markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    expect(markup).toContain("Posts you’ve logged");
    expect(markup).toContain("No posts logged yet.");
    expect(markup).toContain("manual");
    expect(markup).not.toContain("No kits saved yet.");
    expect(markup).toMatch(/aria-current="page"[\s\S]*?>Posted/);
    expect(
      mocks.calls.find(call => call.key === "creator.publications.list")
        ?.args[0]
    ).toEqual({ limit: 20, cursor: undefined });

    mocks.creatorPublications.isLoading = true;
    markup = renderToStaticMarkup(React.createElement(CreatorKits));
    expect(markup).toContain("Loading your posted log…");

    mocks.creatorPublications.isLoading = false;
    mocks.creatorPublications.isError = true;
    mocks.creatorPublications.error = {
      message: "Posted service unavailable.",
    };
    markup = renderToStaticMarkup(React.createElement(CreatorKits));
    expect(markup).toContain("Your Posted log could not be loaded.");
    expect(markup).toContain("Posted service unavailable.");
    expect(buttonLabels(markup)).toContain("Try again");
  });

  it("renders manual publication details and safe HTTPS links", () => {
    setCreatorState("completed");
    mocks.location = "/creator/library";
    mocks.locationSearch = "view=posted";
    mocks.creatorPublications.data = {
      items: [
        {
          id: 91,
          workspaceId: 12,
          userId: 3,
          kitId: 44,
          versionId: 1,
          platform: "instagram",
          publicationDate: "2026-12-24",
          postUrl: "https://www.instagram.com/p/example/",
          accountLabel: "Studio channel",
          createdAt: "2026-12-24T10:00:00.000Z",
          confirmationMethod: "manual",
          kitTitle: "A useful short video",
          format: "short_video_kit",
          versionNumber: 1,
        },
        {
          id: 92,
          workspaceId: 12,
          userId: 3,
          kitId: 46,
          versionId: 9,
          platform: "youtube",
          publicationDate: "2026-12-23",
          postUrl: "https://user:secret@youtube.com/watch?v=unsafe",
          accountLabel: null,
          createdAt: "2026-12-24T09:00:00.000Z",
          confirmationMethod: "manual",
          kitTitle: "A carousel walkthrough",
          format: "carousel_kit",
          versionNumber: 3,
        },
      ],
      nextCursor: null,
    };

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    expect(markup).toContain("Manually confirmed");
    expect(markup).toContain("Instagram");
    expect(markup).toContain("Studio channel");
    expect(markup).toContain("A useful short video");
    expect(markup).toContain("Version 1");
    expect(markup).toContain('href="/creator/kit/44?version=1"');
    expect(markup).toContain('href="/creator/kit/46?version=9"');
    expect(markup).toContain('href="https://www.instagram.com/p/example/"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).not.toContain('href="https://user:secret@youtube.com');
    expect(markup).not.toContain("Platform verified");
  });

  it("offers Log a post only for a ready active version and causes no provider effects", () => {
    setCreatorState("completed");
    mocks.location = "/creator/kit/44";
    mocks.creatorKit.data = {
      id: 44,
      workspaceId: 12,
      userId: 3,
      source: "calendar",
      sourceKey: "calendar:8",
      calendarIdeaId: 8,
      title: "A ready short video",
      objective: "Teach a useful idea",
      format: "short_video_kit",
      brief: "Explain the key point.",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      latestVersion: {
        id: 4,
        versionNumber: 2,
        status: "ready",
        errorCode: null,
        leaseExpiresAt: null,
      },
      latestReadyVersion: { id: 4, versionNumber: 2 },
      versions: [
        {
          id: 4,
          kitId: 44,
          workspaceId: 12,
          versionNumber: 2,
          status: "ready",
          hook: "Start with this hook.",
          script: "A complete spoken script.",
          filmingGuidance: "Film a close-up.",
          caption: "Caption text.",
          errorCode: null,
          leaseExpiresAt: null,
          createdAt: "2026-01-02T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      ],
    };

    let markup = renderToStaticMarkup(
      React.createElement(CreatorKits, { kitId: 44 })
    );
    expect(buttonLabels(markup)).toContain("Log a post");
    expect(markup).toContain(
      "A post log is a separate manual confirmation and never publishes for you."
    );
    expect(
      mocks.calls.some(call => call.key === "creator.publications.log")
    ).toBe(false);
    expect(mocks.calls.some(call => call.key === "creator.newKitVersion")).toBe(
      false
    );

    mocks.creatorKit.data.latestVersion.status = "generating";
    mocks.creatorKit.data.latestVersion.leaseExpiresAt =
      "2099-01-01T00:00:00.000Z";
    mocks.creatorKit.data.versions[0].status = "generating";
    markup = renderToStaticMarkup(
      React.createElement(CreatorKits, { kitId: 44 })
    );
    expect(buttonLabels(markup)).not.toContain("Log a post");
    expect(
      mocks.calls.some(call => call.key === "creator.publications.log")
    ).toBe(false);
  });

  it("opens the exact requested older saved version and shows unavailable for a missing version", () => {
    setCreatorState("completed");
    mocks.creatorKit.data = {
      id: 44,
      workspaceId: 12,
      userId: 3,
      source: "calendar",
      sourceKey: "calendar:8",
      calendarIdeaId: 8,
      title: "A versioned short video",
      objective: "Teach a useful idea",
      format: "short_video_kit",
      brief: "Explain the key point.",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-03T00:00:00.000Z",
      latestVersion: {
        id: 3,
        versionNumber: 3,
        status: "ready",
        errorCode: null,
        leaseExpiresAt: null,
      },
      latestReadyVersion: { id: 3, versionNumber: 3 },
      versions: [
        {
          id: 3,
          kitId: 44,
          workspaceId: 12,
          versionNumber: 3,
          status: "ready",
          hook: "Newest hook, not the requested version.",
          script: "Newest script.",
          filmingGuidance: "Newest guidance.",
          caption: "Newest caption.",
          errorCode: null,
          leaseExpiresAt: null,
          createdAt: "2026-01-03T00:00:00.000Z",
          updatedAt: "2026-01-03T00:00:00.000Z",
        },
        {
          id: 1,
          kitId: 44,
          workspaceId: 12,
          versionNumber: 1,
          status: "ready",
          hook: "Exact older hook.",
          script: "Exact older script.",
          filmingGuidance: "Exact older guidance.",
          caption: "Exact older caption.",
          errorCode: null,
          leaseExpiresAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };
    mocks.locationSearch = "version=1";

    let markup = renderToStaticMarkup(
      React.createElement(CreatorKits, { kitId: 44 })
    );
    expect(markup).toContain("Exact older hook.");
    expect(markup).not.toContain("Newest hook, not the requested version.");
    expect(markup).toContain('aria-pressed="true"');

    mocks.locationSearch = "version=999";
    markup = renderToStaticMarkup(
      React.createElement(CreatorKits, { kitId: 44 })
    );
    expect(markup).toContain("This exact kit version is unavailable.");
    expect(markup).not.toContain("Newest hook, not the requested version.");
    expect(buttonLabels(markup)).not.toContain("Log a post");
  });

  it("shows a friendly Creator Library error and explicit retry", () => {
    setCreatorState("completed");
    mocks.location = "/creator/library";
    mocks.creatorLibrary.isError = true;
    mocks.creatorLibrary.error = { message: "Library unavailable." };

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));

    expect(markup).toContain("Your Creator Library could not be loaded.");
    expect(markup).toContain("Library unavailable.");
    expect(buttonLabels(markup)).toContain("Try again");
  });

  it("renders the latest ready output and prior version history while a newer version needs retry", () => {
    setCreatorState("completed");
    mocks.location = "/creator/kit/44";
    mocks.creatorKit.data = {
      id: 44,
      workspaceId: 12,
      userId: 3,
      source: "calendar",
      sourceKey: "calendar:8",
      calendarIdeaId: 8,
      title: "A useful short video",
      objective: "Teach a useful idea",
      format: "short_video_kit",
      brief: "Explain the key point.",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      latestVersion: {
        id: 2,
        versionNumber: 2,
        status: "retry_needed",
        errorCode: "generation_unavailable",
        leaseExpiresAt: null,
      },
      latestReadyVersion: { id: 1, versionNumber: 1 },
      versions: [
        {
          id: 2,
          kitId: 44,
          workspaceId: 12,
          versionNumber: 2,
          status: "retry_needed",
          hook: null,
          script: null,
          filmingGuidance: null,
          caption: null,
          errorCode: "generation_unavailable",
          leaseExpiresAt: null,
          createdAt: "2026-01-02T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
        {
          id: 1,
          kitId: 44,
          workspaceId: 12,
          versionNumber: 1,
          status: "ready",
          hook: "Start with this hook.",
          script: "A complete spoken script.",
          filmingGuidance: "Film a close-up.",
          caption: "Caption text.",
          errorCode: null,
          leaseExpiresAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    const labels = buttonLabels(markup);

    expect(markup).toContain("Start with this hook.");
    expect(markup).toContain("A complete spoken script.");
    expect(markup).toContain("Film a close-up.");
    expect(markup).toContain("Caption text.");
    expect(markup).toContain("Version 1");
    expect(labels).toContain("Retry this version");
    expect(labels.some(label => label.includes("Create new version"))).toBe(
      true
    );
    const newVersionButton = markup.match(
      /<button\b[^>]*>[\s\S]*?Create new version[\s\S]*?<\/button>/
    )?.[0];
    expect(newVersionButton).toBeDefined();
    expect(newVersionButton).toContain("disabled");
    expect(
      labels.some(label => /publish|schedule|export|delete/i.test(label))
    ).toBe(false);
  });

  it("offers Today kit creation for both short-video and carousel ideas", () => {
    setCreatorState("completed");
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    mocks.creatorProfile.data.preferredFormats = [
      "short_video_kit",
      "carousel_kit",
    ];
    mocks.creatorWeek.data = {
      plan: { status: "ready", leaseExpiresAt: null },
      ideas: ["short_video_kit", "carousel_kit"].map((format, index) => ({
        id: index + 21,
        title: `Today idea ${index + 1}`,
        objective: "Explain a useful habit",
        format,
        brief: "A profile-based creation idea.",
        creationDate: today,
      })),
    };
    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    const todayMarkup = markup.slice(
      markup.indexOf("Ideas for today"),
      markup.indexOf("Make Something Different")
    );
    expect(
      buttonLabels(todayMarkup).filter(label => label === "Create / open kit")
    ).toHaveLength(2);
    expect(markup).not.toContain("kit creation is planned for a later");
    expect(markup).toContain("Today idea 1");
    expect(markup).toContain("Today idea 2");
  });

  it("previews and labels carousel downloads while preserving an older ready version after newer failure", () => {
    setCreatorState("completed");
    mocks.location = "/creator/kit/45";
    mocks.creatorKit.data = {
      id: 45,
      workspaceId: 12,
      userId: 3,
      source: "alternative",
      sourceKey: "alternative:request-45",
      calendarIdeaId: null,
      title: "A saved carousel",
      objective: "Explain a useful idea",
      format: "carousel_kit",
      brief: "A profile-based carousel idea.",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      latestVersion: {
        id: 12,
        versionNumber: 2,
        status: "retry_needed",
        errorCode: "generation_unavailable",
        leaseExpiresAt: null,
      },
      latestReadyVersion: { id: 11, versionNumber: 1 },
      versions: [
        {
          id: 12,
          kitId: 45,
          workspaceId: 12,
          versionNumber: 2,
          status: "retry_needed",
          hook: null,
          script: null,
          filmingGuidance: null,
          caption: null,
          designSystem: null,
          rendererVersion: null,
          slides: [],
          errorCode: "generation_unavailable",
          leaseExpiresAt: null,
          createdAt: "2026-01-02T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
        {
          id: 11,
          kitId: 45,
          workspaceId: 12,
          versionNumber: 1,
          status: "ready",
          hook: null,
          script: null,
          filmingGuidance: null,
          caption: "A caption saved with this carousel.",
          designSystem: "editorial_explainer",
          rendererVersion: "v1",
          slides: carouselSlides,
          errorCode: null,
          leaseExpiresAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    const labels = buttonLabels(markup);

    expect(markup).toContain("CREATOR KIT · Carousel kit");
    expect(markup).toContain("Carousel preview");
    expect(markup).toContain("A clear first step");
    expect(markup).toContain("A caption saved with this carousel.");
    expect(labels).toContain("Download this slide (PNG)");
    expect(labels).toContain("Download all (ZIP)");
    expect(markup).toContain("Version 1");
    expect(labels).toContain("Retry this version");

    mocks.creatorKit.data.versions[1].rendererVersion = "v99";
    const unsupportedMarkup = renderToStaticMarkup(
      React.createElement(CreatorWorkspace)
    );
    expect(unsupportedMarkup).toContain("Carousel preview unavailable.");
    expect(unsupportedMarkup).toContain(
      "no short-video output will be shown instead"
    );
    expect(unsupportedMarkup).not.toContain("HOOK · VERSION 1");
  });

  it("offers Calendar kit opening for both formats without generating during render", () => {
    setCreatorState("completed");
    mocks.location = "/creator/calendar";
    const idea = (id: number, format: string) => ({
      id,
      title: `Idea ${id}`,
      objective: "Explain something",
      format,
      brief: "A profile-based idea.",
      creationDate: "2026-12-21",
    });
    mocks.creatorWeek.data = {
      plan: { status: "ready", leaseExpiresAt: null },
      ideas: [idea(11, "short_video_kit"), idea(12, "carousel_kit")],
    };

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    const labels = buttonLabels(markup);

    expect(labels.filter(label => label === "Create / open kit")).toHaveLength(
      2
    );
    expect(markup).not.toContain("kit creation is planned for a later phase");
    expect(mocks.calls.some(call => call.key === "creator.createKit")).toBe(
      false
    );
  });

  it("shows the Business, Creator, and Both first-entry choices", () => {
    const markup = renderToStaticMarkup(
      React.createElement(WorkspaceSelector, { onOpen: () => undefined })
    );
    const labels = buttonLabels(markup);

    expect(
      labels.some(
        label => label.startsWith("Business ") && label.endsWith(" Continue")
      )
    ).toBe(true);
    expect(
      labels.some(
        label => label.startsWith("Creator ") && label.endsWith(" Continue")
      )
    ).toBe(true);
    expect(
      labels.some(
        label => label.startsWith("Both ") && label.endsWith(" Continue")
      )
    ).toBe(true);
  });

  it("labels an incomplete existing workspace Continue setup while completed workspaces remain openable", () => {
    const markup = renderToStaticMarkup(
      React.createElement(WorkspaceSelector, {
        summaries: [
          {
            id: 1,
            kind: "business",
            setupStatus: "completed",
            label: "Business",
          },
          {
            id: 2,
            kind: "creator",
            setupStatus: "in_progress",
            label: "Creator",
          },
        ],
        onOpen: () => undefined,
      })
    );
    const labels = buttonLabels(markup);

    expect(labels).toContain("Business Business workspace Open workspace");
    expect(labels).toContain(
      "Creator Your answers are saved as you go. Continue setup"
    );
  });

  it("keeps an onboarded Business user in the Business shell when workspace summaries error", async () => {
    mocks.location = "/";
    mocks.businessProfile.data = { isOnboarded: true };
    mocks.summaries.isError = true;
    mocks.summaries.error = { message: "Workspace summaries are unavailable." };

    const markup = await renderHomeAfterLazyChildren(React.createElement(Home));

    expect(markup).toContain("BUSINESS_WORKSPACE_SHELL");
    expect(markup).not.toContain("Where would you like to begin?");
    expect(markup).not.toContain(
      "Workspace information is unavailable right now."
    );
  });

  it("keeps an unauthenticated Creator Library visit on the public landing gate", async () => {
    mocks.location = "/creator/library";
    mocks.auth = { loading: false, isAuthenticated: false };

    const markup = await renderHomeAfterLazyChildren(React.createElement(Home));

    expect(markup).not.toContain("Your saved kits");
    expect(markup).not.toContain("No kits saved yet.");
    expect(mocks.calls.some(call => call.key === "creator.library")).toBe(
      false
    );
  });
});
