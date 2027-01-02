import React from 'react';

const RELOAD_GUARD_KEY = 'fb_chunk_reload_ts';

export function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Loading chunk') ||
    msg.includes('ChunkLoadError')
  );
}

/**
 * Safely triggers a single automatic reload when a stale cached index.html tries to load
 * an old lazy JS chunk after a new Firebase Hosting deployment.
 */
export function tryOneTimeChunkReload(): boolean {
  try {
    const lastTs = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
    const now = Date.now();
    if (now - lastTs > 15_000) {
      sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
      window.location.reload();
      return true;
    }
  } catch {
    // ignore storage restrictions
  }
  return false;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: String((error as any)?.message ?? error ?? 'Unbekannter Fehler'),
    };
  }

  componentDidCatch(error: unknown): void {
    console.error('FormBuilder UI ErrorBoundary caught:', error);
    if (isChunkLoadError(error)) {
      tryOneTimeChunkReload();
    }
  }

  render() {
    if (this.state.hasError) {
      const isUpdate = isChunkLoadError(this.state.errorMessage);
      return (
        <div
          style={{
            minHeight: '100dvh',
            display: 'grid',
            placeItems: 'center',
            padding: 20,
            background: '#0e1014',
            color: '#f8fafc',
          }}
        >
          <div
            className="surface-card"
            style={{
              maxWidth: 420,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              textAlign: 'center',
              borderColor: 'rgba(252, 103, 25, 0.45)',
            }}
          >
            <strong style={{ fontSize: 17 }}>
              {isUpdate ? 'Neue FormBuilder-Version verfügbar' : 'Ansicht kurz unterbrochen'}
            </strong>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
              {isUpdate
                ? 'Die App wurde gerade aktualisiert — lade kurz neu, damit alle Module wieder frisch geladen sind.'
                : 'Beim Öffnen dieser Ansicht ist ein unerwarteter Fehler aufgetreten.'}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
              style={{ marginTop: 4 }}
            >
              App neu laden
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
