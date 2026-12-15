import React from 'react';
import { CheckCircle2, Cloud, KeyRound, Link2, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { isFirebaseConfigured } from '../services/firebase/client';
import type { IntegrationState, RiderProfile, TrainerModel } from '../types/cycling';

interface SettingsPageProps {
  profile: RiderProfile;
  integrations: IntegrationState;
  authEmail: string | null;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedAt: string | null;
  authError: string | null;
  whoopLiveConnected: boolean;
  whoopSyncing: boolean;
  whoopStatusMsg: string | null;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onConnectWhoop: () => void;
  onSyncWhoop: () => void;
  onUpdateProfile: (next: RiderProfile) => void;
  onUpdateIntegrations: (next: IntegrationState) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  profile,
  integrations,
  authEmail,
  cloudSyncStatus,
  lastSyncedAt,
  authError,
  whoopLiveConnected,
  whoopSyncing,
  whoopStatusMsg,
  onGoogleSignIn,
  onSignOut,
  onConnectWhoop,
  onSyncWhoop,
  onUpdateProfile,
  onUpdateIntegrations,
}) => {
  const isFirebaseHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('.web.app') ||
      window.location.hostname.endsWith('.firebaseapp.com'));
  const apiBaseConfigured =
    isFirebaseConfigured || Boolean(import.meta.env.VITE_API_BASE_URL) || isFirebaseHost;

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Einstellungen & Verbindungen</h1>
          <p className="page-subtitle">
            Athletenprofil, Smart-Trainer-Präferenz sowie Firebase Cloud-Sync, Vertex AI / Gemini, Whoop, Strava und Mapbox.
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
                step="0.5"
                className="text-input mono"
                value={profile.weightKg}
                onChange={(e) =>
                  onUpdateProfile({ ...profile, weightKg: Math.max(40, Number(e.target.value) || 70) })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="field-height">Grösse (cm)</label>
              <input
                id="field-height"
                type="number"
                className="text-input mono"
                value={profile.heightCm || 179}
                onChange={(e) =>
                  onUpdateProfile({ ...profile, heightCm: Math.max(140, Number(e.target.value) || 179) })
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

            <div className="field" style={{ gridColumn: '1 / -1' }}>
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
            {/* Firebase Auth + Firestore Cloud Sync */}
            <div className="list-row" style={{ flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Firebase Auth & Firestore Cloud-Sync</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  {authEmail
                    ? `Angemeldet als ${authEmail}${lastSyncedAt ? ` · Sync ${lastSyncedAt}` : ''}`
                    : isFirebaseConfigured
                    ? 'Firebase verbunden — melde dich an für iPhone/iPad/PC-Sync'
                    : 'Noch lokal — Firebase Web-Config in GitHub Variables hinterlegen'}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {cloudSyncStatus === 'syncing' && <RefreshCw size={14} color="#38bdf8" />}
                {authEmail ? (
                  <button className="btn btn-secondary btn-sm" onClick={onSignOut}>
                    <LogOut size={13} />
                    Abmelden
                  </button>
                ) : (
                  <button
                    id="btn-google-signin"
                    className="btn btn-accent btn-sm"
                    onClick={onGoogleSignIn}
                    disabled={!isFirebaseConfigured}
                    title={isFirebaseConfigured ? 'Mit Google anmelden' : 'Zuerst Firebase-Variablen hinterlegen'}
                  >
                    <LogIn size={13} />
                    Google Login
                  </button>
                )}
              </div>
            </div>

            {authError && (
              <div style={{ fontSize: 12, color: '#fca5a5', padding: '0 4px' }}>{authError}</div>
            )}

            {/* Google Vertex AI / Gemini Cloud Function */}
            <div className="list-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Google Vertex AI / Gemini Coach</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  {apiBaseConfigured
                    ? 'Live verbunden mit Cloud Function (europe-west6 Zürich)'
                    : 'Aktuell lokaler Sportwissenschafts-Fallback — VITE_API_BASE_URL setzen für Live-Gemini'}
                </div>
              </div>
              <span className={`tag ${apiBaseConfigured ? 'tag-green' : 'tag-blue'}`}>
                {apiBaseConfigured ? 'Live Gemini' : 'Backend bereit'}
              </span>
            </div>

            <div className="list-row" style={{ flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>WHOOP Developer API (Live)</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  {whoopLiveConnected
                    ? 'Live verbunden — echte Recovery, HRV, Ruhepuls & Schlafdaten aktiv'
                    : 'OAuth 2.0 für echte Recovery, HRV, Ruhepuls, Schlaf & Körperwerte'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {whoopLiveConnected && (
                  <button
                    id="btn-whoop-sync-now"
                    className="btn btn-secondary btn-sm"
                    onClick={onSyncWhoop}
                    disabled={whoopSyncing}
                  >
                    <RefreshCw size={13} />
                    {whoopSyncing ? 'Lädt...' : 'Sync'}
                  </button>
                )}
                <button
                  id="btn-whoop-connect"
                  className={`btn btn-sm ${whoopLiveConnected ? 'btn-secondary' : 'btn-accent'}`}
                  onClick={onConnectWhoop}
                >
                  {whoopLiveConnected ? (
                    <>
                      <CheckCircle2 size={14} color="#22c55e" /> Neu verbinden
                    </>
                  ) : (
                    <>
                      <Link2 size={14} /> Mit WHOOP verbinden
                    </>
                  )}
                </button>
              </div>
            </div>
            {whoopStatusMsg && (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '0 4px' }}>
                {whoopStatusMsg}
              </div>
            )}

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
