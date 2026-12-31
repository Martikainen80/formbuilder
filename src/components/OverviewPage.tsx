import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  CheckCircle2,
  Flag,
  Flame,
  HeartPulse,
  Info,
  Mountain,
  Play,
  RefreshCw,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { getRecoveryTier } from '../data/mockData';
import { SWISS_CLASSIC_ROUTES } from '../data/swissClassicRoutes';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import type {
  FormSummary,
  NavTab,
  PlannedWeek,
  RebalanceSuggestion,
  RideActivity,
  RiderProfile,
  RouteAttempt,
  SeasonPlan,
  StructuredWorkout,
  VirtualRoute,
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
  routeAttempts?: RouteAttempt[];
  rebalanceSuggestion?: RebalanceSuggestion | null;
  onAcceptRebalance?: () => void;
  onDismissRebalance?: () => void;
  onAdjustTodayWorkout?: (deltaPct: number) => void;
  onStartWorkout: (workout: StructuredWorkout) => void;
  onStartRoute?: (routeId: string) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenCoachWithPrompt?: (draft: string) => void;
}

function buildRouteSparklinePath(route: VirtualRoute): { line: string; area: string } {
  const pts = route.points;
  if (!pts || pts.length < 2) {
    return {
      line: 'M 0 46 L 220 12',
      area: 'M 0 54 L 0 46 L 220 12 L 220 54 Z',
    };
  }
  const sampleCount = 28;
  const eles: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const idx = Math.min(pts.length - 1, Math.round((i / (sampleCount - 1)) * (pts.length - 1)));
    eles.push(pts[idx].eleM);
  }
  const minE = Math.min(...eles);
  const maxE = Math.max(...eles);
  const span = Math.max(20, maxE - minE);
  const coords = eles.map((e, i) => {
    const x = (i / (sampleCount - 1)) * 220;
    const y = 48 - ((e - minE) / span) * 36;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  const area = `${line} L 220 54 L 0 54 Z`;
  return { line, area };
}

function formatDurationClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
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
  routeAttempts = [],
  rebalanceSuggestion,
  onAcceptRebalance,
  onDismissRebalance,
  onAdjustTodayWorkout,
  onStartWorkout,
  onStartRoute,
  onNavigate,
  onOpenCoachWithPrompt,
}) => {
  const [showScienceInfo, setShowScienceInfo] = useState(false);
  const [showWeeklyReview, setShowWeeklyReview] = useState(false);
  const [briefingAdjusted, setBriefingAdjusted] = useState(false);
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

  const nowDt = new Date();
  const todayIso = `${nowDt.getFullYear()}-${String(nowDt.getMonth() + 1).padStart(2, '0')}-${String(
    nowDt.getDate()
  ).padStart(2, '0')}`;
  const dayKeys = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const;
  const weekOrder = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;
  const todayKey = dayKeys[nowDt.getDay()];
  const todayOrderIdx = weekOrder.indexOf(todayKey);

  const rideableWorkouts = workouts.filter((w) => !w.isExternalActivity && w.intervals.length > 0);
  const scheduledToday = rideableWorkouts.find(
    (w) =>
      w.scheduledIsoDate === todayIso ||
      (!w.scheduledIsoDate && (w.scheduledDay === todayKey || w.scheduledDay === 'Heute'))
  );
  const nextScheduledWorkout =
    rideableWorkouts.find((w) => {
      if (!w.scheduledDay) return false;
      const idx = weekOrder.indexOf(w.scheduledDay as (typeof weekOrder)[number]);
      return idx > todayOrderIdx;
    }) ?? rideableWorkouts[0];
  const heroWorkout = scheduledToday ?? nextScheduledWorkout;

  const featuredPasses = useMemo(() => {
    const climbs = SWISS_CLASSIC_ROUTES.filter((r) => r.elevationGainM >= 600);
    return (climbs.length >= 3 ? climbs : SWISS_CLASSIC_ROUTES).slice(0, 3);
  }, []);

  const morningBriefing = buildMorningCoachBriefing({
    profile,
    latestWhoop,
    whoopHistory,
    formSummary,
    todayWorkout: scheduledToday,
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
      {/* ==================== ZWIFT BROADCAST HERO STAGE ==================== */}
      <section className="zwift-hero-stage" aria-label="Heutige Trainingsbühne">
        {/* Atmospheric Alpine Silhouette + Glowing Orange Elevation Curve */}
        <svg
          className="zwift-hero-mountain"
          viewBox="0 0 560 280"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="heroMtnFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fc6719" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#0e1014" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="heroCurveStroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#fc6719" stopOpacity="0.15" />
              <stop offset="60%" stopColor="#fc6719" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#ffb36b" stopOpacity="1" />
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

        <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Top Eyebrow Strip */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                className="tag"
                style={{
                  background: 'rgba(252, 103, 25, 0.2)',
                  color: '#ff9c63',
                  borderColor: 'rgba(252, 103, 25, 0.45)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                {scheduledToday ? `HEUTE (${todayKey}) · ${scheduledToday.category}` : `HEUTE (${todayKey}) · RUHETAG`}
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

          {/* Hero Title & Subtitle */}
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
        </div>
      </section>

      {/* ==================== VISUAL SWISS ALPINE PASS CARDS ==================== */}
      <section aria-label="Schweizer Alpenpässe Schnellstart">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Mountain size={16} color="#fc6719" />
            <h2 className="card-title" style={{ fontSize: 17 }}>
              Schweizer Alpenpässe · Direktstart
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('routes')}>
            Alle Strecken & Planer <ArrowRight size={14} />
          </button>
        </div>

        <div className="alpine-route-grid">
          {featuredPasses.map((route) => {
            const spark = buildRouteSparklinePath(route);
            const attempts = routeAttempts.filter((a) => a.routeId === route.id);
            const bestAttempt = attempts.length > 0
              ? attempts.reduce((best, cur) => (cur.durationSec < best.durationSec ? cur : best), attempts[0])
              : null;
            const shortName = route.name.split('—')[0].trim();
            return (
              <button
                key={route.id}
                type="button"
                className="alpine-route-card"
                onClick={() => {
                  if (onStartRoute) onStartRoute(route.id);
                  else onNavigate('cockpit');
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div className="alpine-route-title">{shortName}</div>
                    <div className="alpine-route-meta">
                      {route.distanceKm.toFixed(1)} km · {route.elevationGainM} hm · Ø {route.avgGradePct.toFixed(1)} %
                    </div>
                  </div>
                  {bestAttempt ? (
                    <span
                      title="Pass absolviert"
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 999,
                        display: 'grid',
                        placeItems: 'center',
                        background: 'rgba(251, 191, 36, 0.18)',
                        border: '1px solid rgba(251, 191, 36, 0.5)',
                        color: '#fbbf24',
                        flexShrink: 0,
                      }}
                    >
                      <Award size={15} />
                    </span>
                  ) : (
                    <span className="tag" style={{ fontSize: 10.5, padding: '2px 7px' }}>
                      {route.difficulty}
                    </span>
                  )}
                </div>

                {/* Real Elevation Profile Curve */}
                <svg
                  viewBox="0 0 220 54"
                  preserveAspectRatio="none"
                  style={{ width: '100%', height: 52, marginTop: 10 }}
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={`passGrad-${route.id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#fc6719" stopOpacity="0.42" />
                      <stop offset="100%" stopColor="#fc6719" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  <path d={spark.area} fill={`url(#passGrad-${route.id})`} />
                  <path d={spark.line} fill="none" stroke="#fc6719" strokeWidth="2.4" strokeLinecap="round" />
                </svg>

                <div className="alpine-route-footer">
                  <span>
                    {bestAttempt
                      ? `★ BESTZEIT ${formatDurationClock(bestAttempt.durationSec)}`
                      : 'OFFENE CHALLENGE'}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#ffffff' }}>
                    FAHREN <ArrowRight size={12} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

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

      {/* ==================== COACH MORNING BRIEFING + WHOOP READINESS ==================== */}
      <section className="grid-main-aside">
        {/* Coach Morning Briefing + Weekly Budget */}
        <div
          className="surface-card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 14,
            borderColor:
              morningBriefing.verdict === 'push'
                ? 'rgba(34, 197, 94, 0.32)'
                : morningBriefing.verdict === 'recover'
                ? 'rgba(239, 68, 68, 0.38)'
                : 'rgba(252, 103, 25, 0.3)',
            background:
              morningBriefing.verdict === 'push'
                ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.09), var(--bg-surface))'
                : morningBriefing.verdict === 'recover'
                ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.1), var(--bg-surface))'
                : 'linear-gradient(135deg, rgba(252, 103, 25, 0.1), var(--bg-surface))',
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={16} color="#fc6719" />
                <span className="card-title">Coach Morning Briefing</span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {morningBriefing.recommendedDeltaPct !== null && onAdjustTodayWorkout && !briefingAdjusted && (
                  <button
                    type="button"
                    className="btn btn-accent btn-sm"
                    onClick={() => {
                      onAdjustTodayWorkout(morningBriefing.recommendedDeltaPct!);
                      setBriefingAdjusted(true);
                    }}
                  >
                    Heute {morningBriefing.recommendedDeltaPct} % leichter
                  </button>
                )}
                {briefingAdjusted && (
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
              {morningBriefing.greeting} · {morningBriefing.headline}
            </div>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
              {morningBriefing.message}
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
