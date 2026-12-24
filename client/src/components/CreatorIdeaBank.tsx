import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
  title: string;
  objective: string;
  format: string;
  brief: string;
  status: IdeaStatus;
  revision: number;
  contentRevision: number;
  source: "manual" | "alternative";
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
  const manualRequest = useRef<{ payload: string; requestKey: string } | null>(
    null
  );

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
    ...(format === "all" ? {} : { format }),
    limit: 20,
    cursor,
  });
  const items = (list.data?.items ?? []) as IdeaBankRow[];
  const save = trpc.creator.ideaBank.save.useMutation();
  const update = trpc.creator.ideaBank.update.useMutation();
  const setStatusMutation = trpc.creator.ideaBank.setStatus.useMutation();
  const createKit = trpc.creator.createKit.useMutation();
  const isBusy =
    save.isPending ||
    update.isPending ||
    setStatusMutation.isPending ||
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

  const beginEdit = (idea: IdeaBankRow) => {
    if (idea.status !== "active" || !isSupported(idea.format, preferredFormats))
      return;
    setEditingId(idea.id);
    setEditingRevision(idea.revision);
    setEditConflict(false);
    setEditIdea({
      title: idea.title,
      objective: idea.objective,
      format: idea.format as IdeaFormat,
      brief: idea.brief,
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
    if (row.kitId !== null) {
      setLocation(`/creator/kit/${row.kitId}`);
      return;
    }
    if (row.status !== "active" || !isSupported(row.format, preferredFormats))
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
                placeholder="Search title, objective, brief"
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
                ? "Try a different search or clear the filters. Search covers saved titles, objectives, and briefs."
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
                const supported = isSupported(row.format, preferredFormats);
                const isEditing = editingId === row.id;
                return (
                  <article key={row.id} className={card}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                        {formatLabel(row.format)} ·{" "}
                        {row.source === "manual"
                          ? "Your idea"
                          : "Saved alternative"}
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
                    {isEditing ? (
                      <div className="mt-3 grid gap-3">
                        <label className="grid gap-1.5 text-sm font-medium">
                          Title{" "}
                          <Input
                            value={editIdea.title}
                            maxLength={300}
                            disabled={isBusy}
                            onChange={event =>
                              setIdeaField(
                                setEditIdea,
                                "title",
                                event.target.value
                              )
                            }
                          />
                        </label>
                        <label className="grid gap-1.5 text-sm font-medium">
                          Objective{" "}
                          <Input
                            value={editIdea.objective}
                            maxLength={100}
                            disabled={isBusy}
                            onChange={event =>
                              setIdeaField(
                                setEditIdea,
                                "objective",
                                event.target.value
                              )
                            }
                          />
                        </label>
                        <label className="grid gap-1.5 text-sm font-medium">
                          Brief{" "}
                          <Textarea
                            value={editIdea.brief}
                            maxLength={2000}
                            disabled={isBusy}
                            className="min-h-20 resize-y"
                            onChange={event =>
                              setIdeaField(
                                setEditIdea,
                                "brief",
                                event.target.value
                              )
                            }
                          />
                        </label>
                        <label className="grid gap-1.5 text-sm font-medium">
                          Format
                          <select
                            value={editIdea.format}
                            disabled={isBusy}
                            onChange={event =>
                              setIdeaField(
                                setEditIdea,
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
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingId(null);
                              setEditingRevision(null);
                              setEditConflict(false);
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
                      </div>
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
                        {!supported && (
                          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
                            This format is no longer in your preferred formats.
                            You can still read and archive this idea, and open
                            any kit already made from it. Restore and new kit
                            creation require a currently preferred format.
                          </p>
                        )}
                        <div className="mt-4 flex flex-wrap gap-2">
                          {row.kitId !== null ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void openOrCreateKit(row)}
                            >
                              <BookOpen className="h-4 w-4" /> Open kit
                            </Button>
                          ) : row.status === "active" && supported ? (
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
                              {supported && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => beginEdit(row)}
                                >
                                  Edit
                                </Button>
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
                              disabled={isBusy || !supported}
                              onClick={() => void changeStatus(row, "active")}
                            >
                              <RotateCcw className="h-4 w-4" /> Restore
                            </Button>
                          )}
                        </div>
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
                {list.data?.nextCursor != null && (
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
