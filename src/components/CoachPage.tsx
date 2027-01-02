import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  askGeminiCoach,
  type CoachActionPayload,
  type CoachDraft,
  type CoachProposalEntry,
} from '../services/coach/geminiService';
import type { AiFtpEstimate } from '../services/fitness/aiFtpEngine';
import { formatMinutesLabel, MINUTE_OPTIONS_5M, WEEKDAYS } from '../services/fitness/planGenerator';
import { PHASE_META, SEASON_FOCUS_META } from '../services/fitness/pmcEngine';
import {
  isSpeechRecognitionSupported,
  speakCoachText,
  startVoiceListening,
  stopCoachSpeech,
  unlockCoachAudio,
} from '../services/voice/voiceService';
import type {
  CoachActionSummary,
  CoachMemoryNote,
  CoachMessage,
  FormSummary,
  PlannedWeek,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
  WeekdayKey,
  WeeklyAvailability,
  WeeklyFocusGoal,
  WhoopDayMetric,
} from '../types/cycling';
import { WorkoutBars } from './WorkoutBars';

interface CoachPageProps {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  formSummary: FormSummary;
  aiFtp?: AiFtpEstimate;
  weeklyAvailability: WeeklyAvailability;
  defaultAvailability: WeeklyAvailability;
  plannedWeeks: PlannedWeek[];
  weeklyFocus: WeeklyFocusGoal;
  coachMemory: CoachMemoryNote[];
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  messages: CoachMessage[];
  gamificationHint?: string | null;
  initialDraft?: CoachDraft | null;
  onClearInitialDraft?: () => void;
  pendingProposals: Record<string, CoachProposalEntry>;
  onSetPendingProposals: React.Dispatch<React.SetStateAction<Record<string, CoachProposalEntry>>>;
  onAddMessage: (msg: CoachMessage) => void;
  onResetChat: () => void;
  onApplyWorkout: (workout: StructuredWorkout, startImmediately?: boolean) => void;
  onExecuteCoachActions: (actions: CoachActionPayload[]) => CoachActionSummary[];
  onUpdateCurrentWeekDay: (day: WeekdayKey, minutes: number) => void;
  onAddMemoryNote: (text: string, category: CoachMemoryNote['category'], source?: 'coach' | 'user') => void;
  onDeleteMemoryNote: (id: string) => void;
  onRefreshExternalActivities?: (force?: boolean) => Promise<RideActivity[] | null>;
}

const QUICK_PROMPTS = [
  'Wie fit bin ich heute für mein Training?',
  'Stimmt meine FTP noch (AI-eFTP Check)?',
  'Was ist diese Woche mein Fokus und passen meine geplanten Einheiten?',
  'Erstelle mir ein passendes Training für heute',
];

const MEMORY_CATEGORY_LABEL: Record<CoachMemoryNote['category'], string> = {
  preference: 'Vorliebe',
  health: 'Gesundheit',
  goal: 'Ziel',
  feedback: 'Feedback',
  schedule: 'Zeitplan',
};

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const FormattedChatText: React.FC<{ text: string; muted?: boolean }> = ({ text, muted }) => {
  const lines = text.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, color: muted ? 'var(--text-secondary)' : undefined }}>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} style={{ height: 4 }} />;
        const bulletMatch = trimmed.match(/^([-*•])\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={i} style={{ display: 'flex', gap: 7, paddingLeft: 2 }}>
              <span style={{ color: '#38bdf8', fontWeight: 700 }}>•</span>
              <span>{renderInlineBold(bulletMatch[2])}</span>
            </div>
          );
        }
        return <div key={i}>{renderInlineBold(line)}</div>;
      })}
    </div>
  );
};

export const CoachPage: React.FC<CoachPageProps> = ({
  profile,
  seasonPlan,
  events,
  formSummary,
  aiFtp,
  weeklyAvailability,
  defaultAvailability,
  plannedWeeks,
  weeklyFocus,
  coachMemory,
  whoopHistory,
  activities,
  messages,
  gamificationHint,
  initialDraft,
  onClearInitialDraft,
  pendingProposals,
  onSetPendingProposals,
  onAddMessage,
  onResetChat,
  onApplyWorkout,
  onExecuteCoachActions,
  onUpdateCurrentWeekDay,
  onAddMemoryNote,
  onDeleteMemoryNote,
  onRefreshExternalActivities,
}) => {
  const [input, setInput] = useState(
    initialDraft && !initialDraft.autoSend ? initialDraft.text : ''
  );
  const [loading, setLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [listening, setListening] = useState(false);
  const [conversationMode, setConversationMode] = useState(false);
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<'ready' | 'live' | 'fallback'>('ready');
  const [aiErrorDetail, setAiErrorDetail] = useState<string | null>(null);
  const [showWeekEditor, setShowWeekEditor] = useState(false);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [newMemoryText, setNewMemoryText] = useState('');
  const [appliedWorkoutIds, setAppliedWorkoutIds] = useState<Record<string, boolean>>({});
  const [weekSavedFlash, setWeekSavedFlash] = useState<string | null>(null);

  const describeProposedAction = (act: CoachActionPayload): string => {
    const todayKey = (['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const)[new Date().getDay()];
    if (act.type === 'adjust_workout_intensity' && typeof act.deltaPct === 'number') {
      const targetDay = act.day ?? todayKey;
      const week0 = plannedWeeks[0];
      const wo =
        week0?.workouts.find((w) => w.scheduledDay === targetDay) ??
        week0?.workouts.find((w) => !w.completed) ??
        week0?.workouts[0];
      const sign = act.deltaPct > 0 ? `+${Math.round(act.deltaPct)}` : `${Math.round(act.deltaPct)}`;
      return wo
        ? `${wo.scheduledDay ?? 'Heute'} · «${wo.title}» (${wo.durationMin} min) — Ziel-Watt um ${sign} % anpassen`
        : `Heutiges Training — Ziel-Watt um ${sign} % anpassen`;
    }
    if (act.type === 'set_workout_duration' && typeof act.durationMin === 'number') {
      const targetDay = act.day ?? todayKey;
      const week0 = plannedWeeks[0];
      const wo = week0?.workouts.find((w) => w.scheduledDay === targetDay);
      const mins = Math.max(20, Math.min(240, Math.round(act.durationMin / 5) * 5));
      return wo
        ? `${targetDay} · «${wo.title}» — Dauer von ${wo.durationMin} min auf ${mins} min anpassen`
        : `${targetDay}: Trainingsdauer auf ${mins} min setzen`;
    }
    if (act.type === 'update_ftp') {
      const nextFtp =
        typeof act.newFtpWatts === 'number'
          ? Math.round(act.newFtpWatts)
          : typeof act.deltaPct === 'number'
          ? Math.round(profile.ftp * (1 + act.deltaPct / 100))
          : profile.ftp;
      return `Profil-FTP anpassen: ${profile.ftp} W → ${nextFtp} W`;
    }
    if (act.type === 'update_week_availability' && act.changes) {
      const parts = Object.entries(act.changes).map(([d, m]) => `${d} ${m === 0 ? 'Ruhe' : `${m}m`}`);
      return `${(act.weekIndex ?? 0) === 0 ? 'Diese Woche' : `Woche ${(act.weekIndex ?? 0) + 1}`} anpassen (${parts.join(', ')})`;
    }
    if (act.type === 'update_default_availability' && act.changes) {
      const parts = Object.entries(act.changes).map(([d, m]) => `${d} ${m === 0 ? 'Ruhe' : `${m}m`}`);
      return `Standard-Woche anpassen (${parts.join(', ')})`;
    }
    if (act.type === 'update_weekly_focus' && act.focusTitle) {
      return `Wochenfokus ändern: «${act.focusTitle}»`;
    }
    return 'Trainingsplan anpassen';
  };

  const stopListenRef = useRef<(() => void) | null>(null);
  const conversationModeRef = useRef(false);
  const messagesRef = useRef(messages);
  const messagesBoxRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const handleSendRef = useRef<(textOverride?: string) => Promise<void>>(async () => {});
  const lastAutoSentDraftRef = useRef<string | null>(null);
  const weekFlashTimerRef = useRef<number | null>(null);

  const scrollChatToBottom = (smooth = true) => {
    const box = messagesBoxRef.current;
    if (!box) return;
    box.scrollTo({
      top: box.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  };

  useEffect(() => {
    conversationModeRef.current = conversationMode;
    messagesRef.current = messages;
  }, [conversationMode, messages]);

  // Keep inner chat scrolled smoothly without jumping the outer page on mobile
  useEffect(() => {
    scrollChatToBottom(true);
  }, [messages.length, loading]);

  useEffect(() => {
    if (streamingText) {
      scrollChatToBottom(false);
    }
  }, [streamingText]);

  // Auto-grow textarea smoothly (1 to 5 lines)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(132, el.scrollHeight)}px`;
  }, [input]);

  const latestWhoop = whoopHistory[whoopHistory.length - 1] ?? {
    date: '–',
    recoveryPct: 0,
    hrvMs: 0,
    restingHr: profile.restingHrBaseline,
    sleepPerfPct: 0,
    strain: 0,
  };
  const speechSupported = isSpeechRecognitionSupported();
  const currentWeek = plannedWeeks[0];

  useEffect(() => {
    return () => {
      conversationModeRef.current = false;
      stopListenRef.current?.();
      stopCoachSpeech();
      if (weekFlashTimerRef.current) {
        window.clearTimeout(weekFlashTimerRef.current);
      }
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

    const nowStamp = new Date().toLocaleString('de-CH', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

    const userMsg: CoachMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      timestamp: nowStamp,
      text: prompt,
    };
    const nextHistory = [...messagesRef.current, userMsg];
    onAddMessage(userMsg);
    if (!textOverride) setInput('');
    if (voiceOutput) unlockCoachAudio();
    setLoading(true);
    setStreamingText('');
    setVoiceError(null);

    try {
      let freshActivities = activities;
      if (onRefreshExternalActivities) {
        try {
          const synced = await onRefreshExternalActivities(false);
          if (synced && synced.length > 0) {
            freshActivities = synced;
          }
        } catch {
          // Never block the Coach response if an external sync times out
        }
      }

      const reply = await askGeminiCoach(
        prompt,
        nextHistory,
        {
          profile,
          seasonPlan,
          events,
          formSummary,
          weeklyAvailability,
          defaultAvailability,
          plannedWeeks,
          weeklyFocus,
          coachMemory,
          latestWhoop,
          whoopHistory,
          recentActivities: freshActivities,
          gamificationHint,
        },
        (partialText) => {
          setStreamingText(partialText);
          scrollChatToBottom(false);
        }
      );

      setAiStatus(reply.source === 'gemini-live' ? 'live' : 'fallback');
      setAiErrorDetail(reply.errorDetail ?? null);

      const allActions = reply.actions ?? [];
      const autoMemoryActions = allActions.filter((a) => a.type === 'add_memory');
      const proposalActions = allActions.filter((a) => a.type !== 'add_memory');

      const appliedActions =
        autoMemoryActions.length > 0 ? onExecuteCoachActions(autoMemoryActions) : [];

      const replyStamp = new Date().toLocaleString('de-CH', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });

      const msgId = `a-${Date.now()}`;
      const assistantMsg: CoachMessage = {
        id: msgId,
        role: 'assistant',
        timestamp: replyStamp,
        text: reply.text,
      };
      if (reply.readinessVerdict) assistantMsg.readinessVerdict = reply.readinessVerdict;
      if (reply.suggestedWorkout) assistantMsg.suggestedWorkout = reply.suggestedWorkout;
      if (appliedActions.length > 0) assistantMsg.appliedActions = appliedActions;

      if (proposalActions.length > 0) {
        onSetPendingProposals((prev) => ({
          ...prev,
          [msgId]: {
            actions: proposalActions,
            previews: proposalActions.map(describeProposedAction),
            status: 'pending',
          },
        }));
      }

      onAddMessage(assistantMsg);

      if (voiceOutput || conversationModeRef.current) {
        speakCoachText(reply.text, () => {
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
      setStreamingText('');
      setTimeout(() => scrollChatToBottom(true), 60);
    }
  };

  useEffect(() => {
    handleSendRef.current = handleSend;
  });

  useEffect(() => {
    if (initialDraft && initialDraft.text.trim().length > 0) {
      const draftText = initialDraft.text;
      const shouldAutoSend = Boolean(initialDraft.autoSend);
      const timer = window.setTimeout(() => {
        onClearInitialDraft?.();
        if (shouldAutoSend) {
          if (lastAutoSentDraftRef.current === draftText) return;
          lastAutoSentDraftRef.current = draftText;
          void handleSendRef.current(draftText);
          window.setTimeout(() => {
            if (lastAutoSentDraftRef.current === draftText) {
              lastAutoSentDraftRef.current = null;
            }
          }, 2500);
        } else {
          setInput(draftText);
          if (typeof window !== 'undefined' && window.innerWidth > 980) {
            textareaRef.current?.focus();
          }
        }
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [initialDraft, onClearInitialDraft]);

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

  const handleAddManualMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newMemoryText.trim();
    if (!cleaned) return;
    onAddMemoryNote(cleaned, 'preference', 'user');
    setNewMemoryText('');
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Gemini Voice Coach</h1>
          <p className="page-subtitle">
            Dein persönlicher Profi-Coach mit klarem Wochenfokus, Langzeit-Gedächtnis & direkter Plan-Steuerung.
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
              ? 'Gemini 3.8 Live ✓'
              : aiStatus === 'fallback'
              ? 'Offline-Fallback'
              : 'Gemini 3.8'}
          </span>
        </div>
      </header>

      {/* Locked Weekly Focus Card (compact on mobile, expandable anytime) */}
      <section
        className="surface-card"
        style={{
          marginBottom: 12,
          padding: focusExpanded ? undefined : '10px 14px',
          borderColor: 'rgba(56, 189, 248, 0.32)',
          background: 'linear-gradient(135deg, rgba(14, 165, 233, 0.08), rgba(15, 23, 42, 0.6))',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: focusExpanded ? 'flex-start' : 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: focusExpanded ? 6 : 0 }}>
              <span className="tag tag-blue" style={{ fontSize: 11 }}>
                <Target size={11} /> {weeklyFocus.weekKey}
              </span>
              {!focusExpanded && (
                <strong style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>{weeklyFocus.title}</strong>
              )}
              {focusExpanded && (
                <span className="tag tag-green">
                  <Lock size={11} /> Fokus stabil
                </span>
              )}
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {currentWeek?.totalTss ?? weeklyFocus.targetTss} TSS ·{' '}
                {currentWeek ? `${(currentWeek.totalMin / 60).toFixed(1)} h` : `${seasonPlan.baselineWeeklyHours} h`}
              </span>
            </div>

            {focusExpanded && (
              <>
                <h2 style={{ fontSize: 16.5, fontWeight: 700, margin: '2px 0 4px' }}>{weeklyFocus.title}</h2>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
                  {weeklyFocus.objective}
                </p>
                {weeklyFocus.keySessions.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                    {weeklyFocus.keySessions.map((ks) => (
                      <span
                        key={ks}
                        style={{
                          fontSize: 11.5,
                          padding: '3px 9px',
                          borderRadius: 999,
                          background: 'rgba(255,255,255,0.06)',
                          border: '1px solid var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        ★ {ks}
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '4px 8px', fontSize: 11.5 }}
              onClick={() => setFocusExpanded((v) => !v)}
            >
              {focusExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              {focusExpanded ? 'Kompakt' : 'Details'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '4px 9px', fontSize: 11.5 }}
              onClick={() => {
                setShowWeekEditor((v) => !v);
                if (!showWeekEditor) setFocusExpanded(true);
              }}
            >
              <CalendarClock size={13} />
              {showWeekEditor ? 'Tage ausblenden' : 'Tage anpassen'}
            </button>
          </div>
        </div>

        {showWeekEditor && (() => {
          const jsDay = new Date().getDay();
          const todayOrder = jsDay === 0 ? 6 : jsDay - 1; // Mo=0 .. So=6
          const completedDays = new Set<string>(
            (currentWeek?.workouts ?? [])
              .filter((w) => w.completed && w.scheduledDay)
              .map((w) => w.scheduledDay!)
          );
          return (
            <div
              style={{
                marginTop: 14,
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 8,
                }}
              >
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Stelle deine verfügbaren Minuten für <strong>diese Woche</strong> ein (0 = Ruhetag). Vergangene oder
                  erledigte Tage bleiben geschützt:
                </div>
                {weekSavedFlash && (
                  <span className="tag tag-green" style={{ fontSize: 11 }}>
                    <CheckCircle2 size={11} /> {weekSavedFlash}
                  </span>
                )}
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(84px, 1fr))',
                  gap: 6,
                }}
              >
                {WEEKDAYS.map((day, idx) => {
                  const mins = weeklyAvailability[day] ?? 0;
                  const isPast = idx < todayOrder;
                  const isCompleted = completedDays.has(day);
                  const isToday = idx === todayOrder;
                  const locked = isPast || isCompleted;
                  return (
                    <div
                      key={day}
                      style={{
                        background: locked ? 'rgba(255,255,255,0.02)' : 'var(--bg-canvas)',
                        border: isToday
                          ? '1px solid rgba(56, 189, 248, 0.45)'
                          : '1px solid var(--border-subtle)',
                        borderRadius: 10,
                        padding: '8px 6px',
                        textAlign: 'center',
                        opacity: locked ? 0.65 : 1,
                      }}
                    >
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          marginBottom: 4,
                          display: 'flex',
                          justifyContent: 'center',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <span>{day}</span>
                        {isCompleted ? (
                          <span style={{ fontSize: 10, color: '#4ade80' }}>✓</span>
                        ) : isPast ? (
                          <span style={{ fontSize: 9.5, color: 'var(--text-tertiary)' }}>Vorbei</span>
                        ) : isToday ? (
                          <span style={{ fontSize: 9.5, color: '#38bdf8' }}>Heute</span>
                        ) : null}
                      </div>
                      <select
                        aria-label={`Minuten am ${day}`}
                        className="text-input mono"
                        style={{ padding: '4px 4px', fontSize: 11.5, textAlign: 'center' }}
                        value={mins}
                        disabled={locked}
                        title={
                          isCompleted
                            ? 'Bereits absolviert — geschützt'
                            : isPast
                            ? 'Vergangener Tag — geschützt'
                            : undefined
                        }
                        onChange={(e) => {
                          const nextMins = Number(e.target.value);
                          onUpdateCurrentWeekDay(day, nextMins);
                          setWeekSavedFlash(`${day} → ${formatMinutesLabel(nextMins)} gespeichert`);
                          if (weekFlashTimerRef.current) {
                            window.clearTimeout(weekFlashTimerRef.current);
                          }
                          weekFlashTimerRef.current = window.setTimeout(() => {
                            setWeekSavedFlash(null);
                          }, 2500);
                        }}
                      >
                        {MINUTE_OPTIONS_5M.map((m) => (
                          <option key={m} value={m}>
                            {formatMinutesLabel(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </section>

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
          {messages.length > 1 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                padding: '7px 14px',
                borderBottom: '1px solid var(--border-subtle)',
                background: 'rgba(255, 255, 255, 0.02)',
                flexShrink: 0,
              }}
            >
              <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                Verlauf ({messages.length} Nachrichten · Gedächtnis bleibt gespeichert)
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '3px 9px', fontSize: 11.5 }}
                onClick={() => {
                  stopCoachSpeech();
                  onResetChat();
                }}
                title="Chat-Fenster leeren — Coach-Gedächtnis, Wochenfokus & Trainingsplan bleiben erhalten"
              >
                <RotateCcw size={12} />
                Neuer Chat
              </button>
            </div>
          )}
          <div className="chat-messages" ref={messagesBoxRef}>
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
                      onClick={() => {
                        unlockCoachAudio();
                        speakCoachText(msg.text);
                      }}
                      title="Antwort vorlesen"
                      aria-label="Antwort vorlesen"
                    >
                      <Volume2 size={13} />
                    </button>
                  )}
                </div>

                <FormattedChatText text={msg.text} />

                {msg.appliedActions && msg.appliedActions.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                    {msg.appliedActions.map((act, idx) => (
                      <span
                        key={`${act.type}-${idx}`}
                        className="tag tag-green"
                        style={{ fontSize: 11.5 }}
                      >
                        <CheckCircle2 size={12} /> {act.label}
                      </span>
                    ))}
                  </div>
                )}

                {pendingProposals[msg.id] && (() => {
                  const prop = pendingProposals[msg.id];
                  if (prop.status === 'applied') {
                    return (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                        {(prop.appliedLabels && prop.appliedLabels.length > 0 ? prop.appliedLabels : prop.previews).map(
                          (lbl, idx) => (
                            <span key={idx} className="tag tag-green" style={{ fontSize: 11.5 }}>
                              <CheckCircle2 size={12} /> {lbl}
                            </span>
                          )
                        )}
                      </div>
                    );
                  }
                  if (prop.status === 'dismissed') {
                    return (
                      <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                        Vorschlag verworfen — nichts geändert.
                      </div>
                    );
                  }
                  return (
                    <div
                      style={{
                        marginTop: 12,
                        padding: 12,
                        borderRadius: 11,
                        background: 'rgba(251, 191, 36, 0.08)',
                        border: '1px solid rgba(251, 191, 36, 0.35)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: '#fbbf24' }}>
                        Vorgeschlagene Anpassung (noch nicht übernommen):
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--text-primary)', display: 'grid', gap: 4 }}>
                        {prop.previews.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                        <button
                          type="button"
                          className="btn btn-accent btn-sm"
                          onClick={() => {
                            const res = onExecuteCoachActions(prop.actions);
                            onSetPendingProposals((prev) => ({
                              ...prev,
                              [msg.id]: {
                                ...prop,
                                status: 'applied',
                                appliedLabels: res.map((r) => r.label),
                              },
                            }));
                          }}
                        >
                          <CheckCircle2 size={13} />
                          Jetzt anpassen
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            onSetPendingProposals((prev) => ({
                              ...prev,
                              [msg.id]: { ...prop, status: 'dismissed' },
                            }))
                          }
                        >
                          Abbrechen
                        </button>
                      </div>
                    </div>
                  );
                })()}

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

                    <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={
                          appliedWorkoutIds[msg.id]
                            ? {
                                borderColor: 'rgba(74, 222, 128, 0.5)',
                                background: 'rgba(74, 222, 128, 0.12)',
                                color: '#4ade80',
                              }
                            : undefined
                        }
                        onClick={() => {
                          onApplyWorkout(msg.suggestedWorkout!, false);
                          setAppliedWorkoutIds((prev) => ({ ...prev, [msg.id]: true }));
                        }}
                      >
                        {appliedWorkoutIds[msg.id] ? <CheckCircle2 size={14} /> : <CalendarPlus size={14} />}
                        {appliedWorkoutIds[msg.id] ? 'Im Cockpit & Auswahl bereit' : 'In Plan übernehmen'}
                      </button>
                      <button
                        type="button"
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
              <div className="chat-bubble assistant">
                <div className="chat-role">
                  <span>Dein Radsport-Coach</span>
                  <span>·</span>
                  <span>schreibt live...</span>
                </div>
                <FormattedChatText
                  text={streamingText || 'Analysiere WHOOP-Trend, Wochenfokus & Trainingsbilanz...'}
                  muted={!streamingText}
                />
              </div>
            )}
          </div>

          <div className="chat-prompts">
            {QUICK_PROMPTS.map((qp) => (
              <button key={qp} type="button" className="prompt-chip" onClick={() => handleSend(qp)}>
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
            <div className="chat-composer-pill">
              <textarea
                id="input-coach-prompt"
                ref={textareaRef}
                rows={1}
                className="chat-textarea"
                placeholder={
                  listening
                    ? 'Höre zu — sprich einfach los...'
                    : 'Frag deinen Coach...'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 820) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
              />
              {speechSupported && (
                <button
                  id="btn-coach-mic"
                  type="button"
                  className={`chat-icon-btn mic ${listening ? 'active' : ''}`}
                  onClick={handleToggleVoiceInput}
                  disabled={loading}
                  title={listening ? 'Aufnahme stoppen' : 'Per Sprache eingeben'}
                  aria-label={listening ? 'Aufnahme stoppen' : 'Per Sprache eingeben'}
                >
                  {listening ? <MicOff size={17} /> : <Mic size={17} />}
                </button>
              )}
              <button
                id="btn-coach-send"
                type="submit"
                className="chat-icon-btn send"
                disabled={loading || !input.trim()}
                title="Nachricht senden"
                aria-label="Nachricht senden"
              >
                <Send size={16} />
              </button>
            </div>
          </form>
        </section>

        {/* Live Context & Coach Memory Sidebar */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="surface-card">
            <div className="card-header">
              <span className="card-title">Live-Kontext für Gemini</span>
            </div>
            <div className="list-stack">
              <div className="list-row" style={{ padding: '9px 12px' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>Form-Score (PMC)</span>
                <strong className="mono" style={{ color: '#38bdf8' }}>
                  {formSummary.formScore}/100 (TSB {formSummary.tsb >= 0 ? `+${formSummary.tsb}` : formSummary.tsb})
                </strong>
              </div>
              <div className="list-row" style={{ padding: '9px 12px' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>Phase / Fokus</span>
                <strong style={{ fontSize: 12.5 }}>
                  {PHASE_META[formSummary.currentPhase].label.split(' ')[0]} · {SEASON_FOCUS_META[seasonPlan.focus].short}
                </strong>
              </div>
              {formSummary.nextAEvent && (
                <div className="list-row" style={{ padding: '9px 12px' }}>
                  <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>A-Highlight</span>
                  <strong className="mono" style={{ fontSize: 12, color: '#4ade80' }}>
                    {formSummary.daysToNextAEvent} Tage
                  </strong>
                </div>
              )}
              <div className="list-row" style={{ padding: '9px 12px' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>WHOOP ({whoopHistory.length}T Trend)</span>
                <strong className="mono" style={{ color: '#4ade80' }}>
                  {latestWhoop.recoveryPct} % · {latestWhoop.hrvMs} ms
                </strong>
              </div>
              <div className="list-row" style={{ padding: '9px 12px' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>FTP / Gewicht</span>
                <strong className="mono">
                  {profile.ftp} W · {(profile.ftp / profile.weightKg).toFixed(2)} W/kg
                </strong>
              </div>
              {aiFtp && (
                <>
                  <div className="list-row" style={{ padding: '9px 12px' }}>
                    <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>AI-eFTP (42T Trend)</span>
                    <strong
                      className="mono"
                      style={{
                        color:
                          aiFtp.deltaWatts > 0
                            ? '#4ade80'
                            : aiFtp.deltaWatts < 0
                            ? '#fbbf24'
                            : '#38bdf8',
                      }}
                    >
                      {aiFtp.estimatedFtp} W
                      {aiFtp.deltaWatts !== 0
                        ? ` (${aiFtp.deltaWatts > 0 ? `+${aiFtp.deltaWatts}` : aiFtp.deltaWatts} W)`
                        : ' (stabil)'}
                    </strong>
                  </div>
                  <div className="list-row" style={{ padding: '9px 12px' }}>
                    <span style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>Tages-FTP (Heute)</span>
                    <strong
                      className="mono"
                      style={{
                        color:
                          aiFtp.dailyStatus === 'push'
                            ? '#4ade80'
                            : aiFtp.dailyStatus === 'recover'
                            ? '#f87171'
                            : aiFtp.dailyStatus === 'moderate'
                            ? '#fbbf24'
                            : '#38bdf8',
                      }}
                    >
                      ~{aiFtp.dailyFtpWatts} W · {aiFtp.dailyReadinessPct} %
                    </strong>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Persistent Coach Memory Card */}
          <div className="surface-card">
            <div className="card-header">
              <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Brain size={15} color="#38bdf8" /> Coach-Gedächtnis ({coachMemory.length})
              </span>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 10 }}>
              Der Coach merkt sich wichtige Vorlieben, Termine & Hinweise dauerhaft in der Cloud.
            </p>

            {coachMemory.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', padding: '6px 0' }}>
                Noch keine Notizen — sag dem Coach z. B. deine Lieblingszeiten oder körperliche Hinweise.
              </div>
            ) : (
              <div className="list-stack" style={{ marginBottom: 10 }}>
                {coachMemory.map((note) => (
                  <div
                    key={note.id}
                    className="list-row"
                    style={{ padding: '8px 10px', alignItems: 'flex-start', gap: 8 }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 10.5, color: '#38bdf8', fontWeight: 600, marginBottom: 2 }}>
                        {MEMORY_CATEGORY_LABEL[note.category]} · {note.createdAt}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.4 }}>
                        {note.text}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: 4 }}
                      onClick={() => onDeleteMemoryNote(note.id)}
                      title="Notiz entfernen"
                      aria-label="Notiz entfernen"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddManualMemory} style={{ display: 'flex', gap: 6 }}>
              <input
                type="text"
                className="text-input"
                style={{ fontSize: 12, padding: '6px 10px' }}
                placeholder="Notiz für Coach hinzufügen..."
                value={newMemoryText}
                onChange={(e) => setNewMemoryText(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={!newMemoryText.trim()}>
                <Plus size={14} />
              </button>
            </form>
          </div>
        </aside>
      </div>
    </>
  );
};
