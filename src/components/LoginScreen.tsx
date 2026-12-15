import React from 'react';
import { Activity, LogIn, ShieldCheck } from 'lucide-react';

interface LoginScreenProps {
  loading: boolean;
  error: string | null;
  onGoogleSignIn: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  loading,
  error,
  onGoogleSignIn,
}) => {
  return (
    <div
      style={{
        minHeight: '100vh',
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
          padding: 32,
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
          textAlign: 'center',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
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
            padding: '12px 14px',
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
            Geschützter Athletenbereich — melde dich mit deinem Google-Konto an, um deine Trainingsdaten,
            Saisonplanung und deinen KI-Coach zu laden.
          </span>
        </div>

        {error && (
          <div className="notice-banner warn" style={{ textAlign: 'left', fontSize: 12.5 }}>
            {error}
          </div>
        )}

        <button
          id="btn-login-google"
          className="btn btn-primary btn-lg"
          onClick={onGoogleSignIn}
          disabled={loading}
          style={{ width: '100%', padding: '13px 18px', fontSize: 14.5 }}
        >
          <LogIn size={17} />
          {loading ? 'Anmeldung läuft...' : 'Mit Google anmelden'}
        </button>

        <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
          Cloud-Sync via Firebase (Zürich) · iPhone, iPad & Desktop
        </div>
      </main>
    </div>
  );
};
