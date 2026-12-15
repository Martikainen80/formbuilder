import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Play,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { askGeminiCoach } from '../services/coach/geminiService';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import {
  isSpeechRecognitionSupported,
  speakCoachText,
  startVoiceListening,
  stopCoachSpeech,
} from '../services/voice/voiceService';
import type {
  CoachMessage,
  FormSummary,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
  WeeklyAvailability,
  WhoopDayMetric,
} from '../types/cycling';
import { WorkoutBars } from './WorkoutBars';

interface CoachPageProps {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  formSummary: FormSummary;
  weeklyAvailability: WeeklyAvailability;
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  messages: CoachMessage[];
  onAddMessage: (msg: CoachMessage) => void;
  onApplyWorkout: (workout: StructuredWorkout, startImmediately?: boolean) => void;
}

const QUICK_PROMPTS = [
  'Wie steht meine aktuelle Form und wie erreiche ich mein Saisonziel optimal?',
  'Wie werde ich bis zum Alpenbrevet deutlich stärker am Berg?',
  'Kann ich heute härter trainieren oder soll ich lieber regenerieren?',
  'Erstelle mir ein passendes Training für heute',
];

export const CoachPage: React.FC<CoachPageProps> = ({
  profile,
  seasonPlan,
  events,
  formSummary,
  weeklyAvailability,
  whoopHistory,
  activities,
  messages,
  onAddMessage,
  onApplyWorkout,
}) => {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [conversationMode, setConversationMode] = useState(false);
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<'ready' | 'live' | 'fallback'>('ready');
  const [aiErrorDetail, setAiErrorDetail] = useState<string | null>(null);

  const stopListenRef = useRef<(() => void) | null>(null);
  const conversationModeRef = useRef(false);
  conversationModeRef.current = conversationMode;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const latestWhoop = whoopHistory[whoopHistory.length - 1];
  const speechSupported = isSpeechRecognitionSupported();

  useEffect(() => {
    return () => {
      conversationModeRef.current = false;
      stopListenRef.current?.();
      stopCoachSpeech();
    };
  }, []);

  const beginListeningOnce = () => {
    stopCoachSpeech();
    setVoiceError(null);
    setListening(true);
    stopListenRef.current = startVoiceListening({
      onInterim: (partial) => setInput(partial),
      onFinal: (finalText) => {
        setListening(false);
        setInput('');
        handleSend(finalText);
      },
      onEnd: () => setListening(false),
      onError: (msg) => {
        setVoiceError(msg);
        setListening(false);
        setConversationMode(false);
      },
    });
  };

  const handleSend = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || loading) return;

    const userMsg: CoachMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      timestamp: 'Jetzt',
      text: prompt,
    };
    const nextHistory = [...messagesRef.current, userMsg];
    onAddMessage(userMsg);
    if (!textOverride) setInput('');
    setLoading(true);
    setVoiceError(null);

    try {
      const reply = await askGeminiCoach(prompt, nextHistory, {
        profile,
        seasonPlan,
        events,
        formSummary,
        weeklyAvailability,
        latestWhoop,
        whoopHistory,
        recentActivities: activities,
      });

      setAiStatus(reply.source === 'gemini-live' ? 'live' : 'fallback');
      setAiErrorDetail(reply.errorDetail ?? null);

      onAddMessage({
        id: `a-${Date.now()}`,
        role: 'assistant',
        timestamp: 'Gerade eben',
        text: reply.text,
        readinessVerdict: reply.readinessVerdict,
        suggestedWorkout: reply.suggestedWorkout,
      });

      if (voiceOutput || conversationModeRef.current) {
        speakCoachText(reply.text, () => {
          // In Hands-Free Conversation Mode, automatically listen again after Coach finishes speaking!
          if (conversationModeRef.current) {
            window.setTimeout(() => {
              if (conversationModeRef.current) {
                beginListeningOnce();
              }
            }, 350);
          }
        });
      }
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  const handleToggleVoiceInput = () => {
    if (listening) {
      stopListenRef.current?.();
      setListening(false);
      return;
    }
    beginListeningOnce();
  };

  const handleToggleConversationMode = () => {
    if (conversationMode) {
      setConversationMode(false);
      conversationModeRef.current = false;
      stopListenRef.current?.();
      stopCoachSpeech();
      setListening(false);
    } else {
      setVoiceOutput(true);
      setConversationMode(true);
      conversationModeRef.current = true;
      beginListeningOnce();
    }
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Gemini Voice Coach</h1>
          <p className="page-subtitle">
            Sprich ganz natürlich mit deinem KI-Radsporttrainer über Form, Saisonziele, Pacing, Ernährung & Training.
          </p>
        </div>
        <div className="header-actions">
          {speechSupported && (
            <button
              id="btn-coach-conversation-mode"
              className={`btn btn-sm ${conversationMode ? 'btn-danger' : 'btn-accent'}`}
              onClick={handleToggleConversationMode}
              title="Freisprech-Gesprächsmodus: Coach antwortet per Stimme und hört danach automatisch wieder zu"
            >
              {conversationMode ? <PhoneOff size={14} /> : <PhoneCall size={14} />}
              {conversationMode ? 'Gespräch beenden' : 'Gesprächs-Modus'}
            </button>
          )}
          <button
            id="btn-coach-voice-output"
            className={`btn btn-sm ${voiceOutput ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => {
              if (voiceOutput) stopCoachSpeech();
              setVoiceOutput((v) => !v);
            }}
          >
            {voiceOutput ? <Volume2 size={14} /> : <VolumeX size={14} />}
            Stimme: {voiceOutput ? 'AN' : 'AUS'}
          </button>
          <span className={`tag ${aiStatus === 'live' ? 'tag-green' : aiStatus === 'fallback' ? 'tag-amber' : 'tag-blue'}`}>
            <Sparkles size={13} />
            {aiStatus === 'live'
              ? 'Gemini 2.5 Live ✓'
              : aiStatus === 'fallback'
              ? 'Offline-Fallback'
              : 'Gemini 2.5 Flash'}
          </span>
        </div>
      </header>

      {aiErrorDetail && (
        <div className="notice-banner warn">
          <AlertTriangle size={17} color="#f59e0b" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Hinweis zur Firebase AI Logic Verbindung:</strong> {aiErrorDetail}
          </div>
        </div>
      )}

      {voiceError && <div className="notice-banner warn">{voiceError}</div>}

      <div className="coach-layout">
        {/* Chat Panel */}
        <section className="chat-container" aria-label="Coach Chat">
          <div className="chat-messages">
            {messages.map((msg) => (
              <div key={msg.id} className={`chat-bubble ${msg.role}`}>
                <div className="chat-role" style={{ justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>{msg.role === 'assistant' ? 'Dein Radsport-Coach' : 'Du'}</span>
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
                  {msg.role === 'assistant' && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 6px' }}
                      onClick={() => speakCoachText(msg.text)}
                      title="Antwort vorlesen"
                      aria-label="Antwort vorlesen"
                    >
                      <Volume2 size={13} />
                    </button>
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
                Coach denkt nach...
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
            {speechSupported && (
              <button
                id="btn-coach-mic"
                type="button"
                className={`btn ${listening ? 'btn-danger' : 'btn-secondary'}`}
                onClick={handleToggleVoiceInput}
                disabled={loading}
                title={listening ? 'Aufnahme stoppen' : 'Einmal sprechen'}
              >
                {listening ? <MicOff size={15} /> : <Mic size={15} />}
                {listening ? 'Höre zu...' : 'Sprechen'}
              </button>
            )}
            <input
              id="input-coach-prompt"
              type="text"
              className="text-input"
              placeholder={
                listening
                  ? 'Sprich jetzt ganz normal mit deinem Coach...'
                  : 'Frag deinen Coach alles über Form, Saisonziele, Pacing, Training...'
              }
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
            Dein Coach kennt automatisch deine komplette Form, Saisonziele & Verfügbarkeit:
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
