"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useVapictSession } from "@/hooks/useVapictSession";
import { API_URL } from "@/services/apiClient";
import { SECTION_ALIAS, type FocusKey, type SectionKey } from "@/lib/focus";
import type { Dashboard } from "@/lib/types";
import AppHeader from "@/components/AppHeader";
import TaperHud from "@/components/TaperHud";
import SectionPanel from "@/components/SectionPanel";
import GuideDrawer, { GUIDE_STEPS } from "@/components/GuideDrawer";
import VapeOnboardingModal from "@/components/VapeOnboardingModal";
import CheckinDrawer from "@/components/CheckinDrawer";
import ScheduleControlPanel from "@/components/ScheduleControlPanel";
import TodoPanel from "@/components/TodoPanel";
import CravingAlertSheet from "@/components/CravingAlertSheet";
import AccountPanel, { type AccountMode } from "@/components/AccountPanel";
import type { PuffSignal } from "@/components/VapeStage3D";

// WebGL is client-only.
const VapeStage3D = dynamic(() => import("@/components/VapeStage3D"), { ssr: false });

const PANEL_W = 460; // desktop section panel width (px)

export default function Home() {
  const session = useVapictSession();
  const { dashboard: data, status, intent } = session;

  const [prev, setPrev] = useState<Dashboard | null>(null);
  const [anchor, setAnchor] = useState(() => Date.now());
  const [focus, setFocus] = useState<FocusKey>("overview");
  const [guideStep, setGuideStep] = useState<number | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [onboarding, setOnboarding] = useState<"first" | "replace" | null>(null);
  const [bellOpen, setBellOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState<AccountMode | null>(null);
  const [puff, setPuff] = useState<PuffSignal | null>(null);

  const lastData = useRef<Dashboard | null>(null);
  const lastOpen = useRef<SectionKey | null>(null);

  // keep the previous dashboard (for "▲ 0.3" deltas) and re-anchor countdowns
  useEffect(() => {
    if (!data) return;
    if (lastData.current && lastData.current !== data) setPrev(lastData.current);
    lastData.current = data;
    setAnchor(Date.now());
  }, [data]);

  useEffect(() => {
    if (status === "onboarding") setOnboarding((o) => o ?? "first");
    if (status === "ready") setOnboarding((o) => (o === "first" ? null : o)); // e.g. after logging in
  }, [status]);

  // notification taps / web reminders
  useEffect(() => {
    if (intent) {
      setBellOpen(false);
      setTasksOpen(false);
    }
  }, [intent]);

  // logged puffs -> puff animation on the 3D vape
  useEffect(() => {
    const l = session.lastLog;
    if (l && l.puffs > 0) setPuff({ id: l.id, durations: Array(Math.min(6, l.puffs)).fill(2200), binge: l.puffs >= 6 });
  }, [session.lastLog]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMq = () => setIsDesktop(mq.matches);
    onMq();
    mq.addEventListener("change", onMq);
    const q = new URLSearchParams(window.location.search);
    const sec = SECTION_ALIAS[q.get("section") ?? ""];
    if (sec) setFocus(sec);
    if (q.get("guide") === "1") {
      const n = Math.min(Math.max(Number(q.get("step") ?? 1) - 1, 0), GUIDE_STEPS.length - 1) || 0;
      setGuideStep(n);
      setFocus(GUIDE_STEPS[n].open);
    }
    return () => mq.removeEventListener("change", onMq);
  }, []);

  const openSection = useCallback((k: FocusKey) => {
    setFocus(k);
    if (k !== "overview" && window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => document.getElementById("section-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }, []);
  const selectSection = useCallback((k: SectionKey) => openSection(focus === k ? "overview" : k), [focus, openSection]);

  const goStep = useCallback(
    (n: number) => {
      const i = Math.min(Math.max(n, 0), GUIDE_STEPS.length - 1);
      setGuideStep(i);
      openSection(GUIDE_STEPS[i].open);
    },
    [openSection],
  );
  const closeGuide = useCallback(() => {
    setGuideStep(null);
    setFocus("overview");
  }, []);

  const overlays = (
    <>
      <VapeOnboardingModal
        open={onboarding !== null}
        presets={session.presets}
        replacing={onboarding === "replace"}
        nextTargetDays={data?.taper.ladder.next_target_days}
        goalDays={data?.taper.ladder.goal_days}
        permission={session.permission}
        onStart={session.startNewVape}
        onSchedule={session.updateNotificationSchedule}
        onRequestPermission={session.requestNotificationPermission}
        onClose={() => {
          setOnboarding(null);
          if (status === "onboarding") session.refresh();
        }}
        onLogin={() => {
          setOnboarding(null);
          setAccountOpen("login");
        }}
      />
      <AccountPanel
        open={accountOpen !== null || status === "login"}
        account={session.account}
        initialMode={accountOpen ?? "login"}
        expired={status === "login"}
        onCreate={session.createAccount}
        onLogin={session.logIn}
        onLogout={session.logOut}
        onClose={() => {
          setAccountOpen(null);
          if (status === "onboarding") setOnboarding("first");
        }}
      />
      <CheckinDrawer
        open={intent?.type === "checkin"}
        periodStart={intent?.type === "checkin" ? intent.periodStart : undefined}
        periodEnd={intent?.type === "checkin" ? intent.periodEnd : undefined}
        kind={intent?.type === "checkin" ? intent.kind : undefined}
        source={intent?.type === "checkin" ? intent.source : undefined}
        lastCheckinAt={data?.taper.learning.last_checkin_at}
        onSubmit={session.logPeriodCheckin}
        onClose={session.clearIntent}
      />
      <CravingAlertSheet
        open={intent?.type === "craving_alert"}
        title={intent?.type === "craving_alert" ? intent.title : ""}
        body={intent?.type === "craving_alert" ? intent.body : ""}
        todoId={intent?.type === "craving_alert" ? intent.todoId : null}
        alert={session.composedCravingAlert}
        onCompleteTodo={(id) => {
          session.clearIntent();
          session.toggleTaskDone(id, true);
        }}
        onClose={session.clearIntent}
      />
      {session.praise && (
        <div
          role="status"
          className="tick-in fixed top-[4.5rem] left-1/2 z-[61] w-[min(92vw,460px)] -translate-x-1/2 border border-[#18e08f]/60 bg-ink/95 px-5 py-4 shadow-xl shadow-black/60 backdrop-blur-md"
        >
          <p className="font-mono text-[11px] tracking-[0.12em] text-[#18e08f] uppercase">● No puffs</p>
          <p className="mt-1.5 text-[16px] leading-snug text-paper">{session.praise}</p>
          <button onClick={session.clearPraise} className="mt-3 font-mono text-[11.5px] tracking-[0.1em] text-mute uppercase hover:text-paper">
            Got it
          </button>
        </div>
      )}
      {session.toast && (
        <div role="status" className="tick-in fixed top-[4.5rem] left-1/2 z-[60] w-max max-w-[92vw] -translate-x-1/2 border border-hair bg-ink/95 px-4 py-2.5 text-[14px] text-paper shadow-xl shadow-black/60 backdrop-blur-md">
          {session.toast}
        </div>
      )}
    </>
  );

  return (
    <>
      {data ? renderMain(data) : renderWaiting()}
      {overlays}
    </>
  );

  function renderWaiting() {
    return (
      <div className="flex min-h-dvh flex-col">
        <AppHeader
          settings={null}
          isNative={session.platform !== "web"}
          guideOn={false}
          onGuide={() => undefined}
          onBell={() => undefined}
          offline={session.offline}
          account={session.account}
          onAccount={() => {
            setOnboarding(null); // one form at a time; closing the account form brings setup back
            setAccountOpen(session.account ? "save" : "login");
          }}
        />
        <main className="grid flex-1 place-items-center px-6 text-center font-mono text-[12px] tracking-[0.08em] uppercase">
          {status === "error" ? (
            <div className="max-w-md space-y-3">
              <p className="text-signal">● Can&apos;t reach Vapict</p>
              <p className="text-mute normal-case">
                Check your internet connection. Running it yourself? Start the backend at <span className="text-paper">{API_URL}</span>
              </p>
              <button onClick={session.refresh} className="border border-hair px-4 py-2 text-paper hover:border-paper/50">
                Try again
              </button>
            </div>
          ) : status === "login" ? (
            <p className="text-mute">Log in to continue…</p>
          ) : status === "onboarding" ? (
            <p className="text-mute">Let&apos;s set up your vape…</p>
          ) : (
            <p className="blink text-mute">Loading…</p>
          )}
        </main>
      </div>
    );
  }

  function renderMain(data: Dashboard) {
  const cravingActive = data.insights.craving.windows.some((w) => w.status === "active");
  const open: SectionKey | null = focus === "overview" ? null : focus;
  if (open) lastOpen.current = open;
  const shown = open ?? lastOpen.current; // keep content while the panel slides out

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <AppHeader
        settings={data.notifications.settings}
        isNative={session.platform !== "web"}
        guideOn={guideStep !== null}
        onGuide={() => (guideStep === null ? goStep(0) : closeGuide())}
        onBell={() => setBellOpen(true)}
        onTasks={() => setTasksOpen(true)}
        openTasks={session.todos.filter((t) => !t.completed).length}
        offline={session.offline}
        account={session.account}
        onAccount={() => setAccountOpen("save")}
      />

      <div className="relative flex-1 lg:min-h-0">
        <section id="stage" className="relative h-[calc(100svh-3.5rem)] min-h-[560px] overflow-hidden border-b border-hair lg:absolute lg:inset-0 lg:h-auto lg:border-b-0">
          <div className="stage-grid absolute inset-0" />
          <div className="absolute inset-0">
            <VapeStage3D
              remainingPct={data.taper.usage.remaining_pct}
              burnPaceStatus={data.taper.pace.has_data ? data.taper.pace.status : "on_pace"}
              cravingActive={cravingActive}
              focus={focus}
              puff={puff}
              onReady={() => setModelReady(true)}
              onSelect={selectSection}
              showLabels={modelReady}
              viewShift={open && isDesktop ? PANEL_W : 0}
              paused={onboarding !== null || accountOpen !== null || tasksOpen || bellOpen || intent !== null}
            />
          </div>
          <TaperHud
            data={data}
            todos={session.todos}
            isNative={session.platform !== "web"}
            onDoneTask={(id) => session.toggleTaskDone(id, true)}
            onOpenTasks={() => setTasksOpen(true)}
            anchor={anchor}
            onOpenSection={(k) => openSection(k)}
            onCravingFeedback={session.answerCravingFeedback}
            panelOpen={!!open && isDesktop}
            showHint={!open && guideStep === null && modelReady}
            onLog={() => session.openCheckin()}
            onDue={(d) => session.openCheckin({ periodStart: d.period_start, periodEnd: d.period_end, kind: d.kind })}
          />
        </section>

        <aside
          id="section-panel"
          aria-hidden={!open}
          className={`min-w-0 border-hair bg-ink lg:absolute lg:inset-y-0 lg:right-0 lg:z-10 lg:w-[460px] lg:border-l lg:shadow-[-24px_0_48px_rgb(0_0_0/0.45)] lg:transition-transform lg:duration-700 lg:ease-[cubic-bezier(0.22,1,0.36,1)] ${
            open ? "lg:translate-x-0" : "hidden lg:block lg:translate-x-full"
          }`}
        >
          {shown && (
            <SectionPanel
              section={shown}
              data={data}
              prev={prev}
              anchor={anchor}
              onSelect={(k) => openSection(k)}
              onClose={() => setFocus("overview")}
              onStartNew={() => setOnboarding("replace")}
              onStartAlerts={() => session.setInterventionEnabled(true)}
              onOpenTasks={() => setTasksOpen(true)}
              onCravingFeedback={session.answerCravingFeedback}
            />
          )}
        </aside>
      </div>

      <TodoPanel
        open={tasksOpen}
        todos={session.todos}
        onAdd={session.createTask}
        onToggle={(id) => session.toggleTaskDone(id)}
        onDelete={session.removeTask}
        onClose={() => setTasksOpen(false)}
      />
      {guideStep !== null && <GuideDrawer step={guideStep} onStep={goStep} onClose={closeGuide} />}
      <ScheduleControlPanel
        open={bellOpen}
        state={data.notifications}
        permission={session.permission}
        push={session.push}
        isNative={session.platform !== "web"}
        onSave={session.updateNotificationSchedule}
        onLearning={session.setLearningEnabled}
        onIntervention={session.setInterventionEnabled}
        onRequestPermission={session.requestNotificationPermission}
        onTest={session.sendTestNotification}
        onClose={() => setBellOpen(false)}
      />
    </div>
  );
  }
}
