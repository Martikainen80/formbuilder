import React from 'react';
import { ZONE_META } from '../data/mockData';
import type { WorkoutInterval } from '../types/cycling';

interface WorkoutBarsProps {
  intervals: WorkoutInterval[];
  height?: number;
  elapsedSec?: number;
  activeIntervalIndex?: number;
}

export const WorkoutBars: React.FC<WorkoutBarsProps> = ({
  intervals,
  height = 72,
  elapsedSec,
  activeIntervalIndex,
}) => {
  const totalSec = Math.max(
    1,
    intervals.reduce((acc, i) => acc + i.durationSec, 0)
  );
  const progressPct =
    elapsedSec !== undefined ? Math.min(100, Math.max(0, (elapsedSec / totalSec) * 100)) : null;

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <div className="workout-bars" style={{ height }}>
        {intervals.map((interval, idx) => {
          const widthPct = (interval.durationSec / totalSec) * 100;
          const isRamp =
            interval.startFtpPct !== undefined &&
            interval.endFtpPct !== undefined &&
            Math.abs(interval.startFtpPct - interval.endFtpPct) >= 0.03;
          const heightPct = Math.min(100, Math.max(22, (interval.targetFtpPct / 1.25) * 100));
          const startH = isRamp
            ? Math.min(100, Math.max(18, (interval.startFtpPct! / 1.25) * 100))
            : heightPct;
          const endH = isRamp
            ? Math.min(100, Math.max(18, (interval.endFtpPct! / 1.25) * 100))
            : heightPct;
          const color = ZONE_META[interval.zone].color;
          const isActive = activeIntervalIndex === idx;
          const isPast = activeIntervalIndex !== undefined && idx < activeIntervalIndex;
          const pctLabel = isRamp
            ? `${Math.round(interval.startFtpPct! * 100)} → ${Math.round(interval.endFtpPct! * 100)} % FTP`
            : `${Math.round(interval.targetFtpPct * 100)} % FTP`;

          return (
            <div
              key={interval.id}
              className="workout-bar"
              title={`${interval.name} · ${Math.round(interval.durationSec / 60)} min · ${pctLabel}`}
              style={{
                width: `${widthPct}%`,
                height: isRamp ? '100%' : `${heightPct}%`,
                backgroundColor: color,
                clipPath: isRamp
                  ? `polygon(0 ${100 - startH}%, 100% ${100 - endH}%, 100% 100%, 0 100%)`
                  : undefined,
                borderRadius: isRamp ? 0 : undefined,
                opacity: activeIntervalIndex === undefined ? 0.85 : isActive ? 1 : isPast ? 0.35 : 0.65,
                outline: !isRamp && isActive ? '1px solid rgba(255,255,255,0.65)' : 'none',
              }}
            />
          );
        })}
      </div>

      {progressPct !== null && (
        <div
          style={{
            position: 'absolute',
            top: 4,
            bottom: 0,
            left: `${progressPct}%`,
            width: 2,
            background: '#ffffff',
            borderRadius: 2,
            pointerEvents: 'none',
            boxShadow: '0 0 8px rgba(255,255,255,0.8)',
          }}
        />
      )}
    </div>
  );
};
