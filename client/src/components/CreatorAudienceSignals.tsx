import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

type SignalCategory =
  | "question"
  | "comment"
  | "poll"
  | "conversation"
  | "other";
type SignalStatus = "active" | "archived";
type AudienceSignal = {
  id: number;
  workspaceId: number;
  summary: string;
  category: SignalCategory;
  observationDate: string | null;
  status: SignalStatus;
  revision: number;
  createdAt: Date | string;
  updatedAt: Date | string;
};
type SignalDraft = {
  summary: string;
  category: SignalCategory;
  observationDate: string;
};
type SignalPage = { items: AudienceSignal[]; nextCursor: number | null };

const categories: Array<{ id: SignalCategory; label: string }> = [
  { id: "question", label: "Question" },
  { id: "comment", label: "Comment" },
  { id: "poll", label: "Poll" },
  { id: "conversation", label: "Conversation" },
  { id: "other", label: "Other" },
];
const card = "rounded-xl border border-[#D8E1EE] bg-white p-4 sm:p-5";
const emptyDraft: SignalDraft = {
  summary: "",
  category: "question",
  observationDate: "",
};
function staleRevisionMessage(message: string) {
  return /revision|stale|conflict|changed/i.test(message);
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Please try again.";
}

export function CreatorAudienceSignals() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [status, setStatus] = useState<SignalStatus>("active");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<SignalCategory | "all">("all");
  const [cursorStack, setCursorStack] = useState<Array<number | undefined>>([
    undefined,
  ]);
  const cursor = cursorStack[cursorStack.length - 1];
  const [draft, setDraft] = useState<SignalDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingRevision, setEditingRevision] = useState<number | null>(null);
  const [editConflict, setEditConflict] = useState(false);
  const [editDraft, setEditDraft] = useState<SignalDraft>(emptyDraft);
  const [pendingDelete, setPendingDelete] = useState<AudienceSignal | null>(
    null
  );
  const saveRequest = useRef<{ payload: string; requestKey: string } | null>(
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
  }, [search, status, category]);

  const list = trpc.creator.audienceSignals.list.useQuery({
    status,
    ...(search ? { search } : {}),
    ...(category === "all" ? {} : { category }),
    limit: 20,
    cursor,
  });
  const items = (list.data?.items ?? []) as unknown as AudienceSignal[];
  const page = list.data as SignalPage | undefined;
  const save = trpc.creator.audienceSignals.save.useMutation();
  const update = trpc.creator.audienceSignals.update.useMutation();
  const setStatusMutation =
    trpc.creator.audienceSignals.setStatus.useMutation();
  const remove = trpc.creator.audienceSignals.delete.useMutation();
  const isBusy =
    save.isPending ||
    update.isPending ||
    setStatusMutation.isPending ||
    remove.isPending;

  const refreshList = async () => {
    await utils.creator.audienceSignals.list.invalidate();
    await list.refetch();
  };
  const clearFilters = () => {
    setSearchText("");
    setSearch("");
    setCategory("all");
  };
  const setDraftField = <K extends keyof SignalDraft>(
    setter: React.Dispatch<React.SetStateAction<SignalDraft>>,
    key: K,
    value: SignalDraft[K]
  ) => setter(current => ({ ...current, [key]: value }));
  const toPayload = (value: SignalDraft) => ({
    summary: value.summary.trim(),
    category: value.category,
    observationDate: value.observationDate || null,
  });
  const submitNew = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload = toPayload(draft);
    if (!payload.summary) {
      toast.error("Write a short summary before saving.");
      return;
    }
    const keyPayload = JSON.stringify(payload);
    if (!saveRequest.current || saveRequest.current.payload !== keyPayload) {
      saveRequest.current = {
        payload: keyPayload,
        requestKey: crypto.randomUUID(),
      };
    }
    try {
      const result = await save.mutateAsync({
        ...payload,
        requestKey: saveRequest.current.requestKey,
      });
      saveRequest.current = null;
      setDraft(emptyDraft);
      const saved = result as { alreadySaved?: boolean };
      toast.success(
        saved.alreadySaved
          ? "This signal is already saved in your Audience Signals."
          : "Audience signal saved. Nothing was generated."
      );
      await refreshList();
    } catch (error) {
      toast.error(`Signal could not be saved: ${errorMessage(error)}`);
    }
  };
  const beginEdit = (row: AudienceSignal) => {
    if (row.status !== "active") return;
    setEditingId(row.id);
    setEditingRevision(row.revision);
    setEditConflict(false);
    setEditDraft({
      summary: row.summary,
      category: row.category,
      observationDate: row.observationDate ?? "",
    });
  };
  const saveEdit = async (row: AudienceSignal) => {
    if (editingRevision === null || editConflict) return;
    const payload = toPayload(editDraft);
    if (!payload.summary) {
      toast.error("A signal summary cannot be empty.");
      return;
    }
    try {
      await update.mutateAsync({
        signalId: row.id,
        expectedRevision: editingRevision,
        ...payload,
      });
      setEditingId(null);
      setEditingRevision(null);
      setEditConflict(false);
      toast.success("Audience signal updated.");
      await refreshList();
    } catch (error) {
      const message = errorMessage(error);
      const conflict = staleRevisionMessage(message);
      if (conflict) setEditConflict(true);
      toast.error(
        conflict
          ? `This signal changed elsewhere. Refresh, then cancel and reopen it before editing the latest revision. (${message})`
          : `Signal could not be updated: ${message}`
      );
    }
  };
  const changeStatus = async (row: AudienceSignal, next: SignalStatus) => {
    try {
      await setStatusMutation.mutateAsync({
        signalId: row.id,
        expectedRevision: row.revision,
        status: next,
      });
      toast.success(
        next === "archived"
          ? "Signal archived. Existing content stays as it is."
          : "Signal restored to your active list."
      );
      await refreshList();
    } catch (error) {
      const message = errorMessage(error);
      toast.error(
        staleRevisionMessage(message)
          ? `This signal changed elsewhere. Refresh to review the latest entry. (${message})`
          : `Signal could not be ${next === "archived" ? "archived" : "restored"}: ${message}`
      );
    }
  };
  const permanentlyDelete = async () => {
    const row = pendingDelete;
    if (!row) return;
    try {
      await remove.mutateAsync({
        signalId: row.id,
        expectedRevision: row.revision,
        confirm: true,
      });
      setPendingDelete(null);
      if (editingId === row.id) {
        setEditingId(null);
        setEditingRevision(null);
        setEditConflict(false);
      }
      toast.success(
        "Signal permanently deleted. Existing ideas, kits, and versions were not changed."
      );
      await refreshList();
    } catch (error) {
      const message = errorMessage(error);
      toast.error(
        staleRevisionMessage(message)
          ? `This signal changed before deletion. Refresh and review the latest entry. (${message})`
          : `Signal could not be deleted: ${message}`
      );
    }
  };

  return (
    <>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
            CREATOR AUDIENCE SIGNALS
          </p>
          <h1 className="mt-1 font-serif text-3xl">Notes from your audience</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#68778D]">
            Keep short summaries of questions or feedback you noticed. This is
            optional note-taking—not audience research, automatic collection, or
            proof of what people think.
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

      <aside className="mt-5 rounded-xl border border-[#C9D8F2] bg-[#F7FAFF] p-4">
        <h2 className="text-sm font-semibold text-[#293951]">
          Summarize, don’t copy
        </h2>
        <p className="mt-1 text-sm leading-6 text-[#52627A]">
          Write your own brief summary. Do not paste conversations or include
          names, usernames, @handles, profile links, contact details,
          attachments, or other identifying information. The form checks for
          some patterns, but cannot detect every identifier.
        </p>
      </aside>

      <form
        onSubmit={event => void submitNew(event)}
        className={cn(card, "mt-4")}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-serif text-xl">Add a signal</h2>
            <p className="mt-1 text-sm text-[#68778D]">
              Saving, editing, archiving, and deleting notes never calls AI or
              collects social data.
            </p>
          </div>
          <Plus className="h-5 w-5 text-[#2563EB]" />
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium text-[#293951] sm:col-span-2">
            Your one-paragraph summary
            <Textarea
              value={draft.summary}
              maxLength={600}
              required
              disabled={isBusy}
              className="min-h-20 resize-y bg-white"
              placeholder="In your own words, what question or feedback did you notice?"
              onChange={event =>
                setDraftField(
                  setDraft,
                  "summary",
                  event.target.value.slice(0, 600)
                )
              }
            />
            <span className="text-xs font-normal text-[#718097]">
              {draft.summary.length}/600 characters · one paragraph
            </span>
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
            Source category
            <select
              value={draft.category}
              disabled={isBusy}
              onChange={event =>
                setDraftField(
                  setDraft,
                  "category",
                  event.target.value as SignalCategory
                )
              }
              className="h-9 rounded-md border border-[#D8E1EE] bg-white px-3 text-sm"
            >
              {categories.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
            Observation date{" "}
            <span className="font-normal text-[#718097]">(optional)</span>
            <Input
              type="date"
              value={draft.observationDate}
              disabled={isBusy}
              onChange={event =>
                setDraftField(setDraft, "observationDate", event.target.value)
              }
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-2xl text-xs leading-5 text-[#718097]">
            Only an active note you explicitly select during thought development
            can inform that assessment. A few notes are not verified or
            representative audience research.
          </p>
          <Button
            type="submit"
            className="shrink-0 bg-[#173B79]"
            disabled={isBusy || !draft.summary.trim()}
          >
            {save.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}{" "}
            Save signal
          </Button>
        </div>
      </form>

      <section className="mt-6">
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Audience signal status"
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
                placeholder="Search signal summaries"
                className="pl-9"
                onChange={event =>
                  setSearchText(event.target.value.slice(0, 200))
                }
              />
            </label>
            <select
              aria-label="Filter by source category"
              value={category}
              onChange={event =>
                setCategory(event.target.value as SignalCategory | "all")
              }
              className="h-9 rounded-md border border-[#D8E1EE] bg-white px-3 text-sm"
            >
              <option value="all">All categories</option>
              {categories.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            {(searchText || category !== "all") && (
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
            signals…
          </div>
        ) : list.isError ? (
          <section
            role="alert"
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4"
          >
            <h2 className="font-semibold text-rose-900">
              Your Audience Signals could not be loaded.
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
              {search || category !== "all"
                ? "No signals match these filters."
                : status === "archived"
                  ? "No archived signals."
                  : "No signals saved yet."}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#68778D]">
              {search || category !== "all"
                ? "Try a different search or clear the filters. Search checks the literal summary text."
                : status === "archived"
                  ? "Archived notes stay here until you restore or permanently delete them."
                  : "Add a brief summary above when you have a useful audience question or feedback note. This is always optional."}
            </p>
            {(search || category !== "all") && (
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
                const isEditing = editingId === row.id;
                return (
                  <article key={row.id} className={card}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                        {categories.find(item => item.id === row.category)
                          ?.label ?? "Other"}
                        {row.observationDate ? ` · ${row.observationDate}` : ""}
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
                        <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
                          Summary
                          <Textarea
                            value={editDraft.summary}
                            maxLength={600}
                            disabled={isBusy}
                            className="min-h-20 resize-y"
                            onChange={event =>
                              setDraftField(
                                setEditDraft,
                                "summary",
                                event.target.value.slice(0, 600)
                              )
                            }
                          />
                          <span className="text-xs font-normal text-[#718097]">
                            {editDraft.summary.length}/600 characters
                          </span>
                        </label>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
                            Category
                            <select
                              value={editDraft.category}
                              disabled={isBusy}
                              onChange={event =>
                                setDraftField(
                                  setEditDraft,
                                  "category",
                                  event.target.value as SignalCategory
                                )
                              }
                              className="h-9 rounded-md border border-[#D8E1EE] bg-white px-3 text-sm"
                            >
                              {categories.map(item => (
                                <option key={item.id} value={item.id}>
                                  {item.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
                            Observation date{" "}
                            <span className="font-normal text-[#718097]">
                              (optional)
                            </span>
                            <Input
                              type="date"
                              value={editDraft.observationDate}
                              disabled={isBusy}
                              onChange={event =>
                                setDraftField(
                                  setEditDraft,
                                  "observationDate",
                                  event.target.value
                                )
                              }
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            className="bg-[#173B79]"
                            disabled={
                              isBusy ||
                              editConflict ||
                              !editDraft.summary.trim()
                            }
                            onClick={() => void saveEdit(row)}
                          >
                            {update.isPending ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : null}{" "}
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
                            the list, then cancel and reopen the signal before
                            editing the latest saved version.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#293951]">
                        {row.summary}
                      </p>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {row.status === "active" && !isEditing && (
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
                      {row.status === "active" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void changeStatus(row, "archived")}
                        >
                          <Archive className="h-4 w-4" /> Archive
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void changeStatus(row, "active")}
                        >
                          <RotateCcw className="h-4 w-4" /> Restore
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-rose-200 text-rose-800 hover:bg-rose-50"
                        disabled={isBusy}
                        onClick={() => setPendingDelete(row)}
                      >
                        <Trash2 className="h-4 w-4" /> Delete permanently
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#718097]">
                Showing up to 20 {status} signals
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
                {page?.nextCursor != null && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={list.isFetching || isBusy}
                    onClick={() =>
                      setCursorStack(current => [...current, page.nextCursor!])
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

      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={open => {
          if (!open && !remove.isPending) setPendingDelete(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl border-[#D8E1EE] bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif text-xl">
              Permanently delete this signal?
            </AlertDialogTitle>
            <AlertDialogDescription className="leading-6">
              This removes the saved note so it cannot be selected for future
              development. It will not erase or change ideas, kits, or versions
              already created. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingDelete && (
            <p className="rounded-lg bg-[#F4F7FC] p-3 text-sm leading-5 text-[#52627A]">
              “{pendingDelete.summary}”
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>
              Keep signal
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-700 hover:bg-rose-800"
              disabled={remove.isPending}
              onClick={event => {
                event.preventDefault();
                void permanentlyDelete();
              }}
            >
              {remove.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              Delete permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="mt-5 flex flex-wrap items-center gap-2 text-sm text-[#52627A]">
        <span>Manage your notes any time.</span>
        <Button
          type="button"
          variant="link"
          className="h-auto p-0 text-[#1D4ED8]"
          onClick={() => setLocation("/creator/ideas")}
        >
          Open Idea Bank
        </Button>
      </div>
    </>
  );
}
