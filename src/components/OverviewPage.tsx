import React from 'react';
import { Activity, ArrowRight, CheckCircle2, Flame, HeartPulse, Play, Sparkles, TrendingDown } from 'lucide-react';
import { getRecoveryTier } from '../data/mockData';
import type { NavTab, RideActivity, RiderProfile, StructuredWorkout, WhoopDayMetric } from '../types/cycling';
import { WorkoutBars } from './WorkoutBars';

interface OverviewPageProps {
  profile: RiderProfile;
  whoopHistory: WhoopDayMetric[];
  workouts: StructuredWorkout[];
  activities: RideActivity[];
  onStartWorkout: (workout: StructuredWorkout) => void;
  onNavigate: (tab: NavTab) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  profile,
  whoopHistory,
  workouts,
  activities,
  onStartWorkout,
  onNavigate,
}) => {
  const latestWhoop = whoopHistory[whoopHistory.length - 1];
  const prevWhoop = whoopHistory[Math.max(0, whoopHistory.length - 2)];
  const tier = getRecoveryTier(latestWhoop.recoveryPct);
  const ringColor = tier === 'green' ? '#22c55e' : tier === 'amber' ? '#f59e0b' : '#ef4444';

  const todayWorkout = workouts[0];
  const totalSessions = activities.length;
  const weeklyHours = Number(
    (activities.reduce((sum, a) => sum + a.durationMin, 0) / 60).toFixed(1)
  );
  const wkg = (profile.ftp / profile.weightKg).toFixed(2);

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
            Whoop-Readiness, aktuelle Form und dein heutiges adaptives Training im Blick.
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
            onClick={() => onStartWorkout(todayWorkout)}
          >
            <Play size={15} />
            Training starten
          </button>
        </div>
      </header>

      {/* Top KPI Row */}
      <section className="grid-4" aria-label="Kernkennzahlen">
        <div className="surface-card surface-card-tight">
          <div className="kpi-label">
            <span>Aktuelle FTP</span>
            <Flame size={15} color="#f59e0b" />
          </div>
          <div className="kpi-value">
            {profile.ftp}
            <span className="kpi-unit">W</span>
          </div>
          <div className="kpi-delta positive">{wkg} W/kg · {profile.trainingMethod}</div>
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
            <span>Form-Index (TSB)</span>
            <Activity size={15} color="#38bdf8" />
          </div>
          <div className="kpi-value">
            +4
            <span className="kpi-unit">Frisch</span>
          </div>
          <div className="kpi-delta">Fitness (CTL) 62 · Ermüdung (ATL) 58</div>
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
            {weeklyHours} h von {profile.weeklyGoalHours} h Wochenziel
          </div>
        </div>
      </section>

      {/* Main Content Split */}
      <section className="grid-main-aside">
        {/* Today's Recommended Workout */}
        <div className="surface-card">
          <div className="card-header">
            <div>
              <div className="card-title">Heutige Empfehlung · {todayWorkout.category}</div>
              <div className="card-meta">{todayWorkout.subtitle}</div>
            </div>
            <span className="tag tag-green">Optimal für heute</span>
          </div>

          <h2 className="display" style={{ fontSize: 21, fontWeight: 700, marginBottom: 8 }}>
            {todayWorkout.title}
          </h2>

          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>
            {todayWorkout.rationale}
          </p>

          <WorkoutBars intervals={todayWorkout.intervals} height={82} />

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
                <span className="mini-stat-val">{todayWorkout.durationMin} min</span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Belastung</span>
                <span className="mini-stat-val">{todayWorkout.tss} TSS</span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Intensität</span>
                <span className="mini-stat-val">IF {todayWorkout.intensityFactor}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => onNavigate('coach')}
              >
                Mit Gemini anpassen
              </button>
              <button
                className="btn btn-accent btn-sm"
                onClick={() => onStartWorkout(todayWorkout)}
              >
                <Play size={14} />
                Im Cockpit starten
              </button>
            </div>
          </div>
        </div>

        {/* Whoop Readiness Card */}
        <div className="surface-card">
          <div className="card-header">
            <span className="card-title">Whoop Readiness</span>
            <span className="tag tag-green">Synchronisiert</span>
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
                {latestWhoop.hrvMs - prevWhoop.hrvMs} ms zum Vortag. Schlafleistung bei{' '}
                {latestWhoop.sleepPerfPct} %.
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
