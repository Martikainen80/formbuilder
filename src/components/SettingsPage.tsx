import React from 'react';
import { CheckCircle2, Cloud, KeyRound, Link2 } from 'lucide-react';
import { isFirebaseConfigured } from '../services/firebase/client';
import type { IntegrationState, RiderProfile, TrainerModel } from '../types/cycling';

interface SettingsPageProps {
  profile: RiderProfile;
  integrations: IntegrationState;
  onUpdateProfile: (next: RiderProfile) => void;
  onUpdateIntegrations: (next: IntegrationState) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  profile,
  integrations,
  onUpdateProfile,
  onUpdateIntegrations,
}) => {
  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Einstellungen & Verbindungen</h1>
          <p className="page-subtitle">
            Athletenprofil, Smart-Trainer-Präferenz sowie Firebase, Vertex AI, Whoop, Strava und Mapbox.
          </p>
        </div>
      </header>

      <section className="grid-2">
        {/* Rider Profile */}
        <div className="surface-card">
          <div className="card-header">
            <span className="card-title">Athletenprofil & Trainingszonen</span>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="field-ftp">FTP (Watt)</label>
              <input
                id="field-ftp"
                type="number"
                className="text-input mono"
                value={profile.ftp}
                onChange={(e) => onUpdateProfile({ ...profile, ftp: Math.max(80, Number(e.target.value) || 200) })}
              />
            </div>

            <div className="field">
              <label htmlFor="field-weight">Gewicht (kg)</label>
              <input
                id="field-weight"
                type="number"
                className="text-input mono"
                value={profile.weightKg}
                onChange={(e) =>
                  onUpdateProfile({ ...profile, weightKg: Math.max(40, Number(e.target.value) || 70) })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="field-maxhr">Max. Herzfrequenz (bpm)</label>
              <input
                id="field-maxhr"
                type="number"
                className="text-input mono"
                value={profile.maxHr}
                onChange={(e) => onUpdateProfile({ ...profile, maxHr: Number(e.target.value) || 185 })}
              />
            </div>

            <div className="field">
              <label htmlFor="field-rhr">Ruhepuls Baseline (bpm)</label>
              <input
                id="field-rhr"
                type="number"
                className="text-input mono"
                value={profile.restingHrBaseline}
                onChange={(e) =>
                  onUpdateProfile({ ...profile, restingHrBaseline: Number(e.target.value) || 48 })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="field-trainer">Bevorzugte Rolle</label>
              <select
                id="field-trainer"
                className="text-input"
                value={profile.preferredTrainer}
                onChange={(e) =>
                  onUpdateProfile({ ...profile, preferredTrainer: e.target.value as TrainerModel })
                }
              >
                <option value="Wahoo KICKR CORE">Wahoo KICKR CORE</option>
                <option value="Tacx NEO">Tacx NEO</option>
                <option value="Virtueller Simulator">Virtueller Simulator</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="field-method">Trainingsmethodik</label>
              <select
                id="field-method"
                className="text-input"
                value={profile.trainingMethod}
                onChange={(e) =>
                  onUpdateProfile({
                    ...profile,
                    trainingMethod: e.target.value as RiderProfile['trainingMethod'],
                  })
                }
              >
                <option value="Polarized (80/20)">Polarized (80/20)</option>
                <option value="Pyramidal">Pyramidal</option>
                <option value="Sweet Spot">Sweet Spot</option>
              </select>
            </div>
          </div>
        </div>

        {/* Cloud & API Integrations */}
        <div className="surface-card">
          <div className="card-header">
            <span className="card-title">Cloud- & API-Anbindungen</span>
            <Cloud size={15} color="var(--text-tertiary)" />
          </div>

          <div className="list-stack">
            <div className="list-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Firebase Hosting & Firestore</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  {isFirebaseConfigured ? 'Über .env verbunden' : 'Demo-Modus (lokal) — .env konfigurierbar'}
                </div>
              </div>
              <span className={`tag ${isFirebaseConfigured ? 'tag-green' : 'tag-amber'}`}>
                {isFirebaseConfigured ? 'Live' : 'Demo'}
              </span>
            </div>

            <div className="list-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Google Vertex AI / Gemini</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  Cloud Function `geminiCoach` (Backend bereit)
                </div>
              </div>
              <span className={`tag ${integrations.vertexAiConnected ? 'tag-green' : 'tag-blue'}`}>
                {integrations.vertexAiConnected ? 'Verbunden' : 'Backend bereit'}
              </span>
            </div>

            <div className="list-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Whoop Developer API</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  OAuth 2.0 für Recovery, HRV, Ruhepuls & Schlaf
                </div>
              </div>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  onUpdateIntegrations({ ...integrations, whoopConnected: !integrations.whoopConnected })
                }
              >
                {integrations.whoopConnected ? (
                  <>
                    <CheckCircle2 size={14} color="#22c55e" /> Verbunden
                  </>
                ) : (
                  <>
                    <Link2 size={14} /> Verbinden
                  </>
                )}
              </button>
            </div>

            <div className="list-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Strava API (Auto-Upload)</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  Sendet TCX-Fahrten direkt an dein Strava-Profil
                </div>
              </div>
              <button
                className="btn btn-strava btn-sm"
                onClick={() =>
                  onUpdateIntegrations({ ...integrations, stravaConnected: !integrations.stravaConnected })
                }
              >
                {integrations.stravaConnected ? 'Strava Aktiv ✓' : 'Strava verbinden'}
              </button>
            </div>

            <div className="field" style={{ marginTop: 6 }}>
              <label htmlFor="field-mapbox" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <KeyRound size={13} />
                Mapbox Public Token (optional für 3D-Satellitenbilder)
              </label>
              <input
                id="field-mapbox"
                type="text"
                className="text-input mono"
                placeholder="pk.eyJ1..."
                value={integrations.mapboxToken}
                onChange={(e) => onUpdateIntegrations({ ...integrations, mapboxToken: e.target.value })}
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
