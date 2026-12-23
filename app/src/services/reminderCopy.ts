import { CoachingTone } from '../types/fitness';
import { TriggerPhraseCard, TriggerSituationTag } from './memoryBanks';

const HARD_MODE_FALLBACKS: Record<TriggerSituationTag | 'Default', string[]> = {
  'Late Wake-Up': [
    'Feet on the floor. Log weight now.',
    'Do not negotiate with a half-awake brain. Stand up and move.',
    'Staying in bed ruins the whole day. Get up now.',
    'Clock is running. Shower, dress, execute.',
  ],
  'Phone / Scrolling': [
    'Put the phone down. Finish your next real step.',
    'Close this app. You are trading your future for cheap dopamine.',
    'Stop scrolling on autopilot. Execute.',
    'Zero output comes from this screen. Lock back in.',
  ],
  'Lazy / Excuses': [
    'Nobody is coming to save you. Start the next task now.',
    'Action beats mood. Move now — no excuses.',
    'Zero negotiation. Execute the task in front of you.',
  ],
  'Cravings / Food': [
    'Hold the line. Do not trade a week of discipline for 5 minutes.',
    'Stay on deficit. Walk away from the impulse.',
  ],
  'Skipped Workout': [
    'Show up anyway. 20 minutes minimum — keep the promise.',
    'No skipped standards. Get moving now.',
  ],
  Anytime: [
    'Check your numbers. Stack one clean day.',
    'Discipline is keeping promises when you do not feel like it.',
    'Execute the loop: Launchpad, deep work, walk, sleep on time.',
  ],
  Default: [
    'Stay sharp. Execute the next step now.',
    'Move now. Excuses build nothing.',
  ],
};

export const SHAME_DISMISS_LABELS: readonly string[] = [
  'I CHOOSE EXCUSES',
  'LET OTHERS WIN',
  'I ACCEPT MEDIOCRITY',
  'WASTE THIS HOUR',
  'QUIT ON TODAY',
];

export function pickShameDismissLabel(seed: number = Date.now()): string {
  return SHAME_DISMISS_LABELS[Math.abs(seed) % SHAME_DISMISS_LABELS.length];
}

const LOW_FRICTION_FALLBACKS: Record<TriggerSituationTag | 'Default', string[]> = {
  'Late Wake-Up': [
    'Don’t think about the whole day. Just sit up and put both feet on the floor.',
    'Heavy morning? Switch to Low-Battery mode — just a 2-minute rinse counts today.',
    'One tiny step: walk to the bathroom and splash cold water on your face.',
  ],
  'Phone / Scrolling': [
    'Quick pause — set the phone down face-first and take three slow breaths.',
    'The screen is only numbing things for a minute. Do one small real-world action instead.',
    'You’re safe to step away from this app for 10 minutes. Come back later guilt-free.',
  ],
  'Lazy / Excuses': [
    'Zero pressure to be perfect today. Just pick the smallest 2-minute task and start.',
    'Lower the bar until you can step over it. Five minutes is enough to start.',
  ],
  'Cravings / Food': [
    'Grab a glass of water and check in with how you’re actually feeling first.',
    'You’re doing well overall — take a breath before deciding.',
  ],
  'Skipped Workout': [
    'A short 10-minute walk outside counts. Be steady, not harsh.',
  ],
  Anytime: [
    'One small step at a time. You don’t have to solve the whole month today.',
    'Protect the basics today: water, rinse, one task, sleep on time.',
  ],
  Default: [
    'Take the smallest next step. Progress over perfection today.',
  ],
};

/**
 * Picks a rotated reminder / shield phrase.
 * - Prefers the user's own private on-device Phrase Bank matching the tag (or 'Anytime').
 * - In Low-Friction mode, uses calm, mechanical single-step lines so heavy days don't trigger freeze.
 */
export function pickReminderPhrase(params: {
  tag: TriggerSituationTag;
  tone: CoachingTone;
  phraseBank?: TriggerPhraseCard[];
  longTermGoals?: string;
  seed?: number;
}): { text: string; source: 'phrase_bank' | 'long_term_goal' | 'built_in' } {
  const { tag, tone, phraseBank = [], longTermGoals = '', seed = Date.now() } = params;

  if (tone === 'hard' && phraseBank.length > 0) {
    const tagged = phraseBank.filter(
      (c) =>
        (c.pokePhrase?.trim() || c.title?.trim()) &&
        (c.tags.includes(tag) || c.tags.includes('Anytime'))
    );
    const pool = tagged.length > 0 ? tagged : phraseBank.filter((c) => c.pokePhrase?.trim() || c.title?.trim());
    if (pool.length > 0) {
      const idx = Math.abs(seed) % pool.length;
      const picked = pool[idx];
      return {
        text: (picked.pokePhrase || picked.title).trim(),
        source: 'phrase_bank',
      };
    }
  }

  // Occasionally surface a concise line from Long-Term Goals when available
  if (longTermGoals.trim() && Math.abs(seed) % 4 === 0) {
    const firstLine = longTermGoals
      .split('\n')
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .find((l) => l.length >= 10 && l.length <= 150);
    if (firstLine) {
      return { text: `Goal: ${firstLine}`, source: 'long_term_goal' };
    }
  }

  const bank = tone === 'low_friction' ? LOW_FRICTION_FALLBACKS : HARD_MODE_FALLBACKS;
  const list = bank[tag] ?? bank.Default;
  const idx = Math.abs(seed) % list.length;
  return { text: list[idx], source: 'built_in' };
}

const STRICT_LOCK_FALLBACKS: string[] = [
  'You have a hard life and nobody is coming to save you from it. Put the phone down and go fix it.',
  'Time is up for today. Every extra minute you try to steal here keeps you stuck in the exact place you hate.',
  'Remember why you turned on the hard lock. You are not weak — close this and go do the real work.',
  'You already got your hours today. Comfort is the reason people stay average and overlooked. Locked until midnight.',
  'You asked to be shut out when your willpower ran out. Respect the promise you made to yourself and walk away.',
  'Nobody cares about your excuses — only where you end up. Go earn your respect back.',
];

/**
 * Picks a phrase for a strict zero-undo Hard Lock screen.
 * Always pulls from the user's private Phrase Bank first (regardless of tone mode),
 * falling back to blunt, hard-life reminders if the Phrase Bank is empty.
 */
export function pickStrictLockPhrase(params: {
  phraseBank?: TriggerPhraseCard[];
  seed?: number;
}): { text: string; source: 'phrase_bank' | 'built_in' } {
  const { phraseBank = [], seed = Date.now() } = params;
  const usable = phraseBank.filter((c) => Boolean(c.pokePhrase?.trim() || c.title?.trim()));
  if (usable.length > 0) {
    const tagged = usable.filter(
      (c) => c.tags.includes('Phone / Scrolling') || c.tags.includes('Anytime')
    );
    const pool = tagged.length > 0 ? tagged : usable;
    const picked = pool[Math.abs(seed) % pool.length];
    return {
      text: (picked.pokePhrase || picked.title).trim(),
      source: 'phrase_bank',
    };
  }
  return {
    text: STRICT_LOCK_FALLBACKS[Math.abs(seed) % STRICT_LOCK_FALLBACKS.length],
    source: 'built_in',
  };
}
