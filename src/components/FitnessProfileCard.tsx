import React, { useMemo, useState } from 'react';
import { Award, Check, Mountain, Target } from 'lucide-react';
import { COGGAN_TIERS, evaluateFitnessProfile } from '../services/fitness/physiologyEngine';
import type { RiderProfile } from '../types/cycling';

interface FitnessProfileCardProps {
  profile: RiderProfile;
  onUpdateProfile: (next: RiderProfile) => void;
  onAdoptTierGoal: (goalStatement: string, targetFtp: number) => void;
}

export const FitnessProfileCard: React.FC<FitnessProfileCardProps> = ({
  profile,
  onUpdateProfile,
  onAdoptTierGoal,
}) => {
  const [goalSaved, setGoalSaved] = useState(false);

  const bests = profile.powerBests ?? {
    s5: 945,
    m1: 465,
    m5: 328,
    ftp: profile.ftp,
  };

  const evalResult = useMemo(
    () =>
      evaluateFitnessProfile(
        profile.weightKg,
        profile.heightCm || 179,
        profile.sex || 'male',
        { ...bests, ftp: profile.ftp }
      ),
    [profile.weightKg, profile.heightCm, profile.sex, profile.ftp, bests]
  );

  const updateBest = (key: 's5' | 'm1' | 'm5' | 'ftp', val: number) => {
    const safe = Math.max(50, val || 50);
    if (key === 'ftp') {
      onUpdateProfile({
        ...profile,
        ftp: safe,
        powerBests: { ...bests, ftp: safe },
      });
    } else {
      onUpdateProfile({
        ...profile,
        powerBests: { ...bests, [key]: safe, ftp: profile.ftp },
      });
    }
  };

  const handleSetNextTierGoal = () => {
    if (!evalResult.nextTier) return;
    const stmt = `Aufstieg auf "${evalResult.nextTier.name}" (${evalResult.targetFtpForNext} W FTP / +${evalResult.wattsNeededForNext} W)`;
    onAdoptTierGoal(stmt, evalResult.targetFtpForNext);
    setGoalSaved(true);
    setTimeout(() => setGoalSaved(false), 3000);
  };

  return (
    <section className="surface-card" aria-label="Fitnessvergleich und Fahrertyp-Check">
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Award size={17} color={evalResult.currentTier.color} />
          <div>
            <div className="card-title">Fitnessvergleich & Fahrertyp-Check (Coggan W/kg)</div>
            <div className="card-meta">
              Gib Grösse, Gewicht und deine aktuellen Bestwerte ein — sieh sofort deine Rennvelo-Stufe.
            </div>
          </div>
        </div>
        <span
          className="tag"
          style={{
            color: evalResult.currentTier.color,
            borderColor: `${evalResult.currentTier.color}55`,
            background: `${evalResult.currentTier.color}18`,
          }}
        >
          Stufe {evalResult.currentTier.level}/7 · {evalResult.currentTier.shortName}
        </span>
      </div>

      {/* Interactive Inputs */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
          gap: 10,
          marginBottom: 18,
          padding: 14,
          borderRadius: 12,
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div className="field">
          <label htmlFor="fp-height">Grösse (cm)</label>
          <input
            id="fp-height"
            type="number"
            className="text-input mono"
            value={profile.heightCm || 179}
            onChange={(e) =>
              onUpdateProfile({ ...profile, heightCm: Math.max(140, Math.min(220, Number(e.target.value) || 179)) })
            }
          />
        </div>

        <div className="field">
          <label htmlFor="fp-weight">Gewicht (kg)</label>
          <input
            id="fp-weight"
            type="number"
            step="0.5"
            className="text-input mono"
            value={profile.weightKg}
            onChange={(e) =>
              onUpdateProfile({ ...profile, weightKg: Math.max(40, Math.min(150, Number(e.target.value) || 74)) })
            }
          />
        </div>

        <div className="field">
          <label htmlFor="fp-sex">Kategorie</label>
          <select
            id="fp-sex"
            className="text-input"
            value={profile.sex || 'male'}
            onChange={(e) =>
              onUpdateProfile({ ...profile, sex: e.target.value as 'male' | 'female' })
            }
          >
            <option value="male">Männer</option>
            <option value="female">Frauen</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="fp-ftp">FTP (W)</label>
          <input
            id="fp-ftp"
            type="number"
            className="text-input mono"
            value={profile.ftp}
            onChange={(e) => updateBest('ftp', Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-5m">5 Min (W)</label>
          <input
            id="fp-5m"
            type="number"
            className="text-input mono"
            value={bests.m5}
            onChange={(e) => updateBest('m5', Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-1m">1 Min (W)</label>
          <input
            id="fp-1m"
            type="number"
            className="text-input mono"
            value={bests.m1}
            onChange={(e) => updateBest('m1', Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-5s">5 Sek (W)</label>
          <input
            id="fp-5s"
            type="number"
            className="text-input mono"
            value={bests.s5}
            onChange={(e) => updateBest('s5', Number(e.target.value))}
          />
        </div>
      </div>

      {/* Main Classification Result */}
      <div className="grid-2" style={{ marginBottom: 16 }}>
        <div
          style={{
            padding: 16,
            borderRadius: 14,
            background: 'var(--bg-surface-elevated)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 600 }}>
            Deine aktuelle Einstufung
          </div>
          <div className="display" style={{ fontSize: 22, fontWeight: 700, color: evalResult.currentTier.color, marginTop: 4 }}>
            {evalResult.currentTier.name}
          </div>
          <div className="mono" style={{ fontSize: 14, marginTop: 4 }}>
            <strong>{evalResult.ftpWkg} W/kg</strong> FTP · 5m: {evalResult.m5Wkg} · 1m: {evalResult.m1Wkg} · 5s:{' '}
            {evalResult.s5Wkg} W/kg
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 8 }}>
            {evalResult.currentTier.description}
          </p>

          {evalResult.nextTier && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-secondary)' }}>
                  Nächste Stufe: <strong>{evalResult.nextTier.name}</strong>
                </span>
                <span className="mono" style={{ color: evalResult.nextTier.color }}>
                  {evalResult.progressToNextPct} %
                </span>
              </div>
              <div style={{ width: '100%', height: 7, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${evalResult.progressToNextPct}%`,
                    height: '100%',
                    background: evalResult.nextTier.color,
                  }}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: 10,
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Fehlt noch: <strong className="mono">+{evalResult.wattsNeededForNext} W FTP</strong> (oder{' '}
                  <strong className="mono">−{evalResult.kgLossNeededForNext} kg</strong>)
                </span>
                <button
                  id="btn-adopt-tier-goal"
                  className="btn btn-accent btn-sm"
                  onClick={handleSetNextTierGoal}
                >
                  {goalSaved ? (
                    <>
                      <Check size={14} /> Als Saisonziel gesetzt!
                    </>
                  ) : (
                    <>
                      <Target size={14} /> Nächste Stufe als Ziel setzen
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Rider Type + Pass Time Estimates */}
        <div
          style={{
            padding: 16,
            borderRadius: 14,
            background: 'var(--bg-surface-elevated)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 600 }}>
              Fahrertyp & Körperprofil
            </div>
            <div className="display" style={{ fontSize: 19, fontWeight: 700, marginTop: 4 }}>
              {evalResult.riderType}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              {evalResult.riderTypeNote}
            </div>
            <div className="mono" style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 6 }}>
              BMI {evalResult.bmi} · Flachland-Aero-Index {evalResult.flatAeroScore} W/m²
            </div>
          </div>

          <div style={{ paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-tertiary)',
                textTransform: 'uppercase',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 8,
              }}
            >
              <Mountain size={13} color="#38bdf8" />
              Realistische Pass-Zeiten mit deinen Werten
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {evalResult.passEstimates.map((p) => (
                <div
                  key={p.name}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {p.name} <span style={{ color: 'var(--text-tertiary)' }}>({p.elevationM} hm)</span>
                  </span>
                  <strong className="mono" style={{ color: 'var(--text-primary)' }}>
                    ~{p.estimatedMin} min
                  </strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 7-Tier Visual Coggan Scale */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
        {COGGAN_TIERS.map((tier) => {
          const isCurrent = tier.level === evalResult.currentTier.level;
          const minWkg = (profile.sex || 'male') === 'male' ? tier.minFtpWkgMale : tier.minFtpWkgFemale;
          return (
            <div
              key={tier.level}
              style={{
                padding: '8px 6px',
                borderRadius: 8,
                textAlign: 'center',
                background: isCurrent ? `${tier.color}22` : 'var(--bg-canvas)',
                border: `1px solid ${isCurrent ? tier.color : 'var(--border-subtle)'}`,
              }}
            >
              <div style={{ fontSize: 10.5, fontWeight: 700, color: isCurrent ? tier.color : 'var(--text-secondary)' }}>
                {tier.shortName}
              </div>
              <div className="mono" style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2 }}>
                {minWkg > 0 ? `≥${minWkg}` : '<2.0'}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
