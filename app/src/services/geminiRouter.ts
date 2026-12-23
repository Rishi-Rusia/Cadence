/**
 * Centralized Best-First + Hedged Parallel Gemini Model Router
 *
 * Always tries the highest-ranked available model first:
 *   selected primary -> gemini-4-hydrogen -> gemini-3.8-flash -> gemini-3.7-flash
 *   -> gemini-3.6-flash -> gemini-3.5-flash -> gemini-3-flash-preview
 *   -> gemini-3.5-flash-lite -> gemini-flash-lite-latest -> gemma-4-31b-it
 *
 * Reliability features built specifically for Android mobile networks & Free Tier spikes:
 * 1. Crisp 5.5s timeout on top-tier models using Promise.race + AbortController (Android/Hermes-safe)
 * 2. Smart cooldowns (3m on 503/timeout, 15m on 429, 60m on 404) with automatic promotion back to top
 * 3. Parallel hedged safety-net waves: if primary is overloaded/503, races proven fast models
 *    (gemini-3-flash-preview, gemini-3.5-flash-lite, gemini-flash-lite-latest) so replies land in ~1-3s
 * 4. Independent capacity-pool fallback (gemma-4-31b-it) + 1 automatic transient network retry
 */

export const RANKED_MODEL_LADDER: readonly string[] = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemma-4-31b-it',
];

// Proven fast models that stay 200 OK even when Gemini 4 / 3.8 experience high-demand 503 spikes
const FAST_SAFETY_WAVE_1: readonly string[] = [
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
];

const FAST_SAFETY_WAVE_2: readonly string[] = [
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
];

const COOLDOWN_503_MS = 3 * 60 * 1000;   // 3 minutes for high demand / timeouts
const COOLDOWN_429_MS = 15 * 60 * 1000;  // 15 minutes for quota limits
const COOLDOWN_404_MS = 60 * 60 * 1000;  // 60 minutes for retired/unavailable models
const PRIMARY_TIMEOUT_MS = 5_500;
const FALLBACK_TIMEOUT_MS = 8_000;
const GEMMA_TIMEOUT_MS = 14_000;

interface CooldownEntry {
  until: number;
  reason: string;
}

const modelCooldowns = new Map<string, CooldownEntry>();
let lastActiveModel: string | null = null;

export function getLastActiveModel(): string | null {
  return lastActiveModel;
}

export function resetModelCooldowns(): void {
  modelCooldowns.clear();
}

export function buildRankedChain(preferredPrimary?: string): string[] {
  const list: string[] = [];
  if (preferredPrimary && preferredPrimary.trim()) {
    list.push(preferredPrimary.trim());
  }
  for (const m of RANKED_MODEL_LADDER) {
    if (!list.includes(m)) list.push(m);
  }
  return list;
}

function isCoolingDown(model: string, now: number): boolean {
  const entry = modelCooldowns.get(model);
  if (!entry) return false;
  if (now >= entry.until) {
    modelCooldowns.delete(model);
    return false;
  }
  return true;
}

function markCooldown(model: string, status: number, reason: string): void {
  const now = Date.now();
  const duration =
    status === 429
      ? COOLDOWN_429_MS
      : status === 404
        ? COOLDOWN_404_MS
        : COOLDOWN_503_MS;
  modelCooldowns.set(model, { until: now + duration, reason });
}

function extractVisibleText(data: unknown): string {
  const candidates = (
    data as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    }
  )?.candidates;
  const parts = candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';

  const visible = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
  if (visible) return visible;

  return parts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('')
    .trim();
}

/**
 * Android/Hermes-safe fetch timeout using Promise.race + best-effort AbortController.
 * Guarantees we never hang forever and never misclassify a timeout as a fatal offline error.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        controller?.abort();
      } catch {
        // Ignore abort errors on older Android fetch polyfills
      }
      const err = new Error('Request timed out');
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);
  });

  try {
    const fetchPromise = fetch(
      url,
      controller ? { ...init, signal: controller.signal } : init
    );
    return await Promise.race([fetchPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function prepareBodyForModel(
  model: string,
  rawBody: Record<string, unknown>
): Record<string, unknown> {
  // Gemma models don't support structured responseSchema — keep prompt & generationConfig clean
  if (!model.startsWith('gemma-')) return rawBody;
  const gen = rawBody.generationConfig as Record<string, unknown> | undefined;
  if (!gen || (!gen.responseSchema && !gen.responseMimeType)) return rawBody;

  const cleanGen: Record<string, unknown> = { ...gen };
  delete cleanGen.responseSchema;
  delete cleanGen.responseMimeType;
  return {
    ...rawBody,
    generationConfig: cleanGen,
  };
}

interface SingleAttemptResult {
  ok: boolean;
  model: string;
  text: string;
  statusLabel: string;
  error?: string;
  hardAuthError?: boolean;
}

async function attemptSingleModel(params: {
  apiKey: string;
  model: string;
  body: Record<string, unknown>;
  timeoutMs: number;
}): Promise<SingleAttemptResult> {
  const { apiKey, model, body, timeoutMs } = params;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const prepared = prepareBodyForModel(model, body);
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(prepared),
      },
      timeoutMs
    );

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      const msg =
        (data as { error?: { message?: string } } | null)?.error?.message ||
        `HTTP ${res.status}`;
      const isAuthError = res.status === 401 || res.status === 403;
      if (!isAuthError) {
        markCooldown(model, res.status, msg);
      }
      return {
        ok: false,
        model,
        text: '',
        statusLabel: `HTTP ${res.status}`,
        error: msg,
        hardAuthError: isAuthError,
      };
    }

    const text = extractVisibleText(data);
    if (!text) {
      const msg = `${model} returned empty output.`;
      markCooldown(model, 503, msg);
      return {
        ok: false,
        model,
        text: '',
        statusLabel: 'Empty response',
        error: msg,
      };
    }

    lastActiveModel = model;
    return {
      ok: true,
      model,
      text,
      statusLabel: 'OK',
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Network error';
    const rawName =
      err instanceof Error
        ? err.name
        : typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name: unknown }).name)
          : '';
    const isTimeout =
      rawName === 'TimeoutError' ||
      rawName === 'AbortError' ||
      rawMsg.toLowerCase().includes('abort') ||
      rawMsg.toLowerCase().includes('timed out');

    markCooldown(model, 503, isTimeout ? 'Timeout' : rawMsg);
    return {
      ok: false,
      model,
      text: '',
      statusLabel: isTimeout ? 'Timed out' : rawMsg,
      error: isTimeout ? 'Timed out' : rawMsg,
    };
  }
}

/**
 * Fires multiple candidate models in parallel and resolves with the FIRST successful
 * response immediately (without waiting for slower models in the batch to time out).
 */
async function raceModelWave(params: {
  apiKey: string;
  models: string[];
  body: Record<string, unknown>;
  timeoutMs: number;
}): Promise<{
  winner: SingleAttemptResult | null;
  settled: SingleAttemptResult[];
}> {
  const { apiKey, models, body, timeoutMs } = params;
  if (models.length === 0) return { winner: null, settled: [] };
  if (models.length === 1) {
    const single = await attemptSingleModel({
      apiKey,
      model: models[0],
      body,
      timeoutMs,
    });
    return { winner: single.ok ? single : null, settled: [single] };
  }

  return new Promise((resolve) => {
    const settled: SingleAttemptResult[] = [];
    let resolved = false;
    let remaining = models.length;

    models.forEach((model) => {
      attemptSingleModel({ apiKey, model, body, timeoutMs }).then((res) => {
        settled.push(res);
        remaining -= 1;

        if (res.ok && !resolved) {
          resolved = true;
          resolve({ winner: res, settled: [...settled] });
          return;
        }
        if (remaining === 0 && !resolved) {
          resolved = true;
          resolve({ winner: null, settled });
        }
      });
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface GeminiRouterRequest {
  apiKey: string;
  preferredModel?: string;
  body: Record<string, unknown>;
  bypassCooldowns?: boolean;
  timeoutMs?: number;
}

export interface GeminiRouterResult {
  ok: boolean;
  text: string;
  modelUsed?: string;
  triedModels: Array<{ model: string; status: string }>;
  error?: string;
}

export async function callGeminiWithFallback(
  params: GeminiRouterRequest
): Promise<GeminiRouterResult> {
  const {
    apiKey,
    preferredModel,
    body,
    bypassCooldowns = false,
    timeoutMs,
  } = params;

  const key = apiKey.trim();
  if (!key) {
    return {
      ok: false,
      text: '',
      triedModels: [],
      error: 'Missing Gemini API key.',
    };
  }

  const fullChain = buildRankedChain(preferredModel);
  const now = Date.now();
  const attempted = new Set<string>();
  const triedModels: Array<{ model: string; status: string }> = [];
  let lastError = 'Could not reach Gemini.';

  const available = bypassCooldowns
    ? [...fullChain]
    : fullChain.filter((m) => !isCoolingDown(m, now));

  const orderedCandidates = available.length > 0 ? available : [...fullChain];

  // STEP 1: Always try the #1 highest-ranked available model first (fast crisp timeout)
  const firstModel = orderedCandidates[0];
  attempted.add(firstModel);
  const firstTimeout =
    timeoutMs ??
    (firstModel.startsWith('gemma-')
      ? GEMMA_TIMEOUT_MS
      : FAST_SAFETY_WAVE_1.includes(firstModel) || FAST_SAFETY_WAVE_2.includes(firstModel)
        ? FALLBACK_TIMEOUT_MS
        : PRIMARY_TIMEOUT_MS);

  const primaryRes = await attemptSingleModel({
    apiKey: key,
    model: firstModel,
    body,
    timeoutMs: firstTimeout,
  });
  triedModels.push({ model: primaryRes.model, status: primaryRes.statusLabel });

  if (primaryRes.ok) {
    return {
      ok: true,
      text: primaryRes.text,
      modelUsed: primaryRes.model,
      triedModels,
    };
  }
  lastError = primaryRes.error || lastError;

  // Hard 401/403 API key failure — no point racing other models
  if (primaryRes.hardAuthError) {
    return { ok: false, text: '', triedModels, error: lastError };
  }

  // STEP 2: Parallel Hedged Wave 1 — next top candidate + proven fast Gemini 3 Flash Preview + 3.5 Flash Lite
  const wave1Models: string[] = [];
  const nextTop = orderedCandidates.find(
    (m) => !attempted.has(m) && !m.startsWith('gemma-')
  );
  if (nextTop) wave1Models.push(nextTop);
  for (const fast of FAST_SAFETY_WAVE_1) {
    if (!attempted.has(fast) && !wave1Models.includes(fast)) {
      wave1Models.push(fast);
    }
  }
  wave1Models.forEach((m) => attempted.add(m));

  if (wave1Models.length > 0) {
    const wave1 = await raceModelWave({
      apiKey: key,
      models: wave1Models,
      body,
      timeoutMs: timeoutMs ?? FALLBACK_TIMEOUT_MS,
    });
    for (const r of wave1.settled) {
      triedModels.push({ model: r.model, status: r.statusLabel });
    }
    if (wave1.winner) {
      return {
        ok: true,
        text: wave1.winner.text,
        modelUsed: wave1.winner.model,
        triedModels,
      };
    }
    const authFail = wave1.settled.find((r) => r.hardAuthError);
    if (authFail) {
      return {
        ok: false,
        text: '',
        triedModels,
        error: authFail.error || lastError,
      };
    }
    lastError = wave1.settled[wave1.settled.length - 1]?.error || lastError;
  }

  // STEP 3: Parallel Hedged Wave 2 — Google auto-routed flash-lite-latest + any remaining fast Gemini models
  const wave2Models: string[] = [];
  for (const fast of FAST_SAFETY_WAVE_2) {
    if (!attempted.has(fast) && !wave2Models.includes(fast)) {
      wave2Models.push(fast);
    }
  }
  for (const m of fullChain) {
    if (!attempted.has(m) && !m.startsWith('gemma-') && wave2Models.length < 3) {
      wave2Models.push(m);
    }
  }
  wave2Models.forEach((m) => attempted.add(m));

  if (wave2Models.length > 0) {
    const wave2 = await raceModelWave({
      apiKey: key,
      models: wave2Models,
      body,
      timeoutMs: timeoutMs ?? FALLBACK_TIMEOUT_MS,
    });
    for (const r of wave2.settled) {
      triedModels.push({ model: r.model, status: r.statusLabel });
    }
    if (wave2.winner) {
      return {
        ok: true,
        text: wave2.winner.text,
        modelUsed: wave2.winner.model,
        triedModels,
      };
    }
    lastError = wave2.settled[wave2.settled.length - 1]?.error || lastError;
  }

  // STEP 4: Independent open-weights capacity pool (Gemma 4 31B) + 1 final mobile retry on flash-lite-latest
  const finalWave: string[] = [];
  if (!attempted.has('gemma-4-31b-it')) {
    finalWave.push('gemma-4-31b-it');
    attempted.add('gemma-4-31b-it');
  }
  // Brief 900ms pause in case the phone just switched Wi-Fi <-> 5G, then race flash-lite-latest + gemma
  await delay(900);
  if (!finalWave.includes('gemini-flash-lite-latest')) {
    finalWave.push('gemini-flash-lite-latest');
  }
  if (!finalWave.includes('gemini-3-flash-preview')) {
    finalWave.push('gemini-3-flash-preview');
  }

  const wave3 = await raceModelWave({
    apiKey: key,
    models: finalWave,
    body,
    timeoutMs: GEMMA_TIMEOUT_MS,
  });
  for (const r of wave3.settled) {
    triedModels.push({ model: r.model, status: r.statusLabel });
  }
  if (wave3.winner) {
    return {
      ok: true,
      text: wave3.winner.text,
      modelUsed: wave3.winner.model,
      triedModels,
    };
  }
  lastError = wave3.settled[wave3.settled.length - 1]?.error || lastError;

  return {
    ok: false,
    text: '',
    triedModels,
    error: lastError,
  };
}
