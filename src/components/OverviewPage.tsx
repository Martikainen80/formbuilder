import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Flag,
  Flame,
  HeartPulse,
  Info,
  Play,
  RefreshCw,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { getRecoveryTier } from '../data/mockData';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import type {
  FormSummary,
  NavTab,
  RebalanceSuggestion,
  RideActivity,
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
import type { PlannedWeek } from '../types/cycling';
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
  rebalanceSuggestion?: RebalanceSuggestion | null;
  onAcceptRebalance?: () => void;
  onDismissRebalance?: () => void;
  onAdjustTodayWorkout?: (deltaPct: number) => void;
  onStartWorkout: (workout: StructuredWorkout) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenCoachWithPrompt?: (draft: string) => void;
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
  rebalanceSuggestion,
  onAcceptRebalance,
  onDismissRebalance,
  onAdjustTodayWorkout,
  onStartWorkout,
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

  const dayKeys = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const;
  const weekOrder = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;
  const todayKey = dayKeys[new Date().getDay()];
  const todayOrderIdx = weekOrder.indexOf(todayKey);

  const scheduledToday = workouts.find(
    (w) => w.scheduledDay === todayKey || w.scheduledDay === 'Heute'
  );
  const nextScheduledWorkout =
    workouts.find((w) => {
      if (!w.scheduledDay) return false;
      const idx = weekOrder.indexOf(w.scheduledDay as (typeof weekOrder)[number]);
      return idx > todayOrderIdx;
    }) ?? workouts[0];
  const fallbackWorkout = scheduledToday ?? nextScheduledWorkout;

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
  const weeklyHours = Number(
    (activities.reduce((sum, a) => sum + a.durationMin, 0) / 60).toFixed(1)
  );
  const wkg = (profile.ftp / profile.weightKg).toFixed(2);
  const phaseInfo = PHASE_META[formSummary.currentPhase];

  // SVG Ring math
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - latestWhoop.recoveryPct / 100);

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Trainingsübersicht</h1>
          <p className="page-subtitle">
            Whoop-Readiness, live berechnete Form (PMC) und dein heutiger Tagesplan im Blick.
          </p>
        </div>
        <div className="header-actions">
          <button
            id="btn-overview-coach"
            className="btn btn-secondary"
            onClick={() => onNavigate('coach')}
          >
            <Sparkles size={15} />
            Gemini fragen
          </button>
          <button
            id="btn-overview-start-ride"
            className="btn btn-primary"
            onClick={() => onStartWorkout(fallbackWorkout)}
          >
            <Play size={15} />
            {scheduledToday ? 'Training starten' : 'Spontan fahren'}
          </button>
        </div>
      </header>

      {/* Proactive Morning Coach Check-in + Weekly Budget (Ist vs. Soll) */}
      <section
        className="surface-card"
        style={{
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          borderColor:
            morningBriefing.verdict === 'push'
              ? 'rgba(34, 197, 94, 0.3)'
              : morningBriefing.verdict === 'recover'
              ? 'rgba(239, 68, 68, 0.35)'
              : 'rgba(56, 189, 248, 0.28)',
          background:
            morningBriefing.verdict === 'push'
              ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.08), var(--bg-surface))'
              : morningBriefing.verdict === 'recover'
              ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.09), var(--bg-surface))'
              : 'linear-gradient(135deg, rgba(56, 189, 248, 0.08), var(--bg-surface))',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
              <Sparkles size={14} color="#38bdf8" />
              <strong style={{ fontSize: 13.5 }}>
                {morningBriefing.greeting} · {morningBriefing.headline}
              </strong>
            </div>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              {morningBriefing.message}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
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

        {/* Compact Weekly Ist vs. Soll Budget Bar */}
        {weeklyBudget.plannedMin > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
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
                <strong>Wochen-Budget:</strong> {(weeklyBudget.doneMin / 60).toFixed(1)} /{' '}
                {(weeklyBudget.plannedMin / 60).toFixed(1)} h ({weeklyBudget.pctMin} %)
              </span>
              <span>
                {weeklyBudget.doneTss} / {weeklyBudget.plannedTss} TSS · ★ {weeklyBudget.doneRidesCount}/
                {weeklyBudget.plannedRidesCount}
              </span>
            </div>
            <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${weeklyBudget.pctMin}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: weeklyBudget.pctMin >= 100 ? '#22c55e' : '#38bdf8',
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

      {/* Season Highlight & Phase Banner */}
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
              {formSummary.daysToNextAEvent !== undefined && (
                <span className="tag tag-green mono">noch {formSummary.daysToNextAEvent} Tage</span>
              )}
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

      {/* Top KPI Row */}
      <section className="grid-4" aria-label="Kernkennzahlen">
        <div className="surface-card surface-card-tight">
          <div className="kpi-label">
            <span>Aktuelle Form (PMC + Whoop)</span>
            <Activity size={15} color="#38bdf8" />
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
            <Flame size={15} color="#f59e0b" />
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
            <CheckCircle2 size={15} color="#38bdf8" />
          </div>
          <div className="kpi-value">
            {totalSessions}
            <span className="kpi-unit">Rides</span>
          </div>
          <div className="kpi-delta">
            {weeklyHours} h von {seasonPlan.baselineWeeklyHours} h Wochenbasis
          </div>
        </div>
      </section>

      {/* Main Content Split */}
      <section className="grid-main-aside">
        {/* Today's Recommended Workout OR Rest Day */}
        <div className="surface-card">
          {scheduledToday ? (
            <>
              <div className="card-header">
                <div>
                  <div className="card-title">
                    Heutiges Training ({todayKey}) · {scheduledToday.category}
                  </div>
                  <div className="card-meta">{scheduledToday.subtitle}</div>
                </div>
                <span className="tag tag-green">Geplant für heute</span>
              </div>

              <h2 className="display" style={{ fontSize: 21, fontWeight: 700, marginBottom: 8 }}>
                {scheduledToday.title}
              </h2>

              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>
                {scheduledToday.rationale || formSummary.explanation}
              </p>

              <WorkoutBars intervals={scheduledToday.intervals} height={82} />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: 16,
                  paddingTop: 14,
                  borderTop: '1px solid var(--border-subtle)',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', gap: 18 }}>
                  <div className="mini-stat">
                    <span className="mini-stat-label">Dauer</span>
                    <span className="mini-stat-val">{scheduledToday.durationMin} min</span>
                  </div>
                  <div className="mini-stat">
                    <span className="mini-stat-label">Belastung</span>
                    <span className="mini-stat-val">{scheduledToday.tss} TSS</span>
                  </div>
                  <div className="mini-stat">
                    <span className="mini-stat-label">Intensität</span>
                    <span className="mini-stat-val">IF {scheduledToday.intensityFactor}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowScienceInfo((v) => !v)}
                  >
                    <Info size={14} color="#38bdf8" />
                    {showScienceInfo ? 'Details ausblenden' : 'Warum dieses Training?'}
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onStartWorkout(buildSpontaneousExtendedWorkout(scheduledToday, 120))}
                  >
                    Spontan 120 min
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const draft = `Heute (${todayKey}) steht «${scheduledToday.title}» (${scheduledToday.durationMin} min) auf dem Plan. Passt das zu meiner heutigen Form oder sollen wir es anpassen?`;
                      if (onOpenCoachWithPrompt) onOpenCoachWithPrompt(draft);
                      else onNavigate('coach');
                    }}
                  >
                    Mit Coach besprechen
                  </button>
                  <button className="btn btn-accent btn-sm" onClick={() => onStartWorkout(scheduledToday)}>
                    <Play size={14} />
                    Im Cockpit starten
                  </button>
                </div>
              </div>

              {showScienceInfo && (() => {
                const sci = getWorkoutScienceBrief(scheduledToday);
                return (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 10,
                      background: 'rgba(56, 189, 248, 0.07)',
                      border: '1px solid rgba(56, 189, 248, 0.22)',
                      fontSize: 12.5,
                      lineHeight: 1.5,
                      display: 'grid',
                      gap: 6,
                    }}
                  >
                    <div>
                      <strong style={{ color: '#38bdf8' }}>Trainingslehre:</strong> {sci.principle}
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
          ) : (
            <>
              <div className="card-header">
                <div>
                  <div className="card-title">Heute ({todayKey}) · Ruhetag</div>
                  <div className="card-meta">Laut deinem Wochenplan steht heute kein Training an</div>
                </div>
                <span className="tag tag-green">Regeneration</span>
              </div>

              <h2 className="display" style={{ fontSize: 21, fontWeight: 700, marginBottom: 8 }}>
                Ruhetag — heute baust du Form auf
              </h2>

              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.55 }}>
                Erholung ist der Moment, in dem dein Körper die letzten Trainingsreize in echte Leistungssteigerung
                umwandelt. Gönn den Beinen Ruhe, achte auf Schlaf & Hydration.
              </p>

              {nextScheduledWorkout && (
                <div
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-subtle)',
                    marginBottom: 14,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      marginBottom: 6,
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)', fontWeight: 600 }}>
                      NÄCHSTES GEPLANTES TRAINING ({nextScheduledWorkout.scheduledDay ?? 'Wochenplan'})
                    </span>
                    <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {nextScheduledWorkout.durationMin} min · {nextScheduledWorkout.tss} TSS
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 14.5 }}>{nextScheduledWorkout.title}</div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setShowScienceInfo((v) => !v)}
                    >
                      <Info size={13} color="#38bdf8" />
                      {showScienceInfo ? 'Details schliessen' : 'Was bringt das?'}
                    </button>
                  </div>
                  <WorkoutBars intervals={nextScheduledWorkout.intervals} height={54} />

                  {showScienceInfo && (() => {
                    const sci = getWorkoutScienceBrief(nextScheduledWorkout);
                    return (
                      <div
                        style={{
                          marginTop: 10,
                          padding: 11,
                          borderRadius: 9,
                          background: 'rgba(56, 189, 248, 0.07)',
                          border: '1px solid rgba(56, 189, 248, 0.22)',
                          fontSize: 12,
                          lineHeight: 1.5,
                          display: 'grid',
                          gap: 5,
                        }}
                      >
                        <div>
                          <strong style={{ color: '#38bdf8' }}>Trainingslehre:</strong> {sci.principle}
                        </div>
                        <div>
                          <strong>Was es bringt:</strong> {sci.physiologicalBenefit}
                        </div>
                        <div>
                          <strong>Warum eingeplant:</strong> {sci.whyScheduled}
                        </div>
                        <div>
                          <strong>Tipp:</strong> {sci.executionCue}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('plan')}>
                  Wochenplan öffnen
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const draft = nextScheduledWorkout
                      ? `Heute (${todayKey}) ist Ruhetag und als nächstes steht «${nextScheduledWorkout.title}» (${nextScheduledWorkout.scheduledDay}) an. Kannst du mir sagen, was mir das bringt — oder sollen wir die Woche umplanen?`
                      : `Heute (${todayKey}) ist Ruhetag. Wie sieht dein Plan für meine restliche Woche aus?`;
                    if (onOpenCoachWithPrompt) onOpenCoachWithPrompt(draft);
                    else onNavigate('coach');
                  }}
                >
                  Mit Coach besprechen / umplanen
                </button>
                {nextScheduledWorkout && (
                  <button
                    className="btn btn-accent btn-sm"
                    onClick={() => onStartWorkout(nextScheduledWorkout)}
                  >
                    <Play size={14} />
                    Spontan vorziehen
                  </button>
                )}
              </div>
            </>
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
                <span className="ring-label">Recovery</span>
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
                HRV liegt {latestWhoop.hrvMs - prevWhoop.hrvMs >= 0 ? '+' : ''}
                {latestWhoop.hrvMs - prevWhoop.hrvMs} ms zum Vortag. {formSummary.explanation}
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

      {/* Recent Activities */}
      <section className="surface-card">
        <div className="card-header">
          <span className="card-title">Letzte Trainingseinheiten</span>
          <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('analytics')}>
            Alle Statistiken <ArrowRight size={14} />
          </button>
        </div>

        <div className="list-stack">
          {activities.slice(0, 4).map((act) => (
            <div key={act.id} className="list-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{act.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                  {act.date} · {act.mode === 'erg' ? 'ERG Workout' : '3D-Strecke (SIM)'} · {act.durationMin} min ·{' '}
                  {act.distanceKm} km · {act.elevationM} hm
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                  {act.avgPower} W <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}>Ø</span>
                </div>
                <div className="mono" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {act.tss} TSS
                </div>
                {act.stravaSynced ? (
                  <span className="tag tag-green">Strava Sync</span>
                ) : (
                  <span className="tag">Lokal</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
};
