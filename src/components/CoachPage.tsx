import React, { useRef, useState } from 'react';
import { CalendarPlus, Play, Send, Sparkles } from 'lucide-react';
import { askGeminiCoach } from '../services/coach/geminiService';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import type {
  CoachMessage,
  FormSummary,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
  WhoopDayMetric,
} from '../types/cycling';
import { WorkoutBars } from './WorkoutBars';

interface CoachPageProps {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  formSummary: FormSummary;
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  messages: CoachMessage[];
  onAddMessage: (msg: CoachMessage) => void;
  onApplyWorkout: (workout: StructuredWorkout, startImmediately?: boolean) => void;
}

const QUICK_PROMPTS = [
  'Wie steht meine aktuelle Form für mein Saisonhighlight?',
  'Kann ich heute härter trainieren oder lieber ruhiger?',
  'Ich fühle mich heute etwas müde – passe meinen Plan an',
  'Erstelle mir ein intensives Berg- oder Over/Under-Workout',
];

export const CoachPage: React.FC<CoachPageProps> = ({
  profile,
  seasonPlan,
  events,
  formSummary,
  whoopHistory,
  activities,
  messages,
  onAddMessage,
  onApplyWorkout,
}) => {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const latestWhoop = whoopHistory[whoopHistory.length - 1];

  const handleSend = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || loading) return;

    const userMsg: CoachMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      timestamp: 'Jetzt',
      text: prompt,
    };
    onAddMessage(userMsg);
    if (!textOverride) setInput('');
    setLoading(true);

    try {
      const reply = await askGeminiCoach(prompt, [...messages, userMsg], {
        profile,
        seasonPlan,
        events,
        formSummary,
        latestWhoop,
        whoopHistory,
        recentActivities: activities,
      });

      onAddMessage({
        id: `a-${Date.now()}`,
        role: 'assistant',
        timestamp: 'Gerade eben',
        text: reply.text,
        readinessVerdict: reply.readinessVerdict,
        suggestedWorkout: reply.suggestedWorkout,
      });
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Gemini AI Coach</h1>
          <p className="page-subtitle">
            Trainingsplanung nach modernster Leistungsphysiologie — live gekoppelt an Whoop, FTP & Strava.
          </p>
        </div>
        <span className="tag tag-blue">
          <Sparkles size={13} />
          Vertex AI / Gemini bereit
        </span>
      </header>

      <div className="coach-layout">
        {/* Chat Panel */}
        <section className="chat-container" aria-label="Coach Chat">
          <div className="chat-messages">
            {messages.map((msg) => (
              <div key={msg.id} className={`chat-bubble ${msg.role}`}>
                <div className="chat-role">
                  <span>{msg.role === 'assistant' ? 'Gemini Radsport-Coach' : 'Du'}</span>
                  <span>·</span>
                  <span>{msg.timestamp}</span>
                  {msg.readinessVerdict && (
                    <span
                      className={`tag ${
                        msg.readinessVerdict === 'push'
                          ? 'tag-green'
                          : msg.readinessVerdict === 'recover'
                          ? 'tag-amber'
                          : 'tag-blue'
                      }`}
                    >
                      {msg.readinessVerdict === 'push'
                        ? 'Belastbar'
                        : msg.readinessVerdict === 'recover'
                        ? 'Regeneration'
                        : 'Konstant'}
                    </span>
                  )}
                </div>

                <div style={{ whiteSpace: 'pre-line' }}>{msg.text}</div>

                {msg.suggestedWorkout && (
                  <div
                    style={{
                      marginTop: 14,
                      padding: 14,
                      borderRadius: 12,
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-default)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        marginBottom: 6,
                      }}
                    >
                      <strong style={{ fontSize: 13.5 }}>{msg.suggestedWorkout.title}</strong>
                      <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {msg.suggestedWorkout.durationMin} min · {msg.suggestedWorkout.tss} TSS
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 8 }}>
                      {msg.suggestedWorkout.subtitle}
                    </div>
                    <WorkoutBars intervals={msg.suggestedWorkout.intervals} height={54} />

                    <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => onApplyWorkout(msg.suggestedWorkout!, false)}
                      >
                        <CalendarPlus size={14} />
                        In Plan übernehmen
                      </button>
                      <button
                        className="btn btn-accent btn-sm"
                        onClick={() => onApplyWorkout(msg.suggestedWorkout!, true)}
                      >
                        <Play size={14} />
                        Sofort im Cockpit starten
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="chat-bubble assistant" style={{ color: 'var(--text-secondary)' }}>
                Analysiere Whoop-Recovery, HRV & Trainingsbelastung...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="chat-prompts">
            {QUICK_PROMPTS.map((qp) => (
              <button key={qp} className="prompt-chip" onClick={() => handleSend(qp)}>
                {qp}
              </button>
            ))}
          </div>

          <form
            className="chat-input-bar"
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
          >
            <input
              id="input-coach-prompt"
              type="text"
              className="text-input"
              placeholder="Frag Gemini nach Plan-Anpassung, Intensität oder Trainingswoche..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button id="btn-coach-send" type="submit" className="btn btn-primary" disabled={loading || !input.trim()}>
              <Send size={15} />
              Senden
            </button>
          </form>
        </section>

        {/* Live Context Sidebar */}
        <aside className="surface-card">
          <div className="card-header">
            <span className="card-title">Live-Kontext für Gemini</span>
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 14 }}>
            Diese aktuellen Werte werden bei jeder Frage automatisch an deinen Coach übergeben:
          </p>

          <div className="list-stack">
            <div className="list-row" style={{ padding: '10px 12px' }}>
              <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>Form-Score (PMC)</span>
              <strong className="mono" style={{ color: '#38bdf8' }}>
                {formSummary.formScore}/100 (TSB {formSummary.tsb >= 0 ? `+${formSummary.tsb}` : formSummary.tsb})
              </strong>
            </div>
            <div className="list-row" style={{ padding: '10px 12px' }}>
              <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>Phase / Fokus</span>
              <strong style={{ fontSize: 12.5 }}>
                {PHASE_META[formSummary.currentPhase].label.split(' ')[0]} · {SEASON_FOCUS_META[seasonPlan.focus].short}
              </strong>
            </div>
            {formSummary.nextAEvent && (
              <div className="list-row" style={{ padding: '10px 12px' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>A-Highlight</span>
                <strong className="mono" style={{ fontSize: 12, color: '#4ade80' }}>
                  {formSummary.daysToNextAEvent} Tage
                </strong>
              </div>
            )}
            <div className="list-row" style={{ padding: '10px 12px' }}>
              <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>Whoop Recovery</span>
              <strong className="mono" style={{ color: '#4ade80' }}>
                {latestWhoop.recoveryPct} %
              </strong>
            </div>
            <div className="list-row" style={{ padding: '10px 12px' }}>
              <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>HRV / Ruhepuls</span>
              <strong className="mono">
                {latestWhoop.hrvMs} ms · {latestWhoop.restingHr} bpm
              </strong>
            </div>
            <div className="list-row" style={{ padding: '10px 12px' }}>
              <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>FTP / Gewicht</span>
              <strong className="mono">
                {profile.ftp} W · {(profile.ftp / profile.weightKg).toFixed(2)} W/kg
              </strong>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
};
