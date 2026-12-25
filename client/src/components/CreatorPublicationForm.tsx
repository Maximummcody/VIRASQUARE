import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import {
  creatorPublicationLogSchema,
  creatorPublicationPlatformLabels,
  creatorPublicationPlatformValues,
} from "@shared/creatorPublications";
import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

type PublicationDraft = {
  platform: (typeof creatorPublicationPlatformValues)[number] | "";
  publicationDate: string;
  postUrl: string;
  accountLabel: string;
  confirm: boolean;
};

type CreatorPublicationFormProps = {
  kitId: number;
  versionId: number;
  kitTitle: string;
  versionNumber: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const emptyDraft: PublicationDraft = {
  platform: "",
  publicationDate: "",
  postUrl: "",
  accountLabel: "",
  confirm: false,
};

export function CreatorPublicationForm({
  kitId,
  versionId,
  kitTitle,
  versionNumber,
  open,
  onOpenChange,
}: CreatorPublicationFormProps) {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<PublicationDraft>(emptyDraft);
  const [validationError, setValidationError] = useState<string | null>(null);
  const request = useRef<{ payload: string; requestKey: string } | null>(null);
  const log = trpc.creator.publications.log.useMutation();

  const update = <K extends keyof PublicationDraft>(
    key: K,
    value: PublicationDraft[K]
  ) => {
    setDraft(current => ({ ...current, [key]: value }));
    request.current = null;
    setValidationError(null);
  };

  const dismiss = () => {
    if (log.isPending) return;
    request.current = null;
    setDraft(emptyDraft);
    setValidationError(null);
    onOpenChange(false);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);
    const payload = {
      kitId,
      versionId,
      platform: draft.platform,
      publicationDate: draft.publicationDate,
      postUrl: draft.postUrl.trim() || null,
      accountLabel: draft.accountLabel.trim() || null,
      confirm: draft.confirm,
    };
    const parsed = creatorPublicationLogSchema.safeParse({
      ...payload,
      requestKey: "00000000-0000-4000-8000-000000000000",
    });
    if (!parsed.success) {
      setValidationError(
        parsed.error.issues[0]?.message ?? "Check the form fields."
      );
      return;
    }

    const payloadKey = JSON.stringify(payload);
    if (!request.current || request.current.payload !== payloadKey) {
      try {
        request.current = {
          payload: payloadKey,
          requestKey: crypto.randomUUID(),
        };
      } catch {
        setValidationError(
          "A secure request key could not be created. Please try again."
        );
        return;
      }
    }

    try {
      const result = await log.mutateAsync({
        ...payload,
        platform: parsed.data.platform,
        publicationDate: parsed.data.publicationDate,
        postUrl: parsed.data.postUrl,
        accountLabel: parsed.data.accountLabel,
        confirm: true,
        requestKey: request.current.requestKey,
      });
      request.current = null;
      setDraft(emptyDraft);
      setValidationError(null);
      onOpenChange(false);
      void utils.creator.publications.list.invalidate();
      toast.success(
        result.alreadySaved
          ? "This post was already logged; no duplicate was added."
          : "Post logged as manually confirmed. Nothing was published by ViraSquare."
      );
    } catch (error) {
      setValidationError(
        error instanceof Error
          ? `This post could not be logged: ${error.message}`
          : "This post could not be logged. Your details are still here so you can retry."
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) dismiss();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={event => {
          if (log.isPending) event.preventDefault();
        }}
        onPointerDownOutside={event => {
          if (log.isPending) event.preventDefault();
        }}
        className="max-h-[min(90dvh,760px)] overflow-y-auto border-[#D8E1EE] bg-white p-0 sm:max-w-xl"
        aria-describedby="publication-form-description"
      >
        <form onSubmit={submit}>
          <DialogHeader className="border-b border-[#E4EAF2] px-5 py-4 pr-12 text-left sm:px-6">
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#2563EB]">
              MANUAL POSTED LOG
            </p>
            <DialogTitle className="font-serif text-2xl text-[#15243B]">
              Log a post
            </DialogTitle>
            <DialogDescription
              id="publication-form-description"
              className="text-sm leading-6 text-[#68778D]"
            >
              You’re logging content you already posted outside ViraSquare,
              based on “{kitTitle}” · version {versionNumber}. This saved
              version is only the starting point: content may have been changed
              externally, and ViraSquare does not verify the post or publish it.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 px-5 py-5 sm:px-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
                <span>
                  Platform{" "}
                  <span aria-hidden="true" className="text-rose-700">
                    *
                  </span>
                </span>
                <select
                  required
                  disabled={log.isPending}
                  value={draft.platform}
                  onChange={event =>
                    update(
                      "platform",
                      event.target.value as PublicationDraft["platform"]
                    )
                  }
                  className="h-10 rounded-md border border-[#CBD6E5] bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                >
                  <option value="" disabled>
                    Select a platform
                  </option>
                  {creatorPublicationPlatformValues.map(value => (
                    <option key={value} value={value}>
                      {creatorPublicationPlatformLabels[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
                <span>
                  Publication date{" "}
                  <span aria-hidden="true" className="text-rose-700">
                    *
                  </span>
                </span>
                <Input
                  type="date"
                  required
                  disabled={log.isPending}
                  value={draft.publicationDate}
                  onChange={event =>
                    update("publicationDate", event.target.value)
                  }
                />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
              <span>
                Post URL{" "}
                <span className="font-normal text-[#718097]">
                  (optional, HTTPS only)
                </span>
              </span>
              <Input
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://…"
                maxLength={2048}
                disabled={log.isPending}
                value={draft.postUrl}
                onChange={event => update("postUrl", event.target.value)}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-[#293951]">
              <span>
                Account or channel label{" "}
                <span className="font-normal text-[#718097]">(optional)</span>
              </span>
              <Input
                type="text"
                maxLength={100}
                disabled={log.isPending}
                value={draft.accountLabel}
                onChange={event => update("accountLabel", event.target.value)}
                placeholder="e.g. My studio account"
              />
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#D8E1EE] bg-[#F8FAFD] p-3.5 text-sm leading-6 text-[#293951]">
              <input
                type="checkbox"
                required
                disabled={log.isPending}
                checked={draft.confirm}
                onChange={event => update("confirm", event.target.checked)}
                className="mt-1 h-4 w-4 accent-[#173B79]"
              />
              <span>
                <span className="font-semibold">
                  I already posted content based on this version
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-[#68778D]">
                  This confirms your own manual log only; it is not platform
                  verification.
                </span>
              </span>
            </label>
            <p className="text-xs leading-5 text-[#68778D]">
              This form records a manual log, not publishing. Saving, copying,
              downloading, or generating a kit version never creates a post
              record by itself.
            </p>
            {validationError && (
              <p
                role="alert"
                className="rounded-lg bg-rose-50 p-3 text-sm leading-6 text-rose-900"
              >
                {validationError}
              </p>
            )}
          </div>

          <DialogFooter className="sticky bottom-0 border-t border-[#E4EAF2] bg-white px-5 py-4 sm:px-6">
            <Button
              type="button"
              variant="outline"
              onClick={dismiss}
              disabled={log.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-[#173B79] hover:bg-[#204A8D]"
              disabled={log.isPending}
            >
              {log.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {log.isPending ? "Saving manual log…" : "Log this post"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
