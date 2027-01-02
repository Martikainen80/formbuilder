import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  Download,
  ExternalLink,
  HeartPulse,
  Mountain,
  Route,
  Share2,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react';
import { evaluateFitnessProfile, getKarvonenHrZones } from '../services/fitness/physiologyEngine';
import { getRpeLabel } from '../services/coach/coachInsights';
import type { GamificationSummary } from '../services/gamification/gamificationEngine';
import type { FormSummary, PmcPoint, RideActivity, RiderProfile, WhoopDayMetric } from '../types/cycling';
import { FitnessProfileCard } from './FitnessProfileCard';
import { PmcChart } from './PmcChart';

interface AnalyticsPageProps {
  profile: RiderProfile;
  pmcSeries: PmcPoint[];
  formSummary: FormSummary;
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  activityFeedback: Record<string, string>;
  gamification?: GamificationSummary;
  openGamificationOnMount?: boolean;
  onConsumedOpenGamification?: () => void;
  onGenerateActivityFeedback: (activity: RideActivity) => Promise<void>;
  onDeleteActivity?: (activityId: string) => void;
  onUpdateProfile: (next: RiderProfile) => void;
  onAdoptTierGoal: (goalStatement: string, targetFtp: number) => void;
  stravaLiveConnected?: boolean;
  onSyncStrava: (activityId: string) => Promise<string | void> | void;
  onDownloadTcx?: (activityId: string) => Promise<void> | void;
  onOpenSettings?: () => void;
}

const TrendChart: React.FC<{
  title: string;
  subtitle?: string;
  unit: string;
  color: string;
  invertDeltaGood?: boolean;
  data: Array<{ label: string; value: number }>;
}> = ({ title, subtitle = '14-Tage-Entwicklung (WHOOP)', unit, color, invertDeltaGood = false, data }) => {
  if (data.length === 0) {
    return (
      <div className="surface-card">
        <div className="card-title">{title}</div>
        <p style={{ fontSize: 12.5, color: 'var(--text-tertiary)', marginTop: 8 }}>Noch zu wenige Datenpunkte.</p>
      </div>
    );
  }

  const values = data.map((d) => d.value);
  const spread = Math.max(0.05, Math.max(...values) - Math.min(...values));
  const minVal = Math.min(...values) - spread * 0.15;
  const maxVal = Math.max(...values) + spread * 0.15;
  const W = 440;
  const H = 128;

  const pts = data.map((d, i) => {
    const x = (i / Math.max(1, data.length - 1)) * (W - 24) + 12;
    const y = H - ((d.value - minVal) / Math.max(0.001, maxVal - minVal)) * (H - 28) - 14;
    return { x, y, ...d };
  });

  const polyline = pts.map((p) => `${p.x},${p.y}`).join(' ');
  const latest = data[data.length - 1];
  const first = data[0];
  const delta = Number((latest.value - first.value).toFixed(2));
  const isGood = invertDeltaGood ? delta <= 0 : delta >= 0;

  return (
    <div className="surface-card">
      <div className="card-header">
        <div>
          <div className="card-title">{title}</div>
          <div className="card-meta">{subtitle}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="mono" style={{ fontSize: 20, fontWeight: 700, color }}>
            {latest.value} {unit}
          </div>
          <div className="card-meta" style={{ color: isGood ? '#4ade80' : '#f59e0b' }}>
            {delta >= 0 ? `+${delta}` : delta} {unit} seit {first.label}
          </div>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 128, display: 'block' }}>
        <polyline fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" points={polyline} />
        {pts.map((p, idx) => (
          <circle key={`${p.label}-${idx}`} cx={p.x} cy={p.y} r={3.4} fill={color} />
        ))}
      </svg>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-tertiary)',
          marginTop: 6,
        }}
      >
        <span>{data[0]?.label}</span>
        <span>{data[Math.floor(data.length / 2)]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
};

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  profile,
  pmcSeries,
  formSummary,
  whoopHistory,
  activities,
  activityFeedback,
  gamification,
  openGamificationOnMount,
  onConsumedOpenGamification,
  onGenerateActivityFeedback,
  onDeleteActivity,
  onUpdateProfile,
  onAdoptTierGoal,
  stravaLiveConnected = false,
  onSyncStrava,
  onDownloadTcx,
  onOpenSettings,
}) => {
  const [chartTab, setChartTab] = useState<'weeks8' | 'efficiency' | 'ftp' | 'pmc' | 'whoop'>('weeks8');
  const [volumeMetric, setVolumeMetric] = useState<'hours' | 'tss' | 'elev'>('hours');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'formbuilder' | 'strava' | 'whoop'>('all');
  const [showProDetails, setShowProDetails] = useState(false);
  const [showGamification, setShowGamification] = useState(Boolean(openGamificationOnMount));
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loadingFeedbackId, setLoadingFeedbackId] = useState<string | null>(null);
  const [uploadingStravaId, setUploadingStravaId] = useState<string | null>(null);
  const [downloadingTcxId, setDownloadingTcxId] = useState<string | null>(null);
  const [stravaNotice, setStravaNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (openGamificationOnMount) {
      setShowGamification(true);
      onConsumedOpenGamification?.();
      window.setTimeout(() => {
        document.getElementById('gamification-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  }, [openGamificationOnMount, onConsumedOpenGamification]);

  const handleRequestFeedback = async (act: RideActivity) => {
    if (loadingFeedbackId) return;
    setLoadingFeedbackId(act.id);
    try {
      await onGenerateActivityFeedback(act);
    } finally {
      setLoadingFeedbackId(null);
    }
  };

  const handleStravaUploadClick = async (act: RideActivity) => {
    if (uploadingStravaId) return;
    setStravaNotice(null);
    if (!stravaLiveConnected) {
      setStravaNotice({
        kind: 'err',
        text: 'Strava ist noch nicht verbunden — verbinde dein Konto zuerst in den Einstellungen (oder nutze TCX).',
      });
      return;
    }
    setUploadingStravaId(act.id);
    try {
      const msg = await onSyncStrava(act.id);
      setStravaNotice({
        kind: 'ok',
        text: typeof msg === 'string' && msg ? msg : `"${act.title}" erfolgreich an Strava gesendet!`,
      });
    } catch (err: any) {
      setStravaNotice({
        kind: 'err',
        text: err?.message || 'Strava-Upload fehlgeschlagen.',
      });
    } finally {
      setUploadingStravaId(null);
    }
  };

  const handleDownloadTcxClick = async (act: RideActivity) => {
    if (!onDownloadTcx || downloadingTcxId) return;
    setDownloadingTcxId(act.id);
    try {
      await onDownloadTcx(act.id);
    } finally {
      setDownloadingTcxId(null);
    }
  };

  const latestWhoopRhr = whoopHistory[whoopHistory.length - 1]?.restingHr ?? profile.restingHrBaseline;
  const karvonenZones = getKarvonenHrZones(profile.maxHr, latestWhoopRhr);
  const fitEval = evaluateFitnessProfile(
    profile.weightKg,
    profile.heightCm || 179,
    profile.sex || 'male',
    profile.powerBests ?? { s5: 945, m1: 465, m5: 328, ftp: profile.ftp }
  );

  // Power-based rides (oldest -> newest) for Motor Efficiency (Watt per heartbeat)
  const efficiencySeries = useMemo(() => {
    const parseDateMs = (a: { isoDate?: string; date: string }) => {
      if (a.isoDate) {
        const ms = Date.parse(a.isoDate);
        if (!Number.isNaN(ms)) return ms;
      }
      const p = a.date.split('.');
      if (p.length === 3) {
        const ms = Date.parse(`${p[2]}-${p[1]}-${p[0]}`);
        if (!Number.isNaN(ms)) return ms;
      }
      return 0;
    };

    const withPower = activities
      .filter((a) => a.normalizedPower > 40 && a.avgHr > 60)
      .map((a) => ({
        label: a.date.slice(0, 5),
        fullDate: a.date,
        dateMs: parseDateMs(a),
        title: a.title,
        value: Number((a.efficiencyFactor ?? a.normalizedPower / a.avgHr).toFixed(2)),
      }))
      .reverse();
    return withPower;
  }, [activities]);

  // Simple 3-Pillar Progress Assessment
  const progress = useMemo(() => {
    // 1. Motor Efficiency (W/bpm) + exact timeframe
    const firstEfItem = efficiencySeries[0];
    const latestEfItem = efficiencySeries[efficiencySeries.length - 1];
    const latestEf = latestEfItem?.value ?? null;
    const baselineEf =
      efficiencySeries.length >= 2
        ? efficiencySeries.slice(0, Math.max(1, Math.floor(efficiencySeries.length / 2))).reduce((s, d) => s + d.value, 0) /
          Math.max(1, Math.floor(efficiencySeries.length / 2))
        : latestEf;
    const efPctChange =
      latestEf && baselineEf && baselineEf > 0
        ? Number((((latestEf - baselineEf) / baselineEf) * 100).toFixed(1))
        : 0;

    const spanDays =
      firstEfItem && latestEfItem && firstEfItem.dateMs > 0 && latestEfItem.dateMs >= firstEfItem.dateMs
        ? Math.max(1, Math.round((latestEfItem.dateMs - firstEfItem.dateMs) / 86_400_000))
        : null;
    const efSinceLabel = firstEfItem
      ? spanDays !== null && spanDays >= 14
        ? `seit ${firstEfItem.fullDate} (${Math.round(spanDays / 7)} Wochen · ${efficiencySeries.length} Fahrten)`
        : spanDays !== null
        ? `seit ${firstEfItem.fullDate} (${spanDays} Tage · ${efficiencySeries.length} Fahrten)`
        : `seit ${firstEfItem.fullDate} (${efficiencySeries.length} Fahrten)`
      : '';

    // 2. WHOOP Body Trend (7d avg vs prior 7d avg)
    const recent7 = whoopHistory.slice(-7);
    const prev7 = whoopHistory.slice(-14, -7);
    const avg = (arr: WhoopDayMetric[], fn: (d: WhoopDayMetric) => number) =>
      arr.length > 0 ? arr.reduce((s, d) => s + fn(d), 0) / arr.length : 0;

    const r7Rhr = Math.round(avg(recent7, (d) => d.restingHr));
    const p7Rhr = prev7.length > 0 ? Math.round(avg(prev7, (d) => d.restingHr)) : r7Rhr;
    const rhrDiff = r7Rhr - p7Rhr; // negative is fitter

    const r7Hrv = Math.round(avg(recent7, (d) => d.hrvMs));
    const p7Hrv = prev7.length > 0 ? Math.round(avg(prev7, (d) => d.hrvMs)) : r7Hrv;
    const hrvDiff = r7Hrv - p7Hrv; // positive is fitter

    const avgRecovery = Math.round(avg(recent7, (d) => d.recoveryPct));

    // Overall simple traffic-light verdict
    let score = 0;
    if (efPctChange >= 1.5) score += 2;
    else if (efPctChange <= -2.5) score -= 2;
    if (rhrDiff <= -1) score += 1;
    else if (rhrDiff >= 3) score -= 2;
    if (hrvDiff >= 3) score += 1;
    else if (hrvDiff <= -8) score -= 2;
    if (formSummary.tsb < -25 || avgRecovery < 48) score -= 2;
    else if (formSummary.formScore >= 72) score += 1;

    if (score >= 2) {
      return {
        tier: 'up' as const,
        headline: 'Aufwärtstrend — du wirst spürbar stärker',
        summary:
          efPctChange > 0
            ? `Dein Motor liefert ${efPctChange >= 0 ? `+${efPctChange}` : efPctChange} % mehr Watt pro Herzschlag ${efSinceLabel} und deine WHOOP-Erholung (${avgRecovery} % · 7-Tage-Schnitt) trägt den Aufbau sauber mit.`
            : `Deine Fitness steigt stabil (Form-Score ${formSummary.formScore}/100) und dein Körper erholt sich zuverlässig (Ø ${avgRecovery} % Recovery in den letzten 7 Tagen).`,
        latestEf,
        efPctChange,
        efSinceLabel,
        r7Rhr,
        rhrDiff,
        r7Hrv,
        hrvDiff,
        avgRecovery,
      };
    }
    if (score <= -2) {
      return {
        tier: 'recover' as const,
        headline: 'Erholung priorisieren — Körper zeigt Ermüdung',
        summary: `Dein WHOOP-7-Tage-Schnitt liegt bei ${avgRecovery} % Recovery (Ruhepuls ${r7Rhr} bpm, HRV ${r7Hrv} ms). 2–3 ruhige Tage machen dich jetzt schneller als noch mehr Härte.`,
        latestEf,
        efPctChange,
        efSinceLabel,
        r7Rhr,
        rhrDiff,
        r7Hrv,
        hrvDiff,
        avgRecovery,
      };
    }
    return {
      tier: 'steady' as const,
      headline: 'Stabiler Aufbau — solide auf Kurs',
      summary: `Deine Motor-Effizienz (${
        latestEf ? `${latestEf} W/bpm ${efSinceLabel}` : 'wird aufgebaut'
      }) und deine WHOOP-Werte (${avgRecovery} % Ø Recovery · 7 Tage) sind im Gleichgewicht — dranbleiben zahlt sich aus.`,
      latestEf,
      efPctChange,
      efSinceLabel,
      r7Rhr,
      rhrDiff,
      r7Hrv,
      hrvDiff,
      avgRecovery,
    };
  }, [efficiencySeries, whoopHistory, formSummary]);

  const fbCount = activities.filter((a) => (a.source ?? 'formbuilder') === 'formbuilder').length;
  const stravaCount = activities.filter((a) => a.source === 'strava').length;
  const whoopCount = activities.filter((a) => a.source === 'whoop').length;

  const filteredActivities = useMemo(() => {
    if (historyFilter === 'all') return activities;
    if (historyFilter === 'strava') return activities.filter((a) => a.source === 'strava');
    if (historyFilter === 'whoop') return activities.filter((a) => a.source === 'whoop');
    return activities.filter((a) => (a.source ?? 'formbuilder') === 'formbuilder');
  }, [activities, historyFilter]);

  const totalHours = (activities.reduce((s, a) => s + a.durationMin, 0) / 60).toFixed(1);
  const totalTss = activities.reduce((s, a) => s + a.tss, 0);

  // Kilometer & Höhenmeter tracker (Diese Woche / Dieser Monat / Dieses Jahr)
  const [nowMs] = useState(() => Date.now());
  const currentYear = new Date(nowMs).getFullYear();

  const volumeTotals = useMemo(() => {
    const now = new Date(nowMs);
    const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const dayOfWeek = now.getDay() === 0 ? 6 : now.getDay() - 1; // Mon = 0
    const startOfWeekDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
    const startOfWeek = startOfWeekDate.getTime();

    const makeBucket = () => ({ km: 0, elevM: 0, min: 0, count: 0 });
    const week = makeBucket();
    const month = makeBucket();
    const year = makeBucket();

    const parseMs = (a: RideActivity) => {
      if (a.isoDate) {
        const ms = Date.parse(`${a.isoDate}T12:00:00`);
        if (!Number.isNaN(ms)) return ms;
      }
      const p = a.date.split('.');
      if (p.length === 3) {
        const ms = Date.parse(`${p[2]}-${p[1]}-${p[0]}T12:00:00`);
        if (!Number.isNaN(ms)) return ms;
      }
      return 0;
    };

    activities.forEach((a) => {
      const ms = parseMs(a);
      if (ms >= startOfYear) {
        year.km += a.distanceKm;
        year.elevM += a.elevationM;
        year.min += a.durationMin;
        year.count += 1;
      }
      if (ms >= startOfMonth) {
        month.km += a.distanceKm;
        month.elevM += a.elevationM;
        month.min += a.durationMin;
        month.count += 1;
      }
      if (ms >= startOfWeek) {
        week.km += a.distanceKm;
        week.elevM += a.elevationM;
        week.min += a.durationMin;
        week.count += 1;
      }
    });

    return { week, month, year };
  }, [activities, nowMs]);

  // 8-Week Training Volume History (ISO calendar weeks Mon..Sun, oldest -> current week)
  const weekly8Data = useMemo(() => {
    const now = new Date(nowMs);
    const dayOfWeek = now.getDay() === 0 ? 6 : now.getDay() - 1; // Mon = 0
    const currentMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
    currentMonday.setHours(0, 0, 0, 0);

    const getIsoWeekNum = (d: Date): number => {
      const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
      const dn = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() + 4 - dn);
      const ys = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
      return Math.ceil(((dt.getTime() - ys.getTime()) / 86_400_000 + 1) / 7);
    };

    const parseLocalMs = (a: RideActivity): number => {
      if (a.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(a.isoDate)) {
        const [y, m, d] = a.isoDate.split('-').map(Number);
        return new Date(y, m - 1, d, 12, 0, 0).getTime();
      }
      const p = a.date.split('.');
      if (p.length === 3) {
        return new Date(Number(p[2]), Number(p[1]) - 1, Number(p[0]), 12, 0, 0).getTime();
      }
      return 0;
    };

    const weeks = Array.from({ length: 8 }, (_, idx) => {
      const offsetWeeks = 7 - idx;
      const start = new Date(currentMonday.getTime() - offsetWeeks * 7 * 86_400_000);
      const end = new Date(start.getTime() + 7 * 86_400_000);
      const kw = getIsoWeekNum(start);
      const ddMm = `${String(start.getDate()).padStart(2, '0')}.${String(start.getMonth() + 1).padStart(2, '0')}`;
      return {
        key: `${start.getFullYear()}-W${String(kw).padStart(2, '0')}`,
        label: offsetWeeks === 0 ? 'Aktuell' : `KW ${kw}`,
        startLabel: ddMm,
        startMs: start.getTime(),
        endMs: end.getTime(),
        isCurrent: offsetWeeks === 0,
        minutes: 0,
        hours: 0,
        tss: 0,
        elevM: 0,
        rides: 0,
      };
    });

    activities.forEach((a) => {
      const ms = parseLocalMs(a);
      if (!ms) return;
      for (const wk of weeks) {
        if (ms >= wk.startMs && ms < wk.endMs) {
          wk.minutes += a.durationMin || 0;
          wk.tss += a.tss || 0;
          wk.elevM += a.elevationM || 0;
          wk.rides += 1;
          break;
        }
      }
    });

    weeks.forEach((w) => {
      w.hours = Number((w.minutes / 60).toFixed(1));
      w.tss = Math.round(w.tss);
      w.elevM = Math.round(w.elevM);
    });

    const totalHours8w = Number((weeks.reduce((s, w) => s + w.minutes, 0) / 60).toFixed(1));
    const totalTss8w = weeks.reduce((s, w) => s + w.tss, 0);
    const totalElev8w = weeks.reduce((s, w) => s + w.elevM, 0);
    const totalRides8w = weeks.reduce((s, w) => s + w.rides, 0);

    const prev4Min = weeks.slice(0, 4).reduce((s, w) => s + w.minutes, 0) / 4;
    const last4Min = weeks.slice(4, 8).reduce((s, w) => s + w.minutes, 0) / 4;
    const hoursTrendPct =
      prev4Min > 15 ? Math.round(((last4Min - prev4Min) / prev4Min) * 100) : null;

    return {
      weeks,
      totalHours8w,
      totalTss8w,
      totalElev8w,
      totalRides8w,
      avgWeeklyHours: Number((totalHours8w / 8).toFixed(1)),
      hoursTrendPct,
    };
  }, [activities, nowMs]);

  // FTP history progression (from profile.ftpHistory, fallback to current FTP baseline)
  const ftpSeries = useMemo(() => {
    const raw = Array.isArray(profile.ftpHistory) ? profile.ftpHistory : [];
    const formatShort = (iso: string) => {
      const p = iso.split('-');
      return p.length === 3 ? `${p[2]}.${p[1]}.${p[0].slice(2)}` : iso;
    };
    const entries =
      raw.length > 0
        ? raw.map((e) => ({
            label: formatShort(e.isoDate || e.date),
            value: e.ftp,
            wkg: e.wkg || Number((e.ftp / Math.max(40, profile.weightKg)).toFixed(2)),
            source: e.source,
            date: e.isoDate || e.date,
          }))
        : [
            {
              label: 'Aktuell',
              value: profile.ftp,
              wkg: Number((profile.ftp / Math.max(40, profile.weightKg)).toFixed(2)),
              source: 'initial' as const,
              date: new Date(nowMs).toISOString().slice(0, 10),
            },
          ];
    return entries;
  }, [profile.ftpHistory, profile.ftp, profile.weightKg, nowMs]);

  // Keep WHOOP sparkline focused on recent 21 days even as the 365-day daily archive grows
  const recentWhoopWindow = useMemo(() => whoopHistory.slice(-21), [whoopHistory]);

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Dein Fortschritt & Historie</h1>
          <p className="page-subtitle">
            Auf einen Blick: Wirst du stärker? Kombiniert aus Watt pro Herzschlag, WHOOP-Körperwerten & allen Trainings.
          </p>
        </div>
      </header>

      {/* 1. SUPER SIMPLE PROGRESS HERO */}
      <section
        className="surface-card"
        style={{
          borderColor:
            progress.tier === 'up'
              ? 'rgba(34, 197, 94, 0.35)'
              : progress.tier === 'recover'
              ? 'rgba(245, 158, 11, 0.4)'
              : 'rgba(56, 189, 248, 0.32)',
          background:
            progress.tier === 'up'
              ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.09), rgba(15, 23, 42, 0.65))'
              : progress.tier === 'recover'
              ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.09), rgba(15, 23, 42, 0.65))'
              : 'linear-gradient(135deg, rgba(56, 189, 248, 0.08), rgba(15, 23, 42, 0.65))',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <span
            className={`tag ${
              progress.tier === 'up' ? 'tag-green' : progress.tier === 'recover' ? 'tag-amber' : 'tag-blue'
            }`}
            style={{ fontSize: 12, padding: '4px 10px' }}
          >
            {progress.tier === 'up' ? (
              <ArrowUpRight size={14} />
            ) : progress.tier === 'recover' ? (
              <ArrowDownRight size={14} />
            ) : (
              <ArrowRight size={14} />
            )}
            {progress.tier === 'up'
              ? 'Aufwärtstrend'
              : progress.tier === 'recover'
              ? 'Erholung empfohlen'
              : 'Stabiler Aufbau'}
          </span>
          <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Form-Score {formSummary.formScore}/100 · {activities.length} Einheiten ({totalHours} h · {totalTss} TSS)
          </span>
        </div>

        <h2 style={{ fontSize: 21, fontWeight: 700, margin: '2px 0 6px' }}>{progress.headline}</h2>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '0 0 18px', lineHeight: 1.5 }}>
          {progress.summary}
        </p>

        {/* 3 Crystal-Clear Progress Pillars */}
        <div className="grid-3">
          {/* Pillar 1: Motor Efficiency */}
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-tertiary)' }}>
              <Zap size={14} color="#38bdf8" />
              Motor-Effizienz (Watt / Puls)
            </div>
            <div className="mono" style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: '#38bdf8' }}>
              {progress.latestEf ? `${progress.latestEf}` : '–'}
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-tertiary)', marginLeft: 4 }}>
                W/bpm
              </span>
            </div>
            <div style={{ fontSize: 12, marginTop: 4, color: progress.efPctChange >= 0 ? '#4ade80' : '#f59e0b' }}>
              {progress.latestEf
                ? `${progress.efPctChange >= 0 ? `+${progress.efPctChange}` : progress.efPctChange} % ${progress.efSinceLabel}`
                : 'Nach 2 Fahrten mit Watt & Puls sichtbar'}
            </div>
          </div>

          {/* Pillar 2: Power & Coggan Level */}
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-tertiary)' }}>
              <Activity size={14} color="#a78bfa" />
              Leistung & Stufe
            </div>
            <div className="mono" style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: '#a78bfa' }}>
              {fitEval.ftpWkg}
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-tertiary)', marginLeft: 4 }}>
                W/kg
              </span>
            </div>
            <div style={{ fontSize: 12, marginTop: 4, color: 'var(--text-secondary)' }}>
              {fitEval.currentTier.name} ({profile.ftp} W)
              {fitEval.nextTier ? ` · +${fitEval.wattsNeededForNext} W bis ${fitEval.nextTier.name}` : ''}
            </div>
          </div>

          {/* Pillar 3: WHOOP Body Trend */}
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-tertiary)' }}>
              <HeartPulse size={14} color="#4ade80" />
              Körper-Trend (WHOOP 7T)
            </div>
            <div className="mono" style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: '#4ade80' }}>
              {progress.r7Rhr}
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-tertiary)', marginLeft: 4 }}>
                bpm RHR · {progress.r7Hrv} ms HRV
              </span>
            </div>
            <div style={{ fontSize: 12, marginTop: 4, color: 'var(--text-secondary)' }}>
              Ruhepuls {progress.rhrDiff <= 0 ? `${progress.rhrDiff}` : `+${progress.rhrDiff}`} bpm vs. Vorwoche · Ø Recovery{' '}
              {progress.avgRecovery} %
            </div>
          </div>
        </div>
      </section>

      {/* 1B. KILOMETER- & HÖHENMETER-BILANZ (WOCHE / MONAT / JAHR) */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div>
            <span className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Route size={15} color="#38bdf8" />
              Kilometer- & Höhenmeter-Bilanz
            </span>
            <div className="card-meta">
              Realistische Strassenphysik ({profile.weightKg} kg + 8 kg Velo, Grösse {profile.heightCm} cm) · inkl. aller FormBuilder-Fahrten
            </div>
          </div>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
            gap: 12,
          }}
        >
          {(
            [
              { label: 'Diese Woche', data: volumeTotals.week, accent: '#38bdf8' },
              { label: 'Dieser Monat', data: volumeTotals.month, accent: '#a78bfa' },
              { label: `Jahr ${currentYear}`, data: volumeTotals.year, accent: '#4ade80' },
            ] as const
          ).map((bucket) => (
            <div
              key={bucket.label}
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-tertiary)' }}>
                <span>{bucket.label}</span>
                <span className="mono">{bucket.data.count} {bucket.data.count === 1 ? 'Einheit' : 'Einheiten'}</span>
              </div>
              <div className="mono" style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: bucket.accent }}>
                {bucket.data.km.toFixed(1)}
                <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-tertiary)', marginLeft: 4 }}>km</span>
              </div>
              <div style={{ display: 'flex', gap: 12, marginTop: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Mountain size={12} color="#fbbf24" />
                  {Math.round(bucket.data.elevM)} hm
                </span>
                <span className="mono">
                  {(bucket.data.min / 60).toFixed(1)} h
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. ONE CLEAN SWITCHABLE TREND CHART */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <span className="card-title">Entwicklung im Zeitverlauf</span>
            <div className="card-meta">Wähle genau eine Ansicht — ohne Kurven-Salat</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${chartTab === 'weeks8' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setChartTab('weeks8')}
            >
              8-Wochen-Verlauf
            </button>
            <button
              type="button"
              className={`btn btn-sm ${chartTab === 'efficiency' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setChartTab('efficiency')}
            >
              Motor-Effizienz
            </button>
            <button
              type="button"
              className={`btn btn-sm ${chartTab === 'ftp' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setChartTab('ftp')}
            >
              FTP & Bestwerte
            </button>
            <button
              type="button"
              className={`btn btn-sm ${chartTab === 'pmc' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setChartTab('pmc')}
            >
              Fitness & Form (PMC)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${chartTab === 'whoop' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setChartTab('whoop')}
            >
              WHOOP (RHR & HRV)
            </button>
          </div>
        </div>

        {chartTab === 'weeks8' && (() => {
          const metricLabel =
            volumeMetric === 'hours' ? 'Stunden' : volumeMetric === 'tss' ? 'TSS' : 'Höhenmeter';
          const metricUnit =
            volumeMetric === 'hours' ? 'h' : volumeMetric === 'tss' ? 'TSS' : 'hm';
          const getVal = (w: (typeof weekly8Data.weeks)[number]) =>
            volumeMetric === 'hours' ? w.hours : volumeMetric === 'tss' ? w.tss : w.elevM;
          const targetHours = profile.weeklyGoalHours > 0 ? profile.weeklyGoalHours : 0;
          const rawMax = Math.max(
            ...weekly8Data.weeks.map(getVal),
            volumeMetric === 'hours' ? targetHours : 0,
            volumeMetric === 'hours' ? 2 : volumeMetric === 'tss' ? 100 : 500
          );
          const scaleMax = rawMax * 1.15;
          const targetLinePct =
            volumeMetric === 'hours' && targetHours > 0
              ? Math.min(96, Math.round((targetHours / scaleMax) * 100))
              : null;

          return (
            <div className="surface-card" style={{ background: 'rgba(255,255,255,0.02)' }}>
              <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div className="card-title">8-Wochen-Trainingsvolumen ({metricLabel})</div>
                  <div className="card-meta">
                    8 Wochen gesamt: {weekly8Data.totalHours8w} h · {weekly8Data.totalTss8w} TSS ·{' '}
                    {weekly8Data.totalElev8w.toLocaleString('de-CH')} hm ({weekly8Data.totalRides8w} Einheiten)
                    {weekly8Data.hoursTrendPct !== null && (
                      <span
                        style={{
                          marginLeft: 8,
                          color: weekly8Data.hoursTrendPct >= 0 ? '#4ade80' : '#f59e0b',
                          fontWeight: 600,
                        }}
                      >
                        {weekly8Data.hoursTrendPct >= 0 ? '+' : ''}
                        {weekly8Data.hoursTrendPct} % vs. Vor-4-Wochen
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {(
                    [
                      { id: 'hours', label: 'Stunden' },
                      { id: 'tss', label: 'TSS' },
                      { id: 'elev', label: 'Höhenmeter' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`btn btn-sm ${volumeMetric === m.id ? 'btn-accent' : 'btn-secondary'}`}
                      onClick={() => setVolumeMetric(m.id)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                style={{
                  position: 'relative',
                  height: 185,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
                  gap: 8,
                  alignItems: 'end',
                  paddingTop: 26,
                  paddingBottom: 4,
                }}
              >
                {targetLinePct !== null && (
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: `calc(${targetLinePct}% * 0.78 + 26px)`,
                      borderTop: '1px dashed rgba(252, 103, 25, 0.55)',
                      pointerEvents: 'none',
                      zIndex: 1,
                    }}
                  >
                    <span
                      className="mono"
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: -16,
                        fontSize: 10,
                        color: '#fb923c',
                        background: 'rgba(15, 23, 42, 0.85)',
                        padding: '1px 5px',
                        borderRadius: 4,
                      }}
                    >
                      Ziel {targetHours} h/W
                    </span>
                  </div>
                )}

                {weekly8Data.weeks.map((wk) => {
                  const val = getVal(wk);
                  const barHeightPct = val > 0 ? Math.max(6, Math.round((val / scaleMax) * 100)) : 2;
                  const formattedVal =
                    volumeMetric === 'hours'
                      ? `${val.toFixed(1)}`
                      : volumeMetric === 'elev' && val >= 1000
                      ? `${(val / 1000).toFixed(1)}k`
                      : `${val}`;

                  return (
                    <div
                      key={wk.key}
                      title={`${wk.label} (ab ${wk.startLabel}): ${wk.hours} h · ${wk.tss} TSS · ${wk.elevM} hm · ${wk.rides} Einheiten`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        height: '100%',
                        justifyContent: 'flex-end',
                        gap: 4,
                      }}
                    >
                      <span
                        className="mono"
                        style={{
                          fontSize: 10.5,
                          fontWeight: wk.isCurrent ? 700 : 500,
                          color: wk.isCurrent ? '#fb923c' : val > 0 ? 'var(--text-primary)' : 'var(--text-tertiary)',
                        }}
                      >
                        {val > 0 ? formattedVal : '–'}
                      </span>
                      <div
                        style={{
                          width: '100%',
                          maxWidth: 44,
                          height: '72%',
                          display: 'flex',
                          alignItems: 'flex-end',
                          justifyContent: 'center',
                        }}
                      >
                        <div
                          style={{
                            width: '100%',
                            height: `${barHeightPct}%`,
                            borderRadius: '6px 6px 3px 3px',
                            background: wk.isCurrent
                              ? 'linear-gradient(180deg, #fc6719, #ea580c)'
                              : val > 0
                              ? 'linear-gradient(180deg, rgba(56, 189, 248, 0.9), rgba(56, 189, 248, 0.45))'
                              : 'rgba(255, 255, 255, 0.06)',
                            border: wk.isCurrent
                              ? '1px solid rgba(251, 146, 60, 0.65)'
                              : '1px solid rgba(56, 189, 248, 0.22)',
                            transition: 'height 0.25s ease',
                          }}
                        />
                      </div>
                      <div style={{ textAlign: 'center', lineHeight: 1.15 }}>
                        <div
                          style={{
                            fontSize: 10.5,
                            fontWeight: wk.isCurrent ? 700 : 500,
                            color: wk.isCurrent ? '#fb923c' : 'var(--text-secondary)',
                          }}
                        >
                          {wk.label}
                        </div>
                        <div style={{ fontSize: 9.5, color: 'var(--text-tertiary)' }}>
                          {wk.rides > 0 ? `${wk.rides}×` : wk.startLabel}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginTop: 10,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border-subtle)',
                  fontSize: 11.5,
                  color: 'var(--text-tertiary)',
                }}
              >
                <span>
                  Ø letzte 8 Wochen: <strong className="mono" style={{ color: 'var(--text-primary)' }}>{weekly8Data.avgWeeklyHours} h/W</strong>
                </span>
                <span>
                  Einheit: <strong className="mono" style={{ color: 'var(--text-primary)' }}>{metricUnit}</strong> · Orange = laufende Woche
                </span>
              </div>
            </div>
          );
        })()}

        {chartTab === 'efficiency' && (
          <TrendChart
            title="Motor-Effizienz (Watt pro Herzschlag)"
            subtitle="Je höher der Wert, desto stärker & sparsamer arbeitet dein Herz bei gleicher Wattzahl"
            unit="W/bpm"
            color="#38bdf8"
            data={efficiencySeries}
          />
        )}

        {chartTab === 'ftp' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {ftpSeries.length >= 2 ? (
              <TrendChart
                title="FTP-Entwicklung"
                subtitle="Automatisch protokolliert bei Ramp-Test, 20-Min-Bestwert, Coach-Update oder Profil-Anpassung"
                unit="W"
                color="#fc6719"
                data={ftpSeries.map((e) => ({ label: e.label, value: e.value }))}
              />
            ) : (
              <div className="surface-card" style={{ background: 'rgba(255,255,255,0.02)' }}>
                <div className="card-header">
                  <div>
                    <div className="card-title">FTP-Entwicklung (Verlauf aktiv)</div>
                    <div className="card-meta">
                      Startwert erfasst — jede künftige FTP-Anpassung (Ramp-Test, 20-Min-Peak, Coach oder Setup) zeichnet automatisch deine Fortschrittskurve.
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: '#fc6719' }}>
                      {profile.ftp} W
                    </div>
                    <div className="card-meta mono">
                      {(profile.ftp / Math.max(40, profile.weightKg)).toFixed(2)} W/kg
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                gap: 10,
              }}
            >
              {(
                [
                  { label: '5 Sek (Sprint)', watts: profile.powerBests?.s5 ?? 0, color: '#f97316' },
                  { label: '1 Min (Anaerob)', watts: profile.powerBests?.m1 ?? 0, color: '#eab308' },
                  { label: '5 Min (VO2 Max)', watts: profile.powerBests?.m5 ?? 0, color: '#38bdf8' },
                  { label: 'FTP (Schwelle)', watts: profile.ftp, color: '#4ade80' },
                ] as const
              ).map((peak) => (
                <div
                  key={peak.label}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>{peak.label}</div>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: peak.color, marginTop: 4 }}>
                    {peak.watts > 0 ? `${peak.watts} W` : '–'}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                    {peak.watts > 0
                      ? `${(peak.watts / Math.max(40, profile.weightKg)).toFixed(2)} W/kg`
                      : 'Noch offen'}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
              5s-, 1m- und 5m-Bestwerte werden nach jeder FormBuilder-Fahrt automatisch aus deinen echten Watt-Sekundendaten aktualisiert.
            </div>
          </div>
        )}

        {chartTab === 'pmc' && <PmcChart series={pmcSeries} summary={formSummary} />}

        {chartTab === 'whoop' && (
          <div className="grid-2">
            <TrendChart
              title="Ruhepuls (RHR)"
              subtitle={`Letzte ${recentWhoopWindow.length} Tage · Tagesarchiv: ${whoopHistory.length} Tage`}
              unit="bpm"
              color="#22c55e"
              invertDeltaGood
              data={recentWhoopWindow.map((d) => ({ label: d.date, value: d.restingHr }))}
            />
            <TrendChart
              title="Herzfrequenzvariabilität (HRV)"
              subtitle={`Letzte ${recentWhoopWindow.length} Tage · Tagesarchiv: ${whoopHistory.length} Tage`}
              unit="ms"
              color="#38bdf8"
              data={recentWhoopWindow.map((d) => ({ label: d.date, value: d.hrvMs }))}
            />
          </div>
        )}
      </section>

      {/* 3. UNIFIED TRAINING HISTORY (FormBuilder + Strava + WHOOP Workouts) */}
      <section className="surface-card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <span className="card-title">Trainings-Historie (FormBuilder, Strava & WHOOP)</span>
            <div className="card-meta">
              Alle absolvierten Einheiten — inklusive Zwift, Outdoor, Langlauf & WHOOP-Workouts (ohne Duplikate)
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${historyFilter === 'all' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setHistoryFilter('all')}
            >
              Alle ({activities.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${historyFilter === 'formbuilder' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setHistoryFilter('formbuilder')}
            >
              FormBuilder ({fbCount})
            </button>
            {stravaCount > 0 && (
              <button
                type="button"
                className={`btn btn-sm ${historyFilter === 'strava' ? 'btn-accent' : 'btn-secondary'}`}
                onClick={() => setHistoryFilter('strava')}
              >
                Strava ({stravaCount})
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${historyFilter === 'whoop' ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setHistoryFilter('whoop')}
            >
              WHOOP ({whoopCount})
            </button>
          </div>
        </div>

        {stravaNotice && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              padding: '9px 12px',
              marginBottom: 10,
              borderRadius: 10,
              fontSize: 12.5,
              background:
                stravaNotice.kind === 'ok'
                  ? 'rgba(34, 197, 94, 0.12)'
                  : 'rgba(252, 76, 2, 0.12)',
              border:
                stravaNotice.kind === 'ok'
                  ? '1px solid rgba(34, 197, 94, 0.35)'
                  : '1px solid rgba(252, 76, 2, 0.35)',
              color: stravaNotice.kind === 'ok' ? '#86efac' : '#fdba74',
            }}
          >
            <span>{stravaNotice.text}</span>
            {!stravaLiveConnected && onOpenSettings && stravaNotice.kind === 'err' && (
              <button type="button" className="btn btn-strava btn-sm" onClick={onOpenSettings}>
                Zu Einstellungen
              </button>
            )}
          </div>
        )}

        <div className="list-stack">
          {filteredActivities.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-tertiary)', padding: '12px 4px' }}>
              Noch keine Einträge in dieser Ansicht.
            </div>
          ) : (
            filteredActivities.map((act) => {
              const isWhoopOnly = act.source === 'whoop';
              const isStravaImport = act.source === 'strava';
              const isExternal = isWhoopOnly || isStravaImport;
              const hasRealStravaId =
                act.stravaSynced && /^\d+$/.test(act.stravaActivityId || '');
              const hasPower = act.avgPower > 0;
              const hasEf = act.normalizedPower > 40 && act.avgHr > 60;
              const ef = hasEf
                ? Number((act.efficiencyFactor ?? act.normalizedPower / act.avgHr).toFixed(2))
                : null;
              return (
                <div key={act.id} className="list-row" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ minWidth: 210, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: 13.5 }}>{act.title}</span>
                      {isStravaImport ? (
                        <span
                          className="tag"
                          style={{
                            fontSize: 10.5,
                            background: 'rgba(252, 76, 2, 0.15)',
                            borderColor: 'rgba(252, 76, 2, 0.42)',
                            color: '#fdba74',
                          }}
                        >
                          Strava{act.sportName ? ` · ${act.sportName}` : ''}
                        </span>
                      ) : (
                        <span className={`tag ${isWhoopOnly ? 'tag-green' : 'tag-blue'}`} style={{ fontSize: 10.5 }}>
                          {isWhoopOnly ? `WHOOP${act.sportName ? ` · ${act.sportName}` : ''}` : 'FormBuilder'}
                        </span>
                      )}
                      {act.whoopStrain !== undefined && act.whoopStrain > 0 && (
                        <span className="tag tag-amber" style={{ fontSize: 10.5 }}>
                          Strain {act.whoopStrain}
                        </span>
                      )}
                      {act.intervalStars !== undefined && act.intervalMaxStars && act.intervalMaxStars > 0 && (
                        <span className="tag tag-amber mono" style={{ fontSize: 10.5 }}>
                          ★ {act.intervalStars}/{act.intervalMaxStars}
                        </span>
                      )}
                      {((act.hrGuardEvents && act.hrGuardEvents.length > 0) ||
                        (act.ergBiasMinPct !== undefined && act.ergBiasMinPct < 100)) && (() => {
                        const downCount = (act.hrGuardEvents ?? []).filter((e) => e.direction === 'down').length;
                        const minPct =
                          act.ergBiasMinPct ??
                          Math.min(...(act.hrGuardEvents ?? []).map((e) => e.toBiasPct), 100);
                        return (
                          <span
                            className="tag tag-amber mono"
                            style={{ fontSize: 10.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            title="Smart Z2 HF-Guard hat während dieser Fahrt die Ziel-Watt automatisch zum Pulsschutz angepasst"
                          >
                            <Shield size={11} />
                            HF-Guard: {downCount > 0 ? `${downCount}× gesenkt · ` : ''}min. {minPct} %
                          </span>
                        );
                      })()}
                      {act.rpe && (
                        <span className="tag tag-blue" style={{ fontSize: 10.5 }}>
                          Gefühl: {getRpeLabel(act.rpe)}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 3 }}>
                      {act.date} · {act.durationMin} min
                      {act.distanceKm > 0 ? ` · ${act.distanceKm} km` : ''}
                      {act.elevationM > 0 ? ` · ${act.elevationM} hm` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    {hasPower ? (
                      <div style={{ textAlign: 'right' }}>
                        <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                          Ø {act.avgPower} W
                          {act.normalizedPower > 0 && act.normalizedPower !== act.avgPower
                            ? ` (NP ${act.normalizedPower} W)`
                            : ''}
                          {act.avgHr > 0 ? ` · ${act.avgHr} bpm` : ''} · {act.tss} TSS
                        </div>
                        {ef !== null ? (
                          <div className="mono" style={{ fontSize: 11.5, color: '#38bdf8' }}>
                            Motor-Effizienz: {ef} W/bpm
                            {act.aerobicDecouplingPct !== undefined ? ` · Drift ${act.aerobicDecouplingPct}%` : ''}
                          </div>
                        ) : (
                          <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                            Echte Leistungsmesser-Daten
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ textAlign: 'right' }}>
                        <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                          {act.avgHr > 0
                            ? `Ø ${act.avgHr} bpm`
                            : isStravaImport
                            ? act.sportName || 'Strava Aktivität'
                            : 'WHOOP Aktivität'}
                          {act.maxHr && act.maxHr > 0 ? ` (Max ${act.maxHr})` : ''}
                        </div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                          Ohne Wattdaten · ~{act.tss} TSS
                        </div>
                      </div>
                    )}

                    {!activityFeedback[act.id] && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={loadingFeedbackId === act.id}
                        onClick={() => handleRequestFeedback(act)}
                        title="Einschätzung vom Gemini Coach für diese Einheit speichern"
                      >
                        <Sparkles size={13} color="#38bdf8" />
                        {loadingFeedbackId === act.id ? 'Analysiert...' : 'Coach-Fazit'}
                      </button>
                    )}

                    {isStravaImport && hasRealStravaId && (
                      <a
                        href={`https://www.strava.com/activities/${act.stravaActivityId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="tag tag-green"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          textDecoration: 'none',
                        }}
                        title="Auf Strava öffnen"
                      >
                        Strava
                        <ExternalLink size={11} />
                      </a>
                    )}

                    {!isExternal && (
                      <>
                        {hasRealStravaId ? (
                          <a
                            href={`https://www.strava.com/activities/${act.stravaActivityId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="tag tag-green"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              textDecoration: 'none',
                            }}
                            title="Auf Strava öffnen"
                          >
                            Strava ✓
                            <ExternalLink size={11} />
                          </a>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-strava btn-sm"
                            disabled={uploadingStravaId === act.id}
                            onClick={() => handleStravaUploadClick(act)}
                            title={
                              stravaLiveConnected
                                ? 'Direkt an dein Strava-Profil senden'
                                : 'Zuerst Strava in den Einstellungen verbinden'
                            }
                          >
                            <Share2 size={13} />
                            {uploadingStravaId === act.id ? 'Sendet...' : 'An Strava'}
                          </button>
                        )}
                        {onDownloadTcx && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={downloadingTcxId === act.id}
                            onClick={() => handleDownloadTcxClick(act)}
                            title="TCX-Datei herunterladen (für manuellen Strava/Garmin-Upload)"
                          >
                            <Download size={13} />
                            {downloadingTcxId === act.id ? '...' : 'TCX'}
                          </button>
                        )}
                      </>
                    )}

                    {!isExternal && onDeleteActivity && (
                      confirmDeleteId === act.id ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => {
                              onDeleteActivity(act.id);
                              setConfirmDeleteId(null);
                            }}
                          >
                            Löschen
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Abbrechen
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setConfirmDeleteId(act.id)}
                          title="Einheit aus der Historie entfernen"
                          aria-label="Einheit löschen"
                        >
                          <Trash2 size={13} color="var(--text-tertiary)" />
                        </button>
                      )
                    )}
                  </div>

                  {act.hrGuardEvents && act.hrGuardEvents.length > 0 && (() => {
                    const events = act.hrGuardEvents;
                    const downCount = events.filter((e) => e.direction === 'down').length;
                    const upCount = events.filter((e) => e.direction === 'up').length;
                    const minPct =
                      act.ergBiasMinPct ?? Math.min(...events.map((e) => e.toBiasPct), 100);
                    return (
                      <div
                        style={{
                          flexBasis: '100%',
                          marginTop: 4,
                          padding: '9px 12px',
                          borderRadius: 10,
                          background: 'rgba(245, 158, 11, 0.08)',
                          border: '1px solid rgba(245, 158, 11, 0.28)',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 8,
                          fontSize: 12,
                          lineHeight: 1.45,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <Shield size={14} color="#fbbf24" style={{ flexShrink: 0, marginTop: 2 }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ color: '#fcd34d', fontWeight: 600, marginBottom: 3 }}>
                            Smart HF-Guard Anpassungen: {downCount}× Watt gesenkt
                            {upCount > 0 ? ` · ${upCount}× wieder erhöht` : ''} (tiefster Stand: {minPct} %)
                          </div>
                          <div className="mono" style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11.5 }}>
                            {events.map((ev, idx) => (
                              <div key={`${ev.elapsedSec}-${idx}`}>
                                Min {Math.max(1, Math.round(ev.elapsedSec / 60))}
                                {ev.intervalName ? ` · ${ev.intervalName}` : ''}:{' '}
                                <strong style={{ color: ev.direction === 'down' ? '#fcd34d' : '#86efac' }}>
                                  {ev.fromWatts} W → {ev.toWatts} W ({ev.toBiasPct} %)
                                </strong>{' '}
                                bei {ev.hrBpm} bpm (Z2-Limit {ev.hrCeilingBpm})
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {activityFeedback[act.id] && (
                    <div
                      style={{
                        flexBasis: '100%',
                        marginTop: 4,
                        padding: '9px 12px',
                        borderRadius: 10,
                        background: 'rgba(56, 189, 248, 0.07)',
                        border: '1px solid rgba(56, 189, 248, 0.2)',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        fontSize: 12.5,
                        lineHeight: 1.45,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Sparkles size={14} color="#38bdf8" style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Coach-Fazit: </strong>
                        {activityFeedback[act.id]}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 3.5 COLLAPSIBLE PRO-ATHLETE GAMIFICATION (Level, XP, Streaks, Challenges & Badges) */}
      {gamification && (
        <section id="gamification-section" className="surface-card">
          <div className="card-header" style={{ marginBottom: showGamification ? 16 : 0, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <span className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Trophy size={16} color="#fbbf24" />
                Fahrer-Level, Streaks &amp; Monats-Challenges
              </span>
              <div className="card-meta mono">
                Level {gamification.level} ({gamification.title}) · {gamification.xp.toLocaleString('de-CH')} XP · Streak{' '}
                {gamification.weekStreak}W · {gamification.unlockedBadgesCount}/{gamification.badges.length} Badges
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowGamification((v) => !v)}
            >
              {showGamification ? 'Details ausblenden' : 'Details öffnen'}
            </button>
          </div>

          {showGamification && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Level & XP Progress */}
              <div
                style={{
                  padding: 14,
                  borderRadius: 12,
                  background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.1), var(--bg-surface-elevated))',
                  border: '1px solid rgba(251, 191, 36, 0.28)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: 'rgba(251, 191, 36, 0.18)',
                        border: '1px solid rgba(251, 191, 36, 0.45)',
                        display: 'grid',
                        placeItems: 'center',
                        color: '#fbbf24',
                      }}
                    >
                      <Award size={20} />
                    </div>
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>
                        Level {gamification.level} · {gamification.title}
                      </div>
                      <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {gamification.xp.toLocaleString('de-CH')} Form-XP · noch{' '}
                        {Math.max(0, gamification.xpForNextLevel - gamification.xpIntoLevel).toLocaleString('de-CH')} XP bis Level{' '}
                        {gamification.level + 1}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <span className="tag tag-amber mono">
                      ★ {gamification.totalStarsEarned} Sterne
                    </span>
                    <span className="tag tag-blue mono">
                      Streak {gamification.weekStreak}W
                    </span>
                    {gamification.whoopShieldActive && (
                      <span
                        className="tag tag-green"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        title={gamification.whoopShieldReason ?? 'WHOOP-Schutzschild aktiv'}
                      >
                        <Shield size={11} />
                        WHOOP-Schutzschild aktiv
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ height: 8, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${gamification.levelProgressPct}%`,
                      height: '100%',
                      borderRadius: 999,
                      background: 'linear-gradient(90deg, #f59e0b, #fde047)',
                    }}
                  />
                </div>
              </div>

              {/* Monthly Challenges */}
              <div>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
                  Monats-Challenges ({gamification.monthLabel})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                  {gamification.monthlyChallenges.map((ch) => (
                    <div
                      key={ch.id}
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: ch.completed ? 'rgba(34, 197, 94, 0.08)' : 'var(--bg-surface-elevated)',
                        border: ch.completed
                          ? '1px solid rgba(34, 197, 94, 0.35)'
                          : '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 13 }}>{ch.title}</strong>
                        <span
                          className="mono"
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: ch.completed ? '#4ade80' : '#fbbf24',
                          }}
                        >
                          {ch.completed ? '✓ Geschafft' : `${ch.pct} %`}
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>{ch.description}</div>
                      <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${ch.pct}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: ch.completed ? '#22c55e' : '#38bdf8',
                          }}
                        />
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {ch.current.toLocaleString('de-CH')} / {ch.target.toLocaleString('de-CH')} {ch.unit}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Performance Badges */}
              <div>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
                  Leistungs-Badges ({gamification.unlockedBadgesCount}/{gamification.badges.length})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: 10 }}>
                  {gamification.badges.map((b) => {
                    const accent =
                      b.tier === 'gold'
                        ? '#fbbf24'
                        : b.tier === 'emerald'
                        ? '#4ade80'
                        : b.tier === 'sky'
                        ? '#38bdf8'
                        : '#cbd5e1';
                    return (
                      <div
                        key={b.id}
                        style={{
                          padding: 11,
                          borderRadius: 10,
                          background: b.unlocked ? 'var(--bg-surface-elevated)' : 'rgba(255,255,255,0.015)',
                          border: b.unlocked ? `1px solid ${accent}55` : '1px solid var(--border-subtle)',
                          opacity: b.unlocked ? 1 : 0.52,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Star
                            size={13}
                            color={b.unlocked ? accent : 'var(--text-tertiary)'}
                            fill={b.unlocked ? accent : 'none'}
                          />
                          <strong style={{ fontSize: 12.5, color: b.unlocked ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                            {b.title}
                          </strong>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', lineHeight: 1.35 }}>
                          {b.description}
                        </div>
                        {b.meta && (
                          <div className="mono" style={{ fontSize: 10.5, color: b.unlocked ? accent : 'var(--text-tertiary)', marginTop: 2 }}>
                            {b.meta}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4. COLLAPSIBLE PRO DETAILS (Fitnessvergleich & Karvonen-HF-Zonen) */}
      <section className="surface-card">
        <div className="card-header" style={{ marginBottom: showProDetails ? 16 : 0 }}>
          <div>
            <span className="card-title">Fitnessvergleich (Coggan W/kg) & Karvonen-HF-Zonen</span>
            <div className="card-meta">
              Stufe {fitEval.currentTier.level}/7 ({fitEval.currentTier.name}) · Fahrertyp {fitEval.riderType}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowProDetails((v) => !v)}
          >
            {showProDetails ? 'Details ausblenden' : 'Details öffnen'}
          </button>
        </div>

        {showProDetails && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <FitnessProfileCard
              profile={profile}
              onUpdateProfile={onUpdateProfile}
              onAdoptTierGoal={onAdoptTierGoal}
            />

            <div>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
                Karvonen-Herzfrequenz-Zonen (Basis: WHOOP Ruhepuls {latestWhoopRhr} bpm · Max-HF {profile.maxHr} bpm)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
                {karvonenZones.map((z) => (
                  <div
                    key={z.zone}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--bg-surface-elevated)',
                      border: `1px solid ${z.color}44`,
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: z.color }}>{z.label}</div>
                    <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>
                      {z.minBpm}–{z.maxBpm} <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>bpm</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  );
};
