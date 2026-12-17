/**
 * Voice Coach, Interval Audio Cues (Web Audio API) & Screen Wake Lock Service
 */

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/**
 * Starts one-shot German (de-CH / de-DE) speech recognition and returns a stop() handle.
 */
export function startVoiceListening(callbacks: {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}): () => void {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) {
    callbacks.onError?.('Spracherkennung wird in diesem Browser nicht unterstützt.');
    callbacks.onEnd?.();
    return () => {};
  }

  const recognition = new SR();
  recognition.lang = 'de-CH';
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.continuous = false;

  let finalized = false;

  recognition.onresult = (event: any) => {
    let interim = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalText += transcript;
      } else {
        interim += transcript;
      }
    }
    if (interim) callbacks.onInterim?.(interim.trim());
    if (finalText.trim()) {
      finalized = true;
      callbacks.onFinal(finalText.trim());
    }
  };

  recognition.onerror = (event: any) => {
    const code = event?.error;
    if (code === 'not-allowed') {
      callbacks.onError?.('Mikrofon-Zugriff wurde blockiert. Bitte Mikrofon im Browser erlauben.');
    } else if (code !== 'aborted' && code !== 'no-speech') {
      callbacks.onError?.(`Spracherkennung Fehler: ${code}`);
    }
  };

  recognition.onend = () => {
    if (!finalized) {
      callbacks.onEnd?.();
    } else {
      callbacks.onEnd?.();
    }
  };

  try {
    recognition.start();
  } catch {
    callbacks.onEnd?.();
  }

  return () => {
    try {
      recognition.stop();
    } catch {
      // Ignore already stopped
    }
  };
}

import { auth } from '../firebase/client';

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID || 'formbuilder-caa85';
const FUNCTIONS_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  `https://europe-west6-${PROJECT_ID}.cloudfunctions.net`;

let sharedAudio: HTMLAudioElement | null = null;
let cloudTtsFailures = 0;
const ttsCache = new Map<string, string>();

// Tiny valid silent MP3 data URI used to unlock HTMLAudioElement inside a user click gesture
const SILENT_AUDIO_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

/**
 * Must be called synchronously inside a user click (e.g. "Fahrt starten") so iOS/Safari/Chrome
 * allow subsequent async Google Cloud Neural2 MP3 playback without autoplay blocks.
 */
export function unlockCoachAudio(): void {
  if (typeof window === 'undefined') return;
  try {
    if (!sharedAudio) {
      sharedAudio = new Audio();
      sharedAudio.preload = 'auto';
    }
    sharedAudio.src = SILENT_AUDIO_URI;
    sharedAudio.volume = 0.01;
    const p = sharedAudio.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (sharedAudio) {
          sharedAudio.pause();
          sharedAudio.currentTime = 0;
          sharedAudio.volume = 1.0;
        }
      }).catch(() => {
        if (sharedAudio) sharedAudio.volume = 1.0;
      });
    }
  } catch {
    // Ignore unlock failures
  }
}

function speakViaBrowserFallback(clean: string, onEnd?: () => void): void {
  if (!isSpeechSynthesisSupported()) {
    onEnd?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'de-CH';
    utter.rate = 1.03;
    utter.pitch = 1.0;
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();

    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.toLowerCase().startsWith('de') && /google|neural|natural|anna|helena|markus|petra|siri/i.test(v.name)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('de-ch')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('de'));
    if (preferred) {
      utter.voice = preferred;
    }
    window.speechSynthesis.speak(utter);
  } catch {
    onEnd?.();
  }
}

/**
 * Speaks a German coaching message aloud using Google Cloud Neural2 Studio Voice (via coachSpeak),
 * with seamless fallback to local browser voice only if offline or unavailable.
 */
export function speakCoachText(rawText: string, onEnd?: () => void): void {
  const clean = rawText
    .replace(/\*\*/g, '')
    .replace(/[*_`#🏆⛰️🎤🚴]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    onEnd?.();
    return;
  }

  stopCoachSpeech();

  const playBase64Mp3 = (b64: string) => {
    try {
      const audio = sharedAudio ?? new Audio();
      sharedAudio = audio;
      audio.volume = 1.0;
      audio.src = `data:audio/mp3;base64,${b64}`;
      audio.onended = () => {
        onEnd?.();
      };
      audio.onerror = () => {
        speakViaBrowserFallback(clean, onEnd);
      };
      audio.play().catch((err) => {
        console.warn('[FormBuilder Voice] Audio playback blocked, falling back:', err?.message || err);
        speakViaBrowserFallback(clean, onEnd);
      });
    } catch {
      speakViaBrowserFallback(clean, onEnd);
    }
  };

  if (ttsCache.has(clean)) {
    playBase64Mp3(ttsCache.get(clean)!);
    return;
  }

  if (cloudTtsFailures >= 3 || !auth?.currentUser) {
    speakViaBrowserFallback(clean, onEnd);
    return;
  }

  // Request natural Neural2 German voice from Cloud Function (9s timeout covers cold starts)
  auth.currentUser
    .getIdToken()
    .then(async (idToken) => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(`${FUNCTIONS_BASE}/coachSpeak`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: clean.slice(0, 600) }),
          signal: controller.signal,
        });
        window.clearTimeout(timeout);
        if (!res.ok) {
          const errDetail = await res.text().catch(() => '');
          console.warn(`[FormBuilder Voice] coachSpeak HTTP ${res.status}:`, errDetail);
          if (res.status === 403 || res.status === 404) {
            cloudTtsFailures += 1;
          }
          throw new Error(`TTS HTTP ${res.status}`);
        }
        cloudTtsFailures = 0;
        const data = (await res.json()) as { audioContent?: string };
        if (!data.audioContent) throw new Error('No audioContent');
        if (ttsCache.size > 40) {
          const firstKey = ttsCache.keys().next().value;
          if (firstKey) ttsCache.delete(firstKey);
        }
        ttsCache.set(clean, data.audioContent);
        playBase64Mp3(data.audioContent);
      } catch (err: any) {
        window.clearTimeout(timeout);
        console.warn('[FormBuilder Voice] Cloud TTS fallback triggered:', err?.message || err);
        speakViaBrowserFallback(clean, onEnd);
      }
    })
    .catch(() => {
      speakViaBrowserFallback(clean, onEnd);
    });
}

export function stopCoachSpeech(): void {
  if (sharedAudio) {
    try {
      sharedAudio.pause();
      sharedAudio.currentTime = 0;
    } catch {
      // Ignore
    }
  }
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore
  }
}

/**
 * Crisp Web Audio API beep for 3-2-1 interval countdowns.
 */
let sharedAudioCtx: AudioContext | null = null;

export function playCountdownBeep(high = false): void {
  if (typeof window === 'undefined') return;
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return;
  try {
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume();
    }
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = high ? 980 : 660;
    gain.gain.setValueAtTime(0.001, sharedAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.14, sharedAudioCtx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, sharedAudioCtx.currentTime + (high ? 0.22 : 0.12));
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + (high ? 0.24 : 0.14));
  } catch {
    // Ignore audio context autoplay errors
  }
}

/**
 * Screen Wake Lock helper so iPhone/iPad/Desktop displays stay awake while riding.
 */
let activeWakeLock: any = null;

export async function acquireWakeLock(): Promise<void> {
  try {
    const nav = navigator as any;
    if (nav?.wakeLock?.request && !activeWakeLock) {
      activeWakeLock = await nav.wakeLock.request('screen');
      activeWakeLock.addEventListener?.('release', () => {
        activeWakeLock = null;
      });
    }
  } catch {
    // Wake Lock not supported or denied
  }
}

export async function releaseWakeLock(): Promise<void> {
  try {
    if (activeWakeLock) {
      await activeWakeLock.release();
      activeWakeLock = null;
    }
  } catch {
    activeWakeLock = null;
  }
}
