import React from 'react';
import type { FormSummary, PmcPoint } from '../types/cycling';

interface PmcChartProps {
  series: PmcPoint[];
  summary: FormSummary;
  compact?: boolean;
}

export const PmcChart: React.FC<PmcChartProps> = ({ series, summary, compact = false }) => {
  if (series.length < 2) return null;

  const W = 720;
  const H = compact ? 180 : 230;
  const padL = 34;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = series.flatMap((p) => [p.ctl, p.atl, p.tsb]);
  const minVal = Math.min(-25, Math.floor(Math.min(...allVals) - 8));
  const maxVal = Math.max(70, Math.ceil(Math.max(...allVals) + 10));
  const span = Math.max(1, maxVal - minVal);

  const toX = (idx: number) => padL + (idx / Math.max(1, series.length - 1)) * plotW;
  const toY = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;

  const todayIdx = series.findIndex((p) => p.isProjection) - 1;
  const safeTodayIdx = todayIdx >= 0 ? todayIdx : series.length - 1;

  const past = series.slice(0, safeTodayIdx + 1);
  const future = series.slice(safeTodayIdx);

  const buildPath = (pts: PmcPoint[], offsetIdx: number, getter: (p: PmcPoint) => number) =>
    pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(offsetIdx + i).toFixed(1)} ${toY(getter(p)).toFixed(1)}`)
      .join(' ');

  const zeroY = toY(0);
  const todayX = toX(safeTodayIdx);
  const lastX = toX(series.length - 1);

  return (
    <div className="surface-card">
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="card-title">Form-Analyse & Peak-Prognose (PMC)</div>
          <div className="card-meta">
            Links: letzte 42 Tage (echte Belastung) · Rechts gestrichelt: Prognose bis{' '}
            {summary.nextAEvent ? summary.nextAEvent.name : 'in 8 Wochen'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 3, background: '#38bdf8', borderRadius: 2 }} />
            <span style={{ color: 'var(--text-secondary)' }}>Fitness (CTL):</span>
            <strong className="mono">{summary.ctl}</strong>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 3, background: '#f59e0b', borderRadius: 2 }} />
            <span style={{ color: 'var(--text-secondary)' }}>Ermüdung (ATL):</span>
            <strong className="mono">{summary.atl}</strong>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 3, background: '#22c55e', borderRadius: 2 }} />
            <span style={{ color: 'var(--text-secondary)' }}>Form (TSB):</span>
            <strong className="mono" style={{ color: summary.tsb >= 0 ? '#4ade80' : '#fbbf24' }}>
              {summary.tsb >= 0 ? `+${summary.tsb}` : summary.tsb}
            </strong>
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: compact ? 180 : 230, display: 'block' }}
        role="img"
        aria-label="Performance Management Chart für Fitness, Ermüdung und Form"
      >
        {/* Optimal Peak TSB band (+5 to +20) */}
        <rect
          x={padL}
          y={toY(20)}
          width={plotW}
          height={Math.max(2, toY(5) - toY(20))}
          fill="rgba(34, 197, 94, 0.07)"
        />

        {/* Zero reference line */}
        <line
          x1={padL}
          y1={zeroY}
          x2={W - padR}
          y2={zeroY}
          stroke="rgba(255,255,255,0.14)"
          strokeDasharray="3 3"
          strokeWidth={1}
        />
        <text x={4} y={zeroY + 4} fill="#667085" fontSize={10} fontFamily="JetBrains Mono, monospace">
          0
        </text>
        <text x={4} y={toY(maxVal - 5) + 4} fill="#667085" fontSize={10} fontFamily="JetBrains Mono, monospace">
          {Math.round(maxVal - 5)}
        </text>
        <text x={4} y={toY(minVal + 5) + 4} fill="#667085" fontSize={10} fontFamily="JetBrains Mono, monospace">
          {Math.round(minVal + 5)}
        </text>

        {/* Today vertical line */}
        <line
          x1={todayX}
          y1={padT}
          x2={todayX}
          y2={H - padB}
          stroke="rgba(255,255,255,0.32)"
          strokeWidth={1.2}
          strokeDasharray="4 3"
        />
        <text
          x={todayX}
          y={12}
          textAnchor="middle"
          fill="#e5e7eb"
          fontSize={10}
          fontWeight={600}
          fontFamily="Inter, sans-serif"
        >
          Heute
        </text>

        {/* Event target vertical line */}
        {summary.nextAEvent && (
          <>
            <line
              x1={lastX}
              y1={padT}
              x2={lastX}
              y2={H - padB}
              stroke="#22c55e"
              strokeWidth={1.4}
              strokeDasharray="3 3"
            />
            <text
              x={lastX - 4}
              y={12}
              textAnchor="end"
              fill="#4ade80"
              fontSize={10}
              fontWeight={700}
              fontFamily="Inter, sans-serif"
            >
              Peak · {summary.nextAEvent.name.slice(0, 22)}
            </text>
          </>
        )}

        {/* Past curves (solid) */}
        <path d={buildPath(past, 0, (p) => p.atl)} fill="none" stroke="#f59e0b" strokeWidth={1.8} opacity={0.85} />
        <path d={buildPath(past, 0, (p) => p.ctl)} fill="none" stroke="#38bdf8" strokeWidth={2.4} />
        <path d={buildPath(past, 0, (p) => p.tsb)} fill="none" stroke="#22c55e" strokeWidth={1.8} />

        {/* Future projection curves (dashed) */}
        {future.length > 1 && (
          <>
            <path
              d={buildPath(future, safeTodayIdx, (p) => p.atl)}
              fill="none"
              stroke="#f59e0b"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              opacity={0.7}
            />
            <path
              d={buildPath(future, safeTodayIdx, (p) => p.ctl)}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={2.1}
              strokeDasharray="5 4"
              opacity={0.9}
            />
            <path
              d={buildPath(future, safeTodayIdx, (p) => p.tsb)}
              fill="none"
              stroke="#22c55e"
              strokeWidth={1.8}
              strokeDasharray="5 4"
              opacity={0.9}
            />
          </>
        )}

        {/* Today dots */}
        <circle cx={todayX} cy={toY(summary.ctl)} r={3.6} fill="#38bdf8" stroke="#0b0d10" strokeWidth={1.5} />
        <circle cx={todayX} cy={toY(summary.tsb)} r={3.6} fill="#22c55e" stroke="#0b0d10" strokeWidth={1.5} />

        {/* X-Axis Labels */}
        <text x={padL} y={H - 6} fill="#667085" fontSize={10} fontFamily="JetBrains Mono, monospace">
          {series[0]?.label}
        </text>
        <text x={todayX} y={H - 6} textAnchor="middle" fill="#98a2b3" fontSize={10} fontFamily="JetBrains Mono, monospace">
          {series[safeTodayIdx]?.label}
        </text>
        <text x={W - padR} y={H - 6} textAnchor="end" fill="#667085" fontSize={10} fontFamily="JetBrains Mono, monospace">
          {series[series.length - 1]?.label}
        </text>
      </svg>

      {summary.nextAEvent && summary.projectedEventCtl !== undefined && summary.projectedEventTsb !== undefined && (
        <div
          style={{
            marginTop: 12,
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 12.5,
          }}
        >
          <span style={{ color: 'var(--text-secondary)' }}>
            Prognose am Event-Tag (<strong>{summary.nextAEvent.name}</strong>):
          </span>
          <div style={{ display: 'flex', gap: 14 }} className="mono">
            <span>
              Ziel-Fitness <strong style={{ color: '#38bdf8' }}>CTL {summary.projectedEventCtl}</strong>
            </span>
            <span>
              Ziel-Form{' '}
              <strong style={{ color: '#4ade80' }}>
                TSB {summary.projectedEventTsb >= 0 ? `+${summary.projectedEventTsb}` : summary.projectedEventTsb}
              </strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
