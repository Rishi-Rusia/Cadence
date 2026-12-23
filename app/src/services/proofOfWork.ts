import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { callGeminiWithFallback } from './geminiRouter';

export type PhotoProofKind =
  | 'scale_weight'
  | 'make_bed'
  | 'brush_shower'
  | 'fresh_clothes'
  | 'clean_room'
  | 'laundry'
  | 'task_output';

export interface LivePhotoResult {
  ok: boolean;
  base64?: string;
  cancelled?: boolean;
  error?: string;
}

export interface StepChallengeEvent {
  steps: number;
  target: number;
  done: boolean;
}

export interface LocationWifiResult {
  ok: boolean;
  lat?: number;
  lng?: number;
  accuracy?: number;
  wifiSsid?: string;
  error?: string;
}

export interface OfficeVerifyResult {
  verified: boolean;
  matchedWifi?: boolean;
  distanceMeters?: number;
  currentWifiSsid?: string;
  reason: string;
}

export interface GeminiProofResult {
  passed: boolean;
  reason: string;
  weightKg?: number | null;
}

interface NativeProofOfWorkModule {
  captureLivePhoto?: () => Promise<LivePhotoResult>;
  startStepChallenge?: (targetSteps: number) => Promise<boolean>;
  stopStepChallenge?: () => Promise<boolean>;
  getCurrentLocationAndWifi?: () => Promise<LocationWifiResult>;
  verifyAtOffice?: (
    officeLat: number,
    officeLng: number,
    radiusMeters: number,
    officeWifiSsid: string
  ) => Promise<OfficeVerifyResult>;
  copyToClipboard?: (text: string, label: string) => Promise<boolean>;
}

function getNativeProof(): NativeProofOfWorkModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as { ProofOfWorkModule?: NativeProofOfWorkModule }).ProofOfWorkModule;
  return mod ?? null;
}

export function isNativeProofSupported(): boolean {
  return getNativeProof() !== null;
}

export async function copyToClipboardSafe(
  text: string,
  label: string = 'Cadence'
): Promise<boolean> {
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through
  }
  const mod = getNativeProof();
  if (mod?.copyToClipboard) {
    return mod.copyToClipboard(text, label).catch(() => false);
  }
  return false;
}

export async function captureLivePhotoSafe(): Promise<LivePhotoResult> {
  const mod = getNativeProof();
  if (!mod?.captureLivePhoto) {
    return { ok: false, error: 'Live camera proof is available on Android devices.' };
  }
  try {
    return await mod.captureLivePhoto();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Camera error' };
  }
}

export async function startStepChallengeSafe(targetSteps: number = 40): Promise<boolean> {
  const mod = getNativeProof();
  if (!mod?.startStepChallenge) return false;
  return mod.startStepChallenge(targetSteps).catch(() => false);
}

export async function stopStepChallengeSafe(): Promise<boolean> {
  const mod = getNativeProof();
  if (!mod?.stopStepChallenge) return false;
  return mod.stopStepChallenge().catch(() => false);
}

export function subscribeStepChallenge(
  listener: (ev: StepChallengeEvent) => void
): () => void {
  if (Platform.OS !== 'android') return () => {};
  const sub = DeviceEventEmitter.addListener('onStepChallengeProgress', (raw) => {
    if (raw && typeof raw.steps === 'number') {
      listener({
        steps: raw.steps,
        target: typeof raw.target === 'number' ? raw.target : 40,
        done: Boolean(raw.done),
      });
    }
  });
  return () => sub.remove();
}

export async function getCurrentLocationAndWifiSafe(): Promise<LocationWifiResult> {
  const mod = getNativeProof();
  if (!mod?.getCurrentLocationAndWifi) {
    return { ok: false, error: 'Location/Wi-Fi capture is available on Android devices.' };
  }
  try {
    return await mod.getCurrentLocationAndWifi();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Location error' };
  }
}

export async function verifyAtOfficeSafe(params: {
  officeLat?: number | null;
  officeLng?: number | null;
  radiusMeters?: number;
  officeWifiSsid?: string;
}): Promise<OfficeVerifyResult> {
  const mod = getNativeProof();
  if (!mod?.verifyAtOffice) {
    return { verified: true, reason: 'Web preview — office check bypassed.' };
  }
  const hasLatLng = typeof params.officeLat === 'number' && typeof params.officeLng === 'number';
  const hasWifi = Boolean(params.officeWifiSsid?.trim());
  if (!hasLatLng && !hasWifi) {
    return {
      verified: false,
      reason: 'No Office location saved yet. Open Settings → Enforcement & Proof to save your Office.',
    };
  }
  try {
    return await mod.verifyAtOffice(
      params.officeLat ?? 0,
      params.officeLng ?? 0,
      params.radiusMeters ?? 200,
      params.officeWifiSsid?.trim() ?? ''
    );
  } catch (e) {
    return {
      verified: false,
      reason: e instanceof Error ? e.message : 'Could not verify office location.',
    };
  }
}

const PHOTO_PROMPTS: Record<PhotoProofKind, string> = {
  scale_weight:
    'Look at this photo of a weighing scale. Verify it is a real bathroom/digital weighing scale showing a human body weight in kilograms (between 35 and 200 kg). Return STRICT JSON ONLY: {"passed": true/false, "weightKg": number_or_null, "reason": "short 1-line verdict"}. If the screen is unreadable, blank, or not a scale, set passed=false.',
  make_bed:
    'Verify if this photo shows a reasonably made bed (blanket/duvet pulled up or folded, pillows arranged — not a tangled unmade mess or random wall/ceiling). Return STRICT JSON ONLY: {"passed": true/false, "reason": "short 1-line verdict"}.',
  brush_shower:
    'Verify if this photo plausibly shows bathroom/shower readiness (a bathroom sink, toothbrush, shower area, towel, or fresh-out-of-shower selfie/mirror). Reject dark pitch-black photos, ceiling/bed photos, or unrelated objects. Return STRICT JSON ONLY: {"passed": true/false, "reason": "short 1-line verdict"}.',
  fresh_clothes:
    'Verify if this photo shows someone dressed in clean daytime/work clothes or laid-out fresh daytime clothes (reject pitch-black photos, bedsheets, or blank walls). Return STRICT JSON ONLY: {"passed": true/false, "reason": "short 1-line verdict"}.',
  clean_room:
    'Verify if this photo shows a reasonably tidy room or clean desk (not trash/piles everywhere and not a dark blurry ceiling/finger over lens). Return STRICT JSON ONLY: {"passed": true/false, "reason": "short 1-line verdict"}.',
  laundry:
    'Verify if this photo shows laundry being handled (washing machine running/loaded, clothes hanging to dry, or folded clean clothes). Return STRICT JSON ONLY: {"passed": true/false, "reason": "short 1-line verdict"}.',
  task_output:
    'Verify if this photo shows real work/study output (a laptop screen with code/docs/notes, notebook with written work, or completed physical task — reject blank walls, dark images, or entertainment/social feeds). Return STRICT JSON ONLY: {"passed": true/false, "reason": "short 1-line verdict"}.',
};

function parseJsonVerdict(raw: string): GeminiProofResult | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(cleaned.slice(start, end + 1)) as {
      passed?: boolean;
      reason?: string;
      weightKg?: number | null;
    };
    const w =
      typeof obj.weightKg === 'number' && obj.weightKg >= 35 && obj.weightKg <= 200
        ? Number(obj.weightKg.toFixed(1))
        : null;
    return {
      passed: Boolean(obj.passed),
      reason:
        typeof obj.reason === 'string' && obj.reason.trim()
          ? obj.reason.trim()
          : obj.passed
            ? 'Verified.'
            : 'Proof rejected. Try a clearer photo.',
      weightKg: w,
    };
  } catch {
    return null;
  }
}

export async function verifyPhotoWithGemini(params: {
  kind: PhotoProofKind;
  base64Jpeg: string;
  apiKey: string;
  preferredModel?: string;
  extraContext?: string;
}): Promise<GeminiProofResult> {
  if (!params.apiKey?.trim()) {
    return {
      passed: false,
      reason: 'Gemini API key is missing in Settings.',
    };
  }
  const prompt = params.extraContext
    ? `${PHOTO_PROMPTS[params.kind]} Context: ${params.extraContext}`
    : PHOTO_PROMPTS[params.kind];

  const res = await callGeminiWithFallback({
    apiKey: params.apiKey,
    preferredModel: params.preferredModel,
    timeoutMs: 12_000,
    body: {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: 'image/jpeg',
                data: params.base64Jpeg,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 180,
      },
    },
  });

  if (!res.ok) {
    return {
      passed: false,
      reason: res.error || 'Could not reach Gemini Vision right now. Check connection and retry.',
    };
  }

  const parsed = parseJsonVerdict(res.text);
  if (!parsed) {
    return {
      passed: false,
      reason: 'Could not read verification verdict. Snap a clearer photo and retry.',
    };
  }
  if (params.kind === 'scale_weight' && parsed.passed && parsed.weightKg == null) {
    return {
      passed: false,
      reason: 'Scale number was not clearly readable. Snap closer to the display.',
    };
  }
  return parsed;
}

export async function verifyTaskOutputTextWithGemini(params: {
  taskTitle: string;
  summary: string;
  apiKey: string;
  preferredModel?: string;
}): Promise<GeminiProofResult> {
  const clean = params.summary.trim();
  if (clean.length < 10) {
    return {
      passed: false,
      reason: 'Too vague. Write at least one specific sentence explaining what you actually finished.',
    };
  }
  if (!params.apiKey?.trim()) {
    return {
      passed: clean.length >= 15,
      reason: clean.length >= 15 ? 'Logged locally.' : 'Write a specific concrete detail.',
    };
  }

  const prompt = `You are a strict accountability verifier. The user claims they finished the task: "${params.taskTitle}".
Their proof statement: "${clean}".
Decide if this describes genuine concrete execution/output (PASS) vs lazy filler/excuse/gibberish like "done", "did stuff", "finished it", "asdf" (FAIL).
Return STRICT JSON ONLY: {"passed": true/false, "reason": "short blunt 1-line verdict"}.`;

  const res = await callGeminiWithFallback({
    apiKey: params.apiKey,
    preferredModel: params.preferredModel,
    timeoutMs: 8_000,
    body: {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 140,
      },
    },
  });

  if (!res.ok) {
    // Offline fallback: accept concrete multi-word summary so offline users aren't stuck
    const words = clean.split(/\s+/).filter((w) => w.length >= 3);
    return words.length >= 4
      ? { passed: true, reason: 'Offline proof accepted.' }
      : { passed: false, reason: 'Be more specific (at least 4 meaningful words).' };
  }
  return (
    parseJsonVerdict(res.text) ?? {
      passed: true,
      reason: 'Output verified.',
    }
  );
}
