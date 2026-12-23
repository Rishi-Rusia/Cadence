import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { callGeminiWithFallback } from './geminiRouter';

interface NativeVoiceRecorderModule {
  hasPermission: () => Promise<boolean>;
  startRecording: () => Promise<{ started: boolean }>;
  pauseRecording: () => Promise<boolean>;
  resumeRecording: () => Promise<boolean>;
  stopRecording: () => Promise<{
    base64: string;
    mimeType: string;
    durationMs: number;
    sizeBytes: number;
  }>;
  getAmplitude?: () => Promise<number>;
  cancelRecording: () => Promise<boolean>;
}

function getNativeRecorder(): NativeVoiceRecorderModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as { VoiceRecorderModule?: NativeVoiceRecorderModule })
    .VoiceRecorderModule;
  return mod && typeof mod.startRecording === 'function' ? mod : null;
}

// Web MediaRecorder + AnalyserNode state (Chrome/Edge live preview)
let webRecorder: any = null;
let webStream: any = null;
let webAudioCtx: any = null;
let webAnalyser: any = null;
let webTimeData: Uint8Array | null = null;
let webChunks: any[] = [];
let webStartedAt = 0;

function cleanupWebStream() {
  try {
    if (webAudioCtx && typeof webAudioCtx.close === 'function') {
      webAudioCtx.close().catch?.(() => {});
    }
  } catch {
    // Ignore
  }
  webAudioCtx = null;
  webAnalyser = null;
  webTimeData = null;
  try {
    if (webStream && typeof webStream.getTracks === 'function') {
      webStream.getTracks().forEach((t: any) => t.stop?.());
    }
  } catch {
    // Ignore
  }
  webStream = null;
  webRecorder = null;
  webChunks = [];
}

function pickWebMimeType(): string {
  const MR = typeof globalThis !== 'undefined' ? (globalThis as any).MediaRecorder : null;
  if (!MR || typeof MR.isTypeSupported !== 'function') return 'audio/webm';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const c of candidates) {
    if (MR.isTypeSupported(c)) return c;
  }
  return 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio.'));
    reader.readAsDataURL(blob);
  });
}

export function formatRecordingTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Starts a continuous, record-first audio capture (ZERO auto-cutoff!).
 * Talk for as long as you want and pause to think; stops only when you press Done/Cancel.
 */
export async function startVoiceRecording(): Promise<{ ok: boolean; error?: string }> {
  if (Platform.OS === 'web') {
    try {
      const nav = (globalThis as any).navigator;
      const MR = (globalThis as any).MediaRecorder;
      if (!nav?.mediaDevices?.getUserMedia || !MR) {
        return { ok: false, error: 'Browser microphone recording is unavailable.' };
      }
      cleanupWebStream();
      const stream = await nav.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickWebMimeType();
      const mr = new MR(stream, { mimeType, audioBitsPerSecond: 48000 });
      webChunks = [];
      mr.ondataavailable = (ev: any) => {
        if (ev?.data && ev.data.size > 0) webChunks.push(ev.data);
      };
      mr.start(250);
      webStream = stream;
      webRecorder = mr;
      webStartedAt = Date.now();
      try {
        const AudioCtx = (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          webAudioCtx = ctx;
          webAnalyser = analyser;
          webTimeData = new Uint8Array(analyser.frequencyBinCount);
        }
      } catch {
        // Optional amplitude meter
      }
      return { ok: true };
    } catch (err) {
      cleanupWebStream();
      return {
        ok: false,
        error:
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Allow microphone permission to record.'
            : 'Could not access microphone.',
      };
    }
  }

  const mod = getNativeRecorder();
  if (!mod) {
    return {
      ok: false,
      error: 'Install the latest APK to use Gemini voice recording.',
    };
  }

  try {
    const already = await mod.hasPermission();
    if (!already) {
      const status = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        {
          title: 'Microphone Permission',
          message: 'Allow Cadence to record voice messages for accurate Gemini transcription.',
          buttonPositive: 'Allow',
          buttonNegative: 'Cancel',
        }
      );
      if (status !== PermissionsAndroid.RESULTS.GRANTED) {
        return { ok: false, error: 'Allow microphone permission to record.' };
      }
    }
    await mod.startRecording();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not start recording.',
    };
  }
}

export async function pauseVoiceRecording(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (webRecorder && webRecorder.state === 'recording') webRecorder.pause();
    } catch {
      // Ignore
    }
    return;
  }
  const mod = getNativeRecorder();
  await mod?.pauseRecording().catch(() => false);
}

export async function resumeVoiceRecording(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (webRecorder && webRecorder.state === 'paused') webRecorder.resume();
    } catch {
      // Ignore
    }
    return;
  }
  const mod = getNativeRecorder();
  await mod?.resumeRecording().catch(() => false);
}

export async function getVoiceAmplitude(): Promise<number> {
  if (Platform.OS === 'web') {
    if (!webAnalyser || !webTimeData || !webRecorder || webRecorder.state !== 'recording') {
      return 0;
    }
    try {
      webAnalyser.getByteTimeDomainData(webTimeData);
      let sumSq = 0;
      for (let i = 0; i < webTimeData.length; i++) {
        const v = (webTimeData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / webTimeData.length);
      return Math.min(1, Math.max(0, Math.pow(rms * 4.2, 0.72)));
    } catch {
      return 0;
    }
  }
  const mod = getNativeRecorder();
  if (!mod?.getAmplitude) return 0;
  return mod.getAmplitude().catch(() => 0);
}

export async function cancelVoiceRecording(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (webRecorder && webRecorder.state !== 'inactive') {
        webRecorder.onstop = null;
        webRecorder.stop();
      }
    } catch {
      // Ignore
    }
    cleanupWebStream();
    return;
  }
  const mod = getNativeRecorder();
  await mod?.cancelRecording().catch(() => false);
}

async function stopRawRecording(): Promise<
  | { ok: true; base64: string; mimeType: string; durationMs: number }
  | { ok: false; error: string }
> {
  if (Platform.OS === 'web') {
    const mr = webRecorder;
    if (!mr) return { ok: false, error: 'No active recording.' };
    const rawMime = (mr.mimeType || 'audio/webm').split(';')[0].trim();
    const durationMs = Math.max(0, Date.now() - webStartedAt);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        mr.onstop = () => {
          try {
            resolve(new Blob(webChunks, { type: rawMime }));
          } catch (e) {
            reject(e);
          }
        };
        mr.onerror = () => reject(new Error('Recording failed.'));
        if (mr.state !== 'inactive') {
          mr.stop();
        } else {
          resolve(new Blob(webChunks, { type: rawMime }));
        }
      });
      cleanupWebStream();
      if (blob.size < 256) {
        return { ok: false, error: 'Recording was too short — speak a bit longer.' };
      }
      const base64 = await blobToBase64(blob);
      return { ok: true, base64, mimeType: rawMime, durationMs };
    } catch {
      cleanupWebStream();
      return { ok: false, error: 'Recording interrupted — try again.' };
    }
  }

  const mod = getNativeRecorder();
  if (!mod) return { ok: false, error: 'Voice recorder unavailable.' };
  try {
    const res = await mod.stopRecording();
    return {
      ok: true,
      base64: res.base64,
      mimeType: (res.mimeType || 'audio/mp4').split(';')[0].trim(),
      durationMs: res.durationMs || 0,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Recording too short or interrupted.',
    };
  }
}

/**
 * Stops the active recording and sends the compressed audio clip to Gemini
 * for accurate, punctuated transcription (handles pauses, Indian English & Hinglish).
 */
export async function stopAndTranscribeVoice(params: {
  apiKey: string;
  preferredModel?: string;
  contextHint?: string;
}): Promise<{ ok: boolean; text: string; error?: string; durationMs?: number }> {
  const raw = await stopRawRecording();
  if (!raw.ok) {
    return { ok: false, text: '', error: raw.error };
  }

  if (raw.durationMs > 0 && raw.durationMs < 350) {
    return { ok: false, text: '', error: 'Recording too short — speak a bit longer before stopping.' };
  }

  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    return { ok: false, text: '', error: 'Add your Gemini API key in Settings to transcribe voice.' };
  }

  // Prefer fast multimodal Gemini Flash for low-latency transcription (auto-falls back via router)
  const hint = params.contextHint?.trim() ? `\nContext: ${params.contextHint.trim()}` : '';
  const prompt = `Transcribe the user's spoken audio accurately into clean, natural text with proper punctuation.
- Preserve the speaker's exact wording, tone, and meaning (Indian English or occasional Hinglish is expected).
- Do NOT reply, do NOT summarize, do NOT add quotation marks or prefixes like "Transcript:".
- Spell common personal/fitness terms accurately when spoken (finasteride, semaglutide, protein, calories, workout, steps, Discord, Swiggy, Zomato, Haldiram, React Native, TypeScript).
- If the audio is completely silent or only background noise with no speech, return exactly: [SILENCE]${hint}`;

  const res = await callGeminiWithFallback({
    apiKey,
    preferredModel: params.preferredModel || 'gemini-3.8-flash',
    timeoutMs: 28_000,
    body: {
      contents: [
        {
          role: 'user',
          parts: [
            {
              inline_data: {
                mime_type: raw.mimeType,
                data: raw.base64,
              },
            },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
      },
    },
  });

  if (!res.ok) {
    return {
      ok: false,
      text: '',
      error: res.error || 'Could not reach Gemini to transcribe audio. Try again.',
      durationMs: raw.durationMs,
    };
  }

  const cleaned = res.text
    .replace(/^["'“]+|["'”]+$/g, '')
    .replace(/^(?:transcript|transcription)\s*:\s*/i, '')
    .trim();

  if (!cleaned || cleaned.toUpperCase() === '[SILENCE]') {
    return {
      ok: false,
      text: '',
      error: 'No speech detected — try speaking a bit closer to the mic.',
      durationMs: raw.durationMs,
    };
  }

  return {
    ok: true,
    text: cleaned,
    durationMs: raw.durationMs,
  };
}
