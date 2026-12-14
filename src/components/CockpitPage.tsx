import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  BluetoothConnected,
  Download,
  Heart,
  Minus,
  Mountain,
  Pause,
  Play,
  Plus,
  Share2,
  SkipForward,
  Square,
  Upload,
  Zap,
} from 'lucide-react';
import { getPowerZone, VIRTUAL_ROUTES, ZONE_META } from '../data/mockData';
import { ftmsController, getBluetoothSupport } from '../services/bluetooth/ftms';
import {
  buildStravaTcx,
  downloadTcxFile,
  uploadActivityToStrava,
} from '../services/strava/activityExport';
import type { RecordedTrackpoint } from '../services/strava/activityExport';
import type {
  LiveTelemetry,
  RideActivity,
  RiderProfile,
  RoutePoint,
  StructuredWorkout,
  TrainerControlMode,
  VirtualRoute,
} from '../types/cycling';
import { getRoutePointAtDistance, Route3DMap } from './Route3DMap';
import { WorkoutBars } from './WorkoutBars';

interface CockpitPageProps {
  profile: RiderProfile;
  activeWorkout: StructuredWorkout;
  workouts: StructuredWorkout[];
  mapboxToken: string;
  trainerLabel: string;
  trainerConnected: boolean;
  onTrainerStateChange: (label: string, connected: boolean) => void;
  onSelectWorkout: (workout: StructuredWorkout) => void;
  onSaveActivity: (activity: RideActivity) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseSimpleGpx(xmlText: string, fileName: string): VirtualRoute | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const trkpts = Array.from(doc.querySelectorAll('trkpt'));
    if (trkpts.length < 2) return null;

    const step = Math.max(1, Math.floor(trkpts.length / 90));
    const sampled = trkpts.filter((_, idx) => idx % step === 0 || idx === trkpts.length - 1);
    const points: RoutePoint[] = [];
    let totalKm = 0;
    let elevGain = 0;
    let maxGrade = 0;

    const haversine = (lat1: number, lng1: number, lat2: number, lng2: number) => {
      const R = 6371;
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLng = ((lng2 - lng1) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) *
          Math.cos((lat2 * Math.PI) / 180) *
          Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    sampled.forEach((el, idx) => {
      const lat = parseFloat(el.getAttribute('lat') || '0');
      const lng = parseFloat(el.getAttribute('lon') || '0');
      const eleM = Math.round(parseFloat(el.querySelector('ele')?.textContent || '500'));
      if (idx === 0) {
        points.push({ lat, lng, eleM, distKm: 0, gradePct: 0 });
      } else {
        const prev = points[points.length - 1];
        const segKm = Math.max(0.02, haversine(prev.lat, prev.lng, lat, lng));
        totalKm += segKm;
        const dEle = eleM - prev.eleM;
        if (dEle > 0) elevGain += dEle;
        const gradePct = Number(Math.max(-12, Math.min(18, (dEle / (segKm * 1000)) * 100)).toFixed(1));
        if (gradePct > maxGrade) maxGrade = gradePct;
        points.push({ lat, lng, eleM, distKm: Number(totalKm.toFixed(2)), gradePct });
      }
    });

    const avgGradePct = Number(((elevGain / Math.max(100, totalKm * 1000)) * 100).toFixed(1));
    return {
      id: `gpx-${Date.now()}`,
      name: fileName.replace(/\.gpx$/i, ''),
      region: 'Importierte GPX-Strecke',
      distanceKm: Number(totalKm.toFixed(1)),
      elevationGainM: Math.round(elevGain),
      avgGradePct,
      maxGradePct: maxGrade,
      difficulty: avgGradePct > 6.5 ? 'HC-Pass' : avgGradePct > 3.5 ? 'Anspruchsvoll' : 'Moderat',
      points,
    };
  } catch {
    return null;
  }
}

export const CockpitPage: React.FC<CockpitPageProps> = ({
  profile,
  activeWorkout,
  workouts,
  mapboxToken,
  trainerLabel,
  trainerConnected,
  onTrainerStateChange,
  onSelectWorkout,
  onSaveActivity,
}) => {
  const btSupport = useMemo(() => getBluetoothSupport(), []);
  const [mode, setMode] = useState<TrainerControlMode>('erg');
  const [routes, setRoutes] = useState<VirtualRoute[]>(VIRTUAL_ROUTES);
  const [selectedRouteId, setSelectedRouteId] = useState<string>(VIRTUAL_ROUTES[0].id);
  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0],
    [routes, selectedRouteId]
  );

  const [isRunning, setIsRunning] = useState(false);
  const [isSimulator, setIsSimulator] = useState(true);
  const [hrSensorName, setHrSensorName] = useState<string | null>(null);
  const [ergBiasPct, setErgBiasPct] = useState(100);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [stravaUploading, setStravaUploading] = useState(false);
  const [lastSavedRide, setLastSavedRide] = useState<{ activity: RideActivity; tcx: string } | null>(null);

  const [telemetry, setTelemetry] = useState<LiveTelemetry>({
    powerWatts: 0,
    cadenceRpm: 0,
    speedKmh: 0,
    heartRateBpm: profile.restingHrBaseline + 38,
    distanceKm: 0,
    elevationGainM: 0,
    elapsedSec: 0,
    targetPowerWatts: Math.round(profile.ftp * (activeWorkout.intervals[0]?.targetFtpPct ?? 0.6)),
    currentGradePct: selectedRoute.points[0]?.gradePct ?? 5.0,
  });

  const trackpointsRef = useRef<RecordedTrackpoint[]>([]);
  const powerSumRef = useRef(0);
  const hrSumRef = useRef(0);
  const sampleCountRef = useRef(0);

  // Resolve current interval from elapsedSec
  const { currentIntervalIndex, currentInterval, intervalRemainingSec } = useMemo(() => {
    let acc = 0;
    for (let i = 0; i < activeWorkout.intervals.length; i++) {
      const iv = activeWorkout.intervals[i];
      if (telemetry.elapsedSec < acc + iv.durationSec) {
        return {
          currentIntervalIndex: i,
          currentInterval: iv,
          intervalRemainingSec: acc + iv.durationSec - telemetry.elapsedSec,
        };
      }
      acc += iv.durationSec;
    }
    const last = activeWorkout.intervals[activeWorkout.intervals.length - 1];
    return {
      currentIntervalIndex: activeWorkout.intervals.length - 1,
      currentInterval: last,
      intervalRemainingSec: 0,
    };
  }, [activeWorkout.intervals, telemetry.elapsedSec]);

  const targetWatts = Math.round(
    profile.ftp * (currentInterval?.targetFtpPct ?? 0.6) * (ergBiasPct / 100)
  );

  // Push ERG target power or SIM grade to real FTMS smart trainer
  useEffect(() => {
    if (!trainerConnected || isSimulator || !isRunning) return;
    if (mode === 'erg') {
      ftmsController.setTargetPower(targetWatts);
    } else {
      ftmsController.setSimulationGrade(telemetry.currentGradePct);
    }
  }, [trainerConnected, isSimulator, isRunning, mode, targetWatts, telemetry.currentGradePct]);

  // 1-second ride timer & realistic simulator physics
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setTelemetry((prev) => {
        const nextElapsed = prev.elapsedSec + 1;
        let power = prev.powerWatts;
        let cadence = prev.cadenceRpm;
        let hr = prev.heartRateBpm;
        let grade = prev.currentGradePct;

        if (mode === 'sim') {
          const rp = getRoutePointAtDistance(selectedRoute.points, prev.distanceKm);
          grade = rp.gradePct;
        }

        if (isSimulator) {
          const desiredPower =
            mode === 'erg'
              ? targetWatts
              : Math.round(profile.ftp * (0.72 + Math.max(0, grade) * 0.028));
          const jitter = Math.round((Math.random() - 0.5) * 8);
          power = Math.max(60, Math.round(prev.powerWatts * 0.65 + (desiredPower + jitter) * 0.35));
          cadence = Math.round(
            (mode === 'erg' ? currentInterval?.cadenceTarget ?? 90 : Math.max(68, 92 - grade * 2)) +
              (Math.random() - 0.5) * 4
          );
          const targetHr = Math.min(
            profile.maxHr - 4,
            Math.round(profile.restingHrBaseline + 55 + (power / profile.ftp) * 78)
          );
          hr = Math.round(prev.heartRateBpm * 0.92 + targetHr * 0.08);
        }

        // Physics speed estimate from power + grade + rider weight
        const slopeFactor = mode === 'sim' ? Math.max(0.28, 1 - grade * 0.062) : 1;
        const speedKmh =
          power > 15 ? Number(Math.max(7, Math.min(54, Math.cbrt(power) * 5.2 * slopeFactor)).toFixed(1)) : 0;
        const deltaKm = speedKmh / 3600;
        const nextDistKm = Number((prev.distanceKm + deltaKm).toFixed(3));
        const deltaEleM = mode === 'sim' && grade > 0 ? deltaKm * 1000 * (grade / 100) : 0;

        // Record trackpoint for Strava TCX export
        const rp =
          mode === 'sim' ? getRoutePointAtDistance(selectedRoute.points, nextDistKm) : undefined;
        trackpointsRef.current.push({
          timestampIso: new Date().toISOString(),
          powerWatts: power,
          cadenceRpm: cadence,
          heartRateBpm: hr,
          distanceM: nextDistKm * 1000,
          altitudeM: rp?.eleM ?? 500 + prev.elevationGainM,
          lat: rp?.lat,
          lng: rp?.lng,
        });
        powerSumRef.current += power;
        hrSumRef.current += hr;
        sampleCountRef.current += 1;

        return {
          powerWatts: power,
          cadenceRpm: cadence,
          speedKmh,
          heartRateBpm: hr,
          distanceKm: nextDistKm,
          elevationGainM: Number((prev.elevationGainM + deltaEleM).toFixed(1)),
          elapsedSec: nextElapsed,
          targetPowerWatts: targetWatts,
          currentGradePct: grade,
        };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isRunning, isSimulator, mode, targetWatts, currentInterval, profile, selectedRoute.points]);

  const handleConnectTrainer = async () => {
    setStatusMessage(null);
    try {
      const name = await ftmsController.connectTrainer(
        (sample) => {
          setTelemetry((prev) => ({
            ...prev,
            powerWatts: sample.powerWatts ?? prev.powerWatts,
            cadenceRpm: sample.cadenceRpm ?? prev.cadenceRpm,
            speedKmh: sample.speedKmh ?? prev.speedKmh,
            heartRateBpm: sample.heartRateBpm ?? prev.heartRateBpm,
          }));
        },
        () => {
          onTrainerStateChange('Getrennt', false);
          setStatusMessage('Bluetooth-Verbindung zur Rolle wurde getrennt.');
        }
      );
      setIsSimulator(false);
      onTrainerStateChange(name, true);
      setStatusMessage(`Verbunden mit ${name} (FTMS ERG & SIM bereit).`);
    } catch (err: any) {
      setStatusMessage(err?.message || 'Bluetooth-Kopplung abgebrochen.');
    }
  };

  const handleConnectHr = async () => {
    try {
      const name = await ftmsController.connectHeartRate((bpm) => {
        setTelemetry((prev) => ({ ...prev, heartRateBpm: bpm }));
      });
      setHrSensorName(name);
      setStatusMessage(`Herzfrequenz-Sensor verbunden: ${name}`);
    } catch (err: any) {
      setStatusMessage(err?.message || 'Herzfrequenz-Kopplung abgebrochen.');
    }
  };

  const handleSkipInterval = () => {
    let acc = 0;
    for (let i = 0; i <= currentIntervalIndex; i++) {
      acc += activeWorkout.intervals[i].durationSec;
    }
    setTelemetry((prev) => ({ ...prev, elapsedSec: acc }));
  };

  const handleFinishRide = () => {
    setIsRunning(false);
    const count = Math.max(1, sampleCountRef.current);
    const avgPower = Math.round(powerSumRef.current / count);
    const avgHr = Math.round(hrSumRef.current / count);
    const durationMin = Math.max(1, Math.round(telemetry.elapsedSec / 60));
    const intensity = avgPower / Math.max(1, profile.ftp);
    const tss = Math.max(1, Math.round(((telemetry.elapsedSec * avgPower * intensity) / (profile.ftp * 3600)) * 100));

    const title = mode === 'erg' ? activeWorkout.title : selectedRoute.name;
    const activity: RideActivity = {
      id: `act-${Date.now()}`,
      date: new Date().toLocaleDateString('de-CH'),
      title,
      mode,
      durationMin,
      distanceKm: Number(telemetry.distanceKm.toFixed(1)),
      elevationM: Math.round(telemetry.elevationGainM),
      avgPower,
      normalizedPower: Math.round(avgPower * 1.04),
      avgHr,
      tss,
      stravaSynced: false,
    };

    const tcx = buildStravaTcx(
      title,
      trackpointsRef.current,
      mode === 'sim' ? selectedRoute.points : undefined
    );
    onSaveActivity(activity);
    setLastSavedRide({ activity, tcx });
    setStatusMessage(`Fahrt "${title}" gespeichert (${durationMin} min · Ø ${avgPower} W · ${tss} TSS).`);
  };

  const handleSendToStrava = async () => {
    if (!lastSavedRide) return;
    setStravaUploading(true);
    try {
      const res = await uploadActivityToStrava(lastSavedRide.activity, lastSavedRide.tcx);
      const updated = {
        ...lastSavedRide.activity,
        stravaSynced: true,
        stravaActivityId: res.stravaActivityId,
      };
      onSaveActivity(updated);
      setLastSavedRide({ ...lastSavedRide, activity: updated });
      setStatusMessage(
        res.mode === 'live'
          ? 'Erfolgreich direkt an Strava übertragen!'
          : 'Strava-Sync im Demo-Modus bestätigt (für Live-Upload einfach Strava OAuth in den Einstellungen verbinden).'
      );
    } catch (err: any) {
      setStatusMessage(err?.message || 'Strava-Upload fehlgeschlagen.');
    } finally {
      setStravaUploading(false);
    }
  };

  const handleGpxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseSimpleGpx(text, file.name);
    if (parsed) {
      setRoutes((prev) => [parsed, ...prev]);
      setSelectedRouteId(parsed.id);
      setMode('sim');
      setStatusMessage(`GPX-Route "${parsed.name}" (${parsed.distanceKm} km, ${parsed.elevationGainM} hm) geladen.`);
    } else {
      setStatusMessage('Konnte GPX-Datei nicht lesen. Bitte gültige GPX-Track-Datei wählen.');
    }
  };

  const currentZone = getPowerZone(telemetry.powerWatts, profile.ftp);
  const zoneInfo = ZONE_META[currentZone];

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Live-Ride Cockpit</h1>
          <p className="page-subtitle">
            Direkte Bluetooth-FTMS-Steuerung für KICKR CORE & Tacx NEO — ERG-Intervalle oder 3D-Steigungsstrecke.
          </p>
        </div>

        <div className="cockpit-mode-tabs" role="tablist">
          <button
            id="tab-mode-erg"
            role="tab"
            aria-selected={mode === 'erg'}
            className={`cockpit-mode-tab ${mode === 'erg' ? 'active' : ''}`}
            onClick={() => setMode('erg')}
          >
            <Zap size={14} />
            ERG Workout
          </button>
          <button
            id="tab-mode-sim"
            role="tab"
            aria-selected={mode === 'sim'}
            className={`cockpit-mode-tab ${mode === 'sim' ? 'active' : ''}`}
            onClick={() => setMode('sim')}
          >
            <Mountain size={14} />
            3D-Strecke (SIM)
          </button>
        </div>
      </header>

      {/* iOS / Web Bluetooth Info Banner */}
      {!btSupport.supported && (
        <div className="notice-banner warn">
          <AlertTriangle size={18} color="#f59e0b" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Hinweis für iPhone / iPad & Browser:</strong> {btSupport.reason} Der eingebaute{' '}
            <strong>Trainer-Simulator</strong> ist aktiv, damit du ERG, 3D-Steigung und Strava-Export sofort testen
            kannst.
          </div>
        </div>
      )}

      {/* Trainer & Sensor Connection Bar */}
      <section className="cockpit-controls">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            id="btn-connect-trainer"
            className="btn btn-secondary btn-sm"
            onClick={handleConnectTrainer}
            disabled={!btSupport.supported}
          >
            {trainerConnected ? <BluetoothConnected size={15} color="#22c55e" /> : <Bluetooth size={15} />}
            {trainerConnected ? trainerLabel : 'KICKR / Tacx verbinden'}
          </button>

          <button
            id="btn-connect-hr"
            className="btn btn-secondary btn-sm"
            onClick={handleConnectHr}
            disabled={!btSupport.supported}
          >
            <Heart size={14} color={hrSensorName ? '#ef4444' : undefined} />
            {hrSensorName ? hrSensorName : 'Whoop / HF-Gurt'}
          </button>

          <button
            id="btn-toggle-sim"
            className={`btn btn-sm ${isSimulator ? 'btn-accent' : 'btn-ghost'}`}
            onClick={() => {
              setIsSimulator((v) => !v);
              onTrainerStateChange(!isSimulator ? 'Simulator aktiv' : 'Getrennt', false);
            }}
          >
            {isSimulator ? 'Simulator: AN' : 'Simulator: AUS'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {mode === 'erg' ? (
            <select
              aria-label="Workout wählen"
              className="text-input"
              style={{ width: 'auto', padding: '7px 10px', fontSize: 12.5 }}
              value={activeWorkout.id}
              onChange={(e) => {
                const found = workouts.find((w) => w.id === e.target.value);
                if (found) onSelectWorkout(found);
              }}
            >
              {workouts.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} ({w.durationMin}m)
                </option>
              ))}
            </select>
          ) : (
            <>
              <select
                aria-label="3D-Strecke wählen"
                className="text-input"
                style={{ width: 'auto', padding: '7px 10px', fontSize: 12.5 }}
                value={selectedRoute.id}
                onChange={(e) => {
                  setSelectedRouteId(e.target.value);
                  setTelemetry((p) => ({ ...p, distanceKm: 0, elevationGainM: 0 }));
                }}
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.distanceKm} km · {r.avgGradePct} %)
                  </option>
                ))}
              </select>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} />
                GPX laden
                <input type="file" accept=".gpx" onChange={handleGpxUpload} style={{ display: 'none' }} />
              </label>
            </>
          )}
        </div>
      </section>

      {statusMessage && <div className="notice-banner">{statusMessage}</div>}

      {/* Primary Live Telemetry */}
      <section className="telemetry-grid" aria-label="Live-Telemetrie">
        <div className="telemetry-tile primary">
          <div className="telemetry-label">
            <span>Leistung</span>
            <span className="tag" style={{ color: zoneInfo.color, borderColor: `${zoneInfo.color}44` }}>
              {zoneInfo.short}
            </span>
          </div>
          <div className="telemetry-value">
            {telemetry.powerWatts}
            <span className="kpi-unit">W</span>
          </div>
          <div className="telemetry-sub">
            <span className="mono">{(telemetry.powerWatts / profile.weightKg).toFixed(2)} W/kg</span>
            <span>{mode === 'erg' ? `Ziel ${targetWatts} W` : `SIM ${telemetry.currentGradePct.toFixed(1)} %`}</span>
          </div>
        </div>

        <div className="telemetry-tile">
          <div className="telemetry-label">
            <span>Herzfrequenz</span>
            <Heart size={14} color="#ef4444" />
          </div>
          <div className="telemetry-value">
            {telemetry.heartRateBpm}
            <span className="kpi-unit">bpm</span>
          </div>
          <div className="telemetry-sub">
            <span>{Math.round((telemetry.heartRateBpm / profile.maxHr) * 100)} % Max-HF</span>
            <span>Whoop / BLE</span>
          </div>
        </div>

        <div className="telemetry-tile">
          <div className="telemetry-label">
            <span>Trittfrequenz</span>
          </div>
          <div className="telemetry-value">
            {telemetry.cadenceRpm}
            <span className="kpi-unit">rpm</span>
          </div>
          <div className="telemetry-sub">
            <span>{mode === 'erg' ? `Ziel ${currentInterval?.cadenceTarget ?? 90} rpm` : 'Frei'}</span>
            <span className="mono">{telemetry.speedKmh.toFixed(1)} km/h</span>
          </div>
        </div>

        <div className="telemetry-tile">
          <div className="telemetry-label">
            <span>Zeit & Distanz</span>
          </div>
          <div className="telemetry-value">{formatDuration(telemetry.elapsedSec)}</div>
          <div className="telemetry-sub">
            <span className="mono">{telemetry.distanceKm.toFixed(2)} km</span>
            <span className="mono">{Math.round(telemetry.elevationGainM)} hm</span>
          </div>
        </div>
      </section>

      {/* Mode Stage: ERG Interval Graph OR 3D Route Map */}
      {mode === 'erg' ? (
        <section className="surface-card">
          <div className="card-header">
            <div>
              <div className="card-title">
                {activeWorkout.title} — {currentInterval?.name}
              </div>
              <div className="card-meta">
                {currentInterval?.coachCue || 'Gleichmässige Leistung halten – Rolle regelt Widerstand automatisch.'}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                {formatDuration(intervalRemainingSec)}
              </div>
              <div className="card-meta">Restzeit Intervall</div>
            </div>
          </div>

          <WorkoutBars
            intervals={activeWorkout.intervals}
            height={120}
            elapsedSec={telemetry.elapsedSec}
            activeIntervalIndex={currentIntervalIndex}
          />
        </section>
      ) : (
        <Route3DMap
          route={selectedRoute}
          currentDistanceKm={telemetry.distanceKm}
          currentGradePct={telemetry.currentGradePct}
          mapboxToken={mapboxToken}
        />
      )}

      {/* Playback & Strava Export Controls */}
      <section className="cockpit-controls">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            id="btn-ride-play-pause"
            className="btn btn-primary btn-lg"
            onClick={() => setIsRunning((r) => !r)}
          >
            {isRunning ? <Pause size={16} /> : <Play size={16} />}
            {isRunning ? 'Pause' : telemetry.elapsedSec > 0 ? 'Fortsetzen' : 'Fahrt starten'}
          </button>

          {mode === 'erg' && (
            <button className="btn btn-secondary" onClick={handleSkipInterval}>
              <SkipForward size={15} />
              Nächstes Intervall
            </button>
          )}

          {telemetry.elapsedSec > 0 && (
            <button id="btn-ride-finish" className="btn btn-danger" onClick={handleFinishRide}>
              <Square size={14} />
              Beenden & Speichern
            </button>
          )}
        </div>

        {mode === 'erg' && (
          <div className="bias-group">
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginRight: 4 }}>ERG-Intensität:</span>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setErgBiasPct((b) => Math.max(70, b - 5))}
              aria-label="Intensität minus 5 Prozent"
            >
              <Minus size={14} />
            </button>
            <span className="mono" style={{ minWidth: 46, textAlign: 'center', fontWeight: 700 }}>
              {ergBiasPct} %
            </span>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setErgBiasPct((b) => Math.min(130, b + 5))}
              aria-label="Intensität plus 5 Prozent"
            >
              <Plus size={14} />
            </button>
          </div>
        )}
      </section>

      {/* Post-Ride Strava & TCX Export Bar */}
      {lastSavedRide && (
        <section className="surface-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="card-title">Abgeschlossene Einheit: {lastSavedRide.activity.title}</div>
            <div className="card-meta">
              {lastSavedRide.activity.durationMin} min · Ø {lastSavedRide.activity.avgPower} W ·{' '}
              {lastSavedRide.activity.tss} TSS · {lastSavedRide.activity.distanceKm} km
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => downloadTcxFile(lastSavedRide.activity.title, lastSavedRide.tcx)}
            >
              <Download size={14} />
              TCX herunterladen
            </button>
            <button
              id="btn-send-strava"
              className="btn btn-strava btn-sm"
              onClick={handleSendToStrava}
              disabled={stravaUploading || lastSavedRide.activity.stravaSynced}
            >
              <Share2 size={14} />
              {lastSavedRide.activity.stravaSynced
                ? 'Auf Strava gesendet ✓'
                : stravaUploading
                ? 'Sende an Strava...'
                : 'Direkt an Strava senden'}
            </button>
          </div>
        </section>
      )}
    </>
  );
};
