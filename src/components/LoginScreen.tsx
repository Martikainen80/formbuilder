import React, { useState } from 'react';
import { Activity, KeyRound, LogIn, ShieldCheck } from 'lucide-react';

interface LoginScreenProps {
  loading: boolean;
  error: string | null;
  onGoogleSignIn: () => void;
  onEmailSignIn: (email: string, password: string, register: boolean) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  loading,
  error,
  onGoogleSignIn,
  onEmailSignIn,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [registerMode, setRegisterMode] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || password.length < 6) return;
    onEmailSignIn(email.trim(), password, registerMode);
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
        background:
          'radial-gradient(900px 500px at 50% -10%, rgba(56, 189, 248, 0.08), transparent 65%), var(--bg-canvas)',
      }}
    >
      <main
        className="surface-card"
        style={{
          width: '100%',
          maxWidth: 420,
          padding: 28,
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
          textAlign: 'center',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div className="brand-mark" style={{ width: 48, height: 48, borderRadius: 14 }}>
            <Activity size={24} />
          </div>
          <div>
            <h1 className="display" style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.025em' }}>
              FormBuilder
            </h1>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              Adaptives Indoor-Cycling · Smart Trainer · Gemini Voice Coach
            </p>
          </div>
        </div>

        <div
          style={{
            padding: '11px 13px',
            borderRadius: 12,
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            textAlign: 'left',
            fontSize: 12.5,
            color: 'var(--text-secondary)',
          }}
        >
          <ShieldCheck size={18} color="#22c55e" style={{ flexShrink: 0 }} />
          <span>
            Geschützter Athletenbereich — melde dich mit Google oder per E-Mail &amp; Passwort (ideal für
            Bluefy auf iPhone/iPad) an.
          </span>
        </div>

        {error && (
          <div className="notice-banner warn" style={{ textAlign: 'left', fontSize: 12.5 }}>
            {error}
          </div>
        )}

        <button
          id="btn-login-google"
          type="button"
          className="btn btn-primary btn-lg"
          onClick={onGoogleSignIn}
          disabled={loading}
          style={{ width: '100%', padding: '12px 18px', fontSize: 14.5 }}
        >
          <LogIn size={17} />
          {loading ? 'Anmeldung läuft...' : 'Mit Google anmelden'}
        </button>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            color: 'var(--text-tertiary)',
            fontSize: 11.5,
          }}
        >
          <span style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
          <span>oder für Bluefy / iOS</span>
          <span style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'left' }}>
          <input
            type="email"
            autoComplete="email"
            className="text-input"
            style={{ fontSize: 16, padding: '10px 13px' }}
            placeholder="E-Mail-Adresse"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            type="password"
            autoComplete={registerMode ? 'new-password' : 'current-password'}
            className="text-input"
            style={{ fontSize: 16, padding: '10px 13px' }}
            placeholder="Passwort (mind. 6 Zeichen)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
          />
          <button
            type="submit"
            className="btn btn-secondary"
            disabled={loading || !email.trim() || password.length < 6}
            style={{ width: '100%', padding: '11px 16px', fontSize: 14 }}
          >
            <KeyRound size={15} />
            {registerMode ? 'Mit E-Mail registrieren' : 'Mit E-Mail & Passwort anmelden'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}
            onClick={() => setRegisterMode((m) => !m)}
          >
            {registerMode ? 'Schon ein Konto? Hier anmelden' : 'Noch kein Passwort? In Chrome unter Einstellungen setzen'}
          </button>
        </form>

        <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
          Cloud-Sync via Firebase (Zürich) · iPhone, iPad &amp; Desktop
        </div>
      </main>
    </div>
  );
};
