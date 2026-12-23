import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSettings, DailyEntry } from '../types/fitness';
import { computeDailyDeficit, getSortedEntries } from './storage';
import { callGeminiWithFallback } from './geminiRouter';
import { loadPersonalContextVault } from './lifeCoach';
import { buildPersonalBanksPromptSection } from './memoryBanks';

const CACHE_KEY = '@fitness2027/ai_stats_analysis_v1';

export interface AiStatsAnalysis {
  headline: string;
  momentumScore: number;
  projectionVerdict: string;
  whatsWorking: string[];
  blindSpots: string[];
  nextAction: string;
  generatedAt: string;
  analyzedEntryCount: number;
  modelUsed: string;
}

export interface ProjectionSummaryInput {
  currentWeight: number;
  goalWeight: number;
  paceLabel: string;
  dailyDeficit: number;
  weeklyKgLoss: number;
  projectedGoalDate: string | null;
  weightIn30d: number;
  weightIn90d: number;
  avgWakeUp: string | null;
  avgScreenHours: number | null;
  finasteridePct: number | null;
}

export async function loadCachedAiAnalysis(): Promise<AiStatsAnalysis | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AiStatsAnalysis;
  } catch {
    return null;
  }
}

export async function generateAiStatsAnalysis(params: {
  entries: Record<string, DailyEntry>;
  settings: AppSettings;
  projection: ProjectionSummaryInput;
}): Promise<{ ok: boolean; analysis?: AiStatsAnalysis; error?: string }> {
  const { entries, settings, projection } = params;
  const apiKey = settings.geminiApiKey.trim();
  if (!apiKey) {
    return { ok: false, error: 'Add your Gemini API key in Settings first.' };
  }

  const sorted = getSortedEntries(entries);
  if (sorted.length === 0) {
    return {
      ok: false,
      error: 'Log at least 1 day in your Google Sheet so AI has real data to analyze.',
    };
  }

  const recent = sorted.slice(0, 30);
  const compactRows = recent.map((e) => ({
    date: e.date,
    weight: e.weight ?? null,
    steps: e.steps ?? null,
    workout: e.workout ?? null,
    calories: e.calories ?? null,
    protein: e.protein ?? null,
    deficit: computeDailyDeficit(e, settings),
    dayType: e.dayType ?? null,
    finasteride: e.finasteride ?? null,
    sleep: e.sleep ?? null,
    wakeUpTime: e.wakeUpTime ?? null,
    screenTimeHrs: e.screenTime ?? null,
    trigger: e.trigger ?? null,
    notes: e.notes ?? null,
  }));

  const [vault, personalBanks] = await Promise.all([
    loadPersonalContextVault(),
    buildPersonalBanksPromptSection(),
  ]);

  const systemPrompt = `You are ${settings.userName || 'Rishi'}'s direct, tough, no-BS personal performance analyst — Jocko Willink calm steel mixed with a loyal older brother who refuses to sugarcoat reality.
Analyze ONLY the real logged Google Sheet data provided. NEVER invent data that isn't logged; if only 1-3 days are logged, say so plainly and still call out every real pattern in those entries (calories, steps, cravings/triggers, wake-up time, sleep, screen time, protein).
${settings.userName || 'Rishi'}'s motivation fuel: ${vault.fuelIncidents} | What moves him: ${vault.whatMovesMe}
${personalBanks ? `\n${personalBanks}\n` : ''}
Keep every field sharp, honest, blunt, and practical (no markdown symbols, no asterisks, no soft corporate fluff):
- headline: 1 hard-hitting sentence (max 18 words) calling the current trajectory straight.
- momentumScore: integer 0-100 reflecting true execution and discipline (don't inflate it).
- projectionVerdict: 1-2 blunt sentences evaluating the projected goal timeline and what will derail it if he gets soft.
- whatsWorking: 2-3 short, earned bullets citing actual numbers from the log.
- blindSpots: 2-3 brutally honest bullets calling out exact weak links (e.g. low steps, missing protein, late wake-up, night cravings, screen time over cap).
- nextAction: 1 concrete, non-negotiable move for the next 72 hours.`;

  const userPrompt = JSON.stringify({
    targets: {
      startingWeight: settings.startingWeight,
      goalWeight: settings.goalWeight,
      baseMaintenance: settings.baseMaintenance,
      targetCalories: settings.targetCalories,
      targetProtein: settings.targetProtein,
      targetSteps: settings.targetSteps,
      targetScreenTimeHrs: settings.targetScreenTime,
    },
    projection,
    totalLoggedDays: sorted.length,
    recentEntries: compactRows,
  });

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      headline: { type: 'STRING' },
      momentumScore: { type: 'INTEGER' },
      projectionVerdict: { type: 'STRING' },
      whatsWorking: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
      blindSpots: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
      nextAction: { type: 'STRING' },
    },
    required: [
      'headline',
      'momentumScore',
      'projectionVerdict',
      'whatsWorking',
      'blindSpots',
      'nextAction',
    ],
  };

  try {
    const res = await callGeminiWithFallback({
      apiKey,
      preferredModel: settings.aiModel || 'gemini-4-hydrogen',
      body: {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.45,
          maxOutputTokens: 2048,
          responseMimeType: 'application/json',
          responseSchema,
        },
      },
    });

    if (!res.ok || !res.text) {
      return { ok: false, error: res.error ?? 'Could not generate AI analysis.' };
    }

    const d = JSON.parse(res.text) as Record<string, unknown>;
    const usedModel = res.modelUsed || settings.aiModel || 'gemini-4-hydrogen';
    const analysis: AiStatsAnalysis = {
      headline: String(d.headline || 'Solid start — keep stacking consistent days.'),
      momentumScore: Math.max(0, Math.min(100, Math.round(Number(d.momentumScore) || 70))),
      projectionVerdict: String(
        d.projectionVerdict || 'Stay consistent with your daily deficit to hit your goal.'
      ),
      whatsWorking: Array.isArray(d.whatsWorking)
        ? d.whatsWorking.map(String).filter(Boolean).slice(0, 3)
        : [],
      blindSpots: Array.isArray(d.blindSpots)
        ? d.blindSpots.map(String).filter(Boolean).slice(0, 3)
        : [],
      nextAction: String(d.nextAction || 'Lock in your steps, protein, and wake-up time tomorrow.'),
      generatedAt: new Date().toISOString(),
      analyzedEntryCount: sorted.length,
      modelUsed: usedModel,
    };

    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(analysis)).catch(() => {});
    return { ok: true, analysis };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error reaching Gemini.',
    };
  }
}
