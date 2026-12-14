import React from 'react';
import { Share2 } from 'lucide-react';
import { POWER_CURVE_BESTS } from '../data/mockData';
import { getKarvonenHrZones } from '../services/fitness/physiologyEngine';
import type { FormSummary, PmcPoint, RideActivity, RiderProfile, WhoopDayMetric } from '../types/cycling';
import { FitnessProfileCard } from './FitnessProfileCard';
import { PmcChart } from './PmcChart';

interface AnalyticsPageProps {
  profile: RiderProfile;
  pmcSeries: PmcPoint[];
  formSummary: FormSummary;
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  onUpdateProfile: (next: RiderProfile) => void;
  onAdoptTierGoal: (goalStatement: string, targetFtp: number) => void;
  onSyncStrava: (activityId: string) => void;
}

const TrendChart: React.FC<{
  title: string;
  unit: string;
  color: string;
  data: Array<{ label: string; value: number }>;
}> = ({ title, unit, color, data }) => {
  const values = data.map((d) => d.value);
  const minVal = Math.min(...values) - 2;
  const maxVal = Math.max(...values) + 2;
  const W = 440;
  const H = 120;

  const pts = data.map((d, i) => {
    const x = (i / Math.max(1, data.length - 1)) * (W - 20) + 10;
    const y = H - ((d.value - minVal) / Math.max(1, maxVal - minVal)) * (H - 24) - 12;
    return { x, y, ...d };
  });

  const polyline = pts.map((p) => `${p.x},${p.y}`).join(' ');
  const latest = data[data.length - 1];
  const first = data[0];
  const delta = latest.value - first.value;

  return (
    <div className="surface-card">
      <div className="card-header">
        <div>
          <div className="card-title">{title}</div>
          <div className="card-meta">14-Tage-Entwicklung (Whoop)</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="mono" style={{ fontSize: 20, fontWeight: 700, color }}>
            {latest.value} {unit}
          </div>
          <div className="card-meta">
            {delta >= 0 ? `+${delta}` : delta} {unit} vs. vor 14 Tagen
          </div>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 120, display: 'block' }}>
        <polyline fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" points={polyline} />
        {pts.map((p) => (
          <circle key={p.label} cx={p.x} cy={p.y} r={3.2} fill={color} />
        ))}
      </svg>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-tertiary)',
          marginTop: 6,
        }}
      >
        <span>{data[0]?.label}</span>
        <span>{data[Math.floor(data.length / 2)]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
};

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  profile,
  pmcSeries,
  formSummary,
  whoopHistory,
  activities,
  onUpdateProfile,
  onAdoptTierGoal,
  onSyncStrava,
}) => {
  const totalHours = (activities.reduce((s, a) => s + a.durationMin, 0) / 60).toFixed(1);
  const totalKm = activities.reduce((s, a) => s + a.distanceKm, 0).toFixed(1);
  const totalElev = activities.reduce((s, a) => s + a.elevationM, 0);
  const avgRecovery = Math.round(
    whoopHistory.reduce((s, d) => s + d.recoveryPct, 0) / Math.max(1, whoopHistory.length)
  );
  const latestWhoopRhr = whoopHistory[whoopHistory.length - 1]?.restingHr ?? profile.restingHrBaseline;
  const karvonenZones = getKarvonenHrZones(profile.maxHr, latestWhoopRhr);

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Statistiken & Fitnessvergleich</h1>
          <p className="page-subtitle">
            Coggan W/kg-Einstufung, PMC-Formkurve (CTL/ATL/TSB), Karvonen-HF-Zonen, Whoop-Trends & Strava-Sync.
          </p>
        </div>
      </header>

      {/* Interactive Coggan Fitness Profiling & Rider Type */}
      <FitnessProfileCard
        profile={profile}
        onUpdateProfile={onUpdateProfile}
        onAdoptTierGoal={onAdoptTierGoal}
      />

      <section className="grid-4">
        <div className="surface-card surface-card-tight">
          <div className="kpi-label">Aktuelle Form (Score)</div>
          <div className="kpi-value" style={{ color: '#38bdf8' }}>
            {formSummary.formScore}
            <span className="kpi-unit">/ 100</span>
          </div>
          <div className="kpi-delta">
            CTL {formSummary.ctl} · ATL {formSummary.atl} · TSB{' '}
            {formSummary.tsb >= 0 ? `+${formSummary.tsb}` : formSummary.tsb}
          </div>
        </div>
        <div className="surface-card surface-card-tight">
          <div className="kpi-label">Trainingszeit ({activities.length} Rides)</div>
          <div className="kpi-value">
            {totalHours}
            <span className="kpi-unit">h</span>
          </div>
          <div className="kpi-delta">
            {totalKm} km · {totalElev} hm
          </div>
        </div>
        <div className="surface-card surface-card-tight">
          <div className="kpi-label">Ø Whoop Recovery</div>
          <div className="kpi-value" style={{ color: '#4ade80' }}>
            {avgRecovery}
            <span className="kpi-unit">%</span>
          </div>
          <div className="kpi-delta">Letzte 14 Tage</div>
        </div>
        <div className="surface-card surface-card-tight">
          <div className="kpi-label">Leistungsgewicht</div>
          <div className="kpi-value">
            {(profile.ftp / profile.weightKg).toFixed(2)}
            <span className="kpi-unit">W/kg</span>
          </div>
          <div className="kpi-delta">
            FTP {profile.ftp} W @ {profile.weightKg} kg
          </div>
        </div>
      </section>

      <PmcChart series={pmcSeries} summary={formSummary} />

      <section className="grid-2">
        <TrendChart
          title="Ruhepuls (RHR)"
          unit="bpm"
          color="#22c55e"
          data={whoopHistory.map((d) => ({ label: d.date, value: d.restingHr }))}
        />
        <TrendChart
          title="Herzfrequenzvariabilität (HRV)"
          unit="ms"
          color="#38bdf8"
          data={whoopHistory.map((d) => ({ label: d.date, value: d.hrvMs }))}
        />
      </section>

      {/* Karvonen Heart Rate Zones (Whoop RHR + Max HR) */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <span className="card-title">Karvonen-Herzfrequenz-Zonen (Basis für Z2 HF-Guard)</span>
            <div className="card-meta">
              Berechnet aus Whoop-Ruhepuls ({latestWhoopRhr} bpm) & Max-HF ({profile.maxHr} bpm)
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          {karvonenZones.map((z) => (
            <div
              key={z.zone}
              style={{
                padding: 12,
                borderRadius: 10,
                background: 'var(--bg-surface-elevated)',
                border: `1px solid ${z.color}44`,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: z.color }}>{z.label}</div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>
                {z.minBpm}–{z.maxBpm} <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>bpm</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Power Duration Curve */}
      <section className="surface-card">
        <div className="card-header">
          <span className="card-title">Power-Duration-Curve (Bestwerte)</span>
          <span className="card-meta">Peak Power nach Zeitintervall</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
          {POWER_CURVE_BESTS.map((b) => (
            <div
              key={b.label}
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', fontWeight: 600 }}>{b.label}</div>
              <div className="mono" style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>
                {b.watts} <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>W</span>
              </div>
              <div className="mono" style={{ fontSize: 12, color: 'var(--accent-brand)', marginTop: 2 }}>
                {b.wkg} W/kg
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Full Activity Log with EF, Decoupling & Strava Sync */}
      <section className="surface-card">
        <div className="card-header">
          <span className="card-title">Aktivitäts-Historie & Strava Sync</span>
        </div>

        <div className="list-stack">
          {activities.map((act) => {
            const ef = act.efficiencyFactor ?? Number((act.normalizedPower / Math.max(1, act.avgHr)).toFixed(2));
            return (
              <div key={act.id} className="list-row">
                <div>
                  <div style={{ fontWeight: 600 }}>{act.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                    {act.date} · {act.durationMin} min · {act.distanceKm} km · {act.elevationM} hm · Ø HF {act.avgHr}{' '}
                    bpm · EF {ef}
                    {act.aerobicDecouplingPct !== undefined ? ` · Drift ${act.aerobicDecouplingPct} %` : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="mono" style={{ fontWeight: 600 }}>
                    {act.avgPower} W / {act.tss} TSS
                  </span>
                  {act.stravaSynced ? (
                    <span className="tag tag-green">Auf Strava ✓</span>
                  ) : (
                    <button className="btn btn-strava btn-sm" onClick={() => onSyncStrava(act.id)}>
                      <Share2 size={13} />
                      An Strava senden
                    </button>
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
