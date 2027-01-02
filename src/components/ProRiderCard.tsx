import React, { useMemo, useState } from 'react';
import { Mountain, RefreshCw, RotateCcw, Sparkles, User } from 'lucide-react';
import {
  computeRiderCardStats,
  generateCustomRiderAvatar,
  type RiderCardBackdrop,
  type RiderCardStatItem,
} from '../services/fitness/riderCardEngine';
import type { GamificationSummary } from '../services/gamification/gamificationEngine';
import type { FormSummary, RideActivity, RiderProfile, WhoopDayMetric } from '../types/cycling';

interface ProRiderCardProps {
  profile: RiderProfile;
  formSummary: FormSummary;
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  gamification?: GamificationSummary;
}

const AVATAR_STYLE_KEY = 'fb_rider_card_backdrop_v1';
const CUSTOM_AVATAR_KEY_PREFIX = 'fb_rider_card_custom_img_v1_';

function loadSavedBackdrop(): RiderCardBackdrop {
  try {
    const raw = localStorage.getItem(AVATAR_STYLE_KEY);
    return raw === 'alps' ? 'alps' : 'studio';
  } catch {
    return 'studio';
  }
}

function loadCustomAvatar(backdrop: RiderCardBackdrop): string | null {
  try {
    return localStorage.getItem(`${CUSTOM_AVATAR_KEY_PREFIX}${backdrop}`);
  } catch {
    return null;
  }
}

function getScoreColor(score: number): string {
  if (score >= 85) return '#fde047';
  if (score >= 75) return '#4ade80';
  if (score >= 65) return '#38bdf8';
  return '#e2e8f0';
}

export const ProRiderCard: React.FC<ProRiderCardProps> = ({
  profile,
  formSummary,
  whoopHistory,
  activities,
  gamification,
}) => {
  const [backdrop, setBackdrop] = useState<RiderCardBackdrop>(() => loadSavedBackdrop());
  const [customImages, setCustomImages] = useState<Record<RiderCardBackdrop, string | null>>(() => ({
    studio: loadCustomAvatar('studio'),
    alps: loadCustomAvatar('alps'),
  }));
  const [selectedStat, setSelectedStat] = useState<RiderCardStatItem['code']>('FTP');
  const [generating, setGenerating] = useState(false);
  const [genNotice, setGenNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const card = useMemo(
    () =>
      computeRiderCardStats({
        profile,
        formSummary,
        whoopHistory,
        activities,
        gamification,
      }),
    [profile, formSummary, whoopHistory, activities, gamification]
  );

  const baseUrl = import.meta.env.BASE_URL || '/';
  const defaultImg =
    backdrop === 'alps'
      ? `${baseUrl}avatars/pro-rider-alps.jpg`
      : `${baseUrl}avatars/pro-rider-studio.jpg`;
  const activeImg = customImages[backdrop] || defaultImg;

  const handleSwitchBackdrop = (next: RiderCardBackdrop) => {
    setBackdrop(next);
    setGenNotice(null);
    try {
      localStorage.setItem(AVATAR_STYLE_KEY, next);
    } catch {
      // ignore storage quota
    }
  };

  const handleGenerateAiAvatar = async () => {
    if (generating) return;
    setGenerating(true);
    setGenNotice(null);
    try {
      const dataUrl = await generateCustomRiderAvatar({
        profile,
        backdrop,
        summary: card,
      });
      setCustomImages((prev) => ({ ...prev, [backdrop]: dataUrl }));
      try {
        localStorage.setItem(`${CUSTOM_AVATAR_KEY_PREFIX}${backdrop}`, dataUrl);
      } catch {
        // ignore storage quota
      }
      setGenNotice({
        kind: 'ok',
        text: `Neuer KI-Fahrer erstellt (${profile.heightCm || 179} cm · ${profile.weightKg.toFixed(1)} kg · ${card.positionLabel}).`,
      });
    } catch (err: any) {
      setGenNotice({
        kind: 'err',
        text: err?.message || 'KI-Bildgenerierung aktuell nicht verfügbar — Standard-Profi-Visual bleibt aktiv.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleResetCustomAvatar = () => {
    setCustomImages((prev) => ({ ...prev, [backdrop]: null }));
    try {
      localStorage.removeItem(`${CUSTOM_AVATAR_KEY_PREFIX}${backdrop}`);
    } catch {
      // ignore
    }
    setGenNotice(null);
  };

  const leftStats = card.stats.slice(0, 3); // FTP, BRG, EFF
  const rightStats = card.stats.slice(3, 6); // ANA, SPR, REG

  return (
    <section
      className="surface-card pro-rider-card-layout"
      aria-label="Pro-Rider-Karte im FIFA-Stil"
    >
      {/* LEFT: EA FC / FIFA Ultimate Team Style WorldTour Pro Rider Card */}
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: 288,
            borderRadius: '20px 20px 26px 26px',
            background: card.tierGradient,
            border: `1.5px solid ${card.tierAccent}88`,
            boxShadow: `0 18px 44px rgba(0, 0, 0, 0.58), 0 0 28px ${card.tierGlow}`,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Subtle Metallic Top Sheen */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(125deg, rgba(255,255,255,0.14) 0%, transparent 32%, transparent 68%, rgba(255,255,255,0.06) 100%)',
              pointerEvents: 'none',
              zIndex: 3,
            }}
          />

          {/* Top Portrait + FIFA Rating Overlay */}
          <div style={{ position: 'relative', height: 266, width: '100%', overflow: 'hidden' }}>
            <img
              src={activeImg}
              alt="Virtueller FormBuilder Rennfahrer"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: backdrop === 'studio' ? '62% 16%' : '54% 22%',
                display: 'block',
                filter: generating ? 'brightness(0.55) blur(1.5px)' : 'contrast(1.04) saturate(1.06)',
                transition: 'filter 0.25s ease',
              }}
            />

            {/* Left & Bottom Cinematic Vignette for crisp FIFA typography */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'linear-gradient(90deg, rgba(10, 12, 18, 0.84) 0%, rgba(10, 12, 18, 0.42) 34%, transparent 62%), linear-gradient(180deg, rgba(10, 12, 18, 0.22) 0%, transparent 45%, rgba(11, 13, 18, 0.96) 96%)',
              }}
            />

            {/* Top-Left FIFA OVR + Position + Swiss Cross + Level */}
            <div
              style={{
                position: 'absolute',
                top: 14,
                left: 14,
                zIndex: 4,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                minWidth: 56,
                gap: 4,
              }}
            >
              <div
                className="display"
                style={{
                  fontSize: 44,
                  fontWeight: 900,
                  fontStyle: 'italic',
                  lineHeight: 0.92,
                  color: card.tierAccent,
                  textShadow: `0 4px 18px rgba(0, 0, 0, 0.75), 0 0 14px ${card.tierGlow}`,
                  letterSpacing: '-0.02em',
                }}
              >
                {card.ovr}
              </div>
              <div
                className="display"
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  color: '#f8fafc',
                  lineHeight: 1,
                }}
              >
                {card.positionCode}
              </div>

              <div
                style={{
                  width: 34,
                  height: 1,
                  background: `linear-gradient(90deg, transparent, ${card.tierAccent}, transparent)`,
                  margin: '3px 0',
                }}
              />

              {/* Crisp Swiss Cross Badge */}
              <div
                title="Schweiz"
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 5,
                  background: '#dc2626',
                  border: '1px solid rgba(255,255,255,0.45)',
                  display: 'grid',
                  placeItems: 'center',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                }}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
                  <rect x="6.2" y="2.2" width="3.6" height="11.6" fill="#ffffff" rx="0.6" />
                  <rect x="2.2" y="6.2" width="11.6" height="3.6" fill="#ffffff" rx="0.6" />
                </svg>
              </div>

              {gamification && (
                <div
                  className="mono"
                  style={{
                    marginTop: 2,
                    fontSize: 10,
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: 999,
                    background: 'rgba(11, 13, 18, 0.78)',
                    border: `1px solid ${card.tierAccent}66`,
                    color: card.tierAccent,
                  }}
                >
                  LVL {gamification.level}
                </div>
              )}
            </div>

            {/* Top-Right Rarity Tag */}
            <div
              className="mono"
              style={{
                position: 'absolute',
                top: 12,
                right: 12,
                zIndex: 4,
                fontSize: 9.5,
                fontWeight: 800,
                letterSpacing: '0.07em',
                padding: '3px 8px',
                borderRadius: 999,
                background: 'rgba(11, 13, 18, 0.78)',
                border: `1px solid ${card.tierAccent}66`,
                color: card.tierAccent,
                backdropFilter: 'blur(6px)',
              }}
            >
              {card.tierLabel}
            </div>

            {generating && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 5,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  color: '#f8fafc',
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                <RefreshCw size={22} color="#fc6719" className="spin" />
                <span>Generiere deinen KI-Fahrer...</span>
              </div>
            )}
          </div>

          {/* Card Lower Section: Nameplate + Classic 6 FIFA Stats */}
          <div style={{ padding: '4px 16px 16px', position: 'relative', zIndex: 4 }}>
            <div style={{ textAlign: 'center', marginBottom: 8 }}>
              <div
                className="display"
                style={{
                  fontSize: 20,
                  fontWeight: 900,
                  fontStyle: 'italic',
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  color: '#ffffff',
                  lineHeight: 1.1,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {profile.name || 'ATHLETE'}
              </div>
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                {profile.heightCm || 179} cm · {profile.weightKg.toFixed(1)} kg · {card.ftpWkg} W/kg
              </div>
            </div>

            <div
              style={{
                height: 1,
                background: `linear-gradient(90deg, transparent, ${card.tierAccent}88, transparent)`,
                marginBottom: 10,
              }}
            />

            {/* Classic 2-Column FIFA Stat Matrix */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1px 1fr',
                gap: '0 12px',
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {leftStats.map((st) => {
                  const active = selectedStat === st.code;
                  return (
                    <button
                      key={st.code}
                      type="button"
                      onClick={() => setSelectedStat(st.code)}
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '3px 6px',
                        borderRadius: 7,
                        border: active ? `1px solid ${card.tierAccent}66` : '1px solid transparent',
                        background: active ? `${card.tierAccent}1a` : 'transparent',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        className="display"
                        style={{
                          fontSize: 19,
                          fontWeight: 900,
                          color: getScoreColor(st.score),
                          lineHeight: 1,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {st.score}
                      </span>
                      <span
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: active ? '#ffffff' : 'var(--text-secondary)',
                          letterSpacing: '0.05em',
                        }}
                      >
                        {st.code}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  width: 1,
                  height: '86%',
                  background: `linear-gradient(180deg, transparent, ${card.tierAccent}66, transparent)`,
                }}
              />

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {rightStats.map((st) => {
                  const active = selectedStat === st.code;
                  return (
                    <button
                      key={st.code}
                      type="button"
                      onClick={() => setSelectedStat(st.code)}
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '3px 6px',
                        borderRadius: 7,
                        border: active ? `1px solid ${card.tierAccent}66` : '1px solid transparent',
                        background: active ? `${card.tierAccent}1a` : 'transparent',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        className="display"
                        style={{
                          fontSize: 19,
                          fontWeight: 900,
                          color: getScoreColor(st.score),
                          lineHeight: 1,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {st.score}
                      </span>
                      <span
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: active ? '#ffffff' : 'var(--text-secondary)',
                          letterSpacing: '0.05em',
                        }}
                      >
                        {st.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT: Real-Data Attribute Breakdown + Style Switcher + KI Avatar Generator */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              Dein Pro-Rider Digital Twin
              <span
                className="tag mono"
                style={{
                  fontSize: 10.5,
                  color: card.tierAccent,
                  borderColor: `${card.tierAccent}55`,
                  background: `${card.tierAccent}18`,
                }}
              >
                OVR {card.ovr} · {card.positionLabel}
              </span>
            </div>
            <div className="card-meta">
              {card.buildLabel} (BMI {card.bmi}) · Alle 6 Werte berechnen sich live aus deinen echten Watt-, Gewichts- &amp; WHOOP-Daten.
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${backdrop === 'studio' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => handleSwitchBackdrop('studio')}
            >
              <User size={13} />
              Studio
            </button>
            <button
              type="button"
              className={`btn btn-sm ${backdrop === 'alps' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => handleSwitchBackdrop('alps')}
            >
              <Mountain size={13} />
              Alpenpass
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={generating}
              onClick={handleGenerateAiAvatar}
              title="Generiert mit Gemini KI ein neues Fahrerbild passend zu deiner aktuellen Grösse, deinem Gewicht & Fahrertyp"
            >
              <Sparkles size={13} color="#fc6719" />
              {generating ? 'Generiert...' : 'KI-Bild aus meinen Werten'}
            </button>
            {customImages[backdrop] && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleResetCustomAvatar}
                title="Zurück zum Standard-Profi-Bild"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {genNotice && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              fontSize: 12,
              background:
                genNotice.kind === 'ok' ? 'rgba(34, 197, 94, 0.12)' : 'rgba(245, 158, 11, 0.12)',
              border:
                genNotice.kind === 'ok'
                  ? '1px solid rgba(34, 197, 94, 0.35)'
                  : '1px solid rgba(245, 158, 11, 0.35)',
              color: genNotice.kind === 'ok' ? '#86efac' : '#fcd34d',
            }}
          >
            {genNotice.text}
          </div>
        )}

        {/* 6 Live Attribute Bars with exact physiological values */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 10,
          }}
        >
          {card.stats.map((st) => {
            const isSelected = selectedStat === st.code;
            const col = getScoreColor(st.score);
            return (
              <div
                key={st.code}
                onClick={() => setSelectedStat(st.code)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setSelectedStat(st.code);
                }}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: isSelected ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.025)',
                  border: isSelected ? `1px solid ${col}66` : '1px solid var(--border-subtle)',
                  cursor: 'pointer',
                  transition: 'border-color 0.18s ease, background 0.18s ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span className="mono" style={{ color: col, marginRight: 6 }}>{st.code}</span>
                    {st.label}
                  </span>
                  <span className="mono" style={{ fontSize: 15, fontWeight: 800, color: col }}>
                    {st.score}
                  </span>
                </div>
                <div style={{ height: 5, borderRadius: 999, background: 'rgba(255,255,255,0.08)', margin: '6px 0', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${st.score}%`,
                      height: '100%',
                      borderRadius: 999,
                      background: col,
                      transition: 'width 0.35s ease',
                    }}
                  />
                </div>
                <div className="mono" style={{ fontSize: 11, color: 'var(--text-primary)', fontWeight: 600 }}>
                  {st.realValue}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-tertiary)', marginTop: 1 }}>
                  {st.detail}
                </div>
              </div>
            );
          })}
        </div>

        {/* Next OVR Upgrade Path */}
        <div
          style={{
            padding: '9px 12px',
            borderRadius: 10,
            background: 'rgba(252, 103, 25, 0.08)',
            border: '1px solid rgba(252, 103, 25, 0.25)',
            fontSize: 12,
            color: 'var(--text-secondary)',
          }}
        >
          <strong style={{ color: '#fb923c' }}>Nächstes Karten-Upgrade:</strong> {card.nextUpgradeHint}
        </div>
      </div>
    </section>
  );
};
