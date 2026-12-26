import React, { useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Flag,
  Info,
  Mountain,
  Palmtree,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Sparkles,
  Star,
  Target,
  Trash2,
  Zap,
} from 'lucide-react';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import { evaluateFitnessProfile } from '../services/fitness/physiologyEngine';
import {
  AVAILABILITY_PRESETS,
  buildSpontaneousExtendedWorkout,
  formatMinutesLabel,
  getWeekGoalBrief,
  getWorkoutScienceBrief,
  MINUTE_OPTIONS_5M,
  WEEKDAYS,
} from '../services/fitness/planGenerator';
import type {
  EventPriority,
  FormSummary,
  NavTab,
  PeriodizationBlock,
  PlannedWeek,
  PmcPoint,
  RebalanceSuggestion,
  RiderProfile,
  SeasonEvent,
  SeasonFocus,
  SeasonPlan,
  StructuredWorkout,
  WeekdayKey,
  WeeklyAvailability,
} from '../types/cycling';
import { NumberField } from './NumberField';
import { PmcChart } from './PmcChart';
import { WorkoutBars } from './WorkoutBars';
import type { GamificationSummary } from '../services/gamification/gamificationEngine';

interface PlanPageProps {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  timeline: PeriodizationBlock[];
  plannedWeeks: PlannedWeek[];
  defaultAvailability: WeeklyAvailability;
  weekOverrides: Record<number, WeeklyAvailability>;
  pauseWeeks: number[];
  rebalanceSuggestion: RebalanceSuggestion | null;
  pmcSeries: PmcPoint[];
  formSummary: FormSummary;
  gamification?: GamificationSummary;
  onUpdateSeasonPlan: (next: SeasonPlan) => void;
  onUpdateDefaultAvailability: (next: WeeklyAvailability) => void;
  onUpdateWeekOverride: (weekIndex: number, next: WeeklyAvailability | null) => void;
  onTogglePauseWeek: (weekIndex: number) => void;
  onSelectWorkoutVariant: (workoutId: string, optionIndex: number) => void;
  onToggleWorkoutCompleted: (workoutId: string, nextCompleted: boolean) => void;
  onResetPlan: () => void;
  onAcceptRebalance: () => void;
  onDismissRebalance: () => void;
  onAddEvent: (event: SeasonEvent) => void;
  onDeleteEvent: (id: string) => void;
  onStartWorkout: (workout: StructuredWorkout) => void;
  onNavigate: (tab: NavTab) => void;
}

export const PlanPage: React.FC<PlanPageProps> = ({
  profile,
  seasonPlan,
  events,
  timeline,
  plannedWeeks,
  defaultAvailability,
  weekOverrides,
  pauseWeeks,
  rebalanceSuggestion,
  pmcSeries,
  formSummary,
  gamification,
  onUpdateSeasonPlan,
  onUpdateDefaultAvailability,
  onUpdateWeekOverride,
  onTogglePauseWeek,
  onSelectWorkoutVariant,
  onToggleWorkoutCompleted,
  onResetPlan,
  onAcceptRebalance,
  onDismissRebalance,
  onAddEvent,
  onDeleteEvent,
  onStartWorkout,
  onNavigate,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [showPmcForecast, setShowPmcForecast] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDate, setNewDate] = useState('2027-07-18');
  const [newPriority, setNewPriority] = useState<EventPriority>('A');
  const [newDiscipline, setNewDiscipline] = useState<SeasonEvent['discipline']>('Bergpass / Gran Fondo');
  const [newDist, setNewDist] = useState(125);
  const [newElev, setNewElev] = useState(3100);

  const [editingScope, setEditingScope] = useState<'default' | number>(0);
  const [draftAvail, setDraftAvail] = useState<WeeklyAvailability | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [expandedWeek, setExpandedWeek] = useState<number>(0);
  const [openScienceId, setOpenScienceId] = useState<string | null>(null);
  const [openOptionsId, setOpenOptionsId] = useState<string | null>(null);
  const [openWeekGoalIdx, setOpenWeekGoalIdx] = useState<number | null>(null);

  const savedAvail: WeeklyAvailability =
    editingScope === 'default'
      ? defaultAvailability
      : weekOverrides[editingScope] ?? defaultAvailability;

  const activeAvail: WeeklyAvailability = draftAvail ?? savedAvail;

  const hasUnsavedChanges =
    draftAvail !== null &&
    WEEKDAYS.some((d) => (draftAvail[d] ?? 0) !== (savedAvail[d] ?? 0));

  const activeTotalHours = (
    WEEKDAYS.reduce((s, d) => s + (activeAvail[d] ?? 0), 0) / 60
  ).toFixed(1);

  const totalTimelineWeeks = Math.max(1, timeline.reduce((s, b) => s + b.weeks, 0));
  const sortedEvents = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const pauseSet = new Set(pauseWeeks);

  const fitEval = evaluateFitnessProfile(
    profile.weightKg,
    profile.heightCm || 179,
    profile.sex || 'male',
    profile.powerBests ?? { s5: 945, m1: 465, m5: 328, ftp: profile.ftp }
  );

  const goalMode = seasonPlan.goalMode ?? (events.some((e) => e.priority === 'A') ? 'event' : 'tier_upgrade');
  const targetFtp = seasonPlan.targetFtp ?? fitEval.targetFtpForNext;
  const tierProgressPct = Math.max(5, fitEval.progressToNextPct);

  const handleSelectTierUpgradeGoal = () => {
    const nextTarget = fitEval.nextTier ? profile.ftp + fitEval.wattsNeededForNext : profile.ftp + 15;
    const goalText = fitEval.nextTier
      ? `Aufstieg auf Stufe ${fitEval.nextTier.level} (${fitEval.nextTier.name} · ${nextTarget} W FTP)`
      : `Top-Leistungsniveau weiter ausbauen (${nextTarget} W FTP)`;
    onUpdateSeasonPlan({
      ...seasonPlan,
      goalMode: 'tier_upgrade',
      focus: 'ftp',
      targetFtp: nextTarget,
      goalStatement: goalText,
    });
  };

  const handleScopeChange = (nextScope: 'default' | number) => {
    setEditingScope(nextScope);
    setDraftAvail(null);
    setSaveNotice(null);
  };

  const handleDayMinutesChange = (day: WeekdayKey, mins: number) => {
    setDraftAvail({ ...activeAvail, [day]: mins });
    setSaveNotice(null);
  };

  const handleApplyPreset = (preset: WeeklyAvailability) => {
    setDraftAvail({ ...preset });
    setSaveNotice(null);
  };

  const handleSaveAvailability = () => {
    const toCommit: WeeklyAvailability = { ...activeAvail };
    if (editingScope === 'default') {
      onUpdateDefaultAvailability(toCommit);
      const totalHrs = Number((WEEKDAYS.reduce((s, d) => s + toCommit[d], 0) / 60).toFixed(1));
      onUpdateSeasonPlan({ ...seasonPlan, baselineWeeklyHours: Math.max(2, totalHrs) });
      setSaveNotice('Standard-Woche gespeichert — alle nicht individuell angepassten Wochen wurden aktualisiert.');
    } else {
      onUpdateWeekOverride(editingScope, toCommit);
      setExpandedWeek(editingScope);
      const activeDays = WEEKDAYS.filter((d) => (toCommit[d] ?? 0) > 0).length;
      const weekLabel = plannedWeeks.find((w) => w.weekIndex === editingScope)?.label ?? 'Woche';
      setSaveNotice(
        `${weekLabel} gespeichert (${activeDays} Trainingstage · ${activeTotalHours} h) — Trainings wurden angepasst bzw. an Ruhetagen gelöscht.`
      );
    }
    setDraftAvail(null);
  };

  const handleCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newDate) return;
    onAddEvent({
      id: `evt-${Date.now()}`,
      name: newName.trim(),
      date: newDate,
      priority: newPriority,
      discipline: newDiscipline,
      distanceKm: Math.max(5, newDist || 80),
      elevationM: Math.max(0, newElev || 1000),
    });
    onUpdateSeasonPlan({ ...seasonPlan, goalMode: 'event' });
    setNewName('');
    setShowAddForm(false);
  };

  const stepBadge = (num: number, label: string) => (
    <span
      className="tag tag-blue"
      style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.02em' }}
    >
      SCHRITT {num} · {label}
    </span>
  );

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Saison & Trainingsplan</h1>
          <p className="page-subtitle">
            In 3 einfachen Schritten zu deinem adaptiven Plan — nach Norwegischer 80/20-Methode, inkl. Deloads, Pausenwochen & FTP-Tests.
          </p>
        </div>
        <div className="header-actions">
          {!confirmReset ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmReset(true)}
              title="Saisonplan, Events und Pausenwochen sauber zurücksetzen"
            >
              <RotateCcw size={14} />
              Plan löschen
            </button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  onResetPlan();
                  setConfirmReset(false);
                }}
              >
                Wirklich zurücksetzen
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmReset(false)}
              >
                Abbrechen
              </button>
            </div>
          )}

          <button type="button" className="btn btn-accent btn-sm" onClick={() => onNavigate('coach')}>
            <Sparkles size={14} />
            Coach fragen
          </button>
        </div>
      </header>

      {/* Spontaneous Ride Rebalance Notice */}
      {rebalanceSuggestion && !rebalanceSuggestion.applied && (
        <div
          className="notice-banner warn"
          style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}
        >
          <div>
            <strong>Spontane Langfahrt erkannt:</strong> {rebalanceSuggestion.message}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-accent btn-sm" onClick={onAcceptRebalance}>
              Woche entlasten
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onDismissRebalance}>
              Behalten
            </button>
          </div>
        </div>
      )}

      {/* ==================== SCHRITT 1: DEIN ZIEL ==================== */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ marginBottom: 6 }}>{stepBadge(1, 'DEIN ZIEL')}</div>
            <span className="card-title">Worauf trainierst du hin?</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${goalMode === 'event' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => onUpdateSeasonPlan({ ...seasonPlan, goalMode: 'event' })}
            >
              <Flag size={13} />
              Saisonhighlight (Rennen / Pass)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${goalMode === 'tier_upgrade' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={handleSelectTierUpgradeGoal}
            >
              <Award size={13} />
              Um 1 Stufe verbessern
            </button>
          </div>
        </div>

        {/* Tier Upgrade Progress Banner when in tier_upgrade mode */}
        {goalMode === 'tier_upgrade' && (
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: 'linear-gradient(135deg, rgba(167, 139, 250, 0.10), rgba(15, 23, 42, 0.5))',
              border: '1px solid rgba(167, 139, 250, 0.3)',
              marginBottom: 16,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                marginBottom: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                  Stufe {fitEval.currentTier.level}: {fitEval.currentTier.name}
                  {fitEval.nextTier ? ` → Stufe ${fitEval.nextTier.level}: ${fitEval.nextTier.name}` : ' (Top-Stufe!)'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  3:1-Makrozyklus mit automatischem FTP-Test alle 5 Wochen · Aktuell {profile.ftp} W ({fitEval.ftpWkg} W/kg) → Ziel {targetFtp} W
                </div>
              </div>
              <span className="tag tag-blue mono">
                {fitEval.nextTier ? `noch +${fitEval.wattsNeededForNext} W` : 'Max-Stufe ✓'}
              </span>
            </div>
            <div
              style={{
                height: 8,
                borderRadius: 999,
                background: 'rgba(255,255,255,0.08)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${tierProgressPct}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #38bdf8, #a78bfa)',
                  borderRadius: 999,
                }}
              />
            </div>
          </div>
        )}

        {/* Focus Selector + Goal Statement */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 14 }}>
          {(Object.keys(SEASON_FOCUS_META) as SeasonFocus[]).map((fk) => {
            const meta = SEASON_FOCUS_META[fk];
            const active = seasonPlan.focus === fk;
            return (
              <button
                key={fk}
                type="button"
                onClick={() => onUpdateSeasonPlan({ ...seasonPlan, focus: fk })}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: active ? 'rgba(56, 189, 248, 0.12)' : 'var(--bg-canvas)',
                  border: active ? '1px solid #38bdf8' : '1px solid var(--border-subtle)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 13, color: active ? '#38bdf8' : 'var(--text-primary)' }}>
                  {meta.short}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 2 }}>
                  {meta.keyWorkouts}
                </div>
              </button>
            );
          })}
        </div>

        {/* Events List (A / B / C) + Quick Add */}
        <div
          style={{
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Saisonhighlights (A = Hauptziel mit Taper · B/C = Vorbereitung)
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowAddForm((v) => !v)}
            >
              <Plus size={13} />
              {showAddForm ? 'Schliessen' : 'Ziel-Event hinzufügen'}
            </button>
          </div>

          {showAddForm && (
            <form
              onSubmit={handleCreateEvent}
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-default)',
                marginBottom: 12,
              }}
            >
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="evt-name">Name des Events</label>
                  <input
                    id="evt-name"
                    type="text"
                    className="text-input"
                    placeholder="z. B. Alpenbrevet Silber / Gotthard"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="evt-date">Datum</label>
                  <input
                    id="evt-date"
                    type="date"
                    className="text-input mono"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="evt-prio">Priorität</label>
                  <select
                    id="evt-prio"
                    className="text-input"
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as EventPriority)}
                  >
                    <option value="A">A-Highlight (voller Form-Peak & Taper)</option>
                    <option value="B">B-Rennen (wichtiger Test)</option>
                    <option value="C">C-Event (aus dem Training)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="evt-disc">Disziplin</label>
                  <select
                    id="evt-disc"
                    className="text-input"
                    value={newDiscipline}
                    onChange={(e) => setNewDiscipline(e.target.value as SeasonEvent['discipline'])}
                  >
                    <option value="Bergpass / Gran Fondo">Bergpass / Gran Fondo</option>
                    <option value="Bergzeitfahren">Bergzeitfahren</option>
                    <option value="Radmarathon">Radmarathon</option>
                    <option value="Alpen-Tour">Alpen-Tour</option>
                    <option value="Kriterium">Kriterium</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="evt-dist">Distanz (km)</label>
                  <NumberField id="evt-dist" value={newDist} min={5} max={400} onCommit={setNewDist} />
                </div>
                <div className="field">
                  <label htmlFor="evt-elev">Höhenmeter (hm)</label>
                  <NumberField id="evt-elev" value={newElev} min={0} max={9000} onCommit={setNewElev} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAddForm(false)}>
                  Abbrechen
                </button>
                <button type="submit" className="btn btn-accent btn-sm">
                  Event speichern
                </button>
              </div>
            </form>
          )}

          {sortedEvents.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-tertiary)', padding: '6px 0' }}>
              Kein festes Rennen eingetragen — dein Plan läuft im konstanten <strong>3:1-Aufbauzyklus</strong> (inkl. FTP-Test alle 5 Wochen).
            </div>
          ) : (
            <div className="list-stack">
              {sortedEvents.map((evt) => (
                <div key={evt.id} className="list-row" style={{ padding: '10px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span
                      className={`tag ${
                        evt.priority === 'A' ? 'tag-green' : evt.priority === 'B' ? 'tag-blue' : 'tag-amber'
                      }`}
                    >
                      {evt.priority}-Event
                    </span>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{evt.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                        {evt.date.split('-').reverse().join('.')} · {evt.distanceKm} km · {evt.elevationM} hm · {evt.discipline}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onDeleteEvent(evt.id)}
                    title="Event löschen"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Visual Periodization Blocks Bar (including multi-event transition blocks!) */}
        <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
            Automatische Trainingsblöcke ({totalTimelineWeeks} Wochen)
          </div>
          <div style={{ display: 'flex', gap: 4, borderRadius: 10, overflow: 'hidden', marginBottom: 10 }}>
            {timeline.map((blk, i) => {
              const meta = PHASE_META[blk.phase];
              const pct = Math.max(8, (blk.weeks / totalTimelineWeeks) * 100);
              return (
                <div
                  key={`${blk.phase}-${i}`}
                  title={`${blk.label}: ${blk.weeks} Wochen · ${blk.focusDescription}`}
                  style={{
                    width: `${pct}%`,
                    padding: '8px 10px',
                    background: meta.bg,
                    borderBottom: `3px solid ${meta.color}`,
                    minWidth: 0,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: meta.color,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {blk.phase} · {blk.weeks}W
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== SCHRITT 2: DEINE ZEIT ==================== */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
              {stepBadge(2, 'DEINE ZEIT')}
              {editingScope === 0 && (
                <span className="tag tag-green" style={{ fontSize: 10.5 }}>
                  Aktuelle Woche
                </span>
              )}
              {editingScope === 'default' && (
                <span className="tag" style={{ fontSize: 10.5 }}>
                  Standard-Vorlage
                </span>
              )}
              {hasUnsavedChanges && (
                <span className="tag tag-amber" style={{ fontSize: 10.5 }}>
                  Ungespeicherte Änderungen
                </span>
              )}
            </div>
            <span className="card-title">
              {editingScope === 'default'
                ? `Standard-Woche (${activeTotalHours} h / Woche)`
                : `${plannedWeeks.find((w) => w.weekIndex === editingScope)?.label ?? 'Aktuelle Woche'} (${activeTotalHours} h)`}
            </span>
            <div className="card-meta">
              Stelle deine Tage ein (0 min / Ruhe löscht geplante Trainings) und klicke auf «Woche speichern», um den Plan anzupassen.
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              aria-label="Woche zum Bearbeiten wählen"
              className="text-input"
              style={{ width: 'auto', padding: '6px 10px', fontSize: 12.5 }}
              value={editingScope === 'default' ? 'default' : String(editingScope)}
              onChange={(e) =>
                handleScopeChange(e.target.value === 'default' ? 'default' : Number(e.target.value))
              }
            >
              {plannedWeeks.map((w) => (
                <option key={w.weekIndex} value={String(w.weekIndex)}>
                  {w.weekIndex === 0 ? `Aktuelle Woche · ${w.dateRange}` : `${w.label} (${w.dateRange})`}
                  {weekOverrides[w.weekIndex] ? ' ★' : ''}
                </option>
              ))}
              <option value="default">Standard-Woche (alle übrigen Wochen)</option>
            </select>

            {editingScope !== 'default' && weekOverrides[editingScope] && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  onUpdateWeekOverride(editingScope, null);
                  setDraftAvail(null);
                  setSaveNotice('Woche auf deine Standard-Woche zurückgesetzt.');
                }}
              >
                Auf Standard
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {AVAILABILITY_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleApplyPreset(p.values)}
            >
              <Clock size={12} /> {p.label} ({p.hours})
            </button>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(84px, 1fr))',
            gap: 8,
          }}
        >
          {WEEKDAYS.map((day) => {
            const mins = activeAvail[day] ?? 0;
            const isModified = (activeAvail[day] ?? 0) !== (savedAvail[day] ?? 0);
            return (
              <div
                key={day}
                style={{
                  padding: '10px 6px',
                  borderRadius: 10,
                  background: isModified
                    ? 'rgba(252, 103, 25, 0.12)'
                    : mins > 0
                    ? 'rgba(56, 189, 248, 0.08)'
                    : 'var(--bg-canvas)',
                  border: isModified
                    ? '1px solid rgba(252, 103, 25, 0.6)'
                    : mins > 0
                    ? '1px solid rgba(56, 189, 248, 0.35)'
                    : '1px solid var(--border-subtle)',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>{day}</div>
                <select
                  aria-label={`Trainingszeit am ${day}`}
                  className="text-input mono"
                  style={{ padding: '5px 4px', fontSize: 12, textAlign: 'center' }}
                  value={mins}
                  onChange={(e) => handleDayMinutesChange(day, Number(e.target.value))}
                >
                  {MINUTE_OPTIONS_5M.map((m) => (
                    <option key={m} value={m}>
                      {formatMinutesLabel(m)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            marginTop: 14,
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ fontSize: 12, color: saveNotice ? '#4ade80' : 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            {saveNotice ? (
              <>
                <Check size={14} color="#4ade80" />
                <span>{saveNotice}</span>
              </>
            ) : hasUnsavedChanges ? (
              <span style={{ color: '#fdba74' }}>
                Änderungen noch nicht aktiv — klicke rechts auf «Woche speichern», um Trainings anzupassen oder zu löschen.
              </span>
            ) : (
              <span>
                {editingScope === 'default'
                  ? 'Änderungen hier gelten als Vorlage für zukünftige Wochen.'
                  : 'Änderungen hier passen nur diese Woche an — bereits absolvierte Trainings bleiben erhalten.'}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {hasUnsavedChanges && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setDraftAvail(null);
                  setSaveNotice(null);
                }}
              >
                Verwerfen
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${hasUnsavedChanges ? 'btn-accent' : 'btn-secondary'}`}
              disabled={!hasUnsavedChanges}
              onClick={handleSaveAvailability}
            >
              <Save size={13} />
              {editingScope === 'default'
                ? 'Standard-Woche speichern'
                : 'Woche speichern & Trainings anpassen'}
            </button>
          </div>
        </div>
      </section>

      {/* ==================== SCHRITT 3: DEIN FAHRPLAN ==================== */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ marginBottom: 6 }}>{stepBadge(3, 'DEIN FAHRPLAN')}</div>
            <span className="card-title">
              Wochenplan ({plannedWeeks.length} Wochen · inkl. Deloads, Pausen & FTP-Tests)
            </span>
            <div className="card-meta">
              Klicke eine Woche an für alle Details — oder markiere einzelne Wochen als bewusste Ferien-/Pausenwoche
            </div>
          </div>
          <span className="tag tag-green mono">
            <Zap size={12} /> FTP {profile.ftp} W (alle Watt live skaliert)
          </span>
        </div>

        <div className="list-stack">
          {plannedWeeks.map((week) => {
            const isOpen = expandedWeek === week.weekIndex;
            const isPaused = Boolean(week.isPause) || pauseSet.has(week.weekIndex);
            const phaseMeta = PHASE_META[week.phase];

            return (
              <div
                key={week.weekIndex}
                style={{
                  borderRadius: 12,
                  border: isPaused
                    ? '1px solid rgba(245, 158, 11, 0.38)'
                    : isOpen
                    ? '1px solid var(--border-strong)'
                    : '1px solid var(--border-subtle)',
                  background: isPaused ? 'rgba(245, 158, 11, 0.05)' : 'var(--bg-canvas)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedWeek(isOpen ? -1 : week.weekIndex)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      flex: 1,
                      background: 'none',
                      border: 'none',
                      color: 'inherit',
                      textAlign: 'left',
                      cursor: 'pointer',
                      padding: 0,
                      flexWrap: 'wrap',
                    }}
                  >
                    {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14 }}>{week.label}</strong>
                        <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                          {week.dateRange}
                        </span>
                        <span
                          className="tag"
                          style={{
                            fontSize: 10.5,
                            color: phaseMeta.color,
                            background: phaseMeta.bg,
                            borderColor: `${phaseMeta.color}44`,
                          }}
                        >
                          {isPaused ? 'Ferien / Pause' : week.isDeload ? 'Deload (3:1)' : week.phase}
                        </span>
                        {week.hasFtpTest && (
                          <span className="tag tag-amber" style={{ fontSize: 10.5 }}>
                            ⚡ FTP Ramp-Test
                          </span>
                        )}
                        {!isPaused && week.workouts.length > 0 && (() => {
                          const doneInWeek = week.workouts.filter((w) => w.completed).length;
                          if (doneInWeek === week.workouts.length) {
                            return (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  background: 'rgba(251, 191, 36, 0.2)',
                                  border: '1px solid rgba(251, 191, 36, 0.5)',
                                  color: '#fde68a',
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                }}
                              >
                                ★ Perfekte Woche
                              </span>
                            );
                          }
                          if (doneInWeek > 0) {
                            return (
                              <span className="tag tag-amber mono" style={{ fontSize: 10.5 }}>
                                ★ {doneInWeek}/{week.workouts.length}
                              </span>
                            );
                          }
                          return null;
                        })()}
                        {week.weekIndex === 0 && gamification?.whoopShieldActive && (
                          <span
                            className="tag tag-green"
                            style={{ fontSize: 10.5 }}
                            title={gamification.whoopShieldReason ?? 'WHOOP-Schutzschild aktiv'}
                          >
                            🛡 WHOOP-Schutzschild
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {isPaused
                        ? '0 h · Erholung'
                        : `${(week.totalMin / 60).toFixed(1)} h · ${week.totalTss} TSS · ${week.workouts.length} Einh.`}
                    </span>
                    <button
                      type="button"
                      className={`btn btn-sm ${openWeekGoalIdx === week.weekIndex ? 'btn-secondary' : 'btn-ghost'}`}
                      onClick={() =>
                        setOpenWeekGoalIdx(openWeekGoalIdx === week.weekIndex ? null : week.weekIndex)
                      }
                      title="Wochenziel & sportwissenschaftlicher Fokus dieser Woche"
                    >
                      <Target size={13} color="#38bdf8" />
                      Wochenziel
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${isPaused ? 'btn-accent' : 'btn-ghost'}`}
                      onClick={() => onTogglePauseWeek(week.weekIndex)}
                      title="Woche als bewusste Trainingspause / Ferien markieren"
                    >
                      <Palmtree size={13} />
                      {isPaused ? 'Pause aktiv' : 'Pausenwoche'}
                    </button>
                  </div>
                </div>

                {openWeekGoalIdx === week.weekIndex && (() => {
                  const wg = getWeekGoalBrief(week, seasonPlan);
                  return (
                    <div
                      style={{
                        margin: '0 14px 12px',
                        padding: 12,
                        borderRadius: 10,
                        background: 'rgba(56, 189, 248, 0.07)',
                        border: '1px solid rgba(56, 189, 248, 0.24)',
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        display: 'grid',
                        gap: 5,
                      }}
                    >
                      <div>
                        <strong style={{ color: '#38bdf8' }}>Wochenziel:</strong> {wg.headline}
                      </div>
                      <div>
                        <strong>Was diese Woche passiert:</strong> {wg.physiologicalFocus}
                      </div>
                      <div>
                        <strong>Schwerpunkt:</strong> {wg.keyContribution}
                      </div>
                    </div>
                  );
                })()}

                {isOpen && (
                  <div style={{ padding: '0 14px 14px', borderTop: '1px solid var(--border-subtle)' }}>
                    {isPaused ? (
                      <div
                        style={{
                          marginTop: 12,
                          padding: 12,
                          borderRadius: 10,
                          background: 'rgba(245, 158, 11, 0.08)',
                          fontSize: 12.5,
                          color: 'var(--text-secondary)',
                          lineHeight: 1.5,
                        }}
                      >
                        <strong style={{ color: '#fbbf24' }}>Bewusste Trainingspause / Ferien:</strong> Diese Woche ist
                        komplett trainingsfrei geplant. Dein Plan schaltet die Folgewoche automatisch auf{' '}
                        <strong>sanften Wiedereinstieg</strong> (78 % Umfang) und dein Gemini Coach berücksichtigt die Pause!
                      </div>
                    ) : week.workouts.length === 0 ? (
                      <div style={{ fontSize: 12.5, color: 'var(--text-tertiary)', marginTop: 12 }}>
                        Keine Trainingstage in dieser Woche eingestellt.
                      </div>
                    ) : (
                      <div className="list-stack" style={{ marginTop: 12 }}>
                        {week.workouts.map((wo) => {
                          const sciOpen = openScienceId === wo.id;
                          const optOpen = openOptionsId === wo.id;
                          const sci = sciOpen ? getWorkoutScienceBrief(wo) : null;
                          const isFtpTest = wo.id.includes('-ftp');
                          const hasOptions = Array.isArray(wo.options) && wo.options.length > 1;
                          const isDone = Boolean(wo.completed);
                          const isFutureWeek = week.weekIndex > 0;
                          const dayOrder: Record<string, number> = {
                            Mo: 0,
                            Di: 1,
                            Mi: 2,
                            Do: 3,
                            Fr: 4,
                            Sa: 5,
                            So: 6,
                          };
                          const todayOrder = (new Date().getDay() + 6) % 7;
                          const woDayOrder = wo.scheduledDay ? (dayOrder[wo.scheduledDay] ?? todayOrder) : todayOrder;
                          const isTodayWorkout = !isFutureWeek && woDayOrder === todayOrder;
                          const isLaterThisWeek = !isFutureWeek && woDayOrder > todayOrder;
                          const isExternal = Boolean(wo.isExternalActivity || wo.intervals.length === 0);
                          const extMeta = wo.externalActivityMeta;
                          const isStravaDone = wo.completedSource === 'strava';
                          const isWhoopDone = wo.completedSource === 'whoop';
                          return (
                            <div
                              key={wo.id}
                              style={{
                                padding: 12,
                                borderRadius: 10,
                                background: isDone
                                  ? 'linear-gradient(135deg, rgba(251, 191, 36, 0.08), var(--bg-surface))'
                                  : 'var(--bg-surface)',
                                border: isDone
                                  ? '1px solid rgba(251, 191, 36, 0.42)'
                                  : isTodayWorkout
                                  ? '1px solid rgba(56, 189, 248, 0.42)'
                                  : '1px solid var(--border-subtle)',
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 10,
                                  flexWrap: 'wrap',
                                  marginBottom: 6,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span
                                    className={`tag mono ${isTodayWorkout ? 'tag-green' : 'tag-blue'}`}
                                    style={{ fontSize: 11 }}
                                  >
                                    {isTodayWorkout ? `Heute · ${wo.scheduledDay}` : wo.scheduledDay}
                                  </span>
                                  <strong style={{ fontSize: 13.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                    {isDone ? (
                                      <Star
                                        size={15}
                                        color="#fbbf24"
                                        fill="#fbbf24"
                                        aria-label="Training absolviert"
                                      />
                                    ) : wo.options?.find((o) => o.selected)?.isCoachFavorite ? (
                                      <Star
                                        size={13}
                                        color="#fbbf24"
                                        aria-label="Coach-Favorit"
                                      />
                                    ) : null}
                                    {wo.title}
                                  </strong>
                                  {isDone && (
                                    <button
                                      type="button"
                                      onClick={() => !isExternal && onToggleWorkoutCompleted(wo.id, false)}
                                      title={
                                        isExternal
                                          ? 'Importierte externe Aktivität (Strava / WHOOP)'
                                          : 'Als erledigt markiert — klicken zum Zurücksetzen'
                                      }
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        padding: '2px 8px',
                                        borderRadius: 999,
                                        background: isStravaDone
                                          ? 'rgba(252, 76, 2, 0.16)'
                                          : 'rgba(251, 191, 36, 0.18)',
                                        border: isStravaDone
                                          ? '1px solid rgba(252, 76, 2, 0.48)'
                                          : '1px solid rgba(251, 191, 36, 0.45)',
                                        color: isStravaDone ? '#fdba74' : '#fde68a',
                                        fontSize: 10.5,
                                        fontWeight: 700,
                                        cursor: isExternal ? 'default' : 'pointer',
                                      }}
                                    >
                                      <Star size={10} color="#fbbf24" fill="#fbbf24" />
                                      Absolviert
                                      {isStravaDone ? ' · Strava' : isWhoopDone ? ' · WHOOP' : ''}
                                      {wo.completedStars !== undefined && wo.completedMaxStars
                                        ? ` · ${wo.completedStars}/${wo.completedMaxStars} ★`
                                        : ''}
                                    </button>
                                  )}
                                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                                    {wo.durationMin} min · {isExternal && !(extMeta?.avgPower && extMeta.avgPower > 0) ? `~${wo.tss}` : wo.tss} TSS
                                  </span>
                                </div>

                                {!isExternal ? (
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                    {!isFutureWeek && !isDone && (
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => onToggleWorkoutCompleted(wo.id, true)}
                                        title="Training manuell als absolviert markieren (z. B. Outdoor-Fahrt)"
                                      >
                                        <Star size={12} color="#fbbf24" />
                                        Abhaken
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className={`btn btn-sm ${sciOpen ? 'btn-secondary' : 'btn-ghost'}`}
                                      onClick={() => setOpenScienceId(sciOpen ? null : wo.id)}
                                      title="Sportwissenschaftlicher Detail-Beschrieb"
                                    >
                                      <Info size={13} color="#38bdf8" />
                                      {sciOpen ? 'Schliessen' : 'Warum?'}
                                    </button>
                                    {hasOptions && !isFtpTest && (
                                      <button
                                        type="button"
                                        className={`btn btn-sm ${optOpen ? 'btn-accent' : 'btn-secondary'}`}
                                        onClick={() => setOpenOptionsId(optOpen ? null : wo.id)}
                                        title="Wähle aus 3 Optionen für dasselbe Wochenziel"
                                      >
                                        <Shuffle size={12} />
                                        Optionen ({wo.options!.length})
                                      </button>
                                    )}
                                    {!isFutureWeek && wo.durationMin < 110 && !isFtpTest && (
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => onStartWorkout(buildSpontaneousExtendedWorkout(wo, 120))}
                                        title="Spontan auf 2 Stunden Z2 verlängern"
                                      >
                                        +120m
                                      </button>
                                    )}
                                    {!isFutureWeek ? (
                                      <button
                                        type="button"
                                        className={`btn btn-sm ${isDone || isLaterThisWeek ? 'btn-secondary' : 'btn-accent'}`}
                                        onClick={() => onStartWorkout(wo)}
                                        title={
                                          isLaterThisWeek
                                            ? `Eigentlich für ${wo.scheduledDay} geplant — jetzt vorziehen`
                                            : 'Training im Profi-HUD starten'
                                        }
                                      >
                                        <Play size={12} />
                                        {isDone ? 'Nochmal' : isLaterThisWeek ? 'Vorziehen' : 'Starten'}
                                      </button>
                                    ) : (
                                      <span
                                        className="mono"
                                        style={{
                                          fontSize: 11,
                                          color: 'var(--text-tertiary)',
                                          padding: '4px 8px',
                                          borderRadius: 6,
                                          background: 'rgba(255,255,255,0.03)',
                                          border: '1px solid var(--border-subtle)',
                                        }}
                                      >
                                        Vorschau
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  extMeta?.stravaActivityId && /^\d+$/.test(extMeta.stravaActivityId) && (
                                    <a
                                      href={`https://www.strava.com/activities/${extMeta.stravaActivityId}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="tag tag-green"
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        textDecoration: 'none',
                                        fontSize: 11,
                                      }}
                                    >
                                      Auf Strava öffnen
                                      <ExternalLink size={11} />
                                    </a>
                                  )
                                )}
                              </div>

                              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: isExternal ? 4 : 8 }}>
                                {wo.subtitle}
                                {wo.completedActivityTitle && !isExternal && (
                                  <span style={{ color: '#fde68a', marginLeft: 8 }}>
                                    · Erledigt durch: {wo.completedActivityTitle}
                                  </span>
                                )}
                              </div>

                              {isExternal ? (
                                <div
                                  style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    gap: 8,
                                    padding: '8px 10px',
                                    borderRadius: 8,
                                    background: 'rgba(255, 255, 255, 0.025)',
                                    border: '1px solid var(--border-subtle)',
                                    fontSize: 11.5,
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  {extMeta?.avgPower && extMeta.avgPower > 0 ? (
                                    <span className="mono" style={{ color: '#38bdf8', fontWeight: 600 }}>
                                      Ø {extMeta.avgPower} W
                                      {extMeta.normalizedPower && extMeta.normalizedPower !== extMeta.avgPower
                                        ? ` (NP ${extMeta.normalizedPower} W)`
                                        : ''}
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--text-tertiary)' }}>
                                      Externe Aktivität ohne Watt-Intervallprofil
                                    </span>
                                  )}
                                  {extMeta?.avgHr && extMeta.avgHr > 0 ? (
                                    <span className="mono">
                                      · Ø {extMeta.avgHr} bpm{extMeta.maxHr ? ` (Max ${extMeta.maxHr})` : ''}
                                    </span>
                                  ) : null}
                                  {extMeta?.whoopStrain && extMeta.whoopStrain > 0 ? (
                                    <span className="mono" style={{ color: '#fbbf24' }}>
                                      · WHOOP Strain {extMeta.whoopStrain}
                                    </span>
                                  ) : null}
                                  {extMeta?.distanceKm && extMeta.distanceKm > 0 ? (
                                    <span className="mono">· {extMeta.distanceKm} km</span>
                                  ) : null}
                                  {extMeta?.elevationM && extMeta.elevationM > 0 ? (
                                    <span className="mono">· {extMeta.elevationM} hm</span>
                                  ) : null}
                                </div>
                              ) : (
                                <WorkoutBars intervals={wo.intervals} height={46} />
                              )}

                              {optOpen && wo.options && (
                                <div
                                  style={{
                                    marginTop: 10,
                                    padding: 11,
                                    borderRadius: 9,
                                    background: 'var(--bg-canvas)',
                                    border: '1px solid var(--border-default)',
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                      color: 'var(--text-secondary)',
                                      marginBottom: 8,
                                    }}
                                  >
                                    Wähle 1 von {wo.options.length} Optionen — alle zahlen auf genau dasselbe Wochenziel ein:
                                  </div>
                                  <div
                                    style={{
                                      display: 'grid',
                                      gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
                                      gap: 8,
                                    }}
                                  >
                                    {wo.options.map((opt) => (
                                      <button
                                        key={opt.optionIndex}
                                        type="button"
                                        onClick={() => onSelectWorkoutVariant(wo.id, opt.optionIndex)}
                                        style={{
                                          textAlign: 'left',
                                          padding: '10px 11px',
                                          borderRadius: 9,
                                          background: opt.selected
                                            ? opt.isCoachFavorite
                                              ? 'rgba(251, 191, 36, 0.10)'
                                              : 'rgba(56, 189, 248, 0.12)'
                                            : 'var(--bg-surface)',
                                          border: opt.selected
                                            ? opt.isCoachFavorite
                                              ? '1px solid rgba(251, 191, 36, 0.65)'
                                              : '1px solid #38bdf8'
                                            : opt.isCoachFavorite
                                            ? '1px solid rgba(251, 191, 36, 0.32)'
                                            : '1px solid var(--border-subtle)',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        <div
                                          style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            gap: 6,
                                            marginBottom: 4,
                                            flexWrap: 'wrap',
                                          }}
                                        >
                                          <span
                                            style={{
                                              fontSize: 10.5,
                                              fontWeight: 700,
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: 4,
                                              color: opt.isCoachFavorite
                                                ? '#fbbf24'
                                                : opt.selected
                                                ? '#4ade80'
                                                : 'var(--text-tertiary)',
                                            }}
                                          >
                                            {opt.isCoachFavorite ? (
                                              <>
                                                <Star size={12} color="#fbbf24" fill="#fbbf24" />
                                                Coach-Favorit{opt.selected ? ' · ✓ Aktiv' : ''}
                                              </>
                                            ) : opt.selected ? (
                                              '✓ Gewählt'
                                            ) : (
                                              `Option ${opt.optionIndex + 1}`
                                            )}
                                          </span>
                                          <span className="mono" style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                                            {opt.durationMin}m · {opt.tss} TSS
                                          </span>
                                        </div>
                                        <div
                                          style={{
                                            fontSize: 12.5,
                                            fontWeight: 600,
                                            color: opt.selected ? '#38bdf8' : 'var(--text-primary)',
                                            marginBottom: 3,
                                          }}
                                        >
                                          {opt.title}
                                        </div>
                                        <div style={{ fontSize: 11, color: 'var(--text-tertiary)', lineHeight: 1.35 }}>
                                          {opt.focusTag}
                                        </div>
                                        {opt.favoriteReason && (
                                          <div
                                            style={{
                                              marginTop: 6,
                                              paddingTop: 6,
                                              borderTop: '1px solid rgba(251, 191, 36, 0.2)',
                                              fontSize: 11,
                                              color: '#fde68a',
                                              lineHeight: 1.4,
                                            }}
                                          >
                                            {opt.favoriteReason}
                                          </div>
                                        )}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {sci && (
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
                                    <strong>Ausführungs-Tipp:</strong> {sci.executionCue}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Collapsible PMC Form Forecast */}
      <section className="surface-card">
        <div className="card-header" style={{ marginBottom: showPmcForecast ? 14 : 0 }}>
          <div>
            <span className="card-title">
              <Mountain size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
              Form-Prognose (PMC Kurve bis zum Highlight)
            </span>
            <div className="card-meta">
              Aktuell Form-Score {formSummary.formScore}/100 · CTL {formSummary.ctl} · TSB{' '}
              {formSummary.tsb >= 0 ? `+${formSummary.tsb}` : formSummary.tsb}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowPmcForecast((v) => !v)}
          >
            {showPmcForecast ? 'Kurve ausblenden' : 'Prognose anzeigen'}
          </button>
        </div>

        {showPmcForecast && <PmcChart series={pmcSeries} summary={formSummary} />}
      </section>
    </>
  );
};
