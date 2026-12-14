import React, { useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Flag,
  Mountain,
  Play,
  Plus,
  Sparkles,
  Target,
  Trash2,
  Zap,
} from 'lucide-react';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import {
  AVAILABILITY_PRESETS,
  buildSpontaneousExtendedWorkout,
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
import { PmcChart } from './PmcChart';
import { WorkoutBars } from './WorkoutBars';

interface PlanPageProps {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  timeline: PeriodizationBlock[];
  plannedWeeks: PlannedWeek[];
  defaultAvailability: WeeklyAvailability;
  weekOverrides: Record<number, WeeklyAvailability>;
  rebalanceSuggestion: RebalanceSuggestion | null;
  pmcSeries: PmcPoint[];
  formSummary: FormSummary;
  onUpdateSeasonPlan: (next: SeasonPlan) => void;
  onUpdateDefaultAvailability: (next: WeeklyAvailability) => void;
  onUpdateWeekOverride: (weekIndex: number, next: WeeklyAvailability | null) => void;
  onAcceptRebalance: () => void;
  onDismissRebalance: () => void;
  onAddEvent: (event: SeasonEvent) => void;
  onDeleteEvent: (id: string) => void;
  onStartWorkout: (workout: StructuredWorkout) => void;
  onNavigate: (tab: NavTab) => void;
}

const MINUTE_OPTIONS = [0, 30, 45, 60, 75, 90, 120, 150, 180];

export const PlanPage: React.FC<PlanPageProps> = ({
  profile,
  seasonPlan,
  events,
  timeline,
  plannedWeeks,
  defaultAvailability,
  weekOverrides,
  rebalanceSuggestion,
  pmcSeries,
  formSummary,
  onUpdateSeasonPlan,
  onUpdateDefaultAvailability,
  onUpdateWeekOverride,
  onAcceptRebalance,
  onDismissRebalance,
  onAddEvent,
  onDeleteEvent,
  onStartWorkout,
  onNavigate,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDate, setNewDate] = useState('2027-07-18');
  const [newPriority, setNewPriority] = useState<EventPriority>('A');
  const [newDiscipline, setNewDiscipline] = useState<SeasonEvent['discipline']>('Bergpass / Gran Fondo');
  const [newDist, setNewDist] = useState(125);
  const [newElev, setNewElev] = useState(3100);

  // 'default' edits defaultAvailability; a number edits a specific week override
  const [editingScope, setEditingScope] = useState<'default' | number>('default');
  const [expandedWeek, setExpandedWeek] = useState<number>(0);

  const activeAvail: WeeklyAvailability =
    editingScope === 'default'
      ? defaultAvailability
      : weekOverrides[editingScope] ?? defaultAvailability;

  const activeTotalHours = (
    WEEKDAYS.reduce((s, d) => s + (activeAvail[d] ?? 0), 0) / 60
  ).toFixed(1);

  const totalTimelineWeeks = Math.max(1, timeline.reduce((s, b) => s + b.weeks, 0));
  const sortedEvents = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const currentWeek = plannedWeeks[0];
  const firstWorkout = currentWeek?.workouts[0];

  const handleDayMinutesChange = (day: WeekdayKey, mins: number) => {
    const next = { ...activeAvail, [day]: mins };
    if (editingScope === 'default') {
      onUpdateDefaultAvailability(next);
      const totalHrs = Number((WEEKDAYS.reduce((s, d) => s + next[d], 0) / 60).toFixed(1));
      onUpdateSeasonPlan({ ...seasonPlan, baselineWeeklyHours: Math.max(2, totalHrs) });
    } else {
      onUpdateWeekOverride(editingScope, next);
    }
  };

  const handleApplyPreset = (preset: WeeklyAvailability) => {
    if (editingScope === 'default') {
      onUpdateDefaultAvailability(preset);
      const totalHrs = Number((WEEKDAYS.reduce((s, d) => s + preset[d], 0) / 60).toFixed(1));
      onUpdateSeasonPlan({ ...seasonPlan, baselineWeeklyHours: Math.max(2, totalHrs) });
    } else {
      onUpdateWeekOverride(editingScope, preset);
    }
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
      distanceKm: Math.max(5, Number(newDist) || 80),
      elevationM: Math.max(0, Number(newElev) || 1000),
    });
    setNewName('');
    setShowAddForm(false);
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Jahres- & Wochenplanung</h1>
          <p className="page-subtitle">
            Flexible Mo–So Verfügbarkeit, spontane Langfahrten & alle geplanten Wochen bis zu deinem Saisonhighlight.
          </p>
        </div>
        <div className="header-actions">
          <button className="btn btn-secondary" onClick={() => setShowAddForm((v) => !v)}>
            <Plus size={15} />
            Saisonhighlight hinzufügen
          </button>
          <button className="btn btn-primary" onClick={() => onNavigate('coach')}>
            <Sparkles size={15} />
            Mit Gemini abstimmen
          </button>
        </div>
      </header>

      {/* Spontaneous Extra-Ride Rebalance Suggestion */}
      {rebalanceSuggestion && !rebalanceSuggestion.applied && (
        <div className="notice-banner warn" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <strong>Automatische Wochen-Anpassung empfohlen:</strong> {rebalanceSuggestion.message}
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

      {/* Weekly Availability Editor (Mo–So) + Spontaneous Long Ride */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clock size={16} color="#38bdf8" />
            <div>
              <div className="card-title">Wann & wie lange kannst du trainieren? (Mo–So)</div>
              <div className="card-meta">
                Alle Workouts & Intervalle passen sich sofort an deine freien Tage, Minuten & aktuelle FTP ({profile.ftp} W) an.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              aria-label="Woche für Zeitplan wählen"
              className="text-input"
              style={{ width: 'auto', padding: '6px 10px', fontSize: 12 }}
              value={editingScope === 'default' ? 'default' : String(editingScope)}
              onChange={(e) =>
                setEditingScope(e.target.value === 'default' ? 'default' : Number(e.target.value))
              }
            >
              <option value="default">Standard-Woche (alle Wochen)</option>
              {plannedWeeks.map((pw) => (
                <option key={pw.weekIndex} value={pw.weekIndex}>
                  Nur {pw.label} ({pw.dateRange})
                </option>
              ))}
            </select>

            <span className="tag tag-blue mono">{activeTotalHours} h / Woche</span>
          </div>
        </div>

        {/* Quick Presets */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>Schnellwahl:</span>
          {AVAILABILITY_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="prompt-chip"
              onClick={() => handleApplyPreset(p.values)}
            >
              {p.label} ({p.hours})
            </button>
          ))}
          {editingScope !== 'default' && weekOverrides[editingScope] && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onUpdateWeekOverride(editingScope, null)}
            >
              Zurück auf Standard
            </button>
          )}
        </div>

        {/* 7-Day Availability Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
          {WEEKDAYS.map((day) => {
            const mins = activeAvail[day] ?? 0;
            const isActive = mins > 0;
            return (
              <div
                key={day}
                style={{
                  padding: '10px 10px',
                  borderRadius: 10,
                  background: isActive ? 'var(--bg-surface-elevated)' : 'var(--bg-canvas)',
                  border: `1px solid ${isActive ? 'rgba(56, 189, 248, 0.35)' : 'var(--border-subtle)'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 13 }}>{day}</strong>
                  <span style={{ fontSize: 10.5, color: isActive ? '#38bdf8' : 'var(--text-tertiary)' }}>
                    {isActive ? 'Training' : 'Ruhetag'}
                  </span>
                </div>

                <select
                  aria-label={`Trainingszeit ${day}`}
                  className="text-input mono"
                  style={{ padding: '5px 7px', fontSize: 12 }}
                  value={mins}
                  onChange={(e) => handleDayMinutesChange(day, Number(e.target.value))}
                >
                  {MINUTE_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m === 0 ? 'Ruhetag' : `${m} min`}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>

        {/* Spontaneous Long Ride Quick Action */}
        {firstWorkout && (
          <div
            style={{
              marginTop: 14,
              paddingTop: 14,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Zap size={15} color="#22c55e" />
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>Heute spontan mehr Zeit?</strong> Verlängere dein
                nächstes Training sauber mit Z2-Grundlage (ohne Übertraining):
              </span>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[90, 120, 150].map((targetMin) => (
                <button
                  key={targetMin}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onStartWorkout(buildSpontaneousExtendedWorkout(firstWorkout, targetMin))}
                >
                  <Play size={12} />
                  Spontan {targetMin} min
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Level 1 & Level 2 Split */}
      <section className="grid-2">
        {/* Ebene 1: Jahresfokus */}
        <div className="surface-card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Target size={16} color="#38bdf8" />
              <span className="card-title">Ebene 1 · Jahresfokus {seasonPlan.year}</span>
            </div>
            <span className="tag tag-blue">{SEASON_FOCUS_META[seasonPlan.focus].short}</span>
          </div>

          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="select-season-focus">Generelles Saisonziel</label>
            <select
              id="select-season-focus"
              className="text-input"
              value={seasonPlan.focus}
              onChange={(e) =>
                onUpdateSeasonPlan({ ...seasonPlan, focus: e.target.value as SeasonFocus })
              }
            >
              {(Object.keys(SEASON_FOCUS_META) as SeasonFocus[]).map((k) => (
                <option key={k} value={k}>
                  {SEASON_FOCUS_META[k].label}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="input-goal-statement">Persönliches Saisonziel (Kontext für Gemini)</label>
            <input
              id="input-goal-statement"
              type="text"
              className="text-input"
              placeholder="z.B. 2027 stärker am Berg werden (4.0 W/kg)"
              value={seasonPlan.goalStatement}
              onChange={(e) => onUpdateSeasonPlan({ ...seasonPlan, goalStatement: e.target.value })}
            />
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {SEASON_FOCUS_META[seasonPlan.focus].description}
          </div>
        </div>

        {/* Ebene 2: Saisonhighlights (A/B/C Events) */}
        <div className="surface-card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Flag size={16} color="#22c55e" />
              <span className="card-title">Ebene 2 · Saisonhighlights (A / B / C)</span>
            </div>
            {formSummary.daysToNextAEvent !== undefined ? (
              <span className="tag tag-green mono">Noch {formSummary.daysToNextAEvent} Tage bis Peak</span>
            ) : (
              <span className="tag">3:1 Block-Modus aktiv</span>
            )}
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
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="evt-name">Event / Highlight</label>
                  <input
                    id="evt-name"
                    type="text"
                    className="text-input"
                    placeholder="z.B. Alpenbrevet / Ötztaler / Pässefahrt"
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
                    <option value="A">A-Highlight (Voller Peak & Taper)</option>
                    <option value="B">B-Event (Zwischenziel / Mini-Taper)</option>
                    <option value="C">C-Event (Trainingswettkampf)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="evt-disc">Typ</label>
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
                  <input
                    id="evt-dist"
                    type="number"
                    className="text-input mono"
                    value={newDist}
                    onChange={(e) => setNewDist(Number(e.target.value))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="evt-elev">Höhenmeter (hm)</label>
                  <input
                    id="evt-elev"
                    type="number"
                    className="text-input mono"
                    value={newElev}
                    onChange={(e) => setNewElev(Number(e.target.value))}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAddForm(false)}>
                  Abbrechen
                </button>
                <button type="submit" className="btn btn-accent btn-sm">
                  Highlight speichern
                </button>
              </div>
            </form>
          )}

          {sortedEvents.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '12px 0' }}>
              Kein Rennen eingetragen — FormBuilder plant automatisch strukturierte 3:1-Blöcke passend zu deinem
              Jahresfokus.
            </div>
          ) : (
            <div className="list-stack">
              {sortedEvents.map((evt) => (
                <div key={evt.id} className="list-row" style={{ padding: '11px 13px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        className={`tag ${
                          evt.priority === 'A' ? 'tag-green' : evt.priority === 'B' ? 'tag-amber' : ''
                        }`}
                      >
                        {evt.priority}-Event
                      </span>
                      <strong style={{ fontSize: 13.5 }}>{evt.name}</strong>
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-tertiary)',
                        marginTop: 4,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Calendar size={12} /> {evt.date.split('-').reverse().join('.')}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Mountain size={12} /> {evt.distanceKm} km · {evt.elevationM} hm
                      </span>
                      <span>{evt.discipline}</span>
                    </div>
                  </div>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => onDeleteEvent(evt.id)}
                    aria-label={`${evt.name} entfernen`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Multi-Week Roadmap up to Next Highlight */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div className="card-title">
              Alle geplanten Trainings bis zum Ziel ({plannedWeeks.length} Wochen-Vorschau)
            </div>
            <div className="card-meta">
              Alle Ziel-Watt skalieren automatisch mit deiner aktuellen FTP ({profile.ftp} W ·{' '}
              {(profile.ftp / profile.weightKg).toFixed(2)} W/kg).
            </div>
          </div>
          <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {totalTimelineWeeks} Wo. Zyklus
          </span>
        </div>

        {/* Visual Phase Bar */}
        <div style={{ display: 'flex', gap: 4, width: '100%', height: 10, borderRadius: 8, overflow: 'hidden', marginBottom: 14 }}>
          {timeline.map((block, idx) => (
            <div
              key={`${block.phase}-${idx}`}
              title={`${block.label}: ${block.weeks} Wochen`}
              style={{
                width: `${(block.weeks / totalTimelineWeeks) * 100}%`,
                background: PHASE_META[block.phase].color,
                opacity: block.isCurrent ? 1 : 0.65,
              }}
            />
          ))}
        </div>

        {/* Expandable Weeks List */}
        <div className="list-stack">
          {plannedWeeks.map((pw) => {
            const isOpen = expandedWeek === pw.weekIndex;
            const phaseMeta = PHASE_META[pw.phase];
            const hasOverride = Boolean(weekOverrides[pw.weekIndex]);
            return (
              <div
                key={pw.weekIndex}
                style={{
                  borderRadius: 12,
                  background: 'var(--bg-surface-elevated)',
                  border: `1px solid ${isOpen ? 'var(--border-default)' : 'var(--border-subtle)'}`,
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  onClick={() => setExpandedWeek(isOpen ? -1 : pw.weekIndex)}
                  style={{
                    width: '100%',
                    padding: '13px 15px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    textAlign: 'left',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <strong style={{ fontSize: 14 }}>{pw.label}</strong>
                    <span className="mono" style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                      {pw.dateRange}
                    </span>
                    <span
                      className="tag"
                      style={{ color: phaseMeta.color, background: phaseMeta.bg, borderColor: `${phaseMeta.color}44` }}
                    >
                      {pw.isDeload ? 'Entlastung (3:1)' : phaseMeta.label.split(' ')[0]}
                    </span>
                    {hasOverride && <span className="tag tag-blue">Individuell angepasst</span>}
                  </div>

                  <div className="mono" style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', gap: 14 }}>
                    <span>{pw.workouts.length} Einheiten</span>
                    <span>{(pw.totalMin / 60).toFixed(1)} h</span>
                    <strong>{pw.totalTss} TSS</strong>
                  </div>
                </button>

                {isOpen && (
                  <div style={{ padding: '0 15px 15px', borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 12,
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {phaseMeta.description}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingScope(pw.weekIndex);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                      >
                        <Clock size={13} />
                        Tage/Zeit für diese Woche anpassen
                      </button>
                    </div>

                    {pw.workouts.length === 0 ? (
                      <div style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>
                        Keine Trainingstage in dieser Woche ausgewählt (komplette Ruhewoche).
                      </div>
                    ) : (
                      <div className="grid-2">
                        {pw.workouts.map((wo) => (
                          <article
                            key={wo.id}
                            style={{
                              padding: 14,
                              borderRadius: 12,
                              background: 'var(--bg-canvas)',
                              border: '1px solid var(--border-subtle)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 10,
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span className="tag tag-blue">{wo.scheduledDay}</span>
                              <span className="tag">{wo.category}</span>
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, fontSize: 15 }}>{wo.title}</div>
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                                {wo.subtitle}
                              </div>
                            </div>
                            <WorkoutBars intervals={wo.intervals} height={54} />
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                paddingTop: 10,
                                borderTop: '1px solid var(--border-subtle)',
                              }}
                            >
                              <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                {wo.durationMin}m · {wo.tss} TSS · ~{Math.round(profile.ftp * wo.intensityFactor)} W
                              </span>
                              <button className="btn btn-accent btn-sm" onClick={() => onStartWorkout(wo)}>
                                <Play size={13} />
                                Starten
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Live PMC & Peak Forecast Chart */}
      <PmcChart series={pmcSeries} summary={formSummary} />
    </>
  );
};
