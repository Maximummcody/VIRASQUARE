import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  Lightbulb,
  Loader2,
  RefreshCw,
  Sparkles,
  Target,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { ViraSquareLogo } from "@/components/ViraSquareLogo";
import { HeaderWorkspaceSwitcher } from "@/components/WorkspaceSelector";
import { CreatorKits } from "@/components/CreatorKits";
import { CreatorIdeaBank } from "@/components/CreatorIdeaBank";
import { CreatorAudienceSignals } from "@/components/CreatorAudienceSignals";
import type {
  creatorFormatValues,
  creatorShowUpModeValues,
} from "../../../drizzle/schema";

type Draft = {
  niche: string;
  intendedAudience: string;
  creatorGoal: string;
  showUpModes: Array<(typeof creatorShowUpModeValues)[number]>;
  preferredFormats: Array<(typeof creatorFormatValues)[number]>;
  creationDays: number[];
  weeklyContentGoal: number;
  weeklyPublishingGoal: number;
  platformPreferences: string[];
  languagePreference: string;
  styleNotes: string;
};
const emptyDraft: Draft = {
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
const showModes: Array<{
  id: (typeof creatorShowUpModeValues)[number];
  label: string;
}> = [
  { id: "on_camera", label: "On camera" },
  { id: "voiceover_faceless", label: "Voiceover, off camera" },
  { id: "hands_on", label: "Hands-on / point of view" },
  { id: "screen_based", label: "Screen-based" },
  { id: "text_led", label: "Text-led" },
  { id: "undecided", label: "I’m still deciding" },
];
const formats: Array<{
  id: (typeof creatorFormatValues)[number];
  label: string;
}> = [
  { id: "short_video_kit", label: "Short video" },
  { id: "carousel_kit", label: "Carousel" },
];
const weekdays = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 7, label: "Sun" },
];
const platforms = ["Instagram", "TikTok", "YouTube", "LinkedIn", "Other"];
function mondayOf(date = new Date()) {
  const result = new Date(date);
  result.setHours(12, 0, 0, 0);
  const day = result.getDay();
  result.setDate(result.getDate() + (day === 0 ? -6 : 1 - day));
  return localISO(result);
}
function localISO(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function moveWeek(week: string, offset: number) {
  const date = new Date(`${week}T12:00:00`);
  date.setDate(date.getDate() + 7 * offset);
  return localISO(date);
}
function shortDate(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00`));
}
function toDraft(profile: any): Draft {
  return {
    ...emptyDraft,
    niche: profile.niche || "",
    intendedAudience: profile.intendedAudience || "",
    creatorGoal: profile.creatorGoal || "",
    showUpModes: profile.showUpModes || [],
    preferredFormats: profile.preferredFormats || [],
    creationDays: profile.creationDays || [],
    weeklyContentGoal: profile.weeklyContentGoal ?? 3,
    weeklyPublishingGoal: profile.weeklyPublishingGoal ?? 0,
    platformPreferences: profile.platformPreferences || [],
    languagePreference: profile.languagePreference || "",
    styleNotes: profile.styleNotes || "",
  };
}
function toInput(draft: Draft) {
  return {
    ...draft,
    languagePreference: draft.languagePreference.trim() || null,
    styleNotes: draft.styleNotes.trim() || null,
    platformPreferences: draft.platformPreferences,
  };
}
function Pill({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-2 text-sm font-medium transition",
        active
          ? "border-[#3B82F6] bg-[#DBEAFE] text-[#173B79]"
          : "border-[#D8E1EE] bg-white text-[#596579] hover:border-[#93B4E8]"
      )}
    >
      {active && <Check className="mr-1.5 inline h-3.5 w-3.5" />}
      {children}
    </button>
  );
}
function Counter({
  label,
  value,
  min,
  max,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-[#D8E1EE] bg-white p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#15243B]">{label}</p>
          {hint && (
            <p className="mt-1 text-xs leading-5 text-[#718097]">{hint}</p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={`Decrease ${label}`}
            disabled={value <= min}
            onClick={() => onChange(Math.max(min, value - 1))}
            className="grid h-8 w-8 place-items-center rounded-lg border border-[#D8E1EE] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-8 text-center text-sm font-bold tabular-nums text-[#15243B]">
            {value}
          </span>
          <button
            type="button"
            aria-label={`Increase ${label}`}
            disabled={value >= max}
            onClick={() => onChange(Math.min(max, value + 1))}
            className="grid h-8 w-8 place-items-center rounded-lg border border-[#D8E1EE] disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label className="text-sm font-semibold text-[#293951]">{label}</Label>
      {children}
    </div>
  );
}

function CreatorKitAction({ ideaId }: { ideaId: number }) {
  const [, setLocation] = useLocation();
  const createKit = trpc.creator.createKit.useMutation({
    onError: error => toast.error(`Kit could not be opened: ${error.message}`),
  });
  const openKit = async () => {
    try {
      const kit = await createKit.mutateAsync({ source: "calendar", ideaId });
      setLocation(`/creator/kit/${kit.id}`);
    } catch {
      /* Mutation error is shown via toast. */
    }
  };
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="mt-3"
      disabled={createKit.isPending}
      onClick={() => void openKit()}
    >
      {createKit.isPending ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Sparkles className="h-4 w-4" />
      )}
      Create / open kit
    </Button>
  );
}

type CreatorKitFormat = "short_video_kit" | "carousel_kit";
type CreatorAlternative = {
  title: string;
  objective: string;
  format: CreatorKitFormat;
  brief: string;
};

function MakeSomethingDifferent({
  preferredFormats,
}: {
  preferredFormats: CreatorKitFormat[];
}) {
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState("");
  const supportedFormats = ["short_video_kit", "carousel_kit"].filter(
    (format): format is CreatorKitFormat =>
      preferredFormats.includes(format as CreatorKitFormat)
  );
  const defaultFormat: CreatorKitFormat = supportedFormats.includes(
    "short_video_kit"
  )
    ? "short_video_kit"
    : (supportedFormats[0] ?? "short_video_kit");
  const [selectedFormat, setSelectedFormat] =
    useState<CreatorKitFormat>(defaultFormat);
  const activeFormat = supportedFormats.includes(selectedFormat)
    ? selectedFormat
    : defaultFormat;
  const [alternatives, setAlternatives] = useState<CreatorAlternative[] | null>(
    null
  );
  const [alternativesFormat, setAlternativesFormat] =
    useState<CreatorKitFormat | null>(null);
  const alternativesRequestId = useRef(0);
  const alternativesRef = useRef<CreatorAlternative[] | null>(null);
  const saveRequestKeys = useRef(new Map<string, string>());
  const [saveFeedback, setSaveFeedback] = useState<Record<string, string>>({});
  const activeFormatRef = useRef(activeFormat);
  activeFormatRef.current = activeFormat;
  const alternativesRequest = trpc.creator.alternatives.useMutation({
    onError: error =>
      toast.error(`Different ideas could not be prepared: ${error.message}`),
  });
  const createKit = trpc.creator.createKit.useMutation({
    onError: error => toast.error(`Kit could not be created: ${error.message}`),
  });
  const saveIdea = trpc.creator.ideaBank.save.useMutation();
  useEffect(() => {
    if (selectedFormat !== activeFormat) {
      setSelectedFormat(defaultFormat);
      setAlternatives(null);
      alternativesRef.current = null;
      setAlternativesFormat(null);
    }
  }, [activeFormat, defaultFormat, selectedFormat]);
  if (!open)
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Sparkles className="h-4 w-4" /> Make Something Different
      </Button>
    );
  const generateChoices = async () => {
    if (!supportedFormats.includes(activeFormat)) return;
    const requestId = ++alternativesRequestId.current;
    const requestedFormat = activeFormat;
    setAlternatives(null);
    alternativesRef.current = null;
    setAlternativesFormat(null);
    try {
      const result = await alternativesRequest.mutateAsync({
        format: requestedFormat,
        ...(direction.trim() ? { direction: direction.trim() } : {}),
      });
      if (
        requestId !== alternativesRequestId.current ||
        activeFormatRef.current !== requestedFormat
      ) {
        return;
      }
      const choices = result
        .filter((idea: CreatorAlternative) => idea.format === requestedFormat)
        .slice(0, 3);
      alternativesRef.current = choices;
      setAlternatives(choices);
      setAlternativesFormat(requestedFormat);
    } catch {
      /* Mutation error is shown via toast; retry remains available. */
    }
  };
  const saveAlternative = async (idea: CreatorAlternative) => {
    if (
      alternativesRequest.isPending ||
      createKit.isPending ||
      saveIdea.isPending ||
      idea.format !== activeFormatRef.current
    )
      return;
    const payload = JSON.stringify({
      title: idea.title,
      objective: idea.objective,
      format: idea.format,
      brief: idea.brief,
    });
    const requestId = alternativesRequestId.current;
    const requestedFormat = activeFormatRef.current;
    try {
      if (!saveRequestKeys.current.has(payload)) {
        saveRequestKeys.current.set(payload, crypto.randomUUID());
      }
      const result = await saveIdea.mutateAsync({
        source: "alternative",
        idea,
        requestKey: saveRequestKeys.current.get(payload)!,
      });
      if (
        requestId !== alternativesRequestId.current ||
        activeFormatRef.current !== requestedFormat ||
        !alternativesRef.current?.some(
          current => JSON.stringify(current) === payload
        )
      ) {
        return;
      }
      const feedback =
        result.status === "archived"
          ? "Archived — not restored"
          : result.alreadySaved
            ? "Already saved"
            : "Saved";
      setSaveFeedback(current => ({ ...current, [payload]: feedback }));
      if (feedback === "Archived — not restored") {
        toast.info(
          "Already saved and archived. Restore it from the Idea Bank when you’re ready."
        );
      } else if (feedback === "Already saved") {
        toast.success("Already saved in your Idea Bank.");
      } else {
        toast.success(
          "Idea saved in your Idea Bank. It stays off your Calendar and no kit was created."
        );
      }
    } catch (error) {
      if (
        requestId === alternativesRequestId.current &&
        activeFormatRef.current === requestedFormat
      ) {
        toast.error(
          `Idea could not be saved: ${error instanceof Error ? error.message : "Please try again."}`
        );
      }
    }
  };
  const selectIdea = async (idea: CreatorAlternative) => {
    if (
      alternativesRequest.isPending ||
      createKit.isPending ||
      idea.format !== activeFormatRef.current
    )
      return;
    try {
      const kit = await createKit.mutateAsync({ source: "alternative", idea });
      setLocation(`/creator/kit/${kit.id}`);
    } catch {
      /* Mutation error is shown via toast. */
    }
  };
  return (
    <section className="rounded-xl border border-[#C7D8EF] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-serif text-xl">Make Something Different</h3>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[#68778D]">
            Ask for three profile-based ideas in a format you chose, then open
            one as a kit. These choices won’t replace or add to your Calendar.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
        >
          Close
        </Button>
      </div>
      <fieldset
        className="mt-4"
        disabled={alternativesRequest.isPending || createKit.isPending}
      >
        <legend className="text-sm font-semibold text-[#293951]">
          Choose a supported format
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {supportedFormats.map(format => (
            <button
              key={format}
              type="button"
              aria-pressed={activeFormat === format}
              onClick={() => {
                if (activeFormat !== format) {
                  alternativesRequestId.current += 1;
                  alternativesRef.current = null;
                  setSelectedFormat(format);
                  setAlternatives(null);
                  setAlternativesFormat(null);
                }
              }}
              className={cn(
                "rounded-full border px-3 py-2 text-sm font-medium transition",
                activeFormat === format
                  ? "border-[#3B82F6] bg-[#DBEAFE] text-[#173B79]"
                  : "border-[#D8E1EE] bg-white text-[#596579] hover:border-[#93B4E8]"
              )}
            >
              {format === "short_video_kit" ? "Short video" : "Carousel"}
            </button>
          ))}
          {!supportedFormats.length && (
            <p className="text-sm text-[#718097]">
              Choose a supported content format in your Creator profile first.
            </p>
          )}
        </div>
      </fieldset>
      <label className="mt-4 grid gap-2 text-sm font-semibold text-[#293951]">
        Direction (optional)
        <Input
          value={direction}
          onChange={event => {
            alternativesRequestId.current += 1;
            alternativesRef.current = null;
            setAlternatives(null);
            setAlternativesFormat(null);
            setDirection(event.target.value);
          }}
          maxLength={1000}
          placeholder="e.g. A practical tip for beginners"
        />
      </label>
      <Button
        type="button"
        className="mt-3 bg-[#173B79]"
        disabled={
          !supportedFormats.includes(activeFormat) ||
          alternativesRequest.isPending ||
          createKit.isPending ||
          saveIdea.isPending
        }
        onClick={() => void generateChoices()}
      >
        {alternativesRequest.isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {alternativesFormat === activeFormat && alternatives?.length
          ? "Generate three new choices"
          : "Show me three ideas"}
      </Button>
      {alternativesFormat === activeFormat && alternatives && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {alternatives.map((idea, index) => (
            <article
              key={`${index}-${idea.title}`}
              className="rounded-xl border border-[#D8E1EE] bg-[#F8FAFD] p-3"
            >
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                {idea.format === "short_video_kit" ? "SHORT-VIDEO" : "CAROUSEL"}{" "}
                IDEA {index + 1}
              </p>
              <h4 className="mt-2 font-semibold leading-5">{idea.title}</h4>
              <p className="mt-2 text-xs font-medium text-[#52627A]">
                {idea.objective}
              </p>
              <p className="mt-2 text-xs leading-5 text-[#68778D]">
                {idea.brief}
              </p>
              <Button
                type="button"
                size="sm"
                className="mt-3 bg-[#173B79]"
                disabled={
                  createKit.isPending ||
                  alternativesRequest.isPending ||
                  saveIdea.isPending
                }
                onClick={() => void selectIdea(idea)}
              >
                {createKit.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Choose &amp; create kit
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="ml-2 mt-3"
                disabled={
                  createKit.isPending ||
                  alternativesRequest.isPending ||
                  saveIdea.isPending
                }
                onClick={() => void saveAlternative(idea)}
              >
                {saveIdea.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lightbulb className="h-4 w-4" />
                )}
                {saveFeedback[
                  JSON.stringify({
                    title: idea.title,
                    objective: idea.objective,
                    format: idea.format,
                    brief: idea.brief,
                  })
                ] ?? "Save idea"}
              </Button>
            </article>
          ))}
          {!alternatives.length && (
            <p className="text-sm text-[#718097]">
              No alternatives came back. Try again.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function CreatorOnboarding({
  profile,
  onCompleted,
}: {
  profile: any;
  onCompleted: () => void;
}) {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<Draft>(() => toDraft(profile));
  const [step, setStep] = useState<number>(
    Math.min(3, profile.onboardingStep || 0)
  );
  const [revision, setRevision] = useState<number>(profile.revision ?? 0);
  const draftRef = useRef(draft);
  const stepRef = useRef(step);
  const revisionRef = useRef(revision);
  const savingRef = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const saveDraft = trpc.creator.saveDraft.useMutation();
  const saveDraftFunction = useRef(saveDraft.mutateAsync);
  saveDraftFunction.current = saveDraft.mutateAsync;
  const complete = trpc.creator.complete.useMutation({
    onSuccess: value => {
      utils.creator.profile.setData(undefined, value.profile);
      void utils.creator.week.invalidate();
      toast.success("Your Creator profile is complete.");
      onCompleted();
    },
    onError: error => setSaveError(error.message),
  });

  useEffect(() => {
    const next = toDraft(profile);
    draftRef.current = next;
    setDraft(next);
    setStep(Math.min(3, profile.onboardingStep || 0));
    stepRef.current = Math.min(3, profile.onboardingStep || 0);
    revisionRef.current = profile.revision ?? 0;
    setRevision(profile.revision ?? 0);
    setSaveError(null);
    setSaved(true);
  }, [profile.workspaceId]);

  const persist = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const snapshot = draftRef.current;
    const stepSnapshot = stepRef.current;
    const request = async () => {
      setSaved(false);
      try {
        const result = await saveDraftFunction.current({
          draft: toInput(snapshot),
          step: stepSnapshot,
          expectedRevision: revisionRef.current,
        });
        revisionRef.current = result.revision;
        setRevision(result.revision);
        setSaveError(null);
        setSaved(
          snapshot === draftRef.current && stepSnapshot === stepRef.current
        );
        // Do not hydrate form fields from a response: edits made during the request remain authoritative.
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Your answers could not be saved.";
        setSaveError(message);
        setSaved(false);
        throw error;
      }
    };
    savingRef.current = savingRef.current.then(request, request);
    return savingRef.current;
  }, []);

  useEffect(() => {
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void persist().catch(() => undefined);
      }, 550);
    };
    schedule();
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [draft, step, persist]);
  useEffect(() => {
    const flushOnHide = () => {
      if (
        document.visibilityState === "hidden" &&
        !saveError &&
        !complete.isPending
      )
        void persist().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", flushOnHide);
    return () => document.removeEventListener("visibilitychange", flushOnHide);
  }, [persist, saveError, complete.isPending]);
  useEffect(() => {
    const warnIfUnsaved = (event: BeforeUnloadEvent) => {
      if (!saved || saveDraft.isPending) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warnIfUnsaved);
    return () => window.removeEventListener("beforeunload", warnIfUnsaved);
  }, [saved, saveDraft.isPending]);

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false);
    setDraft(current => {
      const next = { ...current, [key]: value };
      draftRef.current = next;
      return next;
    });
  };
  const toggleArray = (
    key:
      | "showUpModes"
      | "preferredFormats"
      | "creationDays"
      | "platformPreferences",
    value: string | number
  ) => {
    const current = draftRef.current[key] as Array<string | number>;
    const next = current.includes(value)
      ? current.filter(item => item !== value)
      : [...current, value];
    if (key === "showUpModes") update(key, next as Draft["showUpModes"]);
    else if (key === "preferredFormats")
      update(key, next as Draft["preferredFormats"]);
    else if (key === "creationDays") update(key, next as Draft["creationDays"]);
    else update(key, next as Draft["platformPreferences"]);
  };
  const essential = Boolean(
    draft.niche.trim() &&
      draft.intendedAudience.trim() &&
      draft.creatorGoal.trim() &&
      draft.showUpModes.length &&
      draft.preferredFormats.length &&
      draft.creationDays.length &&
      draft.weeklyContentGoal >= 1 &&
      draft.weeklyContentGoal <= 7
  );
  const stepValid =
    step === 0
      ? Boolean(
          draft.niche.trim() &&
            draft.intendedAudience.trim() &&
            draft.creatorGoal.trim()
        )
      : step === 1
        ? draft.showUpModes.length > 0 && draft.preferredFormats.length > 0
        : step === 2
          ? draft.creationDays.length > 0
          : essential;
  const labels = [
    "Your focus",
    "How you create",
    "Your availability",
    "Finishing touches",
  ];
  const changeStep = async (next: number) => {
    if (next > step && !stepValid) return;
    try {
      await persist();
      stepRef.current = next;
      setStep(next);
    } catch {
      /* visible save error requires retry/refresh before navigation */
    }
  };
  const finish = async () => {
    if (!essential) return;
    try {
      await persist();
      const weekStart = mondayOf();
      await complete.mutateAsync({
        draft: toInput(draftRef.current),
        expectedRevision: revisionRef.current,
        weekStart,
      });
    } catch {
      /* the error remains visible with explicit retry/resume actions */
    }
  };
  const retrySave = () => {
    setSaveError(null);
    void persist().catch(() => undefined);
  };
  const flushBeforeSwitch = async () => {
    try {
      await persist();
      return true;
    } catch {
      return false;
    }
  };
  const refreshDraft = async () => {
    try {
      const fresh = await utils.creator.profile.fetch(undefined, {
        staleTime: 0,
      });
      if (fresh) {
        if (fresh.onboardingStatus === "completed") {
          onCompleted();
          return;
        }
        const value = toDraft(fresh);
        draftRef.current = value;
        setDraft(value);
        revisionRef.current = fresh.revision;
        setRevision(fresh.revision);
        const nextStep = Math.min(3, fresh.onboardingStep || 0);
        stepRef.current = nextStep;
        setStep(nextStep);
        setSaveError(null);
        setSaved(true);
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Refresh failed.");
    }
  };
  const disabled = saveDraft.isPending || complete.isPending;

  return (
    <main className="min-h-screen bg-[#F4F7FC] px-4 py-5 text-[#15243B] sm:px-6 sm:py-8">
      <div className="mx-auto flex min-h-[88vh] max-w-3xl flex-col">
        <header className="flex items-center justify-between gap-3">
          <a
            href="/creator"
            onClick={event => event.preventDefault()}
            className="flex items-center gap-2.5"
          >
            <ViraSquareLogo small />
            <span className="hidden text-sm text-[#718097] sm:inline">
              Creator
            </span>
          </a>
          <div className="flex items-center gap-3">
            <HeaderWorkspaceSwitcher beforeNavigate={flushBeforeSwitch} />
            <span className="hidden text-xs text-[#718097] sm:inline">
              Step {step + 1} of 4
            </span>
          </div>
        </header>
        <div
          className="mt-7 grid grid-cols-4 gap-2"
          aria-label="Creator setup progress"
        >
          {labels.map((item, index) => (
            <div
              key={item}
              className={cn(
                "h-1.5 rounded-full",
                index <= step ? "bg-[#2563EB]" : "bg-[#DCE5F2]"
              )}
            />
          ))}
        </div>
        <section className="my-auto py-8 sm:py-10">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#2563EB]">
            CREATOR SETUP · {labels[step]?.toUpperCase()}
          </p>
          {step === 0 && (
            <>
              <h1 className="mt-3 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
                Start with what you want to make.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-[#68778D]">
                A few essentials help shape ideas around you. Your Creator
                answers are separate from your Business profile.
              </p>
              <div className="mt-7 grid gap-5">
                <Field label="What topic or niche do you want to create around?">
                  <Input
                    value={draft.niche}
                    onChange={event => update("niche", event.target.value)}
                    placeholder="e.g. Home cooking, personal finance, design"
                    maxLength={240}
                  />
                </Field>
                <Field label="Who would you like your content to be for?">
                  <Textarea
                    value={draft.intendedAudience}
                    onChange={event =>
                      update("intendedAudience", event.target.value)
                    }
                    placeholder="Describe the people you hope to reach and what matters to them."
                    className="min-h-24 resize-y"
                    maxLength={2000}
                  />
                </Field>
                <Field label="What would you like your creator work to help you achieve?">
                  <Textarea
                    value={draft.creatorGoal}
                    onChange={event =>
                      update("creatorGoal", event.target.value)
                    }
                    placeholder="e.g. Share practical knowledge and build a community around it."
                    className="min-h-24 resize-y"
                    maxLength={500}
                  />
                </Field>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <h1 className="mt-3 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
                Choose how you show up—and what you make.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-[#68778D]">
                These are separate choices. Being off camera does not decide
                your content format.
              </p>
              <div className="mt-7 grid gap-7">
                <div>
                  <p className="text-sm font-semibold text-[#293951]">
                    How would you like to show up?
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {showModes.map(option => (
                      <Pill
                        key={option.id}
                        active={draft.showUpModes.includes(option.id)}
                        onClick={() => toggleArray("showUpModes", option.id)}
                      >
                        {option.label}
                      </Pill>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#293951]">
                    What kind of content would you like to make?
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {formats.map(option => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={draft.preferredFormats.includes(
                          option.id
                        )}
                        onClick={() =>
                          toggleArray("preferredFormats", option.id)
                        }
                        className={cn(
                          "rounded-xl border p-4 text-left transition",
                          draft.preferredFormats.includes(option.id)
                            ? "border-[#3B82F6] bg-[#DBEAFE]"
                            : "border-[#D8E1EE] bg-white hover:border-[#93B4E8]"
                        )}
                      >
                        <span className="text-sm font-semibold text-[#15243B]">
                          {draft.preferredFormats.includes(option.id) && (
                            <Check className="mr-1.5 inline h-4 w-4 text-[#2563EB]" />
                          )}
                          {option.label}
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-[#718097]">
                          {option.id === "short_video_kit"
                            ? "Ideas you can develop into short-form video."
                            : "Ideas you can develop into a set of slides."}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h1 className="mt-3 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
                Make room for a realistic rhythm.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-[#68778D]">
                Choose days you can create or prepare content. If your weekly
                goal is higher than your available days, more than one idea may
                share a day.
              </p>
              <div className="mt-7 grid gap-6">
                <div>
                  <p className="text-sm font-semibold text-[#293951]">
                    Which days are you usually available to create?
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {weekdays.map(({ day, label }) => (
                      <Pill
                        key={day}
                        active={draft.creationDays.includes(day)}
                        onClick={() => toggleArray("creationDays", day)}
                      >
                        {label}
                      </Pill>
                    ))}
                  </div>
                </div>
                <Counter
                  label="Content ideas per week"
                  value={draft.weeklyContentGoal}
                  min={1}
                  max={7}
                  onChange={value => update("weeklyContentGoal", value)}
                  hint="This is how many profile-based ideas the weekly plan will contain."
                />
                <Counter
                  label="Publishing goal per week"
                  value={draft.weeklyPublishingGoal}
                  min={0}
                  max={7}
                  onChange={value => update("weeklyPublishingGoal", value)}
                  hint="A target only. ViraSquare does not connect this to publishing or scheduling."
                />
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <h1 className="mt-3 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
                Optional details, if you have them.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-[#68778D]">
                Skip anything you do not know yet. Platform preferences only
                provide context; they do not enable publishing.
              </p>
              <div className="mt-7 grid gap-6">
                <div>
                  <p className="text-sm font-semibold text-[#293951]">
                    Platforms you’re interested in (optional)
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {platforms.map(value => (
                      <Pill
                        key={value}
                        active={draft.platformPreferences.includes(value)}
                        onClick={() =>
                          toggleArray("platformPreferences", value)
                        }
                      >
                        {value}
                      </Pill>
                    ))}
                  </div>
                </div>
                <Field label="Language preference (optional)">
                  <Input
                    value={draft.languagePreference}
                    onChange={event =>
                      update("languagePreference", event.target.value)
                    }
                    placeholder="e.g. English, Yoruba, or a mix"
                    maxLength={100}
                  />
                </Field>
                <Field label="Style notes (optional)">
                  <Textarea
                    value={draft.styleNotes}
                    onChange={event => update("styleNotes", event.target.value)}
                    placeholder="Any tone, phrases, or approaches you prefer?"
                    className="min-h-20 resize-y"
                    maxLength={2000}
                  />
                </Field>
                <div className="rounded-xl border border-[#D8E1EE] bg-white p-4 text-sm leading-6 text-[#68778D]">
                  Your first week will contain {draft.weeklyContentGoal} ideas
                  and use only the creation days you selected. These are
                  preparation ideas—not publication dates, finished kits, or
                  trend research.
                </div>
              </div>
            </>
          )}
        </section>
        {saveError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-800"
          >
            <p className="font-semibold">
              Your latest answers may not be saved.
            </p>
            <p>{saveError}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={retrySave}
                className="bg-[#173B79]"
              >
                Retry saving
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void refreshDraft()}
              >
                Refresh saved setup
              </Button>
            </div>
          </div>
        )}
        <footer className="flex flex-col-reverse gap-3 border-t border-[#DCE5F2] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <span aria-live="polite" className="text-xs text-[#718097]">
            {saveDraft.isPending
              ? "Saving your answers…"
              : saved
                ? "Your answers are saved."
                : "Saving…"}
          </span>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              disabled={step === 0 || disabled}
              onClick={() => void changeStep(step - 1)}
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Button>
            {step < 3 ? (
              <Button
                type="button"
                disabled={!stepValid || disabled || Boolean(saveError)}
                onClick={() => void changeStep(step + 1)}
                className="bg-[#173B79] hover:bg-[#204A8D]"
              >
                Continue <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                disabled={!essential || disabled || Boolean(saveError)}
                onClick={() => void finish()}
                className="bg-[#173B79] hover:bg-[#204A8D]"
              >
                {complete.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-4 w-4" />
                )}
                Finish setup
              </Button>
            )}
          </div>
        </footer>
      </div>
    </main>
  );
}

function CreatorPlan({
  weekStart,
  onWeekChange,
}: {
  weekStart: string;
  onWeekChange: (value: string) => void;
}) {
  const utils = trpc.useUtils();
  const week = trpc.creator.week.useQuery({ weekStart });
  const generate = trpc.creator.planWeek.useMutation({
    onSuccess: value => {
      utils.creator.week.setData({ weekStart }, value);
      void week.refetch();
    },
    onError: error => toast.error(error.message),
  });
  const profile = trpc.creator.profile.useQuery();
  useEffect(() => {
    if (week.data?.plan.status !== "generating") return;
    const stopAt = Date.now() + 16_000;
    let pollTimer: ReturnType<typeof setTimeout>;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const poll = async () => {
      if (!active || Date.now() >= stopAt) return;
      await week.refetch();
      pollTimer = setTimeout(poll, 2200);
    };
    pollTimer = setTimeout(poll, 2200);
    if (week.data.plan.leaseExpiresAt) {
      const expiryDelay = Math.max(
        0,
        new Date(week.data.plan.leaseExpiresAt).getTime() - Date.now() + 100
      );
      expiryTimer = setTimeout(() => {
        if (active) void week.refetch();
      }, expiryDelay);
    }
    return () => {
      active = false;
      clearTimeout(pollTimer);
      if (expiryTimer) clearTimeout(expiryTimer);
    };
  }, [week.data?.plan.status, week.data?.plan.leaseExpiresAt, weekStart]);
  const plan = week.data;
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${weekStart}T12:00:00`);
    date.setDate(date.getDate() + index);
    return localISO(date);
  });
  type Idea = NonNullable<typeof plan>["ideas"][number];
  const byDate = new Map<string, Idea[]>();
  for (const idea of plan?.ideas ?? []) {
    const list = byDate.get(idea.creationDate) || [];
    list.push(idea);
    byDate.set(idea.creationDate, list);
  }
  const selectedDays = profile.data?.creationDays ?? [];
  const noWeek = !week.isLoading && !week.isError && !plan;
  const isCurrent = weekStart === mondayOf();
  const generateAction = (retry = false) =>
    generate.mutate({ weekStart, ...(retry ? { retry: true } : {}) });
  return (
    <section>
      <div className="rounded-2xl border border-[#D8E1EE] bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
              PROFILE-BASED IDEAS
            </p>
            <h2 className="mt-1 font-serif text-2xl text-[#15243B]">
              {isCurrent ? "This week" : "Plan week"}
            </h2>
            <p className="mt-1 text-sm text-[#718097]">
              {shortDate(days[0]!)} – {shortDate(days[6]!)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Previous week"
              onClick={() => onWeekChange(moveWeek(weekStart, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Next week"
              onClick={() => onWeekChange(moveWeek(weekStart, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {week.isLoading && (
          <div className="mt-5 flex items-center gap-2 text-sm text-[#718097]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading this week…
          </div>
        )}
        {week.isError && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4"
          >
            <p className="text-sm font-semibold text-rose-900">
              This week could not be loaded.
            </p>
            <p className="mt-1 text-sm leading-6 text-rose-800">
              {week.error.message}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void week.refetch()}
              className="mt-3"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Refresh week
            </Button>
          </div>
        )}
        {plan?.plan.status === "generating" && (
          <div
            role="status"
            className="mt-5 flex items-center gap-2 rounded-xl bg-[#EFF6FF] p-4 text-sm text-[#1E40AF]"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            Preparing your profile-based ideas. This can take a little while.
          </div>
        )}
        {plan?.plan.status === "generating" &&
          plan.plan.leaseExpiresAt &&
          new Date(plan.plan.leaseExpiresAt).getTime() <= Date.now() && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4"
            >
              <p className="text-sm font-semibold text-amber-950">
                Plan generation looks stalled.
              </p>
              <p className="mt-1 text-sm leading-6 text-amber-900">
                The generation window expired. Retry is explicit and will not
                replace a saved plan.
              </p>
              <Button
                type="button"
                disabled={generate.isPending}
                onClick={() => generateAction(true)}
                className="mt-3 bg-[#173B79]"
              >
                {generate.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Retry generation
              </Button>
            </div>
          )}
        {plan?.plan.status === "retry_needed" && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"
          >
            <p className="font-semibold text-amber-950">
              Your plan is not ready yet.
            </p>
            <p className="mt-1 text-sm leading-6 text-amber-900">
              The plan provider was unavailable. Your Creator profile is saved;
              retry only when you choose.
            </p>
            <Button
              type="button"
              disabled={generate.isPending}
              onClick={() => generateAction(true)}
              className="mt-3 bg-[#173B79]"
            >
              {generate.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Retry this plan
            </Button>
          </div>
        )}
        {noWeek && (
          <div className="mt-5 rounded-xl border border-dashed border-[#B9CBE2] bg-[#F8FAFD] p-5">
            <h3 className="font-serif text-xl text-[#15243B]">
              No plan for this week yet.
            </h3>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#68778D]">
              Create ideas based on your saved Creator profile and selected
              creation days. Nothing is generated until you ask.
            </p>
            <Button
              type="button"
              disabled={generate.isPending}
              onClick={() => generateAction()}
              className="mt-4 bg-[#173B79]"
            >
              {generate.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              Create this week’s ideas
            </Button>
          </div>
        )}
        {plan?.plan.status === "ready" && (
          <>
            <p className="mt-5 rounded-xl border border-[#D8E1EE] bg-[#F8FAFD] p-3 text-xs leading-5 text-[#68778D]">
              These are ideas to create or prepare, based on your profile—not
              research or current trends. Dates shown are creation/preparation
              days, not publishing schedules or finished kits. Your publishing
              goal is only a target.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {days.map(date => {
                const items = byDate.get(date) || [];
                const isAvailable = selectedDays.includes(
                  new Date(`${date}T12:00:00`).getDay() || 7
                );
                return (
                  <article
                    key={date}
                    className={cn(
                      "min-h-32 rounded-xl border p-3",
                      items.length
                        ? "border-[#C7D8EF] bg-white"
                        : isAvailable
                          ? "border-[#D8E1EE] bg-[#F8FAFD]"
                          : "border-dashed border-[#E4EAF2] bg-[#FBFCFE]"
                    )}
                  >
                    <div className="flex items-baseline justify-between">
                      <p className="text-xs font-bold uppercase tracking-wide text-[#4C5F7A]">
                        {shortDate(date)}
                      </p>
                      {items.length > 1 && (
                        <span className="text-[10px] font-semibold text-[#2563EB]">
                          {items.length} ideas
                        </span>
                      )}
                    </div>
                    {items.length ? (
                      <div className="mt-3 space-y-3">
                        {items.map(idea => (
                          <div
                            key={idea.id}
                            className="border-t border-[#E8EDF4] pt-3 first:border-0 first:pt-0"
                          >
                            <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                              {idea.format}
                            </p>
                            <h3 className="mt-1 text-sm font-semibold leading-5 text-[#15243B]">
                              {idea.title}
                            </h3>
                            <p className="mt-1 text-xs leading-5 text-[#68778D]">
                              {idea.objective}
                            </p>
                            <p className="mt-2 text-xs leading-5 text-[#52627A]">
                              {idea.brief}
                            </p>
                            {idea.format === "short_video_kit" ? (
                              <CreatorKitAction ideaId={idea.id} />
                            ) : (
                              <CreatorKitAction ideaId={idea.id} />
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs leading-5 text-[#8A96A7]">
                        {isAvailable
                          ? "Available for creation; no idea assigned."
                          : "Not selected as a creation day."}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export function CreatorWorkspace({ calendar = false }: { calendar?: boolean }) {
  const [location, setLocation] = useLocation();
  const profile = trpc.creator.profile.useQuery(undefined, { retry: false });
  const utils = trpc.useUtils();
  const createCreatorSpace = trpc.workspaces.chooseSetup.useMutation({
    onSuccess: async () => {
      await utils.creator.profile.invalidate();
      void profile.refetch();
    },
    onError: error =>
      toast.error(
        `Creator space setup could not be completed: ${error.message}`
      ),
  });
  const [weekStart, setWeekStart] = useState(() => mondayOf());
  const ideas = trpc.creator.week.useQuery(
    { weekStart: mondayOf() },
    { enabled: profile.data?.onboardingStatus === "completed" }
  );
  if (profile.isLoading)
    return (
      <div className="grid min-h-screen place-items-center bg-[#F4F7FC]">
        <Loader2 className="h-6 w-6 animate-spin text-[#2563EB]" />
      </div>
    );
  if (profile.error || !profile.data)
    return (
      <main className="grid min-h-screen place-items-center bg-[#F4F7FC] p-5">
        <section className="max-w-lg rounded-2xl border border-[#D8E1EE] bg-white p-6">
          <p className="text-xs font-bold uppercase tracking-[.14em] text-[#2563EB]">
            CREATOR WORKSPACE
          </p>
          <h1 className="mt-2 font-serif text-3xl">
            Creator setup needs attention.
          </h1>
          <p className="mt-3 text-sm leading-6 text-[#68778D]">
            {profile.error?.message ||
              "Choose Creator from your workspace options before continuing."}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={() => void profile.refetch()} variant="outline">
              <RefreshCw className="mr-2 h-4 w-4" />
              Refresh
            </Button>
            <Button
              disabled={createCreatorSpace.isPending}
              onClick={() => createCreatorSpace.mutate({ choice: "creator" })}
              className="bg-[#173B79]"
            >
              {createCreatorSpace.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Set up Creator space
            </Button>
            <Button onClick={() => setLocation("/")} variant="outline">
              Go to Business
            </Button>
          </div>
        </section>
      </main>
    );
  if (profile.data.onboardingStatus !== "completed")
    return (
      <CreatorOnboarding
        profile={profile.data}
        onCompleted={() => {
          void profile.refetch();
        }}
      />
    );
  const today = localISO(new Date());
  const todayIdeas = (ideas.data?.ideas ?? []).filter(
    idea => idea.creationDate === today
  );
  const isLibrary = location === "/creator/library";
  const isIdeaBank = location === "/creator/ideas";
  const isAudienceSignals = location === "/creator/signals";
  const detailMatch = location.match(/^\/creator\/kit\/(\d+)\/?$/);
  const detailKitId = detailMatch ? Number(detailMatch[1]) : undefined;
  const isCalendar = calendar || location === "/creator/calendar";
  return (
    <main className="min-h-screen bg-[#F4F7FC] pb-10 text-[#15243B]">
      <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E1E8F2] bg-white px-4 py-3">
          <a href="/creator" className="flex items-center gap-2.5">
            <ViraSquareLogo small />
            <span className="hidden text-sm text-[#718097] sm:inline">
              Creator
            </span>
          </a>
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
            <nav
              aria-label="Creator navigation"
              className="flex min-w-0 flex-wrap items-center justify-end gap-1"
            >
              <button
                type="button"
                onClick={() => setLocation("/creator")}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold",
                  !isCalendar &&
                    !isLibrary &&
                    !isIdeaBank &&
                    !isAudienceSignals &&
                    detailKitId === undefined
                    ? "bg-[#173B79] text-white"
                    : "text-[#52627A] hover:bg-[#F1F5FA]"
                )}
              >
                <Target className="h-4 w-4" />
                Today
              </button>
              <button
                type="button"
                onClick={() => setLocation("/creator/calendar")}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold",
                  isCalendar
                    ? "bg-[#173B79] text-white"
                    : "text-[#52627A] hover:bg-[#F1F5FA]"
                )}
              >
                <CalendarDays className="h-4 w-4" />
                Calendar
              </button>
              <button
                type="button"
                onClick={() => setLocation("/creator/library")}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold",
                  isLibrary || detailKitId !== undefined
                    ? "bg-[#173B79] text-white"
                    : "text-[#52627A] hover:bg-[#F1F5FA]"
                )}
              >
                <Sparkles className="h-4 w-4" />
                Library
              </button>
              <button
                type="button"
                onClick={() => setLocation("/creator/ideas")}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold",
                  isIdeaBank
                    ? "bg-[#173B79] text-white"
                    : "text-[#52627A] hover:bg-[#F1F5FA]"
                )}
              >
                <Lightbulb className="h-4 w-4" />
                Idea Bank
              </button>
              <button
                type="button"
                onClick={() => setLocation("/creator/signals")}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold",
                  isAudienceSignals
                    ? "bg-[#173B79] text-white"
                    : "text-[#52627A] hover:bg-[#F1F5FA]"
                )}
              >
                Audience Signals
              </button>
            </nav>
            <HeaderWorkspaceSwitcher />
          </div>
        </header>
        {isAudienceSignals ? (
          <CreatorAudienceSignals />
        ) : isIdeaBank ? (
          <CreatorIdeaBank
            preferredFormats={profile.data.preferredFormats ?? []}
          />
        ) : isLibrary || detailKitId !== undefined ? (
          <CreatorKits kitId={detailKitId} />
        ) : !isCalendar ? (
          <>
            <section className="mt-6 rounded-2xl bg-[#0B1220] p-5 text-white sm:p-7">
              <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#93C5FD]">
                TODAY · {shortDate(today)}
              </p>
              <h1 className="mt-2 font-serif text-3xl sm:text-4xl">
                Your creation focus
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#BCC9DC]">
                Profile-based ideas for creation and preparation. This is not a
                publishing schedule, research, or a finished content kit.
              </p>
            </section>
            <section className="mt-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
                    TODAY
                  </p>
                  <h2 className="mt-1 font-serif text-2xl">Ideas for today</h2>
                </div>
                <Button
                  variant="outline"
                  onClick={() => setLocation("/creator/calendar")}
                >
                  View calendar <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
              {ideas.isLoading ? (
                <div className="mt-4 flex items-center gap-2 text-sm text-[#718097]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading your ideas…
                </div>
              ) : ideas.isError ? (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4"
                >
                  <p className="text-sm font-semibold text-rose-900">
                    Today’s ideas could not be loaded.
                  </p>
                  <p className="mt-1 text-sm leading-6 text-rose-800">
                    {ideas.error.message}
                  </p>
                  <Button
                    variant="outline"
                    className="mt-3"
                    onClick={() => void ideas.refetch()}
                  >
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Refresh ideas
                  </Button>
                </div>
              ) : todayIdeas.length ? (
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {todayIdeas.map(idea => (
                    <article
                      key={idea.id}
                      className="rounded-xl border border-[#D8E1EE] bg-white p-4"
                    >
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                        Creation/preparation idea · {idea.format}
                      </p>
                      <h3 className="mt-2 font-serif text-xl text-[#15243B]">
                        {idea.title}
                      </h3>
                      <p className="mt-2 text-sm font-medium text-[#52627A]">
                        {idea.objective}
                      </p>
                      <p className="mt-2 text-sm leading-6 text-[#68778D]">
                        {idea.brief}
                      </p>
                      <CreatorKitAction ideaId={idea.id} />
                    </article>
                  ))}
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-[#B9CBE2] bg-white p-5">
                  <p className="text-sm font-semibold text-[#293951]">
                    {profile.data.creationDays.includes(
                      new Date().getDay() || 7
                    )
                      ? "No idea is assigned to today."
                      : "Today is not one of your selected creation days."}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-[#718097]">
                    See your selected creation days and the rest of this week in
                    Calendar.
                  </p>
                  <Button
                    variant="outline"
                    className="mt-3"
                    onClick={() => setLocation("/creator/calendar")}
                  >
                    Open Calendar
                  </Button>
                </div>
              )}
              <div className="mt-4">
                <MakeSomethingDifferent
                  preferredFormats={profile.data.preferredFormats ?? []}
                />
              </div>
            </section>
            <section className="mt-7">
              <CreatorPlan weekStart={weekStart} onWeekChange={setWeekStart} />
            </section>
          </>
        ) : (
          <>
            <div className="mt-6 flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
                  CREATOR CALENDAR
                </p>
                <h1 className="mt-1 font-serif text-3xl">Creation plan</h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-[#68778D]">
                  Creation/preparation days and profile-based ideas only—not
                  publish dates, completed kits, or trend research.
                </p>
              </div>
              <CircleUserRound className="hidden h-9 w-9 text-[#2563EB] sm:block" />
            </div>
            <div className="mt-5">
              <MakeSomethingDifferent
                preferredFormats={profile.data.preferredFormats ?? []}
              />
            </div>
            <div className="mt-5">
              <CreatorPlan weekStart={weekStart} onWeekChange={setWeekStart} />
            </div>
          </>
        )}
        <footer className="mt-8 border-t border-[#DCE5F2] pt-4 text-xs leading-5 text-[#718097]">
          Weekly publishing goal is a personal target only; no publishing
          connection or schedule is created here.
        </footer>
      </div>
    </main>
  );
}
