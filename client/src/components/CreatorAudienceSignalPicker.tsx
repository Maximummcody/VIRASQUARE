import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, Loader2, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";

type SignalCategory =
  | "question"
  | "comment"
  | "poll"
  | "conversation"
  | "other";
type AudienceSignal = {
  id: number;
  summary: string;
  category: SignalCategory;
  observationDate: string | null;
  status: "active" | "archived";
  revision: number;
};
type SignalPage = { items: AudienceSignal[]; nextCursor: number | null };
const categories: Array<{ id: SignalCategory; label: string }> = [
  { id: "question", label: "Question" },
  { id: "comment", label: "Comment" },
  { id: "poll", label: "Poll" },
  { id: "conversation", label: "Conversation" },
  { id: "other", label: "Other" },
];

export function CreatorAudienceSignalPicker({
  selectedIds,
  onChange,
  disabled = false,
}: {
  selectedIds: number[];
  onChange: (ids: number[]) => void;
  disabled?: boolean;
}) {
  const [, setLocation] = useLocation();
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<SignalCategory | "all">("all");
  const [cursorStack, setCursorStack] = useState<Array<number | undefined>>([
    undefined,
  ]);
  const [selectedSummaries, setSelectedSummaries] = useState<
    Record<number, string>
  >({});
  const cursor = cursorStack[cursorStack.length - 1];

  useEffect(() => {
    const timer = setTimeout(
      () => setSearch(searchText.trim().slice(0, 200)),
      250
    );
    return () => clearTimeout(timer);
  }, [searchText]);
  useEffect(() => {
    setCursorStack([undefined]);
  }, [search, category]);

  const list = trpc.creator.audienceSignals.list.useQuery({
    status: "active",
    ...(search ? { search } : {}),
    ...(category === "all" ? {} : { category }),
    limit: 20,
    cursor,
  });
  const items = (list.data?.items ?? []) as unknown as AudienceSignal[];
  const page = list.data as SignalPage | undefined;
  const hasNextPage = page?.nextCursor != null;
  const uniqueSelected = Array.from(new Set(selectedIds));
  const hasFilters = Boolean(searchText || category !== "all");
  const clearFilters = () => {
    setSearchText("");
    setSearch("");
    setCategory("all");
  };
  const toggle = (row: AudienceSignal) => {
    if (disabled) return;
    if (uniqueSelected.includes(row.id)) {
      onChange(uniqueSelected.filter(id => id !== row.id));
      return;
    }
    if (uniqueSelected.length >= 3) return;
    onChange([...uniqueSelected, row.id]);
    setSelectedSummaries(current => ({ ...current, [row.id]: row.summary }));
  };

  return (
    <section className="mt-3 rounded-lg border border-[#C9D8F2] bg-[#F7FAFF] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#293951]">
            Optional audience notes
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-[#68778D]">
            Select up to three active summaries to include in this assessment.
            Selection is optional and does not generate anything by itself;
            these notes are not verified or representative audience research.
          </p>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-[#52627A]">
            If you ask ViraSquare to assess this thought, only the summaries you
            selected may be sent to the AI provider for that assessment. Signal
            IDs and notes are not saved with the resulting idea or kit.
          </p>
        </div>
        <Button
          type="button"
          variant="link"
          className="h-auto shrink-0 p-0 text-xs text-[#1D4ED8]"
          disabled={disabled}
          onClick={() => setLocation("/creator/signals")}
        >
          Manage signals
        </Button>
      </div>

      <p
        className="mt-3 text-xs font-semibold text-[#52627A]"
        aria-live="polite"
      >
        {uniqueSelected.length} of 3 selected
      </p>
      {uniqueSelected.length > 0 ? (
        <ul className="mt-2 grid gap-2">
          {uniqueSelected.map(id => (
            <li
              key={id}
              className="flex items-start justify-between gap-2 rounded-md border border-[#D8E1EE] bg-white p-2.5"
            >
              <p className="min-w-0 whitespace-pre-wrap break-words text-xs leading-5 text-[#293951]">
                {selectedSummaries[id] ?? `Selected signal #${id}`}
              </p>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7 shrink-0"
                aria-label={`Remove selected signal ${id}`}
                disabled={disabled}
                onClick={() =>
                  onChange(uniqueSelected.filter(value => value !== id))
                }
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-[#718097]">
          No signals selected. Your assessment can continue without them.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#718097]" />
          <Input
            value={searchText}
            maxLength={200}
            placeholder="Search active signals"
            className="h-9 bg-white pl-9"
            disabled={disabled}
            onChange={event => setSearchText(event.target.value.slice(0, 200))}
          />
        </label>
        <select
          aria-label="Filter active signals by category"
          value={category}
          disabled={disabled}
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
        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={clearFilters}
          >
            Clear filters
          </Button>
        )}
      </div>

      {list.isLoading ? (
        <p
          role="status"
          className="mt-3 flex items-center gap-2 text-xs text-[#718097]"
        >
          <Loader2 className="h-4 w-4 animate-spin" /> Loading active signals…
        </p>
      ) : list.isError ? (
        <div
          role="alert"
          className="mt-3 rounded-md border border-rose-200 bg-rose-50 p-3"
        >
          <p className="text-xs leading-5 text-rose-900">
            Signals could not be loaded: {list.error.message}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-2"
            onClick={() => void list.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-3 rounded-md border border-dashed border-[#D8E1EE] bg-white p-3">
          <p className="text-xs leading-5 text-[#68778D]">
            {hasFilters
              ? "No active signals match these filters."
              : "There are no active signals to select."}
          </p>
          {hasFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="mt-1"
              disabled={disabled}
              onClick={clearFilters}
            >
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="mt-3 grid gap-2">
            {items.map(row => {
              const selected = uniqueSelected.includes(row.id);
              const atLimit = uniqueSelected.length >= 3 && !selected;
              return (
                <button
                  key={row.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled || atLimit}
                  onClick={() => toggle(row)}
                  className={cn(
                    "rounded-md border p-3 text-left transition-colors",
                    selected
                      ? "border-[#2563EB] bg-[#EFF6FF]"
                      : "border-[#D8E1EE] bg-white hover:border-[#93B4E8]",
                    (disabled || atLimit) && "cursor-not-allowed opacity-60"
                  )}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                        {categories.find(item => item.id === row.category)
                          ?.label ?? "Other"}
                        {row.observationDate ? ` · ${row.observationDate}` : ""}
                      </span>
                      <span className="mt-1 block whitespace-pre-wrap break-words text-xs leading-5 text-[#293951]">
                        {row.summary}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold",
                        selected
                          ? "bg-[#173B79] text-white"
                          : "bg-[#F1F5FA] text-[#52627A]"
                      )}
                    >
                      {selected
                        ? "Selected"
                        : atLimit
                          ? "Limit reached"
                          : "Select"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cursorStack.length <= 1 || list.isFetching}
              onClick={() => setCursorStack(current => current.slice(0, -1))}
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </Button>
            {hasNextPage && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={list.isFetching}
                onClick={() =>
                  setCursorStack(current => [...current, page!.nextCursor!])
                }
              >
                Next <ChevronRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
