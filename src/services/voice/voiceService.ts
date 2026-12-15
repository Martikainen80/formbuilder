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

/**
 * Speaks a German coaching message aloud using the best available natural German voice.
 */
export function speakCoachText(rawText: string, onEnd?: () => void): void {
  if (!isSpeechSynthesisSupported()) {
    onEnd?.();
    return;
  }
  const clean = rawText
    .replace(/\*\*/g, '')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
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
      voices.find((v) => v.lang.toLowerCase().startsWith('de-ch')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('de') && /google|anna|helena|markus|petra|siri/i.test(v.name)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('de'));
    if (preferred) {
      utter.voice = preferred;
    }
    window.speechSynthesis.speak(utter);
  } catch {
    onEnd?.();
  }
}

export function stopCoachSpeech(): void {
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
