import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CreatorAudienceSignalPicker } from "@/components/CreatorAudienceSignalPicker";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  Archive,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

type IdeaFormat = "short_video_kit" | "carousel_kit";
type IdeaStatus = "active" | "archived";
type IdeaBankRow = {
  id: number;
  entryType?: "structured" | "raw_thought" | "developed";
  title: string | null;
  objective: string | null;
  format: string | null;
  brief: string | null;
  rawThought?: string | null;
  sourceIdeaId?: number | null;
  sourceIdeaRevision?: number | null;
  status: IdeaStatus;
  revision: number;
  contentRevision: number;
  source?: "manual" | "alternative" | "developed";
  createdAt: Date | string;
  updatedAt: Date | string;
  kitId: number | null;
  alreadySaved?: boolean;
};
type IdeaFields = {
  title: string;
  objective: string;
  format: IdeaFormat;
  brief: string;
};
type FormatFilter = "all" | IdeaFormat;
type DevelopResponse = {
  fit: "ready" | "needs_clarification" | "not_suitable";
  explanation: string;
  clarificationQuestion: string | null;
  ideas: IdeaFields[];
  selectionProofs: string[];
};

const formats: Array<{ id: IdeaFormat; label: string }> = [
  { id: "short_video_kit", label: "Short video" },
  { id: "carousel_kit", label: "Carousel" },
];
const emptyIdea: IdeaFields = {
  title: "",
  objective: "",
  format: "short_video_kit",
  brief: "",
};
const card = "rounded-xl border border-[#D8E1EE] bg-white p-4 sm:p-5";
function formatLabel(format: string) {
  return format === "carousel_kit" ? "Carousel" : "Short video";
}
function isSupported(format: string, preferredFormats: string[]) {
  return formats.some(
    item => item.id === format && preferredFormats.includes(item.id)
  );
}
function staleRevisionMessage(message: string) {
  return /revision|stale|conflict|changed/i.test(message);
}

export function CreatorIdeaBank({
  preferredFormats,
}: {
  preferredFormats: string[];
}) {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [status, setStatus] = useState<IdeaStatus>("active");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [format, setFormat] = useState<FormatFilter>("all");
  const [cursorStack, setCursorStack] = useState<Array<number | undefined>>([
    undefined,
  ]);
  const cursor = cursorStack[cursorStack.length - 1];
  const [newIdea, setNewIdea] = useState<IdeaFields>(() => ({
    ...emptyIdea,
    format:
      (preferredFormats.find(value =>
        formats.some(item => item.id === value)
      ) as IdeaFormat) ?? emptyIdea.format,
  }));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingRevision, setEditingRevision] = useState<number | null>(null);
  const [editConflict, setEditConflict] = useState(false);
  const [editIdea, setEditIdea] = useState<IdeaFields>(emptyIdea);
  const [thoughtText, setThoughtText] = useState("");
  const [editingThoughtId, setEditingThoughtId] = useState<number | null>(null);
  const [editingThoughtRevision, setEditingThoughtRevision] = useState<
    number | null
  >(null);
  const [editThought, setEditThought] = useState("");
  const [thoughtEditConflict, setThoughtEditConflict] = useState(false);
  const [developingThoughtId, setDevelopingThoughtId] = useState<number | null>(
    null
  );
  const [developFormat, setDevelopFormat] = useState<IdeaFormat | "">("");
  const [selectedSignalIds, setSelectedSignalIds] = useState<number[]>([]);
  const [developResult, setDevelopResult] = useState<{
    thoughtId: number;
    revision: number;
    format: IdeaFormat;
    signalIds: number[];
    response: DevelopResponse;
  } | null>(null);
  const [refinementPreview, setRefinementPreview] = useState<{
    ideaId: number;
    revision: number;
    idea: IdeaFields;
  } | null>(null);
  const manualRequest = useRef<{ payload: string; requestKey: string } | null>(
    null
  );
  const thoughtRequest = useRef<{ payload: string; requestKey: string } | null>(
    null
  );
  const selectionRequests = useRef(new Map<string, string>());

  useEffect(() => {
    const timer = setTimeout(
      () => setSearch(searchText.trim().slice(0, 200)),
      250
    );
    return () => clearTimeout(timer);
  }, [searchText]);
  useEffect(() => {
    setCursorStack([undefined]);
  }, [search, status, format]);
  useEffect(() => {
    if (isSupported(newIdea.format, preferredFormats)) return;
    const next = formats.find(item => preferredFormats.includes(item.id))?.id;
    if (next) setNewIdea(current => ({ ...current, format: next }));
  }, [preferredFormats, newIdea.format]);

  const list = trpc.creator.ideaBank.list.useQuery({
    status,
    ...(search ? { search } : {}),
    // The server's format filter is nullable-aware, but a raw-thought row
    // may share its chosen format only after development; exclude all raw rows
    // from specific-format requests consistently at the API boundary.
    ...(format === "all" ? {} : { format }),
    limit: 20,
    cursor,
  });
  const items = (list.data?.items ?? []) as IdeaBankRow[];
  const hasNextPage = list.data?.nextCursor != null;
  const save = trpc.creator.ideaBank.save.useMutation();
  const update = trpc.creator.ideaBank.update.useMutation();
  const setStatusMutation = trpc.creator.ideaBank.setStatus.useMutation();
  const saveThought = trpc.creator.ideaBank.saveThought.useMutation();
  const updateThought = trpc.creator.ideaBank.updateThought.useMutation();
  const develop = trpc.creator.ideaBank.develop.useMutation();
  const selectDeveloped = trpc.creator.ideaBank.selectDeveloped.useMutation();
  const refineDeveloped = trpc.creator.ideaBank.refineDeveloped.useMutation();
  const createKit = trpc.creator.createKit.useMutation();
  const isBusy =
    save.isPending ||
    update.isPending ||
    setStatusMutation.isPending ||
    saveThought.isPending ||
    updateThought.isPending ||
    develop.isPending ||
    selectDeveloped.isPending ||
    refineDeveloped.isPending ||
    createKit.isPending;

  const refreshList = async () => {
    await utils.creator.ideaBank.list.invalidate();
    await list.refetch();
  };
  const setIdeaField = <K extends keyof IdeaFields>(
    setter: React.Dispatch<React.SetStateAction<IdeaFields>>,
    key: K,
    value: IdeaFields[K]
  ) => setter(current => ({ ...current, [key]: value }));

  const submitNewIdea = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const idea = {
      title: newIdea.title.trim(),
      objective: newIdea.objective.trim(),
      format: newIdea.format,
      brief: newIdea.brief.trim(),
    };
    if (
      !idea.title ||
      !idea.objective ||
      !idea.brief ||
      !isSupported(idea.format, preferredFormats)
    ) {
      toast.error(
        "Complete the idea and choose one of your preferred formats."
      );
      return;
    }
    const payload = JSON.stringify(idea);
    try {
      if (!manualRequest.current || manualRequest.current.payload !== payload) {
        manualRequest.current = { payload, requestKey: crypto.randomUUID() };
      }
      const result = await save.mutateAsync({
        source: "manual",
        idea,
        requestKey: manualRequest.current.requestKey,
      });
      manualRequest.current = null;
      setNewIdea(current => ({ ...emptyIdea, format: current.format }));
      toast.success(
        result.status === "archived"
          ? "This idea was already saved and remains archived. Restore it when you’re ready."
          : result.alreadySaved
            ? "This idea is already saved in your active Idea Bank."
            : "Idea saved in your active Idea Bank."
      );
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      toast.error(`Idea could not be saved: ${message}`);
    }
  };

  const submitThought = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const thought = thoughtText.trim();
    if (!thought) {
      toast.error("Write a thought before saving it.");
      return;
    }
    const payload = thought;
    try {
      if (
        !thoughtRequest.current ||
        thoughtRequest.current.payload !== payload
      ) {
        thoughtRequest.current = {
          payload,
          requestKey: crypto.randomUUID(),
        };
      }
      await saveThought.mutateAsync({
        thought,
        requestKey: thoughtRequest.current.requestKey,
      });
      thoughtRequest.current = null;
      setThoughtText("");
      toast.success("Thought saved in your Idea Bank. Nothing was generated.");
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      toast.error(`Thought could not be saved: ${message}`);
    }
  };

  const beginThoughtEdit = (row: IdeaBankRow) => {
    if (row.entryType !== "raw_thought" || row.status !== "active") return;
    setEditingThoughtId(row.id);
    setEditingThoughtRevision(row.revision);
    setEditThought(row.rawThought ?? "");
    setThoughtEditConflict(false);
    setDevelopingThoughtId(null);
    setSelectedSignalIds([]);
    setDevelopResult(null);
  };

  const saveThoughtEdit = async (row: IdeaBankRow) => {
    const thought = editThought.trim();
    if (editingThoughtRevision === null || thoughtEditConflict) return;
    if (!thought) {
      toast.error("A thought cannot be empty.");
      return;
    }
    try {
      await updateThought.mutateAsync({
        ideaId: row.id,
        expectedRevision: editingThoughtRevision,
        thought,
      });
      setEditingThoughtId(null);
      setEditingThoughtRevision(null);
      setThoughtEditConflict(false);
      setDevelopResult(null);
      toast.success("Thought updated. Nothing was generated.");
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      const isConflict = staleRevisionMessage(message);
      if (isConflict) setThoughtEditConflict(true);
      toast.error(
        isConflict
          ? `This thought changed elsewhere. Refresh, then cancel and reopen it before editing the latest revision. (${message})`
          : `Thought could not be updated: ${message}`
      );
    }
  };

  const requestDevelopment = async (row: IdeaBankRow) => {
    if (row.entryType !== "raw_thought" || row.status !== "active") return;
    if (!developFormat || !isSupported(developFormat, preferredFormats)) {
      toast.error("Choose one of your currently preferred formats first.");
      return;
    }
    try {
      const response = (await develop.mutateAsync({
        ideaId: row.id,
        expectedRevision: row.revision,
        format: developFormat,
        ...(selectedSignalIds.length
          ? { signalIds: [...selectedSignalIds] }
          : {}),
      })) as DevelopResponse;
      setDevelopResult({
        thoughtId: row.id,
        revision: row.revision,
        format: developFormat,
        signalIds: [...selectedSignalIds],
        response,
      });
      toast.success("ViraSquare returned a development assessment.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      toast.error(
        staleRevisionMessage(message)
          ? `This thought changed before development. Refresh and review its latest version. (${message})`
          : `Thought could not be developed: ${message}`
      );
    }
  };

  const chooseDevelopedIdea = async (
    row: IdeaBankRow,
    idea: IdeaFields,
    index: number
  ) => {
    const result = developResult;
    if (
      !result ||
      result.thoughtId !== row.id ||
      result.revision !== row.revision
    ) {
      toast.error(
        "Refresh this thought and develop it again before selecting a direction."
      );
      return;
    }
    const key = `${row.id}:${result.revision}:${index}:${JSON.stringify(idea)}`;
    if (!selectionRequests.current.has(key)) {
      selectionRequests.current.set(key, crypto.randomUUID());
    }
    const requestKey = selectionRequests.current.get(key);
    if (!requestKey) {
      toast.error(
        "A selection request could not be prepared. Please try again."
      );
      return;
    }
    try {
      await selectDeveloped.mutateAsync({
        thoughtId: row.id,
        expectedRevision: result.revision,
        idea,
        requestKey,
        selectionProof: result.response.selectionProofs[index]!,
      });
      selectionRequests.current.delete(key);
      setDevelopResult(null);
      setDevelopingThoughtId(null);
      toast.success("Selected direction saved as a separate developed idea.");
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      toast.error(
        staleRevisionMessage(message)
          ? `This thought changed before the direction could be saved. Refresh and develop it again. (${message})`
          : `Direction could not be saved: ${message}`
      );
    }
  };

  const requestRefinement = async (row: IdeaBankRow) => {
    if (editingRevision === null || editConflict) return;
    const idea = {
      title: editIdea.title.trim(),
      objective: editIdea.objective.trim(),
      format: editIdea.format,
      brief: editIdea.brief.trim(),
    };
    if (
      !idea.title ||
      !idea.objective ||
      !idea.brief ||
      !isSupported(idea.format, preferredFormats)
    ) {
      toast.error(
        "Complete the edited idea and choose one of your preferred formats before requesting refinement."
      );
      return;
    }
    try {
      const result = (await refineDeveloped.mutateAsync({
        ideaId: row.id,
        expectedRevision: editingRevision,
        idea,
      })) as {
        idea?: IdeaFields;
        ideas?: IdeaFields[];
        fit?: DevelopResponse["fit"];
        explanation?: string;
      } & Partial<IdeaFields>;
      if (result.fit && result.fit !== "ready") {
        throw new Error(
          result.explanation ??
            "This direction needs more detail before it can be refined."
        );
      }
      const refined =
        result.idea ?? result.ideas?.[0] ?? (result as IdeaFields);
      if (
        !refined.title ||
        !refined.objective ||
        !refined.brief ||
        !refined.format
      ) {
        throw new Error(
          "The refinement response did not contain a complete idea."
        );
      }
      setRefinementPreview({
        ideaId: row.id,
        revision: editingRevision,
        idea: refined,
      });
      toast.success("Refinement preview is ready. Review it before saving.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      if (staleRevisionMessage(message)) setEditConflict(true);
      toast.error(
        staleRevisionMessage(message)
          ? `This idea changed before refinement. Refresh, then cancel and reopen it before continuing. (${message})`
          : `Refinement could not be prepared: ${message}`
      );
    }
  };

  const acceptRefinement = async (row: IdeaBankRow) => {
    const preview = refinementPreview;
    if (
      !preview ||
      preview.ideaId !== row.id ||
      editingRevision !== preview.revision ||
      editConflict
    ) {
      toast.error(
        "Reopen this idea and request a fresh refinement before saving."
      );
      return;
    }
    try {
      await update.mutateAsync({
        ideaId: row.id,
        expectedRevision: preview.revision,
        idea: preview.idea,
      });
      setEditingId(null);
      setEditingRevision(null);
      setEditConflict(false);
      setRefinementPreview(null);
      toast.success("Refinement saved as the updated idea.");
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      if (staleRevisionMessage(message)) setEditConflict(true);
      toast.error(
        staleRevisionMessage(message)
          ? `This idea changed before the refinement could be saved. Refresh, then cancel and reopen it. (${message})`
          : `Refinement could not be saved: ${message}`
      );
    }
  };

  const beginEdit = (idea: IdeaBankRow) => {
    if (
      idea.entryType === "raw_thought" ||
      idea.status !== "active" ||
      !idea.format ||
      !isSupported(idea.format, preferredFormats)
    )
      return;
    setRefinementPreview(null);
    setEditingId(idea.id);
    setEditingRevision(idea.revision);
    setEditConflict(false);
    setEditIdea({
      title: idea.title ?? "",
      objective: idea.objective ?? "",
      format: idea.format as IdeaFormat,
      brief: idea.brief ?? "",
    });
  };
  const saveEdit = async (row: IdeaBankRow) => {
    if (editingRevision === null || editConflict) return;
    const idea = {
      title: editIdea.title.trim(),
      objective: editIdea.objective.trim(),
      format: editIdea.format,
      brief: editIdea.brief.trim(),
    };
    if (
      !idea.title ||
      !idea.objective ||
      !idea.brief ||
      !isSupported(idea.format, preferredFormats)
    ) {
      toast.error(
        "Complete the idea and choose one of your preferred formats."
      );
      return;
    }
    try {
      await update.mutateAsync({
        ideaId: row.id,
        expectedRevision: editingRevision,
        idea,
      });
      setEditingId(null);
      setEditingRevision(null);
      setEditConflict(false);
      setRefinementPreview(null);
      toast.success("Idea updated. Existing kits keep their saved snapshots.");
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      const isConflict = staleRevisionMessage(message);
      if (isConflict) setEditConflict(true);
      toast.error(
        isConflict
          ? `This idea changed elsewhere. Your draft is still here, but cannot overwrite the newer revision. Refresh, then cancel and reopen the idea to review the latest version. (${message})`
          : `Idea could not be updated: ${message}`
      );
    }
  };

  const changeStatus = async (row: IdeaBankRow, next: IdeaStatus) => {
    try {
      await setStatusMutation.mutateAsync({
        ideaId: row.id,
        expectedRevision: row.revision,
        status: next,
      });
      toast.success(
        next === "archived"
          ? "Idea archived. Any kit remains available."
          : "Idea restored to your active bank."
      );
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      toast.error(
        staleRevisionMessage(message)
          ? `This idea changed elsewhere. Refresh to review the latest entry; your unsaved edits are still here. (${message})`
          : `Idea could not be ${next === "archived" ? "archived" : "restored"}: ${message}`
      );
    }
  };

  const openOrCreateKit = async (row: IdeaBankRow) => {
    if (row.entryType === "raw_thought") return;
    if (row.kitId !== null) {
      setLocation(`/creator/kit/${row.kitId}`);
      return;
    }
    if (
      row.status !== "active" ||
      !row.format ||
      !isSupported(row.format, preferredFormats)
    )
      return;
    try {
      const kit = await createKit.mutateAsync({
        source: "idea_bank",
        ideaId: row.id,
        expectedRevision: row.revision,
      });
      setLocation(`/creator/kit/${kit.id}`);
      await refreshList();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      toast.error(
        staleRevisionMessage(message)
          ? `This idea changed before a kit could be opened. Refresh and review it; no unsaved form content was lost. (${message})`
          : `Kit could not be opened: ${message}`
      );
    }
  };

  const clearFilters = () => {
    setSearchText("");
    setSearch("");
    setFormat("all");
  };
  const formatOptions = formats.filter(item =>
    preferredFormats.includes(item.id)
  );

  return (
    <>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
            CREATOR IDEA BANK
          </p>
          <h1 className="mt-1 font-serif text-3xl">Ideas you chose to keep</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#68778D]">
            Calendar is your planned creation days. This bank is for unscheduled
            ideas you save. Library keeps kits and their versions. Saving here
            never adds a Calendar task or creates a kit.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void refreshList()}
          disabled={list.isFetching}
        >
          <RefreshCw
            className={cn("h-4 w-4", list.isFetching && "animate-spin")}
          />{" "}
          Refresh
        </Button>
      </div>

      <form
        onSubmit={event => void submitThought(event)}
        className={cn(card, "mt-5 border-[#C9D8F2] bg-[#F7FAFF]")}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-serif text-xl">Capture a rough thought</h2>
            <p className="mt-1 text-sm text-[#68778D]">
              Save it in your own words first. Saving stores the thought only—
              nothing is generated, scheduled, or turned into a kit.
            </p>
          </div>
          <BookOpen className="h-5 w-5 text-[#2563EB]" />
        </div>
        <label className="mt-4 grid gap-1.5 text-sm font-medium text-[#293951]">
          Your thought
          <Textarea
            value={thoughtText}
            maxLength={4000}
            required
            disabled={isBusy}
            className="min-h-24 resize-y bg-white"
            placeholder="A phrase, observation, or idea you want to come back to…"
            onChange={event =>
              setThoughtText(event.target.value.slice(0, 4000))
            }
          />
        </label>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[#718097]">
            {thoughtText.length}/4,000 characters
          </p>
          <Button
            type="submit"
            className="bg-[#173B79]"
            disabled={isBusy || !thoughtText.trim()}
          >
            {saveThought.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}{" "}
            Save thought
          </Button>
        </div>
      </form>

      <form
        onSubmit={event => void submitNewIdea(event)}
        className={cn(card, "mt-5 bg-[#FBFCFE]")}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-serif text-xl">Add an idea</h2>
            <p className="mt-1 text-sm text-[#68778D]">
              A saved idea is not a Calendar plan or a kit. Nothing is generated
              when you save.
            </p>
          </div>
          <Plus className="h-5 w-5 text-[#2563EB]" />
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
            Title{" "}
            <Input
              value={newIdea.title}
              maxLength={300}
              required
              disabled={isBusy}
              onChange={event =>
                setIdeaField(setNewIdea, "title", event.target.value)
              }
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
            Objective{" "}
            <Input
              value={newIdea.objective}
              maxLength={100}
              required
              disabled={isBusy}
              onChange={event =>
                setIdeaField(setNewIdea, "objective", event.target.value)
              }
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-[#293951] md:col-span-2">
            Brief{" "}
            <Textarea
              value={newIdea.brief}
              maxLength={2000}
              required
              disabled={isBusy}
              className="min-h-20 resize-y"
              onChange={event =>
                setIdeaField(setNewIdea, "brief", event.target.value)
              }
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
            Format
            <select
              value={newIdea.format}
              disabled={isBusy || !formatOptions.length}
              onChange={event =>
                setIdeaField(
                  setNewIdea,
                  "format",
                  event.target.value as IdeaFormat
                )
              }
              className="h-9 rounded-md border border-[#D8E1EE] bg-white px-3 text-sm"
            >
              {formatOptions.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end justify-between gap-2">
            <p className="text-xs leading-5 text-[#718097]">
              Title up to 300 · objective 100 · brief 2,000 characters.
            </p>
            <Button
              type="submit"
              className="shrink-0 bg-[#173B79]"
              disabled={isBusy || !formatOptions.length}
            >
              {save.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}{" "}
              Save idea
            </Button>
          </div>
        </div>
        {!formatOptions.length && (
          <p className="mt-3 text-sm text-amber-900">
            Choose a supported preferred format in your Creator profile before
            adding new ideas.
          </p>
        )}
      </form>

      <section className="mt-6">
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Idea status"
        >
          {(["active", "archived"] as const).map(value => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={status === value}
              onClick={() => setStatus(value)}
              className={cn(
                "rounded-lg px-3 py-2 text-sm font-semibold",
                status === value
                  ? "bg-[#173B79] text-white"
                  : "border border-[#D8E1EE] bg-white text-[#52627A] hover:bg-[#F1F5FA]"
              )}
            >
              {value === "active" ? "Active" : "Archived"}
            </button>
          ))}
          <div className="ml-0 flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#718097]" />
              <Input
                value={searchText}
                maxLength={200}
                placeholder="Search thoughts, title, objective, brief"
                className="pl-9"
                onChange={event =>
                  setSearchText(event.target.value.slice(0, 200))
                }
              />
            </label>
            <select
              aria-label="Filter by format"
              value={format}
              onChange={event => setFormat(event.target.value as FormatFilter)}
              className="h-9 rounded-md border border-[#D8E1EE] bg-white px-3 text-sm"
            >
              <option value="all">All formats</option>
              {formats.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            {(searchText || format !== "all") && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearFilters}
              >
                <X className="h-4 w-4" /> Clear filters
              </Button>
            )}
          </div>
        </div>

        {list.isLoading ? (
          <div
            role="status"
            className="mt-5 flex items-center gap-2 text-sm text-[#718097]"
          >
            <Loader2 className="h-4 w-4 animate-spin" /> Loading your {status}{" "}
            ideas…
          </div>
        ) : list.isError ? (
          <section
            role="alert"
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4"
          >
            <h2 className="font-semibold text-rose-900">
              Your Idea Bank could not be loaded.
            </h2>
            <p className="mt-1 text-sm leading-6 text-rose-800">
              {list.error.message}
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-3"
              onClick={() => void list.refetch()}
            >
              <RefreshCw className="h-4 w-4" /> Try again
            </Button>
          </section>
        ) : items.length === 0 ? (
          <section className={cn(card, "mt-5 border-dashed bg-[#FBFCFE]")}>
            <h2 className="font-serif text-2xl">
              {search || format !== "all"
                ? "No ideas match these filters."
                : status === "archived"
                  ? "No archived ideas."
                  : "Your Idea Bank is empty."}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#68778D]">
              {search || format !== "all"
                ? "Try a different search or clear the filters. Search covers saved thoughts, titles, objectives, and briefs."
                : status === "archived"
                  ? "Ideas you archive stay here, and any kits made from them remain available."
                  : "Save an alternative explicitly or add your own idea above. Bank ideas stay unscheduled until you decide what to do next."}
            </p>
            {(search || format !== "all") && (
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                onClick={clearFilters}
              >
                Clear filters
              </Button>
            )}
          </section>
        ) : (
          <>
            {list.isFetching && (
              <p role="status" className="mt-3 text-xs text-[#718097]">
                Updating this page…
              </p>
            )}
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {items.map(row => {
                const isRawThought = row.entryType === "raw_thought";
                const isDeveloped = row.entryType === "developed";
                const supported =
                  !isRawThought &&
                  !!row.format &&
                  isSupported(row.format, preferredFormats);
                const isEditing = editingId === row.id;
                const isEditingThought = editingThoughtId === row.id;
                const isDevelopingThought = developingThoughtId === row.id;
                const rowDevelopResult =
                  developResult?.thoughtId === row.id &&
                  developResult.revision === row.revision &&
                  developFormat === developResult.format &&
                  developResult.signalIds.length === selectedSignalIds.length &&
                  developResult.signalIds.every(
                    (id, index) => id === selectedSignalIds[index]
                  )
                    ? developResult.response
                    : null;
                const rowRefinement =
                  refinementPreview?.ideaId === row.id &&
                  refinementPreview.revision === editingRevision
                    ? refinementPreview
                    : null;
                return (
                  <article key={row.id} className={card}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                        {isRawThought
                          ? "Raw thought · Your words"
                          : `${formatLabel(row.format ?? "")} · ${
                              isDeveloped
                                ? "Developed idea"
                                : row.source === "manual"
                                  ? "Your idea"
                                  : "Saved alternative"
                            }`}
                      </p>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-xs font-semibold",
                          row.status === "archived"
                            ? "bg-[#F1F5FA] text-[#52627A]"
                            : "bg-[#EAF7F0] text-[#17603A]"
                        )}
                      >
                        {row.status === "archived" ? "Archived" : "Active"}
                      </span>
                    </div>
                    {isEditingThought ? (
                      <div className="mt-3 grid gap-3">
                        <label className="grid gap-1.5 text-sm font-medium">
                          Your thought
                          <Textarea
                            value={editThought}
                            maxLength={4000}
                            disabled={isBusy}
                            className="min-h-24 resize-y"
                            onChange={event =>
                              setEditThought(event.target.value.slice(0, 4000))
                            }
                          />
                        </label>
                        <p className="text-xs text-[#718097]">
                          {editThought.length}/4,000 characters · saving does
                          not generate anything
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            className="bg-[#173B79]"
                            disabled={
                              isBusy ||
                              thoughtEditConflict ||
                              !editThought.trim()
                            }
                            onClick={() => void saveThoughtEdit(row)}
                          >
                            {updateThought.isPending ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : null}
                            Save thought
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingThoughtId(null);
                              setEditingThoughtRevision(null);
                              setThoughtEditConflict(false);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                        {thoughtEditConflict && (
                          <p
                            role="alert"
                            className="text-sm leading-5 text-amber-900"
                          >
                            This thought is based on an older revision. Refresh,
                            then cancel and reopen it.
                          </p>
                        )}
                      </div>
                    ) : isEditing ? (
                      <div className="mt-3 grid gap-3">
                        <label className="grid gap-1.5 text-sm font-medium">
                          Title{" "}
                          <Input
                            value={editIdea.title}
                            maxLength={300}
                            disabled={isBusy}
                            onChange={event => {
                              setIdeaField(
                                setEditIdea,
                                "title",
                                event.target.value
                              );
                              setRefinementPreview(null);
                            }}
                          />
                        </label>
                        <label className="grid gap-1.5 text-sm font-medium">
                          Objective{" "}
                          <Input
                            value={editIdea.objective}
                            maxLength={100}
                            disabled={isBusy}
                            onChange={event => {
                              setIdeaField(
                                setEditIdea,
                                "objective",
                                event.target.value
                              );
                              setRefinementPreview(null);
                            }}
                          />
                        </label>
                        <label className="grid gap-1.5 text-sm font-medium">
                          Brief{" "}
                          <Textarea
                            value={editIdea.brief}
                            maxLength={2000}
                            disabled={isBusy}
                            className="min-h-20 resize-y"
                            onChange={event => {
                              setIdeaField(
                                setEditIdea,
                                "brief",
                                event.target.value
                              );
                              setRefinementPreview(null);
                            }}
                          />
                        </label>
                        <label className="grid gap-1.5 text-sm font-medium">
                          Format
                          <select
                            value={editIdea.format}
                            disabled={isBusy}
                            onChange={event => {
                              setIdeaField(
                                setEditIdea,
                                "format",
                                event.target.value as IdeaFormat
                              );
                              setRefinementPreview(null);
                            }}
                            className="h-9 rounded-md border border-[#D8E1EE] bg-white px-3 text-sm"
                          >
                            {formatOptions.map(item => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            className="bg-[#173B79]"
                            disabled={isBusy || editConflict}
                            onClick={() => void saveEdit(row)}
                          >
                            {update.isPending ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : null}
                            Save changes
                          </Button>
                          {isDeveloped && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy || editConflict}
                              onClick={() => void requestRefinement(row)}
                            >
                              {refineDeveloped.isPending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Sparkles className="h-4 w-4" />
                              )}{" "}
                              Update with ViraSquare
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingId(null);
                              setEditingRevision(null);
                              setEditConflict(false);
                              setRefinementPreview(null);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                        {editConflict && (
                          <p
                            role="alert"
                            className="text-sm leading-5 text-amber-900"
                          >
                            This draft is based on an older revision. Refresh
                            the list, then cancel and reopen this idea before
                            editing the latest saved version.
                          </p>
                        )}
                        {isDeveloped && rowRefinement && (
                          <section className="rounded-lg border border-[#C9D8F2] bg-[#F7FAFF] p-3">
                            <p className="text-xs font-bold uppercase tracking-wide text-[#2563EB]">
                              Refinement preview · not saved
                            </p>
                            <h3 className="mt-2 font-serif text-lg">
                              {rowRefinement.idea.title}
                            </h3>
                            <p className="mt-1 text-sm font-medium text-[#52627A]">
                              {rowRefinement.idea.objective} ·{" "}
                              {formatLabel(rowRefinement.idea.format)}
                            </p>
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#68778D]">
                              {rowRefinement.idea.brief}
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              className="mt-3 bg-[#173B79]"
                              disabled={isBusy || editConflict}
                              onClick={() => void acceptRefinement(row)}
                            >
                              Use this refinement
                            </Button>
                          </section>
                        )}
                      </div>
                    ) : (
                      <>
                        {isRawThought ? (
                          <>
                            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#293951]">
                              {row.rawThought}
                            </p>
                            {rowDevelopResult && (
                              <section className="mt-4 rounded-lg border border-[#C9D8F2] bg-[#F7FAFF] p-3">
                                <p className="text-xs font-bold uppercase tracking-wide text-[#2563EB]">
                                  ViraSquare assessment ·{" "}
                                  {rowDevelopResult.fit.replaceAll("_", " ")}
                                </p>
                                <p className="mt-2 text-sm leading-6 text-[#293951]">
                                  {rowDevelopResult.explanation}
                                </p>
                                {rowDevelopResult.clarificationQuestion && (
                                  <p className="mt-2 rounded-md bg-white px-3 py-2 text-sm leading-5 text-[#52627A]">
                                    {rowDevelopResult.clarificationQuestion}
                                  </p>
                                )}
                                {rowDevelopResult.ideas.length > 0 && (
                                  <div className="mt-3 grid gap-2">
                                    {rowDevelopResult.ideas.map(
                                      (suggestion, index) => (
                                        <article
                                          key={`${suggestion.title}-${index}`}
                                          className="rounded-md border border-[#D8E1EE] bg-white p-3"
                                        >
                                          <h3 className="font-serif text-lg">
                                            {suggestion.title}
                                          </h3>
                                          <p className="mt-1 text-xs font-medium text-[#52627A]">
                                            {suggestion.objective} ·{" "}
                                            {formatLabel(suggestion.format)}
                                          </p>
                                          <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-[#68778D]">
                                            {suggestion.brief}
                                          </p>
                                          <Button
                                            type="button"
                                            size="sm"
                                            className="mt-3 bg-[#173B79]"
                                            disabled={
                                              isBusy ||
                                              rowDevelopResult.fit !== "ready"
                                            }
                                            onClick={() =>
                                              void chooseDevelopedIdea(
                                                row,
                                                suggestion,
                                                index
                                              )
                                            }
                                          >
                                            Select this direction
                                          </Button>
                                        </article>
                                      )
                                    )}
                                  </div>
                                )}
                                <p className="mt-3 text-xs leading-5 text-[#718097]">
                                  Directions stay here temporarily until you
                                  select one. This assessment uses your saved
                                  thought and Creator profile only; it is not
                                  audience research.
                                </p>
                              </section>
                            )}
                          </>
                        ) : (
                          <>
                            <h2 className="mt-2 break-words font-serif text-xl leading-snug">
                              {row.title}
                            </h2>
                            <p className="mt-2 text-sm font-medium text-[#52627A]">
                              {row.objective}
                            </p>
                            <p className="mt-2 break-words text-sm leading-6 text-[#68778D]">
                              {row.brief}
                            </p>
                            {isDeveloped && row.sourceIdeaId != null && (
                              <p className="mt-2 text-xs text-[#718097]">
                                Developed from thought #{row.sourceIdeaId} at
                                revision {row.sourceIdeaRevision}.
                              </p>
                            )}
                          </>
                        )}
                        {!isRawThought && !supported && (
                          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
                            This format is no longer in your preferred formats.
                            You can still read and archive this idea, and open
                            any kit already made from it. Restore and new kit
                            creation require a currently preferred format.
                          </p>
                        )}
                        <div className="mt-4 flex flex-wrap gap-2">
                          {!isRawThought && row.kitId !== null ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void openOrCreateKit(row)}
                            >
                              <BookOpen className="h-4 w-4" /> Open kit
                            </Button>
                          ) : !isRawThought &&
                            row.status === "active" &&
                            supported ? (
                            <Button
                              type="button"
                              size="sm"
                              className="bg-[#173B79]"
                              disabled={isBusy}
                              onClick={() => void openOrCreateKit(row)}
                            >
                              {createKit.isPending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Sparkles className="h-4 w-4" />
                              )}{" "}
                              Create kit
                            </Button>
                          ) : null}
                          {row.status === "active" ? (
                            <>
                              {isRawThought ? (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy}
                                    onClick={() => beginThoughtEdit(row)}
                                  >
                                    Edit thought
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy || !formatOptions.length}
                                    onClick={() => {
                                      setDevelopingThoughtId(current =>
                                        current === row.id ? null : row.id
                                      );
                                      setSelectedSignalIds([]);
                                      setDevelopResult(null);
                                      setDevelopFormat(
                                        formatOptions[0]?.id ?? ""
                                      );
                                    }}
                                  >
                                    <Sparkles className="h-4 w-4" /> Develop
                                    with ViraSquare
                                  </Button>
                                </>
                              ) : (
                                supported && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy}
                                    onClick={() => beginEdit(row)}
                                  >
                                    Edit
                                  </Button>
                                )
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isBusy}
                                onClick={() =>
                                  void changeStatus(row, "archived")
                                }
                              >
                                <Archive className="h-4 w-4" /> Archive
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy || (!isRawThought && !supported)}
                              onClick={() => void changeStatus(row, "active")}
                            >
                              <RotateCcw className="h-4 w-4" /> Restore
                            </Button>
                          )}
                        </div>
                        {isRawThought && isDevelopingThought && (
                          <div className="mt-3 rounded-lg border border-[#D8E1EE] bg-[#FBFCFE] p-3">
                            <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
                              Choose an output format
                              <select
                                value={developFormat}
                                disabled={isBusy || !formatOptions.length}
                                onChange={event => {
                                  setDevelopFormat(
                                    event.target.value as IdeaFormat | ""
                                  );
                                  setDevelopResult(null);
                                }}
                                className="h-9 rounded-md border border-[#D8E1EE] bg-white px-3 text-sm"
                              >
                                <option value="" disabled>
                                  Select a preferred format
                                </option>
                                {formatOptions.map(item => (
                                  <option key={item.id} value={item.id}>
                                    {item.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <CreatorAudienceSignalPicker
                              selectedIds={selectedSignalIds}
                              disabled={isBusy}
                              onChange={ids => {
                                if (
                                  ids.length !== selectedSignalIds.length ||
                                  ids.some(
                                    (id, index) =>
                                      id !== selectedSignalIds[index]
                                  )
                                ) {
                                  setSelectedSignalIds(ids);
                                  setDevelopResult(null);
                                }
                              }}
                            />
                            <div className="mt-3 flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                className="bg-[#173B79]"
                                disabled={
                                  isBusy ||
                                  !developFormat ||
                                  !isSupported(developFormat, preferredFormats)
                                }
                                onClick={() => void requestDevelopment(row)}
                              >
                                {develop.isPending ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Sparkles className="h-4 w-4" />
                                )}{" "}
                                Assess thought
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isBusy}
                                onClick={() => {
                                  setDevelopingThoughtId(null);
                                  setSelectedSignalIds([]);
                                  setDevelopResult(null);
                                }}
                              >
                                Close
                              </Button>
                            </div>
                            <p className="mt-2 text-xs leading-5 text-[#718097]">
                              Nothing happens until you ask for an assessment.
                              This creates no kit or Calendar task.
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#718097]">
                Showing up to 20 {status} ideas · no permanent deletion
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    cursorStack.length <= 1 || list.isFetching || isBusy
                  }
                  onClick={() =>
                    setCursorStack(current => current.slice(0, -1))
                  }
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </Button>
                {hasNextPage && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={list.isFetching || isBusy}
                    onClick={() =>
                      setCursorStack(current => [
                        ...current,
                        list.data!.nextCursor!,
                      ])
                    }
                  >
                    Next <ChevronRight className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
