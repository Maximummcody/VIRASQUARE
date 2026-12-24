import React from "react";
import { PassThrough } from "node:stream";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: { loading: false, isAuthenticated: true },
  location: "/creator",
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
}));
// Home's established Business shell is a downstream lazy child; keep the branch observable
// without pulling its many unrelated data queries into this UI regression test.
vi.mock("@/components/WorkspaceShell", () => ({
  WorkspaceShell: () => "BUSINESS_WORKSPACE_SHELL",
}));

import { CreatorWorkspace } from "@/components/CreatorWorkspace";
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

  it("renders completed Creator Today and Calendar views without publishing or kit actions", () => {
    setCreatorState("completed");

    const markup = renderToStaticMarkup(React.createElement(CreatorWorkspace));
    const labels = buttonLabels(markup);

    expect(markup).toContain("Your creation focus");
    expect(labels).toContain("Today");
    expect(labels).toContain("Calendar");
    expect(
      labels.some(label => /publish|schedule|kit|script/i.test(label))
    ).toBe(false);
    const weekCalls = mocks.calls.filter(call => call.key === "creator.week");
    expect(weekCalls.length).toBeGreaterThanOrEqual(2);
    expect(weekCalls[0]?.args[1]).toEqual({ enabled: true });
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
});
