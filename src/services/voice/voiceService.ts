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

let sharedAudioCtx: AudioContext | null = null;
let activeAudioSource: AudioBufferSourceNode | null = null;
let speechSeq = 0;
let cloudTtsFailures = 0;
let cloudTtsCooldownUntil = 0;
const ttsCache = new Map<string, string>();

/**
 * Trims spoken coaching text cleanly at the last sentence boundary (., !, ?) within maxChars
 * so the Voice Coach never cuts off abruptly mid-sentence.
 */
function trimToCleanSentenceBoundary(text: string, maxChars = 900): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastPunct = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastPunct >= Math.floor(maxChars * 0.45)) {
    return slice.slice(0, lastPunct + 1).trim();
  }
  const lastEnd = Math.max(slice.lastIndexOf('.'), slice.lastIndexOf('!'), slice.lastIndexOf('?'));
  if (lastEnd >= Math.floor(maxChars * 0.45)) {
    return slice.slice(0, lastEnd + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim();
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

/**
 * Must be called synchronously inside a user click (e.g. "Fahrt starten" or "Coach fragen")
 * so iOS / Bluefy / Safari / Chrome permanently unlock Web Audio API for the entire ride.
 */
export function unlockCoachAudio(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    // Play a 1-sample silent buffer to permanently unlock AudioContext on iOS/WebKit
    const silentBuf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = silentBuf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore unlock errors
  }
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = window.atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Speaks a German coaching message aloud using Google Cloud Neural2/Chirp3 Studio Voice (via coachSpeak)
 * over the permanently unlocked Web Audio API AudioContext.
 * Recovers automatically after temporary network blips (60s cooldown instead of permanent mute).
 */
export function speakCoachText(rawText: string, onEnd?: () => void): void {
  const cleanRaw = rawText
    .replace(/\*\*/g, '')
    .replace(/[*_`#🏆⛰️🎤🚴★½]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const clean = trimToCleanSentenceBoundary(cleanRaw, 900);
  if (!clean) {
    onEnd?.();
    return;
  }

  stopCoachSpeech();
  const seq = ++speechSeq;

  const playBase64Mp3 = async (b64: string) => {
    if (seq !== speechSeq) return;
    const ctx = getOrCreateAudioContext();
    if (!ctx) {
      onEnd?.();
      return;
    }
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (seq !== speechSeq) return;
      const arrayBuf = base64ToArrayBuffer(b64);
      const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (seq !== speechSeq) return;
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      activeAudioSource = source;
      source.onended = () => {
        if (activeAudioSource === source) activeAudioSource = null;
        if (seq === speechSeq) onEnd?.();
      };
      source.start(0);
    } catch (err: any) {
      console.warn('[FormBuilder Voice] Web Audio decode/play error:', err?.message || err);
      onEnd?.();
    }
  };

  if (ttsCache.has(clean)) {
    void playBase64Mp3(ttsCache.get(clean)!);
    return;
  }

  if (!auth?.currentUser || Date.now() < cloudTtsCooldownUntil) {
    onEnd?.();
    return;
  }

  // Request natural Chirp3/Studio/Neural2 German voice from Cloud Function (9s timeout covers cold starts)
  auth.currentUser
    .getIdToken()
    .then(async (idToken) => {
      if (seq !== speechSeq) return;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(`${FUNCTIONS_BASE}/coachSpeak`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: clean }),
          signal: controller.signal,
        });
        window.clearTimeout(timeout);
        if (seq !== speechSeq) return;
        if (!res.ok) {
          const errDetail = await res.text().catch(() => '');
          console.warn(`[FormBuilder Voice] coachSpeak HTTP ${res.status}:`, errDetail);
          cloudTtsFailures += 1;
          if (cloudTtsFailures >= 3) {
            cloudTtsCooldownUntil = Date.now() + 60_000;
            cloudTtsFailures = 0;
          }
          onEnd?.();
          return;
        }
        cloudTtsFailures = 0;
        cloudTtsCooldownUntil = 0;
        const data = (await res.json()) as { audioContent?: string };
        if (!data.audioContent) {
          onEnd?.();
          return;
        }
        if (ttsCache.size > 40) {
          const firstKey = ttsCache.keys().next().value;
          if (firstKey) ttsCache.delete(firstKey);
        }
        ttsCache.set(clean, data.audioContent);
        void playBase64Mp3(data.audioContent);
      } catch (err: any) {
        window.clearTimeout(timeout);
        console.warn('[FormBuilder Voice] Cloud TTS request failed:', err?.message || err);
        onEnd?.();
      }
    })
    .catch(() => {
      onEnd?.();
    });
}

export function stopCoachSpeech(): void {
  speechSeq += 1;
  if (activeAudioSource) {
    try {
      activeAudioSource.onended = null;
      activeAudioSource.stop();
      activeAudioSource.disconnect();
    } catch {
      // Ignore already stopped
    }
    activeAudioSource = null;
  }
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

/**
 * Crisp Web Audio API beep for 3-2-1 interval countdowns.
 */
export function playCountdownBeep(high = false): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = high ? 980 : 660;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (high ? 0.22 : 0.12));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (high ? 0.24 : 0.14));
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
