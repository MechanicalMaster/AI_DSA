"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronRight, Files, Home, MessageCircle, Mic, UserRound } from "lucide-react";
import { BureauPanel } from "../../components/bureau-panel";
import { Button } from "../../components/ui/button";
import type { borrowerBureau } from "../../domain/bureau/service";
import { ApplicationConcierge } from "./application-concierge";
import { AppointmentPanel } from "./appointment-panel";
import { BorrowerDocuments, type BorrowerData } from "./borrower-documents";
import { Financing, formatRupees, type Checkpoint } from "./financing";
import { RealtimeVoice } from "./realtime-voice";
import type { VoiceCard } from "../../domain/borrower-voice/tools";
import { Journey } from "./journey";
import { BorrowerSignout } from "./signout";

const screens = ["home", "documents", "assistant", "identity", "funding", "review", "consent", "assistance", "callback"] as const;
type Screen = typeof screens[number];
const tabs = [
  { href: "home", label: "Home", Icon: Home },
  { href: "documents", label: "Documents", Icon: Files },
  { href: "assistant", label: "Assistant", Icon: MessageCircle },
  { href: "identity", label: "Profile", Icon: UserRound },
] as const;
function readScreen(): Screen {
  const value = window.location.hash.slice(1);
  return screens.find(screen => screen === value) ?? "home";
}

export function BorrowerExperience({ id, business, email, data, draft, voice, realtime, appointments, bureau }: {
  id: string; business: string; email: string; data: BorrowerData; draft: Checkpoint | null; voice: boolean; realtime: boolean;
  appointments: boolean; bureau: Awaited<ReturnType<typeof borrowerBureau>> | null;
}) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const [voiceCard, setVoiceCard] = useState<{ card: VoiceCard; revision: number }>();
  const [screen, setScreen] = useState<Screen>("home");
  const content = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    function sync() {
      setScreen(readScreen());
      moved.current = true;
    }
    setScreen(readScreen());
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  useEffect(() => {
    if (!moved.current) return;
    content.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [screen]);
  useEffect(() => {
    if (!data.intake.pending) return;
    const timer = setInterval(() => router.refresh(), 3500);
    return () => clearInterval(timer);
  }, [data.intake.pending, router]);

  function navigate(next: Screen) {
    if (readScreen() !== next) window.history.pushState(null, "", `#${next}`);
    moved.current = true;
    setScreen(next);
  }

  function followStep(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
      !(event.target instanceof Element)) return;
    const href = event.target.closest("a")?.getAttribute("href");
    const target = screens.find(step => href === `#${step}`);
    if (target) {
      event.preventDefault();
      navigate(target);
    }
  }

  const profile = data.saved?.profile;
  const funding = profile?.funding;
  const requestedAmount = (draft?.preview?.field === "requestedAmount" ? draft.preview.value : draft?.answers.requestedAmount) ?? funding?.requestedAmount;
  const goal = draft?.answers.purpose ?? funding?.purpose;
  const readiness = data.readiness;
  const completed = readiness?.items.filter(item => item.status === "CONFIRMED" || item.status === "REVIEWED") ?? [];
  const next = readiness?.next?.id === "cash-credit" && funding?.ccStatus === "UNKNOWN" ? null : readiness?.next;
  const tasks = readiness?.items.filter(item => !item.deferred && item.owner === "BORROWER" &&
    ["MISSING", "CONFLICT", "PROPOSED"].includes(item.status) && !(funding && item.id === "cash-credit" && funding.ccStatus === "UNKNOWN")) ?? [];
  const outstandingConsent = bureau?.subjects.filter(subject => subject.consent !== "GRANTED").length ?? 0;
  const percent = readiness?.progress.required ? Math.round(readiness.progress.captured / readiness.progress.required * 100) : 0;
  const hasStarted = Boolean(data.saved || data.intake.documents.length || data.receipt || funding || draft?.answers.purpose);
  const primary: Screen = !hasStarted || (!funding && draft?.answers.purpose && !draft.answers.ccStatus) ? "funding" : next?.section ?? "review";
  const step = screen === "funding" ? 1 : screen === "identity" ? 2 : screen === "documents" ? 3 : screen === "review" ? 4 : null;
  const activeTab = (screen === "assistance" || screen === "callback") ? "assistant" : screen === "consent" ? "identity" : screen;
  const showFunding = (screen === "funding" || screen === "assistant" && voice && !realtime && (!funding || Boolean(draft?.answers.purpose))) && data.editable;
  const back = screen === "review" ? "documents" : screen === "documents" ? "identity" : screen === "identity" ? "funding" : screen === "callback" ? "assistance" : "home";

  function displayVoiceCard(card: VoiceCard) {
    setVoiceCard(previous => ({ card, revision: (previous?.revision ?? 0) + 1 }));
  }

  const currentVoiceCard = voiceCard?.card;
  const actionCard = currentVoiceCard && <aside className="ux-voice-card" aria-label="Application action">
    <Button type="button" variant="ghost" onClick={() => setVoiceCard(undefined)}>Hide application action</Button>
    {currentVoiceCard === "funding" &&
      <Financing id={id} key={voiceCard.revision} voice={false} startWithVoice={false} candidates={data.candidates}
        onSaved={refresh} onConfirmed={() => displayVoiceCard("documents")} onIdentity={() => displayVoiceCard("identity")} />}
    {currentVoiceCard === "documents" && <BorrowerDocuments id={id} data={data} />}
    {currentVoiceCard === "identity" && <Journey id={id} data={data} screen="identity" onComplete={() => displayVoiceCard("funding")} />}
    {currentVoiceCard === "review" && <Journey id={id} data={data} screen="review" />}
    {currentVoiceCard === "date" && (appointments ? <AppointmentPanel id={id} /> : <Journey id={id} data={data} screen="callback" />)}
    {currentVoiceCard === "consent" && bureau && <BureauPanel applicationId={id} initial={bureau} />}
  </aside>;

  return <main className="ux-borrower" onClick={followStep}>
    <header className="ux-header">
      <a href="#home" className="ux-wordmark">creditos<span>.</span></a>
      <span className="ux-sandbox" title="Uses sample business information and simulated credit reports">Sandbox</span>
    </header>
    <div className="ux-content" ref={content} tabIndex={-1}>
      {screen !== "home" && <div className="ux-topline">
        <a href={`#${back}`}><ArrowLeft size={16} aria-hidden="true" /> Back</a>
        {step && <div aria-label={`Step ${step} of 4`}><span>Step {step} of 4</span>
          <div className="ux-segments" aria-hidden="true">{[1, 2, 3, 4].map(index => <i key={index} data-active={index <= step} />)}</div>
        </div>}
      </div>}
      {screen === "home" && <>
        <p className="ux-kicker">{profile?.businessName ?? business}</p>
        <h1>{data.receipt ? "Your application is with our team." : hasStarted ? "You’re making good progress." : "Let’s get your business growing."}</h1>
        {requestedAmount ? <section className="ux-balance" aria-label="Your financing requirement">
          <p>Your financing requirement</p>
          <strong>{formatRupees(requestedAmount)}</strong>
          <p>{goal}{draft?.answers.purpose ? " · Draft" : ""}</p>
          <div className="ux-balance-progress">
            <div><span>Application readiness</span><small>{percent}% of required details collected</small></div>
            <div className="ux-meter" role="progressbar" aria-label="Application readiness" aria-valuenow={percent}
              style={{ background: `conic-gradient(#D8E5A7 ${percent}%, #ffffff25 0)` }}><span>{percent}%</span></div>
          </div>
        </section> : <p>{data.receipt ? "We’ll review what you’ve shared and contact you if we need anything else." :
          "Tell us what you’re planning. Share your documents whenever you’re ready."}</p>}
        {data.editable && <section>
          <h2>{hasStarted ? "What’s next" : "Start where you like"}</h2>
          <div className="ux-primary-actions">
            <Button asChild><a href={`#${primary}`}>{hasStarted ? primary === "funding" ? "Continue your financing request" : next?.question ?? "Review application" : "Tell us your funding goal"}<ArrowRight size={18} aria-hidden="true" /></a></Button>
            {!hasStarted && <Button variant="outline" asChild><a href="#documents">Add documents first</a></Button>}
          </div>
          {hasStarted && (tasks.length > 0 || outstandingConsent > 0) && <ul className="ux-rows ux-task-list">
            {tasks.filter(item => item.id !== next?.id).map(item => <li key={item.id}>
              <a href={`#${item.section}`}>{item.label}<ChevronRight size={18} aria-hidden="true" /></a>
            </li>)}
            {outstandingConsent > 0 && <li><a href="#consent">Credit history consent<ChevronRight size={18} aria-hidden="true" /></a></li>}
          </ul>}
        </section>}
        {completed.length > 0 && <section>
          <h2>Already taken care of</h2>
          <ul className="ux-done">{completed.map(item => <li key={item.id}><Check size={16} aria-hidden="true" />{item.label}</li>)}</ul>
        </section>}
        <a className="ux-callout ux-help" href="#assistant"><MessageCircle aria-hidden="true" /><span><strong>Need a hand?</strong>
          <small>Ask your application assistant.</small></span><ArrowRight aria-hidden="true" /></a>
      </>}
      {screen === "documents" && <>
        <BorrowerDocuments id={id} data={data} />
        {data.editable && <Button asChild><a href={funding ? data.saved?.completed ? "#review" : "#identity" : "#funding"}>Continue<ArrowRight size={16} aria-hidden="true" /></a></Button>}
      </>}
      {screen === "identity" && <>
        <Journey id={id} data={data} screen="identity" onComplete={() => navigate(funding ? "documents" : "funding")} />
        {data.saved?.completed && data.editable && <Button asChild><a href={funding ? "#documents" : "#funding"}>Continue<ArrowRight size={16} aria-hidden="true" /></a></Button>}
        {bureau && <p><a href="#consent">Manage credit history consent</a></p>}
        <details className="ux-proof"><summary>Account and application reference</summary>
          <p>Verified email · {email}</p><p className="record-id">{id}</p><BorrowerSignout />
        </details>
      </>}
      {screen === "assistant" && <>
        {realtime && data.editable
          ? <RealtimeVoice id={id} business={profile?.businessName ?? business}
              onCard={displayVoiceCard} onProgress={refresh} renderCard={actionCard}
              fallback={<ApplicationConcierge applicationId={id} standalone />} />
          : <><p className="ux-kicker">Assistant</p><h1>How can I help?</h1></>}
        {(!realtime || !data.editable) && <ApplicationConcierge applicationId={id} standalone />}
        <div className="ux-assistant-links">
          {realtime && data.editable
            ? <><Button variant="outline" onClick={() => displayVoiceCard("funding")}>Financing details</Button>
                <Button variant="outline" onClick={() => displayVoiceCard("documents")}>Add documents</Button>
                <Button variant="outline" onClick={() => displayVoiceCard("date")}>Talk to our team</Button></>
            : <><a href="#documents">Add documents</a><a href="#assistance">Talk to our team</a></>}
          {data.editable && funding && !showFunding && <a href="#funding">Change your financing request</a>}
        </div>
      </>}
      {showFunding && <div className={screen === "assistant" ? "ux-voice-section" : undefined}>
        <Financing key={screen} id={id} voice={voice && !realtime} startWithVoice={screen === "assistant"} candidates={data.candidates} onSaved={refresh} onConfirmed={() => navigate("documents")} />
      </div>}
      {screen === "funding" && !data.editable && <p>Your financing request is with our team. <a href="#assistance">Contact us</a> if it changes.</p>}
      {screen === "consent" && bureau && <section className="ux-task">
        <p className="ux-kicker">Permissions</p><h1>Credit history consent</h1>
        <p>Choose separately for each person or business. You can withdraw a permission here.</p>
        <BureauPanel applicationId={id} initial={bureau} />
      </section>}
      {screen === "consent" && !bureau && <p>Credit history consent is currently unavailable for this application. <a href="#home">Go home</a></p>}
      {screen === "review" && <>
        {funding && <p>Your financing request · <strong>{formatRupees(funding.requestedAmount)}</strong> · {funding.purpose}</p>}
        <Journey id={id} data={data} screen="review" />
      </>}
      {screen === "callback" && <Journey id={id} data={data} screen="callback" />}
      {screen === "assistance" && <>
        <Journey id={id} data={data} screen="assistance" />
        <p><a href="#callback">Request a callback</a></p>
        {appointments && <AppointmentPanel id={id} />}
      </>}
    </div>
    <nav className="ux-nav" aria-label="Borrower workspace">
      {tabs.map(({ href, label, Icon }) => <a key={href} href={`#${href}`} aria-current={activeTab === href ? "page" : undefined}>
        {href === "assistant" && voice ? <Mic size={21} aria-hidden="true" /> : <Icon size={21} aria-hidden="true" />}{label}
      </a>)}
    </nav>
  </main>;
}
