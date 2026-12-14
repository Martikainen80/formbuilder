import React from 'react';
import { Play, Sparkles } from 'lucide-react';
import type { NavTab, RiderProfile, StructuredWorkout } from '../types/cycling';
import { WorkoutBars } from './WorkoutBars';

interface PlanPageProps {
  profile: RiderProfile;
  workouts: StructuredWorkout[];
  onStartWorkout: (workout: StructuredWorkout) => void;
  onNavigate: (tab: NavTab) => void;
}

export const PlanPage: React.FC<PlanPageProps> = ({
  profile,
  workouts,
  onStartWorkout,
  onNavigate,
}) => {
  const totalMin = workouts.reduce((s, w) => s + w.durationMin, 0);
  const totalTss = workouts.reduce((s, w) => s + w.tss, 0);

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Trainingsplan</h1>
          <p className="page-subtitle">
            Strukturierte Woche nach {profile.trainingMethod} · {(totalMin / 60).toFixed(1)} h geplant · {totalTss} TSS
          </p>
        </div>
        <div className="header-actions">
          <button className="btn btn-primary" onClick={() => onNavigate('coach')}>
            <Sparkles size={15} />
            Plan mit Gemini anpassen
          </button>
        </div>
      </header>

      <section className="grid-2">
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
      </section>
    </>
  );
};
