import React, { useMemo, useState } from 'react';
import { Calendar, Check, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import {
  buildMonthlyRiderSnapshot,
  computeRiderCardStats,
  formatMonthShortLabel,
  generateCustomRiderAvatar,
  getTierVisuals,
  type RiderCardStatItem,
} from '../services/fitness/riderCardEngine';
import type { GamificationSummary } from '../services/gamification/gamificationEngine';
import type {
  FormSummary,
  RideActivity,
  RiderCardMonthlySnapshot,
  RiderProfile,
  WhoopDayMetric,
} from '../types/cycling';

interface ProRiderCardProps {
  profile: RiderProfile;
  formSummary: FormSummary;
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  gamification?: GamificationSummary;
  onSaveMonthlySnapshot?: (snapshot: RiderCardMonthlySnapshot) => void;
}

const CUSTOM_STUDIO_KEY = 'fb_rider_card_custom_img_v1_studio';
const MONTH_IMG_PREFIX = 'fb_rider_card_month_img_v1_';

function loadStudioCustomAvatar(): string | null {
  try {
    return localStorage.getItem(CUSTOM_STUDIO_KEY);
  } catch {
    return null;
  }
}

function loadMonthAvatar(monthKey: string): string | null {
  try {
    return localStorage.getItem(`${MONTH_IMG_PREFIX}${monthKey}`);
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

function getLocalIsoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const ProRiderCard: React.FC<ProRiderCardProps> = ({
  profile,
  formSummary,
  whoopHistory,
  activities,
  gamification,
  onSaveMonthlySnapshot,
}) => {
  const [customStudioImg, setCustomStudioImg] = useState<string | null>(() => loadStudioCustomAvatar());
  const [selectedStat, setSelectedStat] = useState<RiderCardStatItem['code']>('FTP');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('live');
  const [generating, setGenerating] = useState(false);
  const [archiveSavedFlash, setArchiveSavedFlash] = useState(false);
  const [genNotice, setGenNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const todayIso = getLocalIsoToday();
  const currentMonthKey = todayIso.slice(0, 7);

  const liveCard = useMemo(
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

  // Archived months sorted newest -> oldest (excluding duplicate live month when viewing pills)
  const archiveEntries = useMemo(() => {
    const raw = Array.isArray(profile.riderCardArchive) ? [...profile.riderCardArchive] : [];
    raw.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    return raw;
  }, [profile.riderCardArchive]);

  const pastArchiveMonths = useMemo(
    () => archiveEntries.filter((e) => e.monthKey !== currentMonthKey),
    [archiveEntries, currentMonthKey]
  );

  const viewingArchive: RiderCardMonthlySnapshot | null =
    selectedMonthKey === 'live'
      ? null
      : archiveEntries.find((e) => e.monthKey === selectedMonthKey) ?? null;

  // Baseline for delta badges:
  // - When viewing Live: compare vs. most recent past month (if available)
  // - When viewing an archived past month: show delta from that archived month -> Live
  const comparisonBase = viewingArchive ?? pastArchiveMonths[0] ?? null;

  const activeVisuals = viewingArchive ? getTierVisuals(viewingArchive.tierKey) : liveCard;
  const displayedOvr = viewingArchive ? viewingArchive.ovr : liveCard.ovr;
  const displayedPosCode = viewingArchive ? viewingArchive.positionCode : liveCard.positionCode;
  const displayedPosLabel = viewingArchive ? viewingArchive.positionLabel : liveCard.positionLabel;
  const displayedWeightKg = viewingArchive ? viewingArchive.weightKg : profile.weightKg;
  const displayedFtpWkg = viewingArchive ? viewingArchive.ftpWkg : liveCard.ftpWkg;
  const displayedFtp = viewingArchive ? viewingArchive.ftp : profile.ftp;

  const displayedStats: RiderCardStatItem[] = useMemo(() => {
    if (!viewingArchive) return liveCard.stats;
    return liveCard.stats.map((st) => {
      const archivedScore = viewingArchive.stats[st.code] ?? st.score;
      const realValue =
        st.code === 'FTP'
          ? `${viewingArchive.ftpWkg} W/kg`
          : `Archiv ${viewingArchive.monthLabel}`;
      const detail =
        st.code === 'FTP'
          ? `${viewingArchive.ftp} W @ ${viewingArchive.weightKg.toFixed(1)} kg (Stand ${viewingArchive.savedAtIso})`
          : `Gespeicherter Monatswert (${viewingArchive.monthLabel})`;
      return {
        ...st,
        score: archivedScore,
        realValue,
        detail,
      };
    });
  }, [viewingArchive, liveCard.stats]);

  const baseUrl = import.meta.env.BASE_URL || '/';
  const defaultStudioImg = `${baseUrl}avatars/pro-rider-studio.jpg`;
  const activeImg = viewingArchive
    ? loadMonthAvatar(viewingArchive.monthKey) || customStudioImg || defaultStudioImg
    : customStudioImg || defaultStudioImg;

  const handleGenerateAiAvatar = async () => {
    if (generating) return;
    setGenerating(true);
    setGenNotice(null);
    try {
      const dataUrl = await generateCustomRiderAvatar({
        profile,
        summary: liveCard,
      });
      setCustomStudioImg(dataUrl);
      try {
        localStorage.setItem(CUSTOM_STUDIO_KEY, dataUrl);
        localStorage.setItem(`${MONTH_IMG_PREFIX}${currentMonthKey}`, dataUrl);
      } catch {
        // ignore storage quota
      }
      if (onSaveMonthlySnapshot) {
        onSaveMonthlySnapshot(buildMonthlyRiderSnapshot(profile, liveCard, todayIso));
      }
      setSelectedMonthKey('live');
      setGenNotice({
        kind: 'ok',
        text: `Neues Studio-KI-Bild erstellt & für ${formatMonthShortLabel(currentMonthKey)} archiviert (${
          profile.heightCm || 179
        } cm · ${profile.weightKg.toFixed(1)} kg).`,
      });
    } catch (err: any) {
      setGenNotice({
        kind: 'err',
        text: err?.message || 'KI-Bildgenerierung aktuell nicht verfügbar — Standard-Studio-Bild bleibt aktiv.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleResetCustomAvatar = () => {
    setCustomStudioImg(null);
    try {
      localStorage.removeItem(CUSTOM_STUDIO_KEY);
    } catch {
      // ignore
    }
    setGenNotice(null);
  };

  const handleSaveCurrentMonthArchive = () => {
    if (!onSaveMonthlySnapshot) return;
    const snap = buildMonthlyRiderSnapshot(profile, liveCard, todayIso);
    onSaveMonthlySnapshot(snap);
    if (customStudioImg) {
      try {
        localStorage.setItem(`${MONTH_IMG_PREFIX}${currentMonthKey}`, customStudioImg);
      } catch {
        // ignore
      }
    }
    setArchiveSavedFlash(true);
    window.setTimeout(() => setArchiveSavedFlash(false), 3000);
  };

  const leftStats = displayedStats.slice(0, 3); // FTP, BRG, EFF
  const rightStats = displayedStats.slice(3, 6); // ANA, SPR, REG

  const ovrDelta = comparisonBase ? liveCard.ovr - comparisonBase.ovr : null;
  const weightDiff = comparisonBase
    ? Number((profile.weightKg - comparisonBase.weightKg).toFixed(1))
    : null;
  const wkgDiff = comparisonBase
    ? Number((liveCard.ftpWkg - comparisonBase.ftpWkg).toFixed(2))
    : null;

  return (
    <section
      className="surface-card pro-rider-card-layout"
      aria-label="Pro-Rider-Karte im FIFA-Stil"
    >
      {/* LEFT: EA FC / FIFA Ultimate Team Style WorldTour Pro Rider Card (Studio Edition) */}
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: 288,
            borderRadius: '20px 20px 26px 26px',
            background: activeVisuals.tierGradient,
            border: `1.5px solid ${activeVisuals.tierAccent}88`,
            boxShadow: `0 18px 44px rgba(0, 0, 0, 0.58), 0 0 28px ${activeVisuals.tierGlow}`,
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
              alt="Virtueller FormBuilder Rennfahrer im Studio"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: '62% 16%',
                display: 'block',
                filter: generating ? 'brightness(0.55) blur(1.5px)' : 'contrast(1.04) saturate(1.06)',
                transition: 'filter 0.25s ease',
              }}
            />

            {/* Left & Bottom Cinematic Vignette */}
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
                  color: activeVisuals.tierAccent,
                  textShadow: `0 4px 18px rgba(0, 0, 0, 0.75), 0 0 14px ${activeVisuals.tierGlow}`,
                  letterSpacing: '-0.02em',
                }}
              >
                {displayedOvr}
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
                {displayedPosCode}
              </div>

              <div
                style={{
                  width: 34,
                  height: 1,
                  background: `linear-gradient(90deg, transparent, ${activeVisuals.tierAccent}, transparent)`,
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

              {gamification && !viewingArchive && (
                <div
                  className="mono"
                  style={{
                    marginTop: 2,
                    fontSize: 10,
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: 999,
                    background: 'rgba(11, 13, 18, 0.78)',
                    border: `1px solid ${activeVisuals.tierAccent}66`,
                    color: activeVisuals.tierAccent,
                  }}
                >
                  LVL {gamification.level}
                </div>
              )}
            </div>

            {/* Top-Right Rarity / Month Tag */}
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
                border: `1px solid ${activeVisuals.tierAccent}66`,
                color: activeVisuals.tierAccent,
                backdropFilter: 'blur(6px)',
              }}
            >
              {viewingArchive ? `ARCHIV · ${viewingArchive.monthLabel}` : activeVisuals.tierLabel}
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
                <span>Generiere Studio-KI-Fahrer...</span>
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
                {profile.heightCm || 179} cm · {displayedWeightKg.toFixed(1)} kg · {displayedFtpWkg} W/kg ({displayedFtp} W)
              </div>
            </div>

            <div
              style={{
                height: 1,
                background: `linear-gradient(90deg, transparent, ${activeVisuals.tierAccent}88, transparent)`,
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
                        border: active ? `1px solid ${activeVisuals.tierAccent}66` : '1px solid transparent',
                        background: active ? `${activeVisuals.tierAccent}1a` : 'transparent',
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
                  background: `linear-gradient(180deg, transparent, ${activeVisuals.tierAccent}66, transparent)`,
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
                        border: active ? `1px solid ${activeVisuals.tierAccent}66` : '1px solid transparent',
                        background: active ? `${activeVisuals.tierAccent}1a` : 'transparent',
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

      {/* RIGHT: Real-Data Attribute Breakdown + Monthly Archive Timeline + KI Studio Generator */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              Dein Pro-Rider Profil
              <span
                className="tag mono"
                style={{
                  fontSize: 10.5,
                  color: activeVisuals.tierAccent,
                  borderColor: `${activeVisuals.tierAccent}55`,
                  background: `${activeVisuals.tierAccent}18`,
                }}
              >
                OVR {displayedOvr} · {displayedPosLabel}
              </span>
            </div>
            <div className="card-meta">
              {liveCard.buildLabel} (BMI {liveCard.bmi}) · Alle 6 FIFA-Werte berechnen sich live aus Watt, Gewicht &amp; WHOOP.
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={generating}
              onClick={handleGenerateAiAvatar}
              title="Generiert mit Gemini KI ein neues Studio-Bild passend zu deiner aktuellen Grösse, deinem Gewicht & Fahrertyp"
            >
              <Sparkles size={13} color="#fc6719" />
              {generating ? 'Generiert...' : 'KI-Studio-Bild'}
            </button>
            {customStudioImg && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleResetCustomAvatar}
                title="Zurück zum Standard-Studio-Bild"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Monthly Archive Switcher + Live Progress Delta */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 10,
            background: 'rgba(255, 255, 255, 0.025)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--text-tertiary)' }}>
              <Calendar size={12} color="#38bdf8" />
              Monats-Archiv:
            </span>
            <button
              type="button"
              className={`btn btn-sm ${selectedMonthKey === 'live' ? 'btn-accent' : 'btn-secondary'}`}
              style={{ padding: '3px 9px', fontSize: 11 }}
              onClick={() => setSelectedMonthKey('live')}
            >
              Live ({formatMonthShortLabel(currentMonthKey)})
            </button>
            {pastArchiveMonths.slice(0, 6).map((snap) => (
              <button
                key={snap.monthKey}
                type="button"
                className={`btn btn-sm ${selectedMonthKey === snap.monthKey ? 'btn-accent' : 'btn-secondary'}`}
                style={{ padding: '3px 9px', fontSize: 11 }}
                onClick={() => setSelectedMonthKey(snap.monthKey)}
              >
                {snap.monthLabel} · {snap.ovr}
              </button>
            ))}
          </div>

          {onSaveMonthlySnapshot && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '3px 8px', fontSize: 11, color: archiveSavedFlash ? '#4ade80' : undefined }}
              onClick={handleSaveCurrentMonthArchive}
              title="Aktuellen Monatsstand manuell im Archiv sichern (wird zusätzlich automatisch monatlich aktualisiert)"
            >
              {archiveSavedFlash ? (
                <>
                  <Check size={12} /> Gesichert
                </>
              ) : (
                `Stand ${formatMonthShortLabel(currentMonthKey)} sichern`
              )}
            </button>
          )}
        </div>

        {/* Comparison Delta Banner when comparing vs. an archived month */}
        {comparisonBase && ovrDelta !== null && weightDiff !== null && wkgDiff !== null && (
          <div
            className="mono"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              padding: '7px 11px',
              borderRadius: 9,
              background: 'rgba(56, 189, 248, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              fontSize: 11.5,
              color: 'var(--text-secondary)',
            }}
          >
            <span>
              Entwicklung <strong style={{ color: 'var(--text-primary)' }}>{comparisonBase.monthLabel} → Heute</strong>:
            </span>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ color: ovrDelta >= 0 ? '#4ade80' : '#f59e0b', fontWeight: 700 }}>
                OVR {ovrDelta >= 0 ? `+${ovrDelta}` : ovrDelta}
              </span>
              <span style={{ color: wkgDiff >= 0 ? '#4ade80' : '#f59e0b', fontWeight: 700 }}>
                {wkgDiff >= 0 ? `+${wkgDiff.toFixed(2)}` : wkgDiff.toFixed(2)} W/kg
              </span>
              <span style={{ color: weightDiff <= 0 ? '#4ade80' : '#f59e0b', fontWeight: 700 }}>
                {weightDiff > 0 ? `+${weightDiff.toFixed(1)}` : weightDiff.toFixed(1)} kg
              </span>
            </div>
          </div>
        )}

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

        {/* 6 Live Attribute Bars with exact physiological values + monthly delta */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(205px, 1fr))',
            gap: 10,
          }}
        >
          {displayedStats.map((st) => {
            const isSelected = selectedStat === st.code;
            const col = getScoreColor(st.score);
            const liveVal = liveCard.stats.find((s) => s.code === st.code)?.score ?? st.score;
            const statDelta = comparisonBase
              ? liveVal - (comparisonBase.stats[st.code] ?? liveVal)
              : null;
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
                  padding: '9px 11px',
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
                    {statDelta !== null && statDelta !== 0 && (
                      <span
                        style={{
                          fontSize: 10.5,
                          marginLeft: 5,
                          color: statDelta > 0 ? '#4ade80' : '#f59e0b',
                        }}
                      >
                        {statDelta > 0 ? `+${statDelta}` : statDelta}
                      </span>
                    )}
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
          <strong style={{ color: '#fb923c' }}>Nächstes Karten-Upgrade:</strong> {liveCard.nextUpgradeHint}
        </div>
      </div>
    </section>
  );
};
