import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { PublicLanding } from "@/components/PublicLanding";
import { ViraSquareLogo } from "@/components/ViraSquareLogo";
import { WorkspaceSelector } from "@/components/WorkspaceSelector";
import { CreatorWorkspace } from "@/components/CreatorWorkspace";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Loader2, Sparkles } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

const WorkspaceShell = lazy(async () => {
  const module = await import("@/components/WorkspaceShell");
  return { default: module.WorkspaceShell };
});

const PILLARS = ["Educate", "Inspire", "Engage", "Promote", "Behind the scenes", "Build trust"];
type ProfileForm = { businessName: string; businessType: string; businessCategory: "fashion" | "accessories" | "beauty" | "personal_care" | "other"; targetAudience: string; customerMarket: string; contentPillars: string[]; postingGoal: string; weeklyPostGoal: number; brandVoice: string };
const defaultProfile: ProfileForm = { businessName: "", businessType: "", businessCategory: "other", targetAudience: "", customerMarket: "Nigeria", contentPillars: ["Educate", "Promote"], postingGoal: "Build a consistent social media presence and start more customer conversations.", weeklyPostGoal: 5, brandVoice: "Warm, clear, and credible" };
const CATEGORY_OPTIONS: Array<{ value: ProfileForm["businessCategory"]; label: string; hint: string }> = [{ value: "fashion", label: "Fashion", hint: "Clothes, shoes, bags, and style" }, { value: "accessories", label: "Accessories", hint: "Watches, jewellery, and finishing touches" }, { value: "beauty", label: "Beauty", hint: "Makeup, hair, and beauty products" }, { value: "personal_care", label: "Personal care", hint: "Skincare, wellness, and daily care" }, { value: "other", label: "Something else", hint: "Tell us about your business" }];

function iso(date = new Date()) { const offset = date.getTimezoneOffset() * 60000; return new Date(date.getTime() - offset).toISOString().slice(0, 10); }
function Logo({ small = false }: { small?: boolean }) { return <ViraSquareLogo small={small} />; }
function Loading() { return <div className="grid min-h-screen place-items-center bg-[#f7f7f2]"><div className="flex flex-col items-center gap-4"><Logo /><Loader2 className="h-5 w-5 animate-spin text-[#6f965d]" /></div></div>; }
function Chip({ children, active, onClick }: { children: React.ReactNode; active?: boolean; onClick: () => void }) { return <button type="button" onClick={onClick} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors", active ? "border-[#789866] bg-[#e8f1df] text-[#436536]" : "border-[#dde4d8] bg-white text-[#6b766a] hover:border-[#acbda4]")}>{active && <Check className="mr-1 inline h-3 w-3" />}{children}</button>; }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="grid gap-2"><Label className="text-sm font-semibold text-[#404d41]">{label}</Label>{children}</div>; }

function Landing() { return <PublicLanding onStart={() => startLogin()} />; }

function Onboarding({ onComplete, initialProfile, editing = false }: { onComplete: () => void; initialProfile?: ProfileForm; editing?: boolean }) {
  const [step, setStep] = useState(0); const [form, setForm] = useState<ProfileForm>(initialProfile ?? defaultProfile);
  const existingProfile = trpc.virasquare.profile.useQuery(undefined, { enabled: editing }); const util = trpc.useUtils();
  const linkBusiness = trpc.workspaces.linkBusiness.useMutation();
  const save = trpc.virasquare.saveProfile.useMutation({ onSuccess: async () => { await util.virasquare.workspace.invalidate(); if (!editing) { try { await linkBusiness.mutateAsync(); toast.success("Your content foundation is ready."); } catch (error) { toast.error(`Your Business profile was saved and remains available, but workspace association did not complete: ${error instanceof Error ? error.message : "Please try again later."}`); } } else toast.success("Your future content plan now reflects your updated business details."); onComplete(); }, onError: error => toast.error(error.message) });
  useEffect(() => { if (editing && existingProfile.data) setForm({ businessName: existingProfile.data.businessName, businessType: existingProfile.data.businessType, businessCategory: existingProfile.data.businessCategory, targetAudience: existingProfile.data.targetAudience, customerMarket: existingProfile.data.customerMarket || "Nigeria", contentPillars: existingProfile.data.contentPillars, postingGoal: existingProfile.data.postingGoal, weeklyPostGoal: existingProfile.data.weeklyPostGoal, brandVoice: existingProfile.data.brandVoice }); }, [editing, existingProfile.data]);
  const update = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => setForm(current => ({ ...current, [key]: value })); const valid = step === 0 ? form.businessName.trim().length > 1 && form.businessType.trim().length > 1 : step === 1 ? form.targetAudience.trim().length > 4 && form.contentPillars.length >= 2 : form.postingGoal.trim().length > 4; const toggle = (pillar: string) => update("contentPillars", form.contentPillars.includes(pillar) ? form.contentPillars.filter(value => value !== pillar) : [...form.contentPillars, pillar]);
  return <main className="min-h-screen bg-[#f7f7f2] px-5 py-6 sm:px-8"><div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-2xl flex-col"><header className="flex items-center justify-between"><Logo /><div className="flex items-center gap-3">{editing && <Button variant="ghost" onClick={onComplete} className="text-[#60715f]">Cancel</Button>}<span className="text-sm text-[#6c776b]">Step {step + 1} of 3</span></div></header><div className="mt-7 flex gap-2">{[0, 1, 2].map(index => <span key={index} className={cn("h-1 flex-1 rounded-full", index <= step ? "bg-[#789866]" : "bg-[#dce5d6]")} />)}</div><section className="my-auto py-14">{step === 0 && <><p className="eyebrow">{editing ? "REFINE YOUR BUSINESS" : "FIRST, YOUR BUSINESS"}</p><h1 className="mt-3 font-serif text-5xl leading-[.95] tracking-[-.055em] text-[#263327]">Let’s make this feel like <em>your</em> content partner.</h1><p className="mt-5 max-w-lg leading-7 text-[#697468]">Choose a starting point so ViraSquare can make stronger suggestions. If your business is different, you are still welcome here.</p><div className="mt-8 grid gap-2 sm:grid-cols-2">{CATEGORY_OPTIONS.map(option => <button key={option.value} type="button" onClick={() => update("businessCategory", option.value)} className={cn("rounded-xl border p-3 text-left transition-colors", form.businessCategory === option.value ? "border-[#789866] bg-[#eaf3e4]" : "border-[#dbe4d6] bg-white hover:border-[#b5c8aa]")}><span className="block text-sm font-semibold text-[#3b4b3d]">{option.label}</span><span className="mt-1 block text-xs leading-5 text-[#718071]">{option.hint}</span></button>)}</div><div className="mt-6 grid gap-5 sm:grid-cols-2"><Field label="Business name"><Input value={form.businessName} onChange={event => update("businessName", event.target.value)} placeholder="e.g. Sade’s Beauty Bar" autoFocus /></Field><Field label="What do you sell or offer?"><Input value={form.businessType} onChange={event => update("businessType", event.target.value)} placeholder="e.g. Natural skincare" /></Field></div></>}{step === 1 && <><p className="eyebrow">WHO YOU HELP</p><h1 className="mt-3 font-serif text-5xl leading-[.95] tracking-[-.055em] text-[#263327]">Great posts feel <em>relevant.</em></h1><p className="mt-5 max-w-lg leading-7 text-[#697468]">Tell us who you want to reach and what you would like people to remember about your business.</p><div className="mt-10 grid gap-6"><Field label="Where are most of your customers?"><Input value={form.customerMarket} onChange={event => update("customerMarket", event.target.value)} placeholder="e.g. Nigeria" /></Field><Field label="Who usually buys from you?"><Textarea value={form.targetAudience} onChange={event => update("targetAudience", event.target.value)} placeholder="e.g. Women in Lagos who want simple skincare routines" className="min-h-28 resize-none" /></Field><div><Label className="text-sm font-semibold text-[#404d41]">What would you like people to know you for?</Label><div className="mt-3 flex flex-wrap gap-2">{PILLARS.map(pillar => <Chip key={pillar} active={form.contentPillars.includes(pillar)} onClick={() => toggle(pillar)}>{pillar === "Behind the scenes" ? "Show your work" : pillar}</Chip>)}</div></div></div></>}{step === 2 && <><p className="eyebrow">YOUR RHYTHM</p><h1 className="mt-3 font-serif text-5xl leading-[.95] tracking-[-.055em] text-[#263327]">What would consistent <em>look like?</em></h1><p className="mt-5 max-w-lg leading-7 text-[#697468]">We’ll use this to keep each daily action realistic.</p><div className="mt-10 grid gap-6"><Field label="What are you hoping to achieve?"><Textarea value={form.postingGoal} onChange={event => update("postingGoal", event.target.value)} className="min-h-24 resize-none" /></Field><div className="grid gap-5 sm:grid-cols-2"><Field label="Posts per week"><div className="flex items-center rounded-xl border border-[#d9e1d5] bg-white p-1"><button type="button" onClick={() => update("weeklyPostGoal", Math.max(1, form.weeklyPostGoal - 1))} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-[#f1f5ed]"><ChevronLeft className="h-4 w-4" /></button><span className="flex-1 text-center text-sm font-semibold">{form.weeklyPostGoal} posts</span><button type="button" onClick={() => update("weeklyPostGoal", Math.min(7, form.weeklyPostGoal + 1))} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-[#f1f5ed]"><ChevronRight className="h-4 w-4" /></button></div></Field><Field label="How should your business sound?"><Input value={form.brandVoice} onChange={event => update("brandVoice", event.target.value)} /></Field></div></div></>}</section><footer className="flex items-center justify-between border-t border-[#dfe6da] py-5"><Button variant="ghost" disabled={step === 0} onClick={() => setStep(value => Math.max(0, value - 1))}>Back</Button>{step < 2 ? <Button disabled={!valid} onClick={() => setStep(value => value + 1)} className="rounded-xl bg-[#263327] hover:bg-[#3b4b3b]">Continue <ArrowRight className="ml-2 h-4 w-4" /></Button> : <Button disabled={!valid || save.isPending} onClick={() => save.mutate({ ...form, refreshFrom: editing ? iso() : undefined })} className="rounded-xl bg-[#263327] hover:bg-[#3b4b3b]">{save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}{editing ? "Refresh my plan" : "Build my plan"}</Button>}</footer></div></main>;
}

export default function Home() {
  const { loading, isAuthenticated } = useAuth();
  const [location, setLocation] = useLocation();
  const [editing, setEditing] = useState(false);
  const [setupBusiness, setSetupBusiness] = useState(false);
  const profile = trpc.virasquare.profile.useQuery(undefined, { enabled: isAuthenticated });
  const summaries = trpc.workspaces.summaries.useQuery(undefined, { enabled: isAuthenticated && !profile.data?.isOnboarded && !editing, retry: false });
  if (loading) return <Loading />;
  if (!isAuthenticated) return <Landing />;
  if (location === "/creator" || location === "/creator/calendar" || location === "/creator/library" || location === "/creator/ideas" || location === "/creator/signals" || /^\/creator\/kit\/\d+\/?$/.test(location)) return <CreatorWorkspace calendar={location === "/creator/calendar"} />;
  if (profile.isLoading) return <Loading />;
  // Keep returning Business users on the established shell regardless of workspace API availability.
  if (profile.data?.isOnboarded) {
    if (editing) return <Onboarding editing initialProfile={{ businessName: profile.data.businessName, businessType: profile.data.businessType, businessCategory: profile.data.businessCategory, targetAudience: profile.data.targetAudience, customerMarket: profile.data.customerMarket || "Nigeria", contentPillars: profile.data.contentPillars, postingGoal: profile.data.postingGoal, weeklyPostGoal: profile.data.weeklyPostGoal, brandVoice: profile.data.brandVoice }} onComplete={() => { setEditing(false); void profile.refetch(); }} />;
    return <Suspense fallback={<Loading />}><WorkspaceShell onEditProfile={() => setEditing(true)} /></Suspense>;
  }
  const openWorkspace = (kind: "business" | "creator") => {
    if (kind === "creator") setLocation("/creator");
    else { setLocation("/"); setEditing(false); setSetupBusiness(true); }
  };
  if (editing) return <Onboarding onComplete={() => { setEditing(false); void profile.refetch(); }} />;
  if (setupBusiness) return <Onboarding onComplete={() => { setSetupBusiness(false); void profile.refetch(); }} />;
  if (!summaries.isLoading && summaries.data?.some(item => item.kind === "business" && item.setupStatus !== "completed") && !summaries.data.some(item => item.kind === "creator") && !profile.data?.isOnboarded) {
    // Existing or resumed incomplete Business workspaces use the original form and save semantics.
    return <Onboarding onComplete={() => { void profile.refetch(); }} />;
  }
  return <WorkspaceSelector summaries={summaries.data} loading={summaries.isLoading} error={summaries.isError ? summaries.error.message : undefined} onOpen={openWorkspace} />;
}
