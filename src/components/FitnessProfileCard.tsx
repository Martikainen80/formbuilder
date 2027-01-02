import React, { useMemo, useState } from 'react';
import { Award, Check, Mountain, Target } from 'lucide-react';
import { COGGAN_TIERS, evaluateFitnessProfile } from '../services/fitness/physiologyEngine';
import type { RiderProfile } from '../types/cycling';
import { NumberField } from './NumberField';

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
  const [savedNotice, setSavedNotice] = useState(false);
  const [draft, setDraft] = useState<{
    heightCm?: number;
    weightKg?: number;
    sex?: 'male' | 'female';
    ftp?: number;
    s5?: number;
    m1?: number;
    m5?: number;
  } | null>(null);

  const baseBests = useMemo(
    () =>
      profile.powerBests ?? {
        s5: 945,
        m1: 465,
        m5: 328,
        ftp: profile.ftp,
      },
    [profile.powerBests, profile.ftp]
  );

  const effHeight = draft?.heightCm ?? (profile.heightCm || 179);
  const effWeight = draft?.weightKg ?? profile.weightKg;
  const effSex = draft?.sex ?? (profile.sex || 'male');
  const effFtp = draft?.ftp ?? profile.ftp;
  const effBests = useMemo(
    () => ({
      ...baseBests,
      s5: draft?.s5 ?? baseBests.s5,
      m1: draft?.m1 ?? baseBests.m1,
      m5: draft?.m5 ?? baseBests.m5,
      ftp: effFtp,
    }),
    [baseBests, draft, effFtp]
  );

  const hasUnsavedChanges =
    effHeight !== (profile.heightCm || 179) ||
    Math.abs(effWeight - profile.weightKg) >= 0.05 ||
    effSex !== (profile.sex || 'male') ||
    effFtp !== profile.ftp ||
    effBests.s5 !== baseBests.s5 ||
    effBests.m1 !== baseBests.m1 ||
    effBests.m5 !== baseBests.m5;

  const evalResult = useMemo(
    () => evaluateFitnessProfile(effWeight, effHeight, effSex, effBests),
    [effWeight, effHeight, effSex, effBests]
  );

  const updateDraftField = (patch: NonNullable<typeof draft>) => {
    setSavedNotice(false);
    setDraft((prev) => ({ ...(prev ?? {}), ...patch }));
  };

  const handleSaveCard = () => {
    if (!hasUnsavedChanges) return;
    onUpdateProfile({
      ...profile,
      heightCm: effHeight,
      weightKg: effWeight,
      sex: effSex,
      ftp: effFtp,
      powerBests: {
        ...baseBests,
        s5: effBests.s5,
        s5WeightKg: effBests.s5 !== baseBests.s5 ? effWeight : baseBests.s5WeightKg,
        m1: effBests.m1,
        m1WeightKg: effBests.m1 !== baseBests.m1 ? effWeight : baseBests.m1WeightKg,
        m5: effBests.m5,
        m5WeightKg: effBests.m5 !== baseBests.m5 ? effWeight : baseBests.m5WeightKg,
        ftp: effFtp,
      },
    });
    setDraft(null);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3500);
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
              Teste Was-wäre-wenn-Werte live in der Vorschau — erst mit «Speichern» werden sie ins Profil übernommen.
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

      {/* Interactive Inputs (Live What-If Preview until Saved!) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
          gap: 10,
          marginBottom: hasUnsavedChanges || savedNotice ? 10 : 18,
          padding: 14,
          borderRadius: 12,
          background: 'var(--bg-canvas)',
          border: hasUnsavedChanges
            ? '1px solid rgba(251, 191, 36, 0.45)'
            : '1px solid var(--border-subtle)',
        }}
      >
        <div className="field">
          <label htmlFor="fp-height">Grösse (cm)</label>
          <NumberField
            id="fp-height"
            value={effHeight}
            min={140}
            max={220}
            onCommit={(heightCm) => updateDraftField({ heightCm })}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-weight">Gewicht (kg)</label>
          <NumberField
            id="fp-weight"
            value={effWeight}
            min={40}
            max={160}
            allowDecimal
            onCommit={(weightKg) => updateDraftField({ weightKg })}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-sex">Kategorie</label>
          <select
            id="fp-sex"
            className="text-input"
            value={effSex}
            onChange={(e) =>
              updateDraftField({ sex: e.target.value as 'male' | 'female' })
            }
          >
            <option value="male">Männer</option>
            <option value="female">Frauen</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="fp-ftp">FTP (W)</label>
          <NumberField
            id="fp-ftp"
            value={effFtp}
            min={80}
            max={600}
            onCommit={(ftp) => updateDraftField({ ftp })}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-5m">5 Min (W)</label>
          <NumberField
            id="fp-5m"
            value={effBests.m5}
            min={100}
            max={750}
            onCommit={(m5) => updateDraftField({ m5 })}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-1m">1 Min (W)</label>
          <NumberField
            id="fp-1m"
            value={effBests.m1}
            min={120}
            max={1200}
            onCommit={(m1) => updateDraftField({ m1 })}
          />
        </div>

        <div className="field">
          <label htmlFor="fp-5s">5 Sek (W)</label>
          <NumberField
            id="fp-5s"
            value={effBests.s5}
            min={200}
            max={2200}
            onCommit={(s5) => updateDraftField({ s5 })}
          />
        </div>
      </div>

      {(hasUnsavedChanges || savedNotice) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 16,
            padding: '9px 12px',
            borderRadius: 10,
            background: hasUnsavedChanges ? 'rgba(245, 158, 11, 0.1)' : 'rgba(34, 197, 94, 0.1)',
            border: hasUnsavedChanges
              ? '1px solid rgba(245, 158, 11, 0.35)'
              : '1px solid rgba(34, 197, 94, 0.35)',
            fontSize: 12,
          }}
        >
          <span style={{ color: hasUnsavedChanges ? '#fcd34d' : '#86efac', fontWeight: 600 }}>
            {hasUnsavedChanges
              ? 'Vorschau aktiv — dein echtes Profil wurde noch nicht verändert.'
              : 'Werte ins Profil übernommen & gespeichert ✓'}
          </span>
          {hasUnsavedChanges && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setDraft(null)}
              >
                Zurücksetzen
              </button>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                onClick={handleSaveCard}
              >
                Ins Profil speichern
              </button>
            </div>
          )}
        </div>
      )}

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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(88px, 1fr))', gap: 6 }}>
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
