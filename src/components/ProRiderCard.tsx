import React, { useMemo, useState } from 'react';
import { Calendar, Check, Crown, Flame, Gauge, Mountain, Zap } from 'lucide-react';
import {
  buildMonthlyRiderSnapshot,
  computeRiderCardStats,
  formatMonthShortLabel,
  getArchetypeHype,
  getTierVisuals,
  type RiderCardStatItem,
  type RiderCardSummary,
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

function renderArchetypeIcon(
  code: RiderCardSummary['positionCode'],
  size: number,
  color: string
): React.ReactNode {
  switch (code) {
    case 'SPR':
      return <Zap size={size} color={color} fill={color} />;
    case 'CLM':
      return <Mountain size={size} color={color} />;
    case 'PUN':
      return <Flame size={size} color={color} fill={color} />;
    case 'TT':
      return <Gauge size={size} color={color} />;
    default:
      return <Crown size={size} color={color} />;
  }
}

export const ProRiderCard: React.FC<ProRiderCardProps> = ({
  profile,
  formSummary,
  whoopHistory,
  activities,
  gamification,
  onSaveMonthlySnapshot,
}) => {
  const [selectedStat, setSelectedStat] = useState<RiderCardStatItem['code']>('FTP');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('live');
  const [archiveSavedFlash, setArchiveSavedFlash] = useState(false);
  const [todayIso] = useState(getLocalIsoToday);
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
  const archetype = getArchetypeHype(displayedPosCode);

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

  const signatureStatItem =
    displayedStats.find((s) => s.code === archetype.signatureStat) ?? displayedStats[0];

  const baseUrl = import.meta.env.BASE_URL || '/';
  const studioImg = `${baseUrl}avatars/pro-rider-studio.jpg`;

  const handleSaveCurrentMonthArchive = () => {
    if (!onSaveMonthlySnapshot) return;
    const snap = buildMonthlyRiderSnapshot(profile, liveCard, todayIso);
    onSaveMonthlySnapshot(snap);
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
              src={studioImg}
              alt="Virtueller FormBuilder Rennfahrer im Studio"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: '62% 16%',
                display: 'block',
                filter: 'contrast(1.04) saturate(1.06)',
              }}
            />

            {/* Subtle Kinetic Speed-Lines & Archetype Aura */}
            <svg
              aria-hidden="true"
              viewBox="0 0 288 266"
              preserveAspectRatio="none"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
                zIndex: 2,
                opacity: 0.55,
              }}
            >
              <defs>
                <linearGradient id={`auraStreak-${displayedPosCode}`} x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0%" stopColor={archetype.accent} stopOpacity="0" />
                  <stop offset="55%" stopColor={archetype.accent} stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.85" />
                </linearGradient>
              </defs>
              <line x1="-10" y1="210" x2="130" y2="95" stroke={`url(#auraStreak-${displayedPosCode})`} strokeWidth="2.2" />
              <line x1="12" y1="242" x2="168" y2="112" stroke={`url(#auraStreak-${displayedPosCode})`} strokeWidth="1.2" opacity="0.7" />
              <line x1="175" y1="145" x2="298" y2="42" stroke={`url(#auraStreak-${displayedPosCode})`} strokeWidth="2" />
              <line x1="205" y1="178" x2="305" y2="96" stroke={`url(#auraStreak-${displayedPosCode})`} strokeWidth="1.1" opacity="0.65" />
            </svg>

            {/* Left & Bottom Cinematic Vignette */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 2,
                background: `radial-gradient(circle at 86% 84%, ${archetype.glow} 0%, transparent 38%), linear-gradient(90deg, rgba(10, 12, 18, 0.84) 0%, rgba(10, 12, 18, 0.42) 34%, transparent 62%), linear-gradient(180deg, rgba(10, 12, 18, 0.22) 0%, transparent 45%, rgba(11, 13, 18, 0.96) 96%)`,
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
                  color: archetype.accent,
                  textShadow: `0 0 12px ${archetype.glow}`,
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

            {/* EA FC Style PlayStyle+ Diamond Emblem (Bottom-Right of Portrait) */}
            <div
              title={`${archetype.playstyleLabel} — ${archetype.hypeTitle}`}
              style={{
                position: 'absolute',
                bottom: 14,
                right: 16,
                zIndex: 5,
                width: 34,
                height: 34,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: 8,
                  transform: 'rotate(45deg)',
                  background: 'linear-gradient(145deg, rgba(16, 22, 32, 0.96), rgba(9, 12, 18, 0.98))',
                  border: `1.5px solid ${archetype.accent}`,
                  boxShadow: `0 0 16px ${archetype.glow}, inset 0 0 10px ${archetype.glow}`,
                }}
              />
              <div style={{ position: 'relative', zIndex: 1, display: 'grid', placeItems: 'center' }}>
                {renderArchetypeIcon(displayedPosCode, 16, archetype.accent)}
              </div>
              <span
                className="mono"
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  zIndex: 2,
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: archetype.accent,
                  color: '#090d12',
                  fontSize: 10,
                  fontWeight: 900,
                  display: 'grid',
                  placeItems: 'center',
                  boxShadow: `0 0 8px ${archetype.glow}`,
                }}
              >
                +
              </span>
            </div>
          </div>

          {/* Card Lower Section: Nameplate + Hype Archetype Ribbon + Classic 6 FIFA Stats */}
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

              {/* Hype Archetype Badge directly on the FIFA card */}
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 5 }}>
                <span
                  className="display"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '2px 10px',
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 900,
                    fontStyle: 'italic',
                    letterSpacing: '0.09em',
                    textTransform: 'uppercase',
                    color: archetype.accent,
                    background: `${archetype.accent}1f`,
                    border: `1px solid ${archetype.accent}77`,
                    boxShadow: `0 0 14px ${archetype.glow}`,
                  }}
                >
                  {renderArchetypeIcon(displayedPosCode, 11, archetype.accent)}
                  {displayedPosLabel} · {archetype.hypeTitle}
                </span>
              </div>

              <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 5 }}>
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
                  const isSignature = st.code === archetype.signatureStat;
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
                        border: active
                          ? `1px solid ${activeVisuals.tierAccent}88`
                          : isSignature
                          ? `1px solid ${archetype.accent}66`
                          : '1px solid transparent',
                        background: active
                          ? `${activeVisuals.tierAccent}1f`
                          : isSignature
                          ? `${archetype.accent}14`
                          : 'transparent',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        className="display"
                        style={{
                          fontSize: 19,
                          fontWeight: 900,
                          color: isSignature ? archetype.accent : getScoreColor(st.score),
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
                          color: active || isSignature ? '#ffffff' : 'var(--text-secondary)',
                          letterSpacing: '0.05em',
                        }}
                      >
                        {st.code}
                        {isSignature ? '+' : ''}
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
                  const isSignature = st.code === archetype.signatureStat;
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
                        border: active
                          ? `1px solid ${activeVisuals.tierAccent}88`
                          : isSignature
                          ? `1px solid ${archetype.accent}66`
                          : '1px solid transparent',
                        background: active
                          ? `${activeVisuals.tierAccent}1f`
                          : isSignature
                          ? `${archetype.accent}14`
                          : 'transparent',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        className="display"
                        style={{
                          fontSize: 19,
                          fontWeight: 900,
                          color: isSignature ? archetype.accent : getScoreColor(st.score),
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
                          color: active || isSignature ? '#ffffff' : 'var(--text-secondary)',
                          letterSpacing: '0.05em',
                        }}
                      >
                        {st.code}
                        {isSignature ? '+' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT: Real-Data Attribute Breakdown + PlayStyle+ Hype + Monthly Archive Timeline */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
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

        {/* EA FC PlayStyle+ Hype Archetype Showcase */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '11px 13px',
            borderRadius: 12,
            background: archetype.bgTint,
            border: `1px solid ${archetype.accent}55`,
            boxShadow: `0 6px 22px ${archetype.glow.replace('0.42', '0.16').replace('0.4', '0.14')}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: '1 1 240px', minWidth: 0 }}>
            <div
              style={{
                position: 'relative',
                width: 38,
                height: 38,
                flexShrink: 0,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 2,
                  borderRadius: 8,
                  transform: 'rotate(45deg)',
                  background: 'rgba(11, 14, 20, 0.92)',
                  border: `1.5px solid ${archetype.accent}`,
                  boxShadow: `0 0 14px ${archetype.glow}`,
                }}
              />
              <div style={{ position: 'relative', zIndex: 1, display: 'grid', placeItems: 'center' }}>
                {renderArchetypeIcon(displayedPosCode, 17, archetype.accent)}
              </div>
            </div>

            <div style={{ minWidth: 0 }}>
              <div
                className="mono"
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  letterSpacing: '0.09em',
                  color: archetype.accent,
                  textTransform: 'uppercase',
                }}
              >
                {archetype.playstyleLabel}
              </div>
              <div
                className="display"
                style={{
                  fontSize: 16.5,
                  fontWeight: 900,
                  fontStyle: 'italic',
                  letterSpacing: '0.03em',
                  color: '#ffffff',
                  lineHeight: 1.15,
                  marginTop: 1,
                }}
              >
                {displayedPosLabel.toUpperCase()} · {archetype.hypeTitle}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, lineHeight: 1.4 }}>
                {archetype.tagline}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                {archetype.perks.map((perk) => (
                  <span
                    key={perk}
                    className="mono"
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: 'rgba(11, 14, 20, 0.65)',
                      border: `1px solid ${archetype.accent}44`,
                      color: '#f1f5f9',
                    }}
                  >
                    {perk}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {signatureStatItem && (
            <div
              style={{
                textAlign: 'right',
                padding: '6px 11px',
                borderRadius: 10,
                background: 'rgba(11, 14, 20, 0.72)',
                border: `1px solid ${archetype.accent}55`,
                minWidth: 92,
              }}
            >
              <div className="mono" style={{ fontSize: 9.5, color: 'var(--text-tertiary)', letterSpacing: '0.06em' }}>
                SIGNATURE {signatureStatItem.code}+
              </div>
              <div
                className="display"
                style={{
                  fontSize: 24,
                  fontWeight: 900,
                  fontStyle: 'italic',
                  color: archetype.accent,
                  lineHeight: 1.05,
                }}
              >
                {signatureStatItem.score}
              </div>
              <div className="mono" style={{ fontSize: 10.5, color: '#e2e8f0', fontWeight: 600 }}>
                {signatureStatItem.realValue}
              </div>
            </div>
          )}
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
