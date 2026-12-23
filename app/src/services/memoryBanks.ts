import AsyncStorage from '@react-native-async-storage/async-storage';

const LIFE_STORY_BANK_KEY = '@fitness2027/life_story_bank_v1';
const PHRASE_BANK_KEY = '@fitness2027/phrase_bank_v1';

export type TriggerSituationTag =
  | 'Cravings / Food'
  | 'Lazy / Excuses'
  | 'Late Wake-Up'
  | 'Phone / Scrolling'
  | 'Skipped Workout'
  | 'Anytime';

export const TRIGGER_SITUATION_TAGS: TriggerSituationTag[] = [
  'Cravings / Food',
  'Lazy / Excuses',
  'Late Wake-Up',
  'Phone / Scrolling',
  'Skipped Workout',
  'Anytime',
];

export interface LifeStoryChapter {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
}

export interface LifeStoryBank {
  mainStory: string;
  longTermGoals: string;
  chapters: LifeStoryChapter[];
  updatedAt: string | null;
}

export interface TriggerPhraseCard {
  id: string;
  title: string;
  incident: string;
  pokePhrase: string;
  tags: TriggerSituationTag[];
  updatedAt: string;
}

export const EMPTY_LIFE_STORY_BANK: LifeStoryBank = {
  mainStory: '',
  longTermGoals: '',
  chapters: [],
  updatedAt: null,
};

export async function loadLifeStoryBank(): Promise<LifeStoryBank> {
  try {
    const raw = await AsyncStorage.getItem(LIFE_STORY_BANK_KEY);
    if (!raw) return EMPTY_LIFE_STORY_BANK;
    const parsed = JSON.parse(raw) as Partial<LifeStoryBank>;
    return {
      mainStory: typeof parsed.mainStory === 'string' ? parsed.mainStory : '',
      longTermGoals: typeof parsed.longTermGoals === 'string' ? parsed.longTermGoals : '',
      chapters: Array.isArray(parsed.chapters) ? parsed.chapters : [],
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return EMPTY_LIFE_STORY_BANK;
  }
}

export async function saveLifeStoryBank(bank: LifeStoryBank): Promise<LifeStoryBank> {
  const next: LifeStoryBank = {
    mainStory: bank.mainStory,
    longTermGoals: bank.longTermGoals,
    chapters: bank.chapters,
    updatedAt: new Date().toISOString(),
  };
  try {
    await AsyncStorage.setItem(LIFE_STORY_BANK_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export async function loadPhraseBank(): Promise<TriggerPhraseCard[]> {
  try {
    const raw = await AsyncStorage.getItem(PHRASE_BANK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TriggerPhraseCard[]) : [];
  } catch {
    return [];
  }
}

export async function savePhraseBank(cards: TriggerPhraseCard[]): Promise<TriggerPhraseCard[]> {
  try {
    await AsyncStorage.setItem(PHRASE_BANK_KEY, JSON.stringify(cards));
  } catch {
    // Ignore storage errors
  }
  return cards;
}

/**
 * Merges Phrase Bank cards from Google Sheets with local phone cards cleanly.
 * If the remote Phrase Bank tab is empty while local cards exist, signals shouldPushLocal = true.
 */
export async function hydratePhraseBankFromSheet(
  remotePhrases: TriggerPhraseCard[]
): Promise<{ cards: TriggerPhraseCard[]; shouldPushLocal: boolean }> {
  const local = await loadPhraseBank();
  if (!Array.isArray(remotePhrases) || remotePhrases.length === 0) {
    return { cards: local, shouldPushLocal: local.length > 0 };
  }
  const byId = new Map<string, TriggerPhraseCard>();
  for (const c of local) {
    if (c && c.id) byId.set(c.id, c);
  }
  let addedRemote = false;
  for (const r of remotePhrases) {
    if (!r || !r.id) continue;
    const prev = byId.get(r.id);
    const validTags = (Array.isArray(r.tags) ? r.tags : ['Anytime']).filter((t): t is TriggerSituationTag =>
      TRIGGER_SITUATION_TAGS.includes(t as TriggerSituationTag)
    );
    const normalized: TriggerPhraseCard = {
      id: r.id,
      title: String(r.title || 'Reminder').trim(),
      incident: String(r.incident || '').trim(),
      pokePhrase: String(r.pokePhrase || r.incident || r.title || '').trim(),
      tags: validTags.length > 0 ? validTags : ['Anytime'],
      updatedAt: r.updatedAt || new Date().toISOString(),
    };
    if (!prev || (normalized.updatedAt && normalized.updatedAt > (prev.updatedAt || ''))) {
      byId.set(r.id, normalized);
      addedRemote = true;
    }
  }
  const merged = Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
  if (addedRemote || merged.length !== local.length) {
    await savePhraseBank(merged);
  }
  return { cards: merged, shouldPushLocal: merged.length > remotePhrases.length };
}

/**
 * Formats the separate Life Story Bank and Painful Incident Phrase Bank into clean prompt sections.
 */
export async function buildPersonalBanksPromptSection(): Promise<string> {
  const [storyBank, phraseBank] = await Promise.all([
    loadLifeStoryBank(),
    loadPhraseBank(),
  ]);

  const sections: string[] = [];

  // 0. Dedicated Long-Term Goals Bank
  if (storyBank.longTermGoals.trim()) {
    sections.push(
      `LONG-TERM GOALS & VISION (WHAT HE IS BUILDING TOWARD — KEEP THESE FRONT OF MIND WHEN ADVISING OR PUSHING HIM):\n${storyBank.longTermGoals.trim()}`
    );
  }

  // 1. Dedicated Long-Form Life Story Bank
  const storyParts: string[] = [];
  if (storyBank.mainStory.trim()) {
    storyParts.push(storyBank.mainStory.trim());
  }
  for (const ch of storyBank.chapters) {
    if (ch.title.trim() || ch.body.trim()) {
      storyParts.push(`[${ch.title.trim() || 'Chapter'}]\n${ch.body.trim()}`);
    }
  }
  if (storyParts.length > 0) {
    sections.push(
      `DEDICATED LIFE STORY BANK (WHAT HE HAS LIVED THROUGH — NEVER FORGET THIS):\n${storyParts.join('\n\n')}`
    );
  }

  // 2. Dedicated Painful Incidents & Trigger Phrase Bank
  if (phraseBank.length > 0) {
    const formattedCards = phraseBank
      .map((card, idx) => {
        const when = card.tags.length > 0 ? card.tags.join(', ') : 'Anytime';
        return `${idx + 1}. Incident: "${card.title.trim()}"
   - What happened: ${card.incident.trim()}
   - How to poke / remind him: ${card.pokePhrase.trim()}
   - Deploy when: ${when}`;
      })
      .join('\n');

    sections.push(
      `PAINFUL INCIDENTS & TRIGGER PHRASE BANK (USE THESE TO SNAP HIM OUT OF EXCUSES & DRIVE ACTION):
When he slips, stalls, craves junk, wakes up late, scrolls his phone, or makes excuses, pull directly from the relevant incident and poke angle below. Weave it in naturally like a tough friend who actually remembers his scars — never quote it robotically like a checklist, hit him with it when it actually counts.
${formattedCards}`
    );
  }

  return sections.join('\n\n');
}
