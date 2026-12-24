import { Button } from "@/components/ui/button";
import { ViraSquareLogo } from "@/components/ViraSquareLogo";
import { trpc } from "@/lib/trpc";
import {
  ArrowRight,
  BriefcaseBusiness,
  ChevronRight,
  CircleUserRound,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

type WorkspaceSummary = {
  id: number;
  kind: "business" | "creator";
  setupStatus: "completed" | "in_progress" | "not_started";
  label: string;
};
type SetupChoice = "business" | "creator" | "both";

export function WorkspaceSelector({
  summaries,
  loading,
  error,
  onOpen,
}: {
  summaries?: WorkspaceSummary[];
  loading?: boolean;
  error?: string;
  onOpen: (kind: "business" | "creator") => void;
}) {
  const trpcUtils = trpc.useUtils();
  const [provisioned, setProvisioned] = useState<WorkspaceSummary[] | null>(
    null
  );
  const choose = trpc.workspaces.chooseSetup.useMutation({
    onSuccess: async (value, variables) => {
      setProvisioned(value);
      await trpcUtils.workspaces.summaries.invalidate();
      if (variables.choice !== "both") onOpen(variables.choice);
    },
    onError: cause => toast.error(cause.message),
  });
  const rows = provisioned ?? summaries ?? [];
  const hasRows = rows.length > 0;
  const byKind = (kind: "business" | "creator") =>
    rows.find(summary => summary.kind === kind);
  const busy = choose.isPending || loading;

  return (
    <main className="min-h-screen bg-[#070D18] px-4 py-8 text-[#EAF0FF] sm:px-6 sm:py-12">
      <div className="mx-auto flex min-h-[80vh] max-w-4xl flex-col justify-center">
        <div className="mb-8 flex items-center gap-3">
          <ViraSquareLogo className="rounded-xl bg-white px-3 py-2" />
        </div>
        <p className="text-xs font-bold uppercase tracking-[.16em] text-[#60A5FA]">
          YOUR WORKSPACES
        </p>
        <h1 className="mt-3 max-w-2xl font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
          Where would you like to begin?
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-[#A8B4C9]">
          Choose the space that fits your work. Business and Creator keep their
          own setup and ideas separate.
        </p>
        {error && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-amber-300/25 bg-amber-200/10 p-4 text-sm leading-6 text-amber-100"
          >
            <p className="font-semibold">
              Workspace information is unavailable right now.
            </p>
            <p className="mt-1">
              You can retry. Existing Business access is not changed by this
              screen.
            </p>
          </div>
        )}
        {hasRows ? (
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {(["business", "creator"] as const).map(kind => {
              const summary = byKind(kind);
              if (!summary)
                return (
                  <button
                    key={kind}
                    type="button"
                    disabled={busy}
                    onClick={() => choose.mutate({ choice: kind })}
                    className="group flex min-h-48 flex-col rounded-2xl border border-dashed border-[#34445F] bg-[#0B1424] p-5 text-left transition hover:border-[#3B82F6] hover:bg-[#101D32] disabled:opacity-60"
                  >
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#142746] text-[#60A5FA]">
                      {kind === "business" ? (
                        <BriefcaseBusiness className="h-5 w-5" />
                      ) : (
                        <CircleUserRound className="h-5 w-5" />
                      )}
                    </span>
                    <span className="mt-5 font-serif text-2xl">
                      Add {kind === "business" ? "Business" : "Creator"}
                    </span>
                    <span className="mt-2 text-sm leading-6 text-[#A8B4C9]">
                      Set up this separate workspace when you are ready.
                    </span>
                    <span className="mt-auto flex items-center pt-5 text-sm font-semibold text-[#93C5FD]">
                      Start setup{" "}
                      <ArrowRight className="ml-2 h-4 w-4 transition group-hover:translate-x-1" />
                    </span>
                  </button>
                );
              const ready = summary.setupStatus === "completed";
              return (
                <button
                  key={kind}
                  type="button"
                  disabled={busy}
                  onClick={() => onOpen(kind)}
                  className="group flex min-h-48 flex-col rounded-2xl border border-[#263956] bg-[#0B1424] p-5 text-left transition hover:border-[#3B82F6] hover:bg-[#101D32] disabled:opacity-60"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#142746] text-[#60A5FA]">
                    {kind === "business" ? (
                      <BriefcaseBusiness className="h-5 w-5" />
                    ) : (
                      <CircleUserRound className="h-5 w-5" />
                    )}
                  </span>
                  <span className="mt-5 font-serif text-2xl">
                    {summary.label ||
                      (kind === "business" ? "Business" : "Creator")}
                  </span>
                  <span className="mt-2 text-sm leading-6 text-[#A8B4C9]">
                    {ready
                      ? `${kind === "business" ? "Business" : "Creator"} workspace`
                      : "Your answers are saved as you go."}
                  </span>
                  <span className="mt-auto flex items-center pt-5 text-sm font-semibold text-[#93C5FD]">
                    {ready ? "Open workspace" : "Continue setup"}{" "}
                    <ArrowRight className="ml-2 h-4 w-4 transition group-hover:translate-x-1" />
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {(["business", "creator", "both"] as const).map(
              (choice: SetupChoice) => (
                <button
                  key={choice}
                  type="button"
                  disabled={busy}
                  onClick={() => choose.mutate({ choice })}
                  className="group flex min-h-52 flex-col rounded-2xl border border-[#263956] bg-[#0B1424] p-5 text-left transition hover:border-[#3B82F6] hover:bg-[#101D32] disabled:opacity-60"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#142746] text-[#60A5FA]">
                    {choice === "business" ? (
                      <BriefcaseBusiness className="h-5 w-5" />
                    ) : choice === "creator" ? (
                      <CircleUserRound className="h-5 w-5" />
                    ) : (
                      <Sparkles className="h-5 w-5" />
                    )}
                  </span>
                  <span className="mt-5 font-serif text-2xl">
                    {choice === "both"
                      ? "Both"
                      : choice === "business"
                        ? "Business"
                        : "Creator"}
                  </span>
                  <span className="mt-2 text-sm leading-6 text-[#A8B4C9]">
                    {choice === "both"
                      ? "Create both spaces and choose either setup to do first."
                      : choice === "business"
                        ? "Set up a space for your business and customers."
                        : "Set up a space for your own creator work."}
                  </span>
                  <span className="mt-auto flex items-center pt-5 text-sm font-semibold text-[#93C5FD]">
                    {choose.isPending && choose.variables?.choice === choice ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Continue{" "}
                    <ArrowRight className="ml-2 h-4 w-4 transition group-hover:translate-x-1" />
                  </span>
                </button>
              )
            )}
          </div>
        )}
        {loading && !hasRows && (
          <div className="mt-5 flex items-center gap-2 text-sm text-[#A8B4C9]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking your workspaces…
          </div>
        )}
        {error && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void trpcUtils.workspaces.summaries.invalidate()}
            className="mt-5 w-fit border-[#34445F] bg-transparent text-[#D7E3F8] hover:bg-[#101D32]"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        )}
        {choose.error && (
          <p role="alert" className="mt-4 text-sm text-rose-300">
            Your choice could not be saved: {choose.error.message}. Please
            retry; no workspace access was changed.
          </p>
        )}
      </div>
    </main>
  );
}

export function HeaderWorkspaceSwitcher({
  beforeNavigate,
}: { beforeNavigate?: () => Promise<boolean> } = {}) {
  const [location, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const summaries = trpc.workspaces.summaries.useQuery(undefined, {
    retry: false,
  });
  const add = trpc.workspaces.chooseSetup.useMutation({
    onSuccess: async (_, variables) => {
      await utils.workspaces.summaries.invalidate();
      const kind = variables.choice === "both" ? "creator" : variables.choice;
      setLocation(kind === "creator" ? "/creator" : "/");
    },
    onError: error =>
      toast.error(`Workspace setup could not be saved: ${error.message}`),
  });
  const rows = summaries.data ?? [];
  const currentKind = location.startsWith("/creator") ? "creator" : "business";
  const otherKind = currentKind === "creator" ? "business" : "creator";
  const other = rows.find(row => row.kind === otherKind);
  const hasBoth =
    rows.some(row => row.kind === "business") &&
    rows.some(row => row.kind === "creator");
  const switchTo = async (kind: "business" | "creator") => {
    if (beforeNavigate && !(await beforeNavigate())) return;
    setLocation(kind === "creator" ? "/creator" : "/");
  };
  const addOther = async () => {
    if (beforeNavigate && !(await beforeNavigate())) return;
    add.mutate({ choice: otherKind });
  };
  if (summaries.isLoading || summaries.isError) return null;
  const currentLabel = currentKind === "creator" ? "Creator" : "Business";
  return (
    <details className="group relative">
      <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg border border-[#D8E1EE] bg-white px-2.5 py-2 text-xs font-semibold text-[#344866] hover:bg-[#F6F8FC] sm:px-3">
        <span className="hidden sm:inline">{currentLabel}</span>
        <span className="sm:hidden">Space</span>
        <ChevronRight className="h-3.5 w-3.5 rotate-90 transition group-open:-rotate-90" />
      </summary>
      <div className="absolute right-0 top-full z-50 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-[#D8E1EE] bg-white p-1.5 shadow-xl">
        {rows.map(row => (
          <button
            key={row.id}
            type="button"
            onClick={event => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              void switchTo(row.kind);
            }}
            className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-[#293951] hover:bg-[#F1F5FA]"
          >
            <span className="min-w-0 break-words">
              {row.label || (row.kind === "creator" ? "Creator" : "Business")}
            </span>
            <span className="shrink-0 text-[10px] font-semibold text-[#718097]">
              {row.kind === currentKind
                ? "Current"
                : row.setupStatus === "completed"
                  ? "Open"
                  : "Continue setup"}
            </span>
          </button>
        ))}
        {!hasBoth && (
          <button
            type="button"
            disabled={add.isPending}
            onClick={() => void addOther()}
            className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-[#E7ECF3] px-3 py-2.5 text-left text-sm font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] disabled:opacity-50"
          >
            {add.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            Add {otherKind === "creator" ? "Creator" : "Business"}
          </button>
        )}
      </div>
    </details>
  );
}
