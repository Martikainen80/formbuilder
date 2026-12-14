import React, { useState } from 'react';
import { Calendar, Flag, Mountain, Play, Plus, Sparkles, Target, Trash2 } from 'lucide-react';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import type {
  EventPriority,
  FormSummary,
  NavTab,
  PeriodizationBlock,
  PmcPoint,
  RiderProfile,
  SeasonEvent,
  SeasonFocus,
  SeasonPlan,
  StructuredWorkout,
} from '../types/cycling';
import { PmcChart } from './PmcChart';
import { WorkoutBars } from './WorkoutBars';

interface PlanPageProps {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  timeline: PeriodizationBlock[];
  pmcSeries: PmcPoint[];
  formSummary: FormSummary;
  workouts: StructuredWorkout[];
  onUpdateSeasonPlan: (next: SeasonPlan) => void;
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
  pmcSeries,
  formSummary,
  workouts,
  onUpdateSeasonPlan,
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

  const totalMin = workouts.reduce((s, w) => s + w.durationMin, 0);
  const totalTss = workouts.reduce((s, w) => s + w.tss, 0);
  const totalTimelineWeeks = Math.max(1, timeline.reduce((s, b) => s + b.weeks, 0));

  const sortedEvents = [...events].sort((a, b) => a.date.localeCompare(b.date));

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
          <h1 className="page-title">Jahres- & Saisonplanung</h1>
          <p className="page-subtitle">
            2-Ebenen-System: Übergeordneter Jahresfokus + optionale A/B/C-Highlights mit automatischer Peak-Periodisierung.
          </p>
        </div>
        <div className="header-actions">
          <button className="btn btn-secondary" onClick={() => setShowAddForm((v) => !v)}>
            <Plus size={15} />
            Saisonhighlight hinzufügen
          </button>
          <button className="btn btn-primary" onClick={() => onNavigate('coach')}>
            <Sparkles size={15} />
            Plan mit Gemini optimieren
          </button>
        </div>
      </header>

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

          <div className="form-grid" style={{ marginBottom: 12 }}>
            <div className="field">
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

            <div className="field">
              <label htmlFor="input-base-hours">Aktuelle Basis (Std./Woche)</label>
              <input
                id="input-base-hours"
                type="number"
                step="0.5"
                min="2"
                max="25"
                className="text-input mono"
                value={seasonPlan.baselineWeeklyHours}
                onChange={(e) =>
                  onUpdateSeasonPlan({
                    ...seasonPlan,
                    baselineWeeklyHours: Math.max(2, Math.min(25, Number(e.target.value) || 6)),
                  })
                }
              />
            </div>
          </div>

          <div className="field" style={{ marginBottom: 12 }}>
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

          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {SEASON_FOCUS_META[seasonPlan.focus].description}{' '}
            <span style={{ color: 'var(--text-primary)' }}>
              Fokus-Einheiten: {SEASON_FOCUS_META[seasonPlan.focus].keyWorkouts}.
            </span>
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

      {/* Automatic Periodization Timeline */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <div className="card-title">
              Automatische Periodisierung ({formSummary.nextAEvent ? `Rückwärtsplanung bis ${formSummary.nextAEvent.name}` : '12-Wochen 3:1 Makrozyklus'})
            </div>
            <div className="card-meta">
              Aktuelle Phase: <strong style={{ color: PHASE_META[formSummary.currentPhase].color }}>{PHASE_META[formSummary.currentPhase].label}</strong>
            </div>
          </div>
          <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {totalTimelineWeeks} Wochen gesamt
          </span>
        </div>

        {/* Visual Phase Bar */}
        <div style={{ display: 'flex', gap: 4, width: '100%', height: 14, borderRadius: 8, overflow: 'hidden', marginBottom: 14 }}>
          {timeline.map((block, idx) => {
            const widthPct = (block.weeks / totalTimelineWeeks) * 100;
            return (
              <div
                key={`${block.phase}-${idx}`}
                title={`${block.label}: ${block.weeks} Wochen`}
                style={{
                  width: `${widthPct}%`,
                  background: PHASE_META[block.phase].color,
                  opacity: block.isCurrent ? 1 : 0.65,
                }}
              />
            );
          })}
        </div>

        <div className="grid-4">
          {timeline.slice(0, 4).map((block, idx) => (
            <div
              key={`${block.phase}-card-${idx}`}
              style={{
                padding: 13,
                borderRadius: 12,
                background: block.isCurrent ? PHASE_META[block.phase].bg : 'var(--bg-surface-elevated)',
                border: `1px solid ${block.isCurrent ? PHASE_META[block.phase].color + '55' : 'var(--border-subtle)'}`,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: 13, color: PHASE_META[block.phase].color }}>{block.label}</strong>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {block.weeks} Wo.
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                {block.focusDescription}
              </div>
              <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 8 }}>
                Ziel: ~{block.targetWeeklyTss} TSS/Woche
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Live PMC & Peak Forecast Chart */}
      <PmcChart series={pmcSeries} summary={formSummary} />

      {/* Structured Weekly Workouts */}
      <section>
        <div className="card-header">
          <div>
            <div className="card-title">Aktuelle Trainingswoche ({PHASE_META[formSummary.currentPhase].label})</div>
            <div className="card-meta">
              {profile.trainingMethod} · {(totalMin / 60).toFixed(1)} h geplant · {totalTss} TSS
            </div>
          </div>
        </div>

        <div className="grid-2">
          {workouts.map((wo) => (
            <article key={wo.id} className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <span className="tag tag-blue">{wo.scheduledDay || 'Flexibel'}</span>
                <span className="tag">{wo.category}</span>
              </div>

              <div>
                <h2 className="display" style={{ fontSize: 18, fontWeight: 700 }}>
                  {wo.title}
                </h2>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>{wo.subtitle}</p>
              </div>

              <WorkoutBars intervals={wo.intervals} height={66} />

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingTop: 12,
                  borderTop: '1px solid var(--border-subtle)',
                  marginTop: 'auto',
                }}
              >
                <div className="mono" style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {wo.durationMin} min · {wo.tss} TSS · Ziel ~{Math.round(profile.ftp * wo.intensityFactor)} W
                </div>

                <button className="btn btn-accent btn-sm" onClick={() => onStartWorkout(wo)}>
                  <Play size={14} />
                  Starten
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
};
