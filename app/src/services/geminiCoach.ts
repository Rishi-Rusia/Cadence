import {
  AppSettings,
  CheckInMode,
  DAY_TYPE_OPTIONS,
  DailyEntry,
  DayTypeOption,
  FinasterideOption,
  TRIGGER_OPTIONS,
  TriggerOption,
  WORKOUT_OPTIONS,
  WorkoutOption,
} from '../types/fitness';
import { normalizeWakeUpTime } from './screenTime';
import { callGeminiWithFallback, resetModelCooldowns } from './geminiRouter';

export interface CoachMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  timestamp: string;
}

export interface ExtractedFitnessData {
  weight?: number | null;
  steps?: number | null;
  workout?: WorkoutOption | null;
  calories?: number | null;
  protein?: number | null;
  dayType?: DayTypeOption | null;
  finasteride?: FinasterideOption | null;
  sleep?: number | null;
  trigger?: TriggerOption | null;
  notes?: string | null;
  wakeUpTime?: string | null;
  screenTime?: number | null;
}

export interface CoachTurnResult {
  ok: boolean;
  reply: string;
  extracted: ExtractedFitnessData;
  readyToConfirm: boolean;
  error?: string;
}

const VALID_WORKOUTS = WORKOUT_OPTIONS.map((w) => w.value);
const VALID_DAY_TYPES = DAY_TYPE_OPTIONS.map((d) => d.value);
const VALID_TRIGGERS = TRIGGER_OPTIONS.map((t) => t.value);

type StepPromptKey =
  | 'wakeUpTime'
  | 'weight'
  | 'finasteride'
  | 'sleep'
  | 'workout'
  | 'nutrition'
  | 'steps'
  | 'dayType'
  | 'trigger';

const MODE_STEP_ORDER: Record<CheckInMode, StepPromptKey[]> = {
  morning: ['wakeUpTime', 'weight', 'finasteride', 'sleep'],
  evening: ['workout', 'nutrition', 'steps', 'dayType', 'trigger'],
  full: [
    'wakeUpTime',
    'weight',
    'finasteride',
    'sleep',
    'workout',
    'nutrition',
    'steps',
    'dayType',
    'trigger',
  ],
};

function isStepFilled(
  step: StepPromptKey,
  data: Partial<ExtractedFitnessData> | DailyEntry | undefined
): boolean {
  if (!data) return false;
  switch (step) {
    case 'wakeUpTime':
      return Boolean(data.wakeUpTime);
    case 'weight':
      return data.weight != null;
    case 'finasteride':
      return data.finasteride != null;
    case 'sleep':
      return data.sleep != null;
    case 'workout':
      return data.workout != null;
    case 'nutrition':
      return data.calories != null;
    case 'steps':
      return data.steps != null;
    case 'dayType':
      return data.dayType != null;
    case 'trigger':
      return data.trigger != null;
  }
}

function getOpeningQuestionForStep(
  step: StepPromptKey,
  name: string,
  lastWeight: number
): string {
  switch (step) {
    case 'wakeUpTime':
      return `Hey ${name}, morning check-in. What time did you wake up today?`;
    case 'weight':
      return `Hey ${name}, morning check-in. Last weigh-in was ${lastWeight.toFixed(1)} kg — what did the scale say today?`;
    case 'finasteride':
      return `Hey ${name}. Did you take your Finasteride today?`;
    case 'sleep':
      return `Hey ${name}. How many hours did you sleep last night?`;
    case 'workout':
      return `Hey ${name}, evening wrap-up. What did you train today, or was it a rest day?`;
    case 'nutrition':
      return `Hey ${name}. What did you eat today? You can list your meals or give calories and protein.`;
    case 'steps':
      return `Hey ${name}. Roughly how many steps did you get today?`;
    case 'dayType':
      return `Hey ${name}. How would you rate your diet today — On Plan, Maintenance, Slightly Off, Social, or Binge?`;
    case 'trigger':
      return `Hey ${name}. Any specific trigger or mood today — On Track, Stress, Craving, or Tired?`;
  }
}

export function buildOpeningGreeting(
  mode: CheckInMode,
  userName: string,
  lastWeight: number,
  prefilledSteps: number | null,
  existing?: DailyEntry
): string {
  const name = userName.trim() || 'Rishi';
  const mergedSeed: Partial<ExtractedFitnessData> = {
    wakeUpTime: existing?.wakeUpTime,
    weight: existing?.weight,
    finasteride: existing?.finasteride,
    sleep: existing?.sleep,
    workout: existing?.workout,
    calories: existing?.calories,
    protein: existing?.protein,
    steps: existing?.steps ?? prefilledSteps,
    dayType: existing?.dayType,
    trigger: existing?.trigger,
  };

  const ordered = MODE_STEP_ORDER[mode];
  const firstMissing = ordered.find((step) => !isStepFilled(step, mergedSeed));

  if (!firstMissing) {
    return `Hey ${name}, looks like everything for this check-in is already logged. Want to change anything, or tap Confirm to sync?`;
  }

  return getOpeningQuestionForStep(firstMissing, name, lastWeight);
}

function sanitizeExtracted(raw: Record<string, unknown> | undefined): ExtractedFitnessData {
  if (!raw || typeof raw !== 'object') return {};
  const out: ExtractedFitnessData = {};

  if (typeof raw.weight === 'number' && raw.weight >= 35 && raw.weight <= 200) {
    out.weight = Number(raw.weight.toFixed(2));
  }
  if (typeof raw.steps === 'number' && raw.steps >= 0 && raw.steps <= 100000) {
    out.steps = Math.round(raw.steps);
  }
  if (typeof raw.workout === 'string' && VALID_WORKOUTS.includes(raw.workout as WorkoutOption)) {
    out.workout = raw.workout as WorkoutOption;
  }
  if (typeof raw.calories === 'number' && raw.calories >= 0 && raw.calories <= 15000) {
    out.calories = Math.round(raw.calories);
  }
  if (typeof raw.protein === 'number' && raw.protein >= 0 && raw.protein <= 400) {
    out.protein = Math.round(raw.protein);
  }
  if (typeof raw.dayType === 'string' && VALID_DAY_TYPES.includes(raw.dayType as DayTypeOption)) {
    out.dayType = raw.dayType as DayTypeOption;
  }
  if (raw.finasteride === 'Yes' || raw.finasteride === 'No') {
    out.finasteride = raw.finasteride;
  }
  if (typeof raw.sleep === 'number' && raw.sleep >= 1 && raw.sleep <= 18) {
    out.sleep = Number(raw.sleep.toFixed(1));
  }
  if (typeof raw.trigger === 'string' && VALID_TRIGGERS.includes(raw.trigger as TriggerOption)) {
    out.trigger = raw.trigger as TriggerOption;
  }
  if (typeof raw.notes === 'string' && raw.notes.trim()) {
    out.notes = raw.notes.trim();
  }
  if (typeof raw.wakeUpTime === 'string' && raw.wakeUpTime.trim()) {
    const norm = normalizeWakeUpTime(raw.wakeUpTime);
    if (norm) out.wakeUpTime = norm;
  }
  if (typeof raw.screenTime === 'number' && raw.screenTime >= 0 && raw.screenTime <= 24) {
    out.screenTime = Number(raw.screenTime.toFixed(1));
  }
  return out;
}

export async function testGeminiApiKey(
  apiKey: string,
  preferredModel: string = 'gemini-4-hydrogen'
): Promise<{ ok: boolean; message: string }> {
  const key = apiKey.trim();
  if (!key) {
    return { ok: false, message: 'Paste your Gemini API key first.' };
  }
  resetModelCooldowns();
  const res = await callGeminiWithFallback({
    apiKey: key,
    preferredModel,
    bypassCooldowns: true,
    body: {
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
      generationConfig: { maxOutputTokens: 256 },
    },
  });

  if (!res.ok || !res.modelUsed) {
    return { ok: false, message: res.error || 'Could not reach Gemini.' };
  }

  if (res.modelUsed === preferredModel) {
    return { ok: true, message: `Connected directly to ${res.modelUsed} ✓` };
  }

  const skipped = res.triedModels
    .filter((t) => t.status !== 'OK')
    .map((t) => `${t.model.replace('gemini-', '')} (${t.status})`)
    .join(' → ');

  return {
    ok: true,
    message: `Auto-routed to ${res.modelUsed} ✓ (${skipped} busy right now)`,
  };
}

export async function runCoachTurn(params: {
  apiKey: string;
  mode: CheckInMode;
  dateKey: string;
  settings: AppSettings;
  messages: CoachMessage[];
  currentExtracted: ExtractedFitnessData;
  recentSummary: string;
}): Promise<CoachTurnResult> {
  const { apiKey, mode, dateKey, settings, messages, currentExtracted, recentSummary } = params;
  const key = apiKey.trim();

  if (!key) {
    return {
      ok: false,
      reply: 'Add your free Gemini API key in Settings first so I can chat with you!',
      extracted: currentExtracted,
      readyToConfirm: false,
      error: 'Missing Gemini API key.',
    };
  }

  const orderedSteps = MODE_STEP_ORDER[mode];
  const stepDescriptions: Record<StepPromptKey, string> = {
    wakeUpTime: 'wakeUpTime (exact time woke up, e.g. "7:15 AM")',
    weight: 'weight (morning scale weight in kg)',
    finasteride: 'finasteride ("Yes" or "No")',
    sleep: 'sleep (hours slept last night)',
    workout: 'workout (Rest, Push, Pull, Legs, Upper, Lower, Full Body, or Cardio)',
    nutrition: 'calories & protein (ask what they ate or total calories/protein)',
    steps: 'steps (daily step count)',
    dayType: 'dayType (On Plan, Maintenance, Slightly Off, Fast, Social / Outing, or Binge)',
    trigger: 'trigger (On Track, Stress, Low Mood / Lonely, Under-ate Earlier, Poor Sleep / Tired, Social / Outing, or Craving / Impulse)',
  };

  const orderedListText = orderedSteps
    .map((s, idx) => `${idx + 1}. ${stepDescriptions[s]}`)
    .join('\n');

  const systemPrompt = `You are ${settings.userName || 'Rishi'}'s direct, concise fitness check-in assistant inside their 2027 Fitness Tracker app.
Today's date: ${dateKey}. Check-in mode: ${mode.toUpperCase()}.

ORDERED STEP-BY-STEP QUESTION SEQUENCE (ASK STRICTLY ONE STEP AT A TIME):
${orderedListText}

User targets: Base Maintenance ${settings.baseMaintenance} kcal, Target Calories ${settings.targetCalories} kcal, Target Protein ${settings.targetProtein}g, Target Steps ${settings.targetSteps}, Goal Weight ${settings.goalWeight} kg.
Recent context: ${recentSummary || 'No recent entries yet.'}
Already extracted so far for today: ${JSON.stringify(currentExtracted)}

STRICT RULES:
1. ONE QUESTION AT A TIME — NEVER bundle multiple questions into one message. Briefly confirm what the user just gave you (e.g. "Got it, 79.6 kg." or "Logged Push day."), then ask ONLY the SINGLE next unlogged step from the ordered sequence above.
2. Keep "reply" VERY SHORT (1 to 2 natural sentences, under 28 words) with NO markdown, NO asterisks, NO bullet lists.
3. Extract ALL fitness values mentioned in the user's answer and merge them with "Already extracted so far". Never drop previously extracted fields unless the user corrects them. If the user volunteers multiple items at once, save all of them and automatically jump to the SINGLE next still-missing step.
4. If the user describes meals (e.g. "2 eggs, chicken rice bowl, whey shake, 2 parathas"), estimate realistic calories and protein (Indian/general portions), fill calories & protein, briefly mention your estimate, and then ask the SINGLE next missing step.
5. ONLY use exact allowed values for dropdown fields:
   - workout: ${VALID_WORKOUTS.join(', ')} (use "Rest" if no workout; chest/shoulder -> "Push", back/biceps -> "Pull")
   - dayType: ${VALID_DAY_TYPES.join(', ')}
   - finasteride: "Yes" or "No"
   - trigger: ${VALID_TRIGGERS.join(', ')}
6. If the user says "skip" for the current step, leave that field null and move strictly to the SINGLE next step in the sequence (do not ask it again).
7. Set "readyToConfirm": true ONLY once every step in the sequence is answered or skipped, OR if the user says "that's all", "log it", or "done". When readyToConfirm is true, tell them briefly to tap Confirm & Sync.
8. Leave unmentioned or skipped fields as null (NEVER put 0 for skipped weight/sleep/calories).`;

  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    if (contents.length === 0 && role === 'model') {
      contents.push({ role: 'user', parts: [{ text: `Start ${mode} check-in.` }] });
    }
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push({ text: m.text });
    } else {
      contents.push({ role, parts: [{ text: m.text }] });
    }
  }

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      reply: { type: 'STRING' },
      readyToConfirm: { type: 'BOOLEAN' },
      extracted: {
        type: 'OBJECT',
        properties: {
          weight: { type: 'NUMBER', nullable: true },
          steps: { type: 'INTEGER', nullable: true },
          workout: { type: 'STRING', nullable: true },
          calories: { type: 'INTEGER', nullable: true },
          protein: { type: 'INTEGER', nullable: true },
          dayType: { type: 'STRING', nullable: true },
          finasteride: { type: 'STRING', nullable: true },
          sleep: { type: 'NUMBER', nullable: true },
          trigger: { type: 'STRING', nullable: true },
          notes: { type: 'STRING', nullable: true },
          wakeUpTime: { type: 'STRING', nullable: true },
          screenTime: { type: 'NUMBER', nullable: true },
        },
      },
    },
    required: ['reply', 'readyToConfirm', 'extracted'],
  };

  try {
    const res = await callGeminiWithFallback({
      apiKey: key,
      preferredModel: settings.aiModel || 'gemini-4-hydrogen',
      body: {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json',
          responseSchema,
        },
      },
    });

    if (!res.ok || !res.text) {
      return {
        ok: false,
        reply: `Couldn't reach Gemini (${res.error ?? 'unavailable'}). Try again in a moment.`,
        extracted: currentExtracted,
        readyToConfirm: false,
        error: res.error,
      };
    }

    const cleanJson = res.text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleanJson) as {
      reply?: string;
      readyToConfirm?: boolean;
      extracted?: Record<string, unknown>;
    };

    const sanitized = sanitizeExtracted(parsed.extracted);
    const merged: ExtractedFitnessData = { ...currentExtracted, ...sanitized };

    return {
      ok: true,
      reply: (parsed.reply || 'Got it! Review your summary below and tap Confirm & Sync.').trim(),
      extracted: merged,
      readyToConfirm: Boolean(parsed.readyToConfirm),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected error parsing AI response.';
    return {
      ok: false,
      reply: 'Sorry, I hit a snag processing that. Try saying it again or tap Confirm below.',
      extracted: currentExtracted,
      readyToConfirm: false,
      error: msg,
    };
  }
}
