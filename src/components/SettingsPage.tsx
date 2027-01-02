import React, { useState } from 'react';
import { CheckCircle2, Cloud, KeyRound, Link2, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { isFirebaseConfigured } from '../services/firebase/client';
import type { IntegrationState, RiderProfile, TrainerModel } from '../types/cycling';
import { NumberField } from './NumberField';

interface SettingsPageProps {
  profile: RiderProfile;
  integrations: IntegrationState;
  authEmail: string | null;
  hasPasswordLogin: boolean;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedAt: string | null;
  authError: string | null;
  whoopLiveConnected: boolean;
  whoopSyncing: boolean;
  whoopStatusMsg: string | null;
  stravaLiveConnected: boolean;
  stravaSyncing?: boolean;
  stravaAthleteName: string | null;
  stravaStatusMsg: string | null;
  onGoogleSignIn: () => void;
  onLinkPassword: (password: string) => Promise<void>;
  onSignOut: () => void;
  onConnectWhoop: () => void;
  onSyncWhoop: () => void;
  onConnectStrava: () => void;
  onSyncStravaActivities?: () => void;
  onUpdateProfile: (next: RiderProfile) => void;
  onUpdateIntegrations: (next: IntegrationState) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  profile,
  integrations,
  authEmail,
  hasPasswordLogin,
  cloudSyncStatus,
  lastSyncedAt,
  authError,
  whoopLiveConnected,
  whoopSyncing,
  whoopStatusMsg,
  stravaLiveConnected,
  stravaSyncing = false,
  stravaAthleteName,
  stravaStatusMsg,
  onGoogleSignIn,
  onLinkPassword,
  onSignOut,
  onConnectWhoop,
  onSyncWhoop,
  onConnectStrava,
  onSyncStravaActivities,
  onUpdateProfile,
  onUpdateIntegrations,
}) => {
  const [bluefyPw, setBluefyPw] = useState('');
  const [linkingPw, setLinkingPw] = useState(false);
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Partial<RiderProfile> | null>(null);
  const [profileSavedNotice, setProfileSavedNotice] = useState(false);

  const effectiveProfile: RiderProfile = draftEdits ? { ...profile, ...draftEdits } : profile;
  const hasUnsavedChanges =
    effectiveProfile.ftp !== profile.ftp ||
    Math.abs(effectiveProfile.weightKg - profile.weightKg) >= 0.05 ||
    (effectiveProfile.heightCm || 179) !== (profile.heightCm || 179) ||
    effectiveProfile.maxHr !== profile.maxHr ||
    effectiveProfile.restingHrBaseline !== profile.restingHrBaseline ||
    effectiveProfile.preferredTrainer !== profile.preferredTrainer ||
    effectiveProfile.trainingMethod !== profile.trainingMethod;

  const updateDraft = (patch: Partial<RiderProfile>) => {
    setProfileSavedNotice(false);
    setDraftEdits((prev) => ({ ...(prev ?? {}), ...patch }));
  };

  const handleSaveProfile = () => {
    if (!hasUnsavedChanges) return;
    onUpdateProfile({
      ...profile,
      ...effectiveProfile,
      powerBests: { ...profile.powerBests, ftp: effectiveProfile.ftp },
    });
    setDraftEdits(null);
    setProfileSavedNotice(true);
    window.setTimeout(() => setProfileSavedNotice(false), 3500);
  };

  const handleDiscardProfile = () => {
    setDraftEdits(null);
    setProfileSavedNotice(false);
  };

  const isFirebaseHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('.web.app') ||
      window.location.hostname.endsWith('.firebaseapp.com'));
  const apiBaseConfigured =
    isFirebaseConfigured || Boolean(import.meta.env.VITE_API_BASE_URL) || isFirebaseHost;

  const sourceBadge = (src: 'whoop' | 'formbuilder') => (
    <span
      style={{
        fontSize: 10,
        fontWeight: 600,
        padding: '1px 6px',
        borderRadius: 999,
        marginLeft: 6,
        background: src === 'whoop' ? 'rgba(34, 197, 94, 0.14)' : 'rgba(56, 189, 248, 0.14)',
        color: src === 'whoop' ? '#4ade80' : '#38bdf8',
      }}
    >
      {src === 'whoop' ? 'WHOOP Auto' : 'FormBuilder'}
    </span>
  );

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Einstellungen & Verbindungen</h1>
          <p className="page-subtitle">
            Athletenprofil, Smart-Trainer-Präferenz sowie Firebase Cloud-Sync, Gemini Coach, WHOOP & Strava.
          </p>
        </div>
      </header>

      <section className="grid-2">
        {/* Rider Profile */}
        <div className="surface-card">
          <div className="card-header">
            <div>
              <span className="card-title">Athletenprofil & Trainingszonen</span>
              <div className="card-meta">
                Werte anpassen und unten mit «Profil speichern» übernehmen — grüne Werte kommen automatisch von WHOOP
              </div>
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="field-ftp">
                FTP (Watt) {sourceBadge('formbuilder')}
              </label>
              <NumberField
                id="field-ftp"
                value={effectiveProfile.ftp}
                min={80}
                max={600}
                onCommit={(ftp) => updateDraft({ ftp })}
              />
            </div>

            <div className="field">
              <label htmlFor="field-weight">
                Gewicht (kg) {sourceBadge('whoop')}
              </label>
              <NumberField
                id="field-weight"
                value={effectiveProfile.weightKg}
                min={40}
                max={160}
                allowDecimal
                onCommit={(weightKg) => updateDraft({ weightKg })}
              />
            </div>

            <div className="field">
              <label htmlFor="field-height">
                Grösse (cm) {sourceBadge('whoop')}
              </label>
              <NumberField
                id="field-height"
                value={effectiveProfile.heightCm || 179}
                min={140}
                max={220}
                onCommit={(heightCm) => updateDraft({ heightCm })}
              />
            </div>

            <div className="field">
              <label htmlFor="field-maxhr">
                Max. Herzfrequenz (bpm) {sourceBadge('whoop')}
              </label>
              <NumberField
                id="field-maxhr"
                value={effectiveProfile.maxHr}
                min={120}
                max={230}
                onCommit={(maxHr) => updateDraft({ maxHr })}
              />
            </div>

            <div className="field">
              <label htmlFor="field-rhr">
                Ruhepuls Baseline (bpm) {sourceBadge('whoop')}
              </label>
              <NumberField
                id="field-rhr"
                value={effectiveProfile.restingHrBaseline}
                min={30}
                max={100}
                onCommit={(restingHrBaseline) => updateDraft({ restingHrBaseline })}
              />
            </div>

            <div className="field">
              <label htmlFor="field-trainer">
                Bevorzugte Rolle {sourceBadge('formbuilder')}
              </label>
              <select
                id="field-trainer"
                className="text-input"
                value={effectiveProfile.preferredTrainer}
                onChange={(e) =>
                  updateDraft({ preferredTrainer: e.target.value as TrainerModel })
                }
              >
                <option value="Wahoo KICKR CORE">Wahoo KICKR CORE</option>
                <option value="Tacx NEO">Tacx NEO</option>
              </select>
            </div>

            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="field-method">Trainingsmethodik</label>
              <select
                id="field-method"
                className="text-input"
                value={effectiveProfile.trainingMethod}
                onChange={(e) =>
                  updateDraft({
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

          {/* Explicit Save / Discard Action Bar */}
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
            <div style={{ fontSize: 12 }}>
              {hasUnsavedChanges ? (
                <span style={{ color: '#fbbf24', fontWeight: 600 }}>
                  Ungespeicherte Änderungen — erst mit «Profil speichern» aktiv.
                </span>
              ) : profileSavedNotice ? (
                <span style={{ color: '#4ade80', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <CheckCircle2 size={14} />
                  Profil gespeichert &amp; Verlauf aktualisiert.
                </span>
              ) : (
                <span style={{ color: 'var(--text-tertiary)' }}>
                  Alle Profilwerte sind aktuell gespeichert.
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {hasUnsavedChanges && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDiscardProfile}
                >
                  Verwerfen
                </button>
              )}
              <button
                id="btn-save-profile"
                type="button"
                className={`btn btn-sm ${hasUnsavedChanges ? 'btn-accent' : 'btn-secondary'}`}
                disabled={!hasUnsavedChanges}
                onClick={handleSaveProfile}
              >
                Profil speichern
              </button>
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

            {/* Bluefy iOS Login (Link Password to existing Google Account) */}
            {authEmail && (
              <div className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Bluefy-Login (iPhone / iPad Web Bluetooth)</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                      {hasPasswordLogin
                        ? `Aktiv — melde dich in Bluefy einfach mit ${authEmail} + deinem Passwort an.`
                        : 'Setze einmal ein Passwort für dein bestehendes Konto, um dich in Bluefy ohne Google-Popup anzumelden.'}
                    </div>
                  </div>
                  {hasPasswordLogin && (
                    <span className="tag tag-green">
                      <CheckCircle2 size={12} /> Bereit für Bluefy
                    </span>
                  )}
                </div>

                {!hasPasswordLogin && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (bluefyPw.length < 6) return;
                      setLinkingPw(true);
                      setPwMessage(null);
                      try {
                        await onLinkPassword(bluefyPw);
                        setBluefyPw('');
                        setPwMessage('Passwort gespeichert! Du kannst dich jetzt in Bluefy mit deiner E-Mail & diesem Passwort anmelden.');
                      } catch (err: any) {
                        setPwMessage(err?.message || 'Passwort konnte nicht gesetzt werden.');
                      } finally {
                        setLinkingPw(false);
                      }
                    }}
                    style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
                  >
                    <input
                      type="password"
                      className="text-input"
                      style={{ flex: '1 1 180px', padding: '7px 11px', fontSize: 14 }}
                      placeholder="Neues Bluefy-Passwort (mind. 6 Zeichen)"
                      value={bluefyPw}
                      onChange={(e) => setBluefyPw(e.target.value)}
                      minLength={6}
                      required
                    />
                    <button
                      type="submit"
                      className="btn btn-accent btn-sm"
                      disabled={linkingPw || bluefyPw.length < 6}
                    >
                      <KeyRound size={13} />
                      {linkingPw ? 'Speichere...' : 'Passwort festlegen'}
                    </button>
                  </form>
                )}

                {pwMessage && (
                  <div style={{ fontSize: 11.5, color: pwMessage.includes('gespeichert') ? '#4ade80' : '#f59e0b' }}>
                    {pwMessage}
                  </div>
                )}
              </div>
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

            <div className="list-row" style={{ flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Strava API (Upload & Aktivitäten-Import)</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                  {stravaLiveConnected
                    ? `Live verbunden${stravaAthleteName ? ` als ${stravaAthleteName}` : ''} — 1-Klick-Upload & Import von Zwift, Outdoor & Langlauf inkl. echter Watt`
                    : 'OAuth 2.0 für Upload deiner Fahrten & automatischen Import von Zwift, Outdoor und Langlauf'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {stravaLiveConnected && onSyncStravaActivities && (
                  <button
                    id="btn-strava-sync-now"
                    className="btn btn-secondary btn-sm"
                    onClick={onSyncStravaActivities}
                    disabled={stravaSyncing}
                  >
                    <RefreshCw size={13} />
                    {stravaSyncing ? 'Lädt...' : 'Sync'}
                  </button>
                )}
                <button
                  id="btn-strava-connect"
                  className={`btn btn-sm ${stravaLiveConnected ? 'btn-secondary' : 'btn-strava'}`}
                  onClick={onConnectStrava}
                >
                  {stravaLiveConnected ? (
                    <>
                      <CheckCircle2 size={14} color="#22c55e" /> Neu verbinden
                    </>
                  ) : (
                    <>
                      <Link2 size={14} /> Mit Strava verbinden
                    </>
                  )}
                </button>
              </div>
            </div>
            {stravaStatusMsg && (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '0 4px' }}>
                {stravaStatusMsg}
              </div>
            )}

            <div className="field" style={{ marginTop: 6 }}>
              <label htmlFor="field-gmaps" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <KeyRound size={13} />
                Google Maps Platform API-Key (3D-Satellit, Street View & Routenplaner)
                {integrations.googleMapsApiKey && (
                  <span style={{ fontSize: 11, color: '#4ade80', fontWeight: 600 }}>Aktiv ✓</span>
                )}
              </label>
              <input
                id="field-gmaps"
                type="password"
                className="text-input mono"
                placeholder="AIzaSy..."
                value={integrations.googleMapsApiKey}
                onChange={(e) => onUpdateIntegrations({ ...integrations, googleMapsApiKey: e.target.value })}
              />
              <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                Wird automatisch aus GitHub Variable <code>VITE_GOOGLE_MAPS_API_KEY</code> geladen oder kann hier
                direkt getestet werden.
              </span>
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
