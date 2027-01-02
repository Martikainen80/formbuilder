import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Flag,
  Flame,
  HeartPulse,
  Info,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { getRecoveryTier } from '../data/mockData';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import type { AiFtpEstimate } from '../services/fitness/aiFtpEngine';
import type { GamificationSummary } from '../services/gamification/gamificationEngine';
import type {
  FormSummary,
  NavTab,
  PlannedWeek,
  RebalanceSuggestion,
  RideActivity,
  RiderCardMonthlySnapshot,
  RiderProfile,
  SeasonPlan,
  StructuredWorkout,
  WhoopDayMetric,
} from '../types/cycling';
import {
  buildSpontaneousExtendedWorkout,
  getWorkoutScienceBrief,
} from '../services/fitness/planGenerator';
import {
  buildMorningCoachBriefing,
  computeWeeklyBudgetAndReview,
} from '../services/coach/coachInsights';
import { ProRiderCard } from './ProRiderCard';
import { WorkoutBars } from './WorkoutBars';

interface OverviewPageProps {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  formSummary: FormSummary;
  whoopHistory: WhoopDayMetric[];
  whoopSyncing?: boolean;
  onSyncWhoop?: () => void;
  workouts: StructuredWorkout[];
  plannedWeeks?: PlannedWeek[];
  activities: RideActivity[];
  gamification?: GamificationSummary;
  aiFtp?: AiFtpEstimate;
  rebalanceSuggestion?: RebalanceSuggestion | null;
  onAcceptRebalance?: () => void;
  onDismissRebalance?: () => void;
  onAdjustTodayWorkout?: (deltaPct: number) => void;
  onAdoptAiFtp?: (nextFtp: number) => void;
  onSaveMonthlySnapshot?: (snapshot: RiderCardMonthlySnapshot) => void;
  onStartWorkout: (workout: StructuredWorkout) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenCoachWithPrompt?: (draft: string, autoSend?: boolean) => void;
}

const DAY_KEYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const;
const WEEK_ORDER = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;

function getTodayDateMeta() {
  const nowDt = new Date();
  const todayIso = `${nowDt.getFullYear()}-${String(nowDt.getMonth() + 1).padStart(2, '0')}-${String(
    nowDt.getDate()
  ).padStart(2, '0')}`;
  const todayKey = DAY_KEYS[nowDt.getDay()];
  const todayOrderIdx = WEEK_ORDER.indexOf(todayKey);
  return { todayIso, todayKey, todayOrderIdx };
}

function formatUpcomingScheduleBadge(
  workout: StructuredWorkout,
  todayIso: string
): { relativeLabel: string; dateLabel: string } {
  const iso = workout.scheduledIsoDate;
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const tMs = Date.parse(`${todayIso}T12:00:00`);
    const wMs = Date.parse(`${iso}T12:00:00`);
    const diffDays = Math.round((wMs - tMs) / 86400000);
    const [, mm, dd] = iso.split('-');
    const dayPrefix = workout.scheduledDay ? `${workout.scheduledDay}, ` : '';
    const dateLabel = `${dayPrefix}${dd}.${mm}.`;
    if (diffDays <= 0) return { relativeLabel: 'Heute', dateLabel };
    if (diffDays === 1) return { relativeLabel: 'Morgen', dateLabel };
    if (diffDays === 2) return { relativeLabel: 'Übermorgen', dateLabel };
    return { relativeLabel: `In ${diffDays} Tagen`, dateLabel };
  }
  return {
    relativeLabel: workout.scheduledDay ? `Am ${workout.scheduledDay}` : 'Als Nächstes',
    dateLabel: workout.scheduledDay ?? 'Wochenplan',
  };
}

function resolveActivityIso(act: RideActivity): string {
  if (act.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(act.isoDate)) return act.isoDate;
  const parts = (act.date || '').split('.');
  if (parts.length === 3 && parts[2]?.length === 4) {
    return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  return '';
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  profile,
  seasonPlan,
  formSummary,
  whoopHistory,
  whoopSyncing = false,
  onSyncWhoop,
  workouts,
  plannedWeeks = [],
  activities,
  gamification,
  aiFtp,
  rebalanceSuggestion,
  onAcceptRebalance,
  onDismissRebalance,
  onAdjustTodayWorkout,
  onAdoptAiFtp,
  onSaveMonthlySnapshot,
  onStartWorkout,
  onNavigate,
  onOpenCoachWithPrompt,
}) => {
  const [showScienceInfo, setShowScienceInfo] = useState(false);
  const [showWeeklyReview, setShowWeeklyReview] = useState(false);
  const [briefingAdjusted, setBriefingAdjusted] = useState(false);
  const [aiFtpDismissed, setAiFtpDismissed] = useState(false);
  const [todayMeta] = useState(getTodayDateMeta);
  const { todayIso, todayKey, todayOrderIdx } = todayMeta;
  const hasWhoopData = whoopHistory.length > 0;
  const latestWhoop = whoopHistory[whoopHistory.length - 1] ?? {
    date: '–',
    recoveryPct: 0,
    hrvMs: 0,
    restingHr: profile.restingHrBaseline,
    sleepPerfPct: 0,
    strain: 0,
  };
  const prevWhoop = whoopHistory[Math.max(0, whoopHistory.length - 2)] ?? latestWhoop;
  const tier = hasWhoopData ? getRecoveryTier(latestWhoop.recoveryPct) : 'amber';
  const ringColor = !hasWhoopData
    ? '#64748b'
    : tier === 'green'
    ? '#22c55e'
    : tier === 'amber'
    ? '#f59e0b'
    : '#ef4444';

  // Live detection of ALL trainings already completed today (FormBuilder, Strava/Zwift, WHOOP)
  const todayActivities = useMemo(
    () => activities.filter((a) => resolveActivityIso(a) === todayIso),
    [activities, todayIso]
  );

  const rideableWorkouts = useMemo(
    () => workouts.filter((w) => !w.isExternalActivity && w.intervals.length > 0),
    [workouts]
  );
  const freeRideWorkout = rideableWorkouts.find((w) => w.id === 'wo-free-ride-z2') ?? null;
  const scheduledToday = rideableWorkouts.find(
    (w) =>
      w.scheduledIsoDate === todayIso ||
      (!w.scheduledIsoDate && (w.scheduledDay === todayKey || w.scheduledDay === 'Heute'))
  );
  const isTodayDone = todayActivities.length > 0 || Boolean(scheduledToday?.completed);

  // Next uncompleted planned workout (later this week, or first workout in upcoming weeks)
  const nextPlannedWorkout = useMemo<StructuredWorkout | null>(() => {
    const laterThisWeek = rideableWorkouts.find((w) => {
      if (w.completed || w.id === 'wo-free-ride-z2' || w.id === 'wo-ftp-ramp-test') return false;
      if (w.scheduledIsoDate) return w.scheduledIsoDate > todayIso;
      if (!w.scheduledDay) return false;
      const idx = WEEK_ORDER.indexOf(w.scheduledDay as (typeof WEEK_ORDER)[number]);
      return idx > todayOrderIdx;
    });
    if (laterThisWeek) return laterThisWeek;
    for (let i = 1; i < plannedWeeks.length; i++) {
      const candidate = (plannedWeeks[i]?.workouts ?? []).find(
        (w) => !w.isExternalActivity && !w.completed && w.intervals.length > 0
      );
      if (candidate) return candidate;
    }
    return null;
  }, [rideableWorkouts, plannedWeeks, todayIso, todayOrderIdx]);

  const nextScheduledWorkout = nextPlannedWorkout ?? freeRideWorkout ?? rideableWorkouts[0];
  const nextScheduleMeta = nextPlannedWorkout
    ? formatUpcomingScheduleBadge(nextPlannedWorkout, todayIso)
    : null;

  const heroWorkout = !isTodayDone ? scheduledToday ?? nextScheduledWorkout : nextScheduledWorkout;

  const todaySummary = useMemo(() => {
    if (todayActivities.length === 0) return null;
    const totalMin = todayActivities.reduce((s, a) => s + (a.durationMin || 0), 0);
    const totalTss = todayActivities.reduce((s, a) => s + (a.tss || 0), 0);
    const totalKm = Number(todayActivities.reduce((s, a) => s + (a.distanceKm || 0), 0).toFixed(1));
    const totalElev = Math.round(todayActivities.reduce((s, a) => s + (a.elevationM || 0), 0));
    const primary = todayActivities[0];
    const hrGuardDowns = todayActivities.reduce(
      (s, a) => s + (a.hrGuardEvents ?? []).filter((e) => e.direction === 'down').length,
      0
    );
    return {
      count: todayActivities.length,
      primary,
      totalMin,
      totalTss,
      totalKm,
      totalElev,
      hrGuardDowns,
    };
  }, [todayActivities]);

  const morningBriefing = buildMorningCoachBriefing({
    profile,
    latestWhoop,
    whoopHistory,
    formSummary,
    todayWorkout: isTodayDone ? undefined : scheduledToday,
    activities,
  });

  const weeklyBudget = computeWeeklyBudgetAndReview({
    plannedWeeks,
    activities,
    whoopHistory,
  });

  const totalSessions = activities.length;
  const weeklyHours = Number((weeklyBudget.doneMin / 60).toFixed(1));
  const wkg = (profile.ftp / profile.weightKg).toFixed(2);
  const phaseInfo = PHASE_META[formSummary.currentPhase];

  // SVG Ring math
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - latestWhoop.recoveryPct / 100);

  return (
    <>
      {/* ==================== DYNAMIC LIVE-STAND HERO STAGE ==================== */}
      <section
        className="zwift-hero-stage"
        aria-label="Heutiger Live-Stand"
        style={
          isTodayDone
            ? {
                borderColor: 'rgba(34, 197, 94, 0.45)',
                background:
                  'radial-gradient(circle at 86% 18%, rgba(34, 197, 94, 0.16), transparent 52%), linear-gradient(135deg, rgba(16, 26, 22, 0.96), rgba(14, 16, 22, 0.98))',
              }
            : undefined
        }
      >
        {/* Atmospheric Alpine Silhouette + Glowing Elevation Curve */}
        <svg
          className="zwift-hero-mountain"
          viewBox="0 0 560 280"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="heroMtnFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isTodayDone ? '#22c55e' : '#fc6719'} stopOpacity="0.22" />
              <stop offset="100%" stopColor="#0e1014" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="heroCurveStroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={isTodayDone ? '#22c55e' : '#fc6719'} stopOpacity="0.15" />
              <stop offset="60%" stopColor={isTodayDone ? '#22c55e' : '#fc6719'} stopOpacity="0.85" />
              <stop offset="100%" stopColor={isTodayDone ? '#86efac' : '#ffb36b'} stopOpacity="1" />
            </linearGradient>
          </defs>
          <path
            d="M 40 280 L 145 182 L 220 212 L 325 118 L 415 152 L 505 64 L 560 98 L 560 280 Z"
            fill="rgba(255,255,255,0.03)"
          />
          <path
            d="M 0 265 C 95 258, 165 215, 245 206 C 325 197, 365 135, 435 124 C 485 116, 520 72, 560 36 L 560 280 L 0 280 Z"
            fill="url(#heroMtnFill)"
          />
          <path
            d="M 0 265 C 95 258, 165 215, 245 206 C 325 197, 365 135, 435 124 C 485 116, 520 72, 560 36"
            fill="none"
            stroke="url(#heroCurveStroke)"
            strokeWidth="3"
          />
        </svg>

        <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: 15 }}>
          {/* Top Eyebrow Strip */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                className="tag"
                style={{
                  background: isTodayDone ? 'rgba(34, 197, 94, 0.22)' : 'rgba(252, 103, 25, 0.2)',
                  color: isTodayDone ? '#86efac' : '#ff9c63',
                  borderColor: isTodayDone ? 'rgba(34, 197, 94, 0.5)' : 'rgba(252, 103, 25, 0.45)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                {isTodayDone ? (
                  <>
                    <CheckCircle2 size={13} />
                    HEUTE ({todayKey}) · ERLEDIGT
                  </>
                ) : scheduledToday ? (
                  `HEUTE (${todayKey}) · ${scheduledToday.category}`
                ) : (
                  `HEUTE (${todayKey}) · RUHETAG`
                )}
              </span>
              <span
                className="tag"
                style={{
                  color: phaseInfo.color,
                  background: phaseInfo.bg,
                  borderColor: `${phaseInfo.color}44`,
                  textTransform: 'uppercase',
                }}
              >
                {phaseInfo.label}
              </span>
              {weeklyBudget.plannedRidesCount > 0 && (
                <span className="tag tag-amber mono">
                  Woche: ★ {weeklyBudget.doneRidesCount}/{weeklyBudget.plannedRidesCount} ({weeklyBudget.pctMin} %)
                </span>
              )}
              {formSummary.daysToNextAEvent !== undefined && formSummary.nextAEvent && (
                <span className="tag tag-green mono">
                  {formSummary.nextAEvent.name} · noch {formSummary.daysToNextAEvent} T
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                className="mono"
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  fontSize: 11.5,
                  fontWeight: 700,
                  background: hasWhoopData ? `${ringColor}24` : 'rgba(255,255,255,0.06)',
                  border: `1px solid ${hasWhoopData ? `${ringColor}66` : 'var(--border-subtle)'}`,
                  color: hasWhoopData ? ringColor : 'var(--text-secondary)',
                }}
              >
                WHOOP: {hasWhoopData ? `${latestWhoop.recoveryPct}% READY` : 'OFFLINE'}
              </span>
            </div>
          </div>

          {/* STATE 1: TODAY'S TRAINING ALREADY COMPLETED -> LIVE STATUS & RECOVERY FOCUS */}
          {isTodayDone ? (
            <>
              <div>
                <h1 className="zwift-hero-title">
                  {todaySummary
                    ? todaySummary.count === 1
                      ? `${todaySummary.primary.title} · ABGESCHLOSSEN ✓`
                      : `${todaySummary.count} EINHEITEN HEUTE · ${todaySummary.totalMin} MIN ✓`
                    : `${scheduledToday?.title ?? 'TAGESZIEL'} · ERLEDIGT ✓`}
                </h1>
                <p style={{ marginTop: 6, fontSize: 13.5, color: 'var(--text-secondary)', maxWidth: 720, lineHeight: 1.5 }}>
                  Starke Arbeit heute — dein Pensum für {todayKey} ist im Kasten. Jetzt zählen Kohlenhydrate, Flüssigkeit und Erholung, damit dein Körper den Reiz in neue Watt umsetzt.
                  {nextScheduledWorkout && nextScheduledWorkout.id !== 'wo-free-ride-z2' && (
                    <>
                      {' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        Nächstes geplantes Training: {nextScheduledWorkout.scheduledDay ?? 'Kommende Woche'} · {nextScheduledWorkout.title} ({nextScheduledWorkout.durationMin} min).
                      </strong>
                    </>
                  )}
                </p>
              </div>

              {/* Live Recorded Metrics from Today's Completed Ride(s) */}
              {todaySummary && (
                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    padding: '12px 14px',
                    borderRadius: 12,
                    background: 'rgba(10, 14, 16, 0.72)',
                    border: '1px solid rgba(34, 197, 94, 0.28)',
                  }}
                >
                  <div className="zwift-stat-chip">
                    {todaySummary.totalMin} min <span>DAUER HEUTE</span>
                  </div>
                  {todaySummary.primary.avgPower > 0 && (
                    <div className="zwift-stat-chip">
                      {todaySummary.primary.avgPower} W{' '}
                      <span>
                        Ø{todaySummary.primary.normalizedPower > 0 ? ` · NP ${todaySummary.primary.normalizedPower} W` : ''}
                      </span>
                    </div>
                  )}
                  {todaySummary.primary.avgHr > 0 && (
                    <div className="zwift-stat-chip">
                      {todaySummary.primary.avgHr} bpm <span>Ø PULS</span>
                    </div>
                  )}
                  <div className="zwift-stat-chip">
                    {todaySummary.totalTss} <span>TSS HEUTE</span>
                  </div>
                  {(todaySummary.totalKm > 0 || todaySummary.totalElev > 0) && (
                    <div className="zwift-stat-chip">
                      {todaySummary.totalKm} km <span>{todaySummary.totalElev} hm</span>
                    </div>
                  )}
                  {todaySummary.hrGuardDowns > 0 && (
                    <div
                      className="zwift-stat-chip"
                      style={{ borderColor: 'rgba(245, 158, 11, 0.45)', color: '#fcd34d' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fcd34d' }}>
                        <Shield size={12} /> HF-Guard {todaySummary.hrGuardDowns}× aktiv
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Post-Workout Live Actions (No nagging "JETZT FAHREN"!) */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <div className="zwift-stat-chip">
                    Form {formSummary.formScore}/100 <span>{formSummary.statusLabel}</span>
                  </div>
                  <div className="zwift-stat-chip">
                    {profile.ftp} W <span>{wkg} W/kg · {profile.weightKg.toFixed(1)} kg</span>
                  </div>
                  {aiFtp && (
                    <div
                      className="zwift-stat-chip"
                      title={aiFtp.dailyReason}
                      style={{
                        borderColor:
                          aiFtp.dailyStatus === 'push'
                            ? 'rgba(34, 197, 94, 0.45)'
                            : aiFtp.dailyStatus === 'recover'
                            ? 'rgba(239, 68, 68, 0.45)'
                            : aiFtp.dailyStatus === 'moderate'
                            ? 'rgba(245, 158, 11, 0.45)'
                            : undefined,
                      }}
                    >
                      ~{aiFtp.dailyFtpWatts} W <span>TAGES-FTP · {aiFtp.dailyReadinessPct} %</span>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    id="btn-overview-coach"
                    type="button"
                    className="btn btn-accent"
                    onClick={() => {
                      const rideTitle = todaySummary?.primary.title ?? scheduledToday?.title ?? 'mein heutiges Training';
                      const draft = `Ich habe heute «${rideTitle}» absolviert (${
                        todaySummary ? `${todaySummary.totalMin} min, ${todaySummary.totalTss} TSS` : 'erledigt'
                      }). Wie bewertest du die Einheit und wie soll ich mich für die nächsten Tage erholen?`;
                      if (onOpenCoachWithPrompt) onOpenCoachWithPrompt(draft, true);
                      else onNavigate('coach');
                    }}
                  >
                    <Sparkles size={14} />
                    Coach-Auswertung
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onNavigate('analytics')}
                  >
                    <BarChart3 size={14} color="#38bdf8" />
                    Statistiken
                  </button>
                  {freeRideWorkout && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => onStartWorkout(freeRideWorkout)}
                    >
                      <Play size={13} />
                      Locker ausrollen
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* STATE 2 & 3: TRAINING STILL OPEN TODAY OR REST DAY */
            <>
              <div>
                <h1 className="zwift-hero-title">
                  {scheduledToday
                    ? `${scheduledToday.title} · ${scheduledToday.durationMin} MIN`
                    : 'RUHETAG — FORM AUFBAUEN'}
                </h1>
                <p style={{ marginTop: 6, fontSize: 13.5, color: 'var(--text-secondary)', maxWidth: 680 }}>
                  {scheduledToday
                    ? scheduledToday.rationale || formSummary.explanation
                    : `Erholung wandelt deine letzten Trainingsreize in echte Watt-Steigerung um. Nächste geplante Einheit: ${
                        nextScheduledWorkout ? `${nextScheduledWorkout.title} (${nextScheduledWorkout.scheduledDay ?? 'Wochenplan'})` : 'Freies Fahren'
                      }.`}
                </p>
              </div>

              {/* Prominent Workout Ramp Bars */}
              {heroWorkout && (
                <div
                  style={{
                    padding: '12px 14px 10px',
                    borderRadius: 12,
                    background: 'rgba(10, 12, 16, 0.66)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    backdropFilter: 'blur(6px)',
                  }}
                >
                  <WorkoutBars intervals={heroWorkout.intervals} height={88} />
                </div>
              )}

              {/* Bottom Action Row: Stat Chips + Signature Angled Aero CTA */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                  flexWrap: 'wrap',
                  paddingTop: 2,
                }}
              >
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {heroWorkout && (
                    <>
                      <div className="zwift-stat-chip">
                        {heroWorkout.durationMin}:00 <span>DAUER</span>
                      </div>
                      <div className="zwift-stat-chip">
                        {heroWorkout.tss} <span>TSS</span>
                      </div>
                      <div className="zwift-stat-chip">
                        IF {heroWorkout.intensityFactor} <span>INTENSITÄT</span>
                      </div>
                    </>
                  )}
                  <div className="zwift-stat-chip">
                    {profile.ftp} W <span>FTP · {wkg} W/kg</span>
                  </div>
                  {aiFtp && (
                    <div
                      className="zwift-stat-chip"
                      title={aiFtp.dailyReason}
                      style={{
                        borderColor:
                          aiFtp.dailyStatus === 'push'
                            ? 'rgba(34, 197, 94, 0.45)'
                            : aiFtp.dailyStatus === 'recover'
                            ? 'rgba(239, 68, 68, 0.45)'
                            : aiFtp.dailyStatus === 'moderate'
                            ? 'rgba(245, 158, 11, 0.45)'
                            : undefined,
                      }}
                    >
                      ~{aiFtp.dailyFtpWatts} W <span>TAGES-FTP · {aiFtp.dailyReadinessPct} %</span>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {heroWorkout && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setShowScienceInfo((v) => !v)}
                    >
                      <Info size={14} color="#fc6719" />
                      {showScienceInfo ? 'Details ausblenden' : 'Details & Warum'}
                    </button>
                  )}
                  {scheduledToday && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => onStartWorkout(buildSpontaneousExtendedWorkout(scheduledToday, 120))}
                    >
                      Spontan 120 min
                    </button>
                  )}
                  <button
                    id="btn-overview-coach"
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      const draft = scheduledToday
                        ? `Heute (${todayKey}) steht «${scheduledToday.title}» (${scheduledToday.durationMin} min) auf dem Plan. Passt das zu meiner heutigen Form oder sollen wir es anpassen?`
                        : `Heute (${todayKey}) ist Ruhetag. Wie sieht dein Plan für meine restliche Woche aus?`;
                      if (onOpenCoachWithPrompt) onOpenCoachWithPrompt(draft);
                      else onNavigate('coach');
                    }}
                  >
                    <Sparkles size={14} color="#fc6719" />
                    Coach
                  </button>
                  {heroWorkout && (
                    <button
                      id="btn-overview-start-ride"
                      type="button"
                      className="btn btn-aero"
                      onClick={() => onStartWorkout(heroWorkout)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <Play size={16} fill="currentColor" />
                        {scheduledToday ? 'JETZT FAHREN' : 'SPONTAN FAHREN'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Expandable Sports Science Brief */}
              {showScienceInfo && heroWorkout && (() => {
                const sci = getWorkoutScienceBrief(heroWorkout);
                return (
                  <div
                    style={{
                      padding: 13,
                      borderRadius: 10,
                      background: 'rgba(14, 16, 20, 0.86)',
                      border: '1px solid rgba(252, 103, 25, 0.35)',
                      fontSize: 12.5,
                      lineHeight: 1.55,
                      display: 'grid',
                      gap: 6,
                    }}
                  >
                    <div>
                      <strong style={{ color: '#ff9c63' }}>Trainingslehre:</strong> {sci.principle}
                    </div>
                    <div>
                      <strong>Was es bringt:</strong> {sci.physiologicalBenefit}
                    </div>
                    <div>
                      <strong>Warum eingeplant:</strong> {sci.whyScheduled}
                    </div>
                    <div>
                      <strong>Tipp für die Ausführung:</strong> {sci.executionCue}
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </section>

      {/* ==================== NÄCHSTES GEPLANTES TRAINING (VORSCHAU) ==================== */}
      {nextPlannedWorkout && (isTodayDone || Boolean(scheduledToday)) && (
        <section
          className="surface-card"
          aria-label="Nächstes geplantes Training"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            borderColor: 'rgba(56, 189, 248, 0.28)',
            background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.06), var(--bg-surface))',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span
                  className="tag mono"
                  style={{
                    background: 'rgba(56, 189, 248, 0.16)',
                    borderColor: 'rgba(56, 189, 248, 0.4)',
                    color: '#7dd3fc',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Calendar size={12} />
                  NÄCHSTES TRAINING · {nextScheduleMeta?.relativeLabel} ({nextScheduleMeta?.dateLabel})
                </span>
                <span className="tag" style={{ textTransform: 'uppercase', fontSize: 10.5 }}>
                  {nextPlannedWorkout.category}
                </span>
              </div>
              <div className="card-title" style={{ fontSize: 18 }}>
                {nextPlannedWorkout.title} · {nextPlannedWorkout.durationMin} min
              </div>
              {nextPlannedWorkout.rationale && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 680, lineHeight: 1.45 }}>
                  {nextPlannedWorkout.rationale}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onNavigate('plan')}
              >
                Wochenplan
                <ArrowRight size={13} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onStartWorkout(nextPlannedWorkout)}
                title="Dieses Training direkt im Cockpit starten"
              >
                <Play size={13} />
                Vorziehen
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              alignItems: 'center',
            }}
          >
            <div
              style={{
                flex: '1 1 240px',
                minWidth: 0,
                padding: '8px 10px 6px',
                borderRadius: 10,
                background: 'rgba(10, 12, 16, 0.55)',
                border: '1px solid rgba(255, 255, 255, 0.07)',
              }}
            >
              <WorkoutBars intervals={nextPlannedWorkout.intervals} height={46} />
            </div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
              <div className="zwift-stat-chip">
                {nextPlannedWorkout.durationMin} min <span>DAUER</span>
              </div>
              <div className="zwift-stat-chip">
                {nextPlannedWorkout.tss} <span>TSS</span>
              </div>
              <div className="zwift-stat-chip">
                IF {nextPlannedWorkout.intensityFactor} <span>INT.</span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ==================== FIFA PRO-RIDER CARD (STUDIO EDITION + MONTHLY ARCHIVE) ==================== */}
      <ProRiderCard
        profile={profile}
        formSummary={formSummary}
        whoopHistory={whoopHistory}
        activities={activities}
        gamification={gamification}
        onSaveMonthlySnapshot={onSaveMonthlySnapshot}
      />

      {/* AI-eFTP Trend Recommendation Banner (only shown when confidence is medium/high & delta >= ±5W) */}
      {aiFtp && aiFtp.shouldRecommendUpdate && !aiFtpDismissed && onAdoptAiFtp && (
        <div
          className="notice-banner"
          style={{
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            borderColor: 'rgba(252, 103, 25, 0.45)',
            background: 'linear-gradient(135deg, rgba(252, 103, 25, 0.12), rgba(15, 23, 42, 0.85))',
          }}
        >
          <div style={{ flex: '1 1 280px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 3 }}>
              <strong style={{ color: '#fb923c' }}>
                AI-eFTP Check: ~{aiFtp.estimatedFtp} W ({aiFtp.deltaWatts > 0 ? `+${aiFtp.deltaWatts}` : aiFtp.deltaWatts} W)
              </strong>
              <span className="tag mono" style={{ fontSize: 10 }}>
                {aiFtp.confidenceLabel} · {aiFtp.qualifyingRidesCount} Fahrten
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {aiFtp.trendReason}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => onAdoptAiFtp(aiFtp.estimatedFtp)}
            >
              Auf {aiFtp.estimatedFtp} W übernehmen
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setAiFtpDismissed(true)}
            >
              Später
            </button>
          </div>
        </div>
      )}

      {rebalanceSuggestion && !rebalanceSuggestion.applied && (
        <div className="notice-banner warn" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <strong>Automatische Wochen-Anpassung:</strong> {rebalanceSuggestion.message}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-accent btn-sm" onClick={onAcceptRebalance}>
              Woche anpassen
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onDismissRebalance}>
              Plan behalten
            </button>
          </div>
        </div>
      )}

      {/* ==================== COACH LIVE BRIEFING + WHOOP READINESS ==================== */}
      <section className="grid-main-aside">
        {/* Coach Briefing + Weekly Budget */}
        <div
          className="surface-card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 14,
            borderColor:
              isTodayDone || morningBriefing.verdict === 'push'
                ? 'rgba(34, 197, 94, 0.32)'
                : morningBriefing.verdict === 'recover'
                ? 'rgba(239, 68, 68, 0.38)'
                : 'rgba(252, 103, 25, 0.3)',
            background:
              isTodayDone || morningBriefing.verdict === 'push'
                ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.09), var(--bg-surface))'
                : morningBriefing.verdict === 'recover'
                ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.1), var(--bg-surface))'
                : 'linear-gradient(135deg, rgba(252, 103, 25, 0.1), var(--bg-surface))',
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={16} color={isTodayDone ? '#4ade80' : '#fc6719'} />
                <span className="card-title">
                  {isTodayDone ? 'Coach Live-Stand (Heute erledigt)' : 'Coach Morning Briefing'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {!isTodayDone &&
                  onAdjustTodayWorkout &&
                  !briefingAdjusted &&
                  (() => {
                    const delta =
                      morningBriefing.recommendedDeltaPct ??
                      (aiFtp && aiFtp.suggestedTodayDeltaPct !== 0 ? aiFtp.suggestedTodayDeltaPct : null);
                    if (delta === null || delta === 0) return null;
                    return (
                      <button
                        type="button"
                        className="btn btn-accent btn-sm"
                        onClick={() => {
                          onAdjustTodayWorkout(delta);
                          setBriefingAdjusted(true);
                        }}
                      >
                        {delta > 0 ? `Heute +${delta} % Push` : `Heute ${delta} % leichter`}
                      </button>
                    );
                  })()}
                {!isTodayDone && briefingAdjusted && (
                  <span className="tag tag-green" style={{ fontSize: 11.5 }}>
                    ✓ Heute angepasst
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowWeeklyReview((v) => !v)}
                >
                  {showWeeklyReview ? 'Rückblick ausblenden' : 'Wochen-Rückblick'}
                </button>
              </div>
            </div>

            <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 4 }}>
              {isTodayDone
                ? `Tagesziel erreicht · Wochenstand ${weeklyBudget.pctMin} %`
                : `${morningBriefing.greeting} · ${morningBriefing.headline}`}
            </div>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
              {isTodayDone
                ? `Dein heutiges Training (${
                    todaySummary ? `${todaySummary.totalMin} min · ${todaySummary.totalTss} TSS` : 'abgeschlossen'
                  }) ist im Wochen-Budget und in deiner Form (CTL ${formSummary.ctl}, Form-Score ${formSummary.formScore}/100) bereits live eingerechnet.${
                    nextScheduledWorkout && nextScheduledWorkout.id !== 'wo-free-ride-z2'
                      ? ` Als Nächstes wartet «${nextScheduledWorkout.title}» (${nextScheduledWorkout.scheduledDay ?? 'nächste Woche'}).`
                      : ''
                  }`
                : morningBriefing.message}
            </p>
          </div>

          {/* Weekly Ist vs. Soll Budget Bar */}
          {weeklyBudget.plannedMin > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  <strong style={{ color: 'var(--text-primary)' }}>Wochen-Budget:</strong>{' '}
                  {(weeklyBudget.doneMin / 60).toFixed(1)} / {(weeklyBudget.plannedMin / 60).toFixed(1)} h ({weeklyBudget.pctMin} %)
                </span>
                <span>
                  {weeklyBudget.doneTss} / {weeklyBudget.plannedTss} TSS · ★ {weeklyBudget.doneRidesCount}/
                  {weeklyBudget.plannedRidesCount}
                </span>
              </div>
              <div style={{ height: 7, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, weeklyBudget.pctMin)}%`,
                    height: '100%',
                    borderRadius: 999,
                    background:
                      weeklyBudget.pctMin >= 100
                        ? '#22c55e'
                        : 'linear-gradient(90deg, #fc6719 0%, #ffb347 100%)',
                  }}
                />
              </div>
            </div>
          )}

          {weeklyBudget.rampWarning && (
            <div style={{ fontSize: 12, color: '#fbbf24', lineHeight: 1.4 }}>
              ⚠ <strong>Überlastungs-Schutz:</strong> {weeklyBudget.rampWarning}
            </div>
          )}

          {showWeeklyReview && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12.5,
                lineHeight: 1.5,
                color: 'var(--text-secondary)',
              }}
            >
              <strong style={{ color: 'var(--text-primary)', display: 'block', marginBottom: 3 }}>
                {weeklyBudget.reviewHeadline}
              </strong>
              {weeklyBudget.reviewText}
            </div>
          )}
        </div>

        {/* Whoop Readiness Card */}
        <div className="surface-card">
          <div className="card-header">
            <span className="card-title">Whoop Readiness</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="tag tag-green mono">
                {hasWhoopData ? `Stand ${latestWhoop.date}.` : 'Nicht verbunden'}
              </span>
              {onSyncWhoop && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '4px 7px' }}
                  onClick={onSyncWhoop}
                  disabled={whoopSyncing}
                  title="WHOOP-Daten jetzt frisch abrufen"
                  aria-label="WHOOP-Daten aktualisieren"
                >
                  <RefreshCw size={13} className={whoopSyncing ? 'spin' : undefined} />
                </button>
              )}
            </div>
          </div>

          <div className="readiness-row">
            <div className="ring-wrap">
              <svg width="112" height="112" viewBox="0 0 112 112">
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="9"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 56 56)"
                />
              </svg>
              <div className="ring-center">
                <span className="ring-score" style={{ color: ringColor }}>
                  {latestWhoop.recoveryPct}%
                </span>
                <span className="ring-label">Ready</span>
              </div>
            </div>

            <div className="readiness-details">
              <div className="readiness-headline">
                {tier === 'green'
                  ? 'Bereit für hohe Intensität'
                  : tier === 'amber'
                  ? 'Solide Basis – moderat belasten'
                  : 'Erholung priorisieren'}
              </div>
              <p className="readiness-copy">
                HRV {latestWhoop.hrvMs - prevWhoop.hrvMs >= 0 ? '+' : ''}
                {latestWhoop.hrvMs - prevWhoop.hrvMs} ms zum Vortag.
              </p>

              <div className="readiness-metrics">
                <div className="mini-stat">
                  <span className="mini-stat-label">HRV</span>
                  <span className="mini-stat-val">{latestWhoop.hrvMs} ms</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-label">Schlaf</span>
                  <span className="mini-stat-val">{latestWhoop.sleepPerfPct} %</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-label">Strain</span>
                  <span className="mini-stat-val">{latestWhoop.strain}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== CORE KPI ROW ==================== */}
      <section className="grid-4" aria-label="Kernkennzahlen">
        <div className="surface-card surface-card-tight">
          <div className="kpi-label">
            <span>Aktuelle Form (PMC)</span>
            <Activity size={15} color="#fc6719" />
          </div>
          <div className="kpi-value">
            {formSummary.formScore}
            <span className="kpi-unit">/ 100 · {formSummary.statusLabel}</span>
          </div>
          <div className="kpi-delta">
            CTL {formSummary.ctl} · ATL {formSummary.atl} · TSB{' '}
            {formSummary.tsb >= 0 ? `+${formSummary.tsb}` : formSummary.tsb}
          </div>
        </div>

        <div className="surface-card surface-card-tight">
          <div className="kpi-label">
            <span>Aktuelle FTP</span>
            <Flame size={15} color="#fc6719" />
          </div>
          <div className="kpi-value">
            {profile.ftp}
            <span className="kpi-unit">W</span>
          </div>
          <div className="kpi-delta positive">
            {wkg} W/kg · {profile.trainingMethod}
          </div>
        </div>

        <div className="surface-card surface-card-tight">
          <div className="kpi-label">
            <span>Ruhepuls (Whoop)</span>
            <HeartPulse size={15} color="#22c55e" />
          </div>
          <div className="kpi-value">
            {latestWhoop.restingHr}
            <span className="kpi-unit">bpm</span>
          </div>
          <div className="kpi-delta positive">
            <TrendingDown size={13} />
            {latestWhoop.restingHr - profile.restingHrBaseline} bpm zur Baseline ({profile.restingHrBaseline})
          </div>
        </div>

        <div className="surface-card surface-card-tight">
          <div className="kpi-label">
            <span>Einheiten erfasst</span>
            <CheckCircle2 size={15} color="#fc6719" />
          </div>
          <div className="kpi-value">
            {totalSessions}
            <span className="kpi-unit">Rides</span>
          </div>
          <div className="kpi-delta">
            Diese Woche: {weeklyHours} h von {seasonPlan.baselineWeeklyHours} h Basis
          </div>
        </div>
      </section>

      {/* ==================== SEASON HIGHLIGHT BANNER ==================== */}
      <section
        className="surface-card surface-card-tight"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: phaseInfo.bg,
              display: 'grid',
              placeItems: 'center',
              color: phaseInfo.color,
              flexShrink: 0,
            }}
          >
            <Flag size={18} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>
                {formSummary.nextAEvent
                  ? `Saisonhighlight: ${formSummary.nextAEvent.name}`
                  : `Jahresfokus ${seasonPlan.year}: ${SEASON_FOCUS_META[seasonPlan.focus].short}`}
              </strong>
              <span
                className="tag"
                style={{ color: phaseInfo.color, background: phaseInfo.bg, borderColor: `${phaseInfo.color}44` }}
              >
                Phase: {phaseInfo.label}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              {seasonPlan.goalStatement}
              {formSummary.nextAEvent &&
                ` · ${formSummary.nextAEvent.distanceKm} km / ${formSummary.nextAEvent.elevationM} hm am ${formSummary.nextAEvent.date
                  .split('-')
                  .reverse()
                  .join('.')}`}
            </div>
          </div>
        </div>

        <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('plan')}>
          Saisonplan öffnen <ArrowRight size={14} />
        </button>
      </section>

      {/* ==================== RECENT ACTIVITIES ==================== */}
      <section className="surface-card">
        <div className="card-header">
          <span className="card-title">Letzte Trainingseinheiten</span>
          <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('analytics')}>
            Alle Statistiken <ArrowRight size={14} />
          </button>
        </div>

        <div className="list-stack">
          {activities.slice(0, 4).map((act) => {
            const isWhoop = act.source === 'whoop';
            const isStrava = act.source === 'strava';
            const hasPower = act.avgPower > 0;
            const modeLabel = isWhoop
              ? act.sportName || 'WHOOP Training'
              : isStrava
              ? act.sportName || 'Strava Aktivität'
              : act.mode === 'erg'
              ? 'ERG Workout'
              : '3D-Strecke (SIM)';
            return (
              <div key={act.id} className="list-row" style={{ flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, fontSize: 13.5 }}>{act.title}</span>
                    {isStrava && (
                      <span
                        className="tag"
                        style={{
                          fontSize: 10,
                          background: 'rgba(252, 76, 2, 0.15)',
                          borderColor: 'rgba(252, 76, 2, 0.4)',
                          color: '#fdba74',
                        }}
                      >
                        Strava
                      </span>
                    )}
                    {isWhoop && (
                      <span className="tag tag-green" style={{ fontSize: 10 }}>
                        WHOOP
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                    {act.date} · {modeLabel} · {act.durationMin} min
                    {act.distanceKm > 0 ? ` · ${act.distanceKm} km` : ''}
                    {act.elevationM > 0 ? ` · ${act.elevationM} hm` : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                  {hasPower ? (
                    <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                      {act.avgPower} W <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}>Ø</span>
                    </div>
                  ) : act.avgHr > 0 ? (
                    <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                      {act.avgHr} <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}>bpm</span>
                    </div>
                  ) : act.whoopStrain && act.whoopStrain > 0 ? (
                    <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                      Strain {act.whoopStrain}
                    </div>
                  ) : null}
                  <div className="mono" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    {hasPower ? `${act.tss} TSS` : `~${act.tss} TSS`}
                  </div>
                  {isWhoop ? (
                    act.whoopStrain && act.whoopStrain > 0 ? (
                      <span className="tag tag-amber">Strain {act.whoopStrain}</span>
                    ) : (
                      <span className="tag tag-green">WHOOP</span>
                    )
                  ) : isStrava ? (
                    <span className="tag tag-green">Strava Import</span>
                  ) : act.stravaSynced ? (
                    <span className="tag tag-green">Strava Sync</span>
                  ) : (
                    <span className="tag">FormBuilder</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
};
