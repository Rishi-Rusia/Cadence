import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { DayTypeColors, Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import {
  AppSettings,
  DAY_TYPE_OPTIONS,
  DailyEntry,
  DayTypeOption,
  FinasterideOption,
  TRIGGER_OPTIONS,
  TriggerOption,
  WORKOUT_OPTIONS,
  WorkoutOption,
} from '../types/fitness';
import { computeDailyDeficit, formatReadableDate } from '../services/storage';
import { formatHoursAsHM } from '../services/screenTime';

export type SaveEntryFn = (
  dateKey: string,
  patch: Partial<DailyEntry>,
  fieldsToSync: (keyof DailyEntry)[]
) => Promise<{ synced: boolean; message: string }>;

interface DaySummaryViewProps {
  entry: DailyEntry;
  settings: AppSettings;
  onBack: () => void;
  onSaveEntry: SaveEntryFn;
  onGenerateDaySummary?: (dateKey: string) => Promise<void>;
  generatingSummary?: boolean;
}

interface EntryDraft {
  weight: string;
  calories: string;
  protein: string;
  steps: string;
  workout: WorkoutOption | null;
  dayType: DayTypeOption | null;
  trigger: TriggerOption | null;
  wakeUpTime: string;
  sleep: string;
  screenTime: string;
  shower: boolean | null;
  roomReset: boolean | null;
  finasteride: FinasterideOption | null;
  wentToOffice: boolean | null;
  studyMinutes: string;
  studyLog: string;
  notes: string;
  daySummary: string;
}

function getStudyMinutes(entry: DailyEntry): number | null {
  if (typeof entry.studyMinutes === 'number') return Math.round(entry.studyMinutes);
  if (typeof entry.focusHours === 'number' && entry.focusHours > 0) {
    return Math.round(entry.focusHours * 60);
  }
  return null;
}

function buildDraft(entry: DailyEntry): EntryDraft {
  const studyMins = getStudyMinutes(entry);
  return {
    weight: entry.weight != null ? String(entry.weight) : '',
    calories: entry.calories != null ? String(entry.calories) : '',
    protein: entry.protein != null ? String(entry.protein) : '',
    steps: entry.steps != null ? String(entry.steps) : '',
    workout: entry.workout ?? null,
    dayType: entry.dayType ?? null,
    trigger: entry.trigger ?? null,
    wakeUpTime: entry.wakeUpTime ?? '',
    sleep: entry.sleep != null ? String(entry.sleep) : '',
    screenTime: entry.screenTime != null ? String(entry.screenTime) : '',
    shower: entry.shower ?? null,
    roomReset: entry.roomReset ?? null,
    finasteride: entry.finasteride ?? null,
    wentToOffice: entry.wentToOffice ?? null,
    studyMinutes: studyMins != null ? String(studyMins) : '',
    studyLog: entry.studyLog ?? '',
    notes: entry.notes ?? '',
    daySummary: entry.daySummary ?? '',
  };
}

function parseNullableNumber(raw: string, decimals?: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  if (typeof decimals === 'number') {
    return Number(n.toFixed(decimals));
  }
  return Math.round(n);
}

function parseNullableText(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatFullDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatStudyDisplay(mins: number | null): string {
  if (mins == null) return '—';
  if (mins === 0) return '0 min';
  const hrs = Number((mins / 60).toFixed(1));
  return mins >= 60 ? `${mins} min (${hrs}h)` : `${mins} min`;
}

export const DaySummaryView: React.FC<DaySummaryViewProps> = ({
  entry,
  settings,
  onBack,
  onSaveEntry,
  onGenerateDaySummary,
  generatingSummary = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<EntryDraft>(() => buildDraft(entry));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setDraft(buildDraft(entry));
    setIsEditing(false);
    setNotice(null);
  }, [entry.date]);

  useEffect(() => {
    if (!isEditing) {
      setDraft(buildDraft(entry));
    }
  }, [entry, isEditing]);

  const previewEntry = useMemo<DailyEntry>(() => {
    if (!isEditing) return entry;
    return {
      ...entry,
      weight: parseNullableNumber(draft.weight, 1),
      calories: parseNullableNumber(draft.calories),
      steps: parseNullableNumber(draft.steps),
      dayType: draft.dayType,
    };
  }, [entry, isEditing, draft.weight, draft.calories, draft.steps, draft.dayType]);

  const deficit = computeDailyDeficit(previewEntry, settings);
  const dtStyle = previewEntry.dayType ? DayTypeColors[previewEntry.dayType] : undefined;
  const studyMins = getStudyMinutes(entry);

  const handleStartEdit = () => {
    Haptics.selectionAsync().catch(() => {});
    setDraft(buildDraft(entry));
    setNotice(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    Haptics.selectionAsync().catch(() => {});
    setDraft(buildDraft(entry));
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (saving) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    const nextWeight = parseNullableNumber(draft.weight, 1);
    const nextCalories = parseNullableNumber(draft.calories);
    const nextProtein = parseNullableNumber(draft.protein);
    const nextSteps = parseNullableNumber(draft.steps);
    const nextSleep = parseNullableNumber(draft.sleep, 1);
    const nextScreenTime = parseNullableNumber(draft.screenTime, 1);
    const nextStudyMins = parseNullableNumber(draft.studyMinutes);
    const nextWake = parseNullableText(draft.wakeUpTime);
    const nextStudyLog = parseNullableText(draft.studyLog);
    const nextNotes = parseNullableText(draft.notes);
    const nextSummary = parseNullableText(draft.daySummary);

    const patch: Partial<DailyEntry> = {};
    const fields: (keyof DailyEntry)[] = [];

    const setIfChanged = <K extends keyof DailyEntry>(
      key: K,
      prevVal: DailyEntry[K] | null | undefined,
      nextVal: DailyEntry[K]
    ) => {
      const normalizedPrev = prevVal === undefined ? null : prevVal;
      const normalizedNext = nextVal === undefined ? null : nextVal;
      if (normalizedPrev !== normalizedNext) {
        patch[key] = nextVal;
        fields.push(key);
      }
    };

    setIfChanged('weight', entry.weight, nextWeight);
    setIfChanged('calories', entry.calories, nextCalories);
    setIfChanged('protein', entry.protein, nextProtein);
    setIfChanged('steps', entry.steps, nextSteps);
    setIfChanged('workout', entry.workout, draft.workout);
    setIfChanged('dayType', entry.dayType, draft.dayType);
    setIfChanged('trigger', entry.trigger, draft.trigger);
    setIfChanged('wakeUpTime', entry.wakeUpTime, nextWake);
    setIfChanged('sleep', entry.sleep, nextSleep);
    setIfChanged('screenTime', entry.screenTime, nextScreenTime);
    setIfChanged('shower', entry.shower, draft.shower);
    setIfChanged('roomReset', entry.roomReset, draft.roomReset);
    setIfChanged('finasteride', entry.finasteride, draft.finasteride);
    setIfChanged('wentToOffice', entry.wentToOffice, draft.wentToOffice);
    setIfChanged('studyMinutes', studyMins, nextStudyMins);
    if (fields.includes('studyMinutes')) {
      const nextFocusHours =
        nextStudyMins != null ? Number((nextStudyMins / 60).toFixed(2)) : null;
      patch.focusHours = nextFocusHours;
      fields.push('focusHours');
    }
    setIfChanged('studyLog', entry.studyLog, nextStudyLog);
    setIfChanged('notes', entry.notes, nextNotes);
    setIfChanged('daySummary', entry.daySummary, nextSummary);

    if (fields.length === 0) {
      setIsEditing(false);
      return;
    }

    setSaving(true);
    try {
      const res = await onSaveEntry(entry.date, patch, fields);
      setIsEditing(false);
      setNotice({
        ok: res.synced,
        text: res.synced ? 'Saved & synced to Google Sheet' : res.message,
      });
    } finally {
      setSaving(false);
    }
  };

  const syncMeta =
    entry.syncStatus === 'synced'
      ? { label: 'Synced', color: Palette.sage }
      : entry.syncStatus === 'error'
        ? { label: 'Sync error', color: Palette.crimson }
        : entry.syncStatus === 'pending'
          ? { label: 'Pending sync', color: Palette.amber }
          : { label: 'Saved locally', color: Palette.inkMuted };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
    >
      {/* Single quiet top bar */}
      <View style={styles.topBar}>
        {isEditing ? (
          <Pressable
            onPress={handleCancelEdit}
            disabled={saving}
            hitSlop={HIT_SLOP.sm}
            style={({ pressed }) => [styles.topLeftBtn, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onBack();
            }}
            hitSlop={HIT_SLOP.sm}
            style={({ pressed }) => [styles.topLeftBtn, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="chevron-back" size={19} color={Palette.teal} />
            <Text style={styles.backText}>History</Text>
          </Pressable>
        )}

        <Text style={styles.topTitle} numberOfLines={1}>
          {isEditing ? 'Edit Day' : formatReadableDate(entry.date)}
        </Text>

        <View style={styles.topRightWrap}>
          {isEditing ? (
            <Pressable
              onPress={handleSave}
              disabled={saving}
              hitSlop={HIT_SLOP.sm}
              style={({ pressed }) => [
                styles.savePill,
                (pressed || saving) && { opacity: 0.8 },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={Palette.cream} />
              ) : (
                <Text style={styles.savePillText}>Save</Text>
              )}
            </Pressable>
          ) : (
            <Pressable
              onPress={handleStartEdit}
              hitSlop={HIT_SLOP.sm}
              style={({ pressed }) => [styles.editPill, pressed && { opacity: 0.75 }]}
            >
              <Text style={styles.editPillText}>Edit</Text>
            </Pressable>
          )}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {notice && (
          <View
            style={[
              styles.noticeBox,
              {
                backgroundColor: notice.ok ? Palette.sageBg : Palette.surfaceAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.noticeText,
                { color: notice.ok ? Palette.sage : Palette.inkSecondary },
              ]}
            >
              {notice.text}
            </Text>
          </View>
        )}

        {/* Overview Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroMetaRow}>
            <Text style={styles.heroDate} numberOfLines={1}>
              {formatFullDate(entry.date)}
            </Text>
            {previewEntry.dayType && dtStyle ? (
              <View style={[styles.dtPill, { backgroundColor: dtStyle.bg }]}>
                <Text style={[styles.dtPillText, { color: dtStyle.fg }]}>
                  {previewEntry.dayType}
                </Text>
              </View>
            ) : null}
          </View>

          <Text style={[styles.syncLabel, { color: syncMeta.color }]}>
            {syncMeta.label}
            {entry.goalsDone ? ` · Goals ${entry.goalsDone}` : ''}
          </Text>

          {!isEditing && entry.daySummary ? (
            <Text style={styles.summaryParagraph}>{entry.daySummary}</Text>
          ) : !isEditing && onGenerateDaySummary ? (
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onGenerateDaySummary(entry.date);
              }}
              disabled={generatingSummary}
              style={({ pressed }) => [styles.genLink, pressed && { opacity: 0.7 }]}
            >
              {generatingSummary ? (
                <ActivityIndicator size="small" color={Palette.tealMuted} />
              ) : (
                <Ionicons name="sparkles-outline" size={13} color={Palette.tealMuted} />
              )}
              <Text style={styles.genLinkText}>
                {generatingSummary ? 'Generating day summary...' : 'Generate day summary'}
              </Text>
            </Pressable>
          ) : null}

          <View style={styles.kpiRow}>
            <View style={styles.kpiItem}>
              <Text style={styles.kpiLabel}>Weight</Text>
              <Text style={styles.kpiVal}>
                {previewEntry.weight != null ? `${previewEntry.weight.toFixed(1)} kg` : '—'}
              </Text>
            </View>
            <View style={styles.kpiItem}>
              <Text style={styles.kpiLabel}>Calories</Text>
              <Text style={styles.kpiVal}>
                {previewEntry.calories != null
                  ? previewEntry.calories.toLocaleString()
                  : '—'}
              </Text>
            </View>
            <View style={styles.kpiItem}>
              <Text style={styles.kpiLabel}>Deficit</Text>
              <Text
                style={[
                  styles.kpiVal,
                  deficit != null && {
                    color: deficit >= 0 ? Palette.sage : Palette.crimson,
                  },
                ]}
              >
                {deficit == null ? '—' : deficit >= 0 ? `+${deficit}` : `${deficit}`}
              </Text>
            </View>
          </View>
        </View>

        {/* Body & Nutrition */}
        <Text style={styles.groupLabel}>BODY & NUTRITION</Text>
        <View style={styles.groupCard}>
          <FieldRow
            label="Weight"
            editing={isEditing}
            display={entry.weight != null ? `${entry.weight.toFixed(1)} kg` : '—'}
            value={draft.weight}
            onChangeText={(t) => setDraft((d) => ({ ...d, weight: t }))}
            keyboardType="decimal-pad"
            unit="kg"
            placeholder="0.0"
          />
          <View style={styles.divider} />
          <FieldRow
            label="Calories"
            editing={isEditing}
            display={entry.calories != null ? `${entry.calories.toLocaleString()} kcal` : '—'}
            value={draft.calories}
            onChangeText={(t) => setDraft((d) => ({ ...d, calories: t }))}
            keyboardType="number-pad"
            unit="kcal"
            placeholder="0"
          />
          <View style={styles.divider} />
          <FieldRow
            label="Protein"
            editing={isEditing}
            display={entry.protein != null ? `${entry.protein} g` : '—'}
            value={draft.protein}
            onChangeText={(t) => setDraft((d) => ({ ...d, protein: t }))}
            keyboardType="number-pad"
            unit="g"
            placeholder="0"
          />
          <View style={styles.divider} />
          <FieldRow
            label="Steps"
            editing={isEditing}
            display={entry.steps != null ? entry.steps.toLocaleString() : '—'}
            value={draft.steps}
            onChangeText={(t) => setDraft((d) => ({ ...d, steps: t }))}
            keyboardType="number-pad"
            placeholder="0"
          />
          <View style={styles.divider} />
          <ChoiceRow
            label="Workout"
            editing={isEditing}
            value={isEditing ? draft.workout : entry.workout ?? null}
            options={WORKOUT_OPTIONS.map((w) => w.value)}
            onSelect={(v) => setDraft((d) => ({ ...d, workout: v }))}
          />
          <View style={styles.divider} />
          <ChoiceRow
            label="Day Type"
            editing={isEditing}
            value={isEditing ? draft.dayType : entry.dayType ?? null}
            options={DAY_TYPE_OPTIONS.map((o) => o.value)}
            onSelect={(v) => setDraft((d) => ({ ...d, dayType: v }))}
          />
          <View style={styles.divider} />
          <ChoiceRow
            label="Trigger / Mood"
            editing={isEditing}
            value={isEditing ? draft.trigger : entry.trigger ?? null}
            options={TRIGGER_OPTIONS.map((t) => t.value)}
            onSelect={(v) => setDraft((d) => ({ ...d, trigger: v }))}
          />
        </View>

        {/* Sleep & Habits */}
        <Text style={styles.groupLabel}>SLEEP & HABITS</Text>
        <View style={styles.groupCard}>
          <FieldRow
            label="Wake-up Time"
            editing={isEditing}
            display={entry.wakeUpTime ?? '—'}
            value={draft.wakeUpTime}
            onChangeText={(t) => setDraft((d) => ({ ...d, wakeUpTime: t }))}
            keyboardType="default"
            placeholder="8:30 AM"
            inputWidth={110}
          />
          <View style={styles.divider} />
          <FieldRow
            label="Sleep"
            editing={isEditing}
            display={entry.sleep != null ? `${entry.sleep} hrs` : '—'}
            value={draft.sleep}
            onChangeText={(t) => setDraft((d) => ({ ...d, sleep: t }))}
            keyboardType="decimal-pad"
            unit="hrs"
            placeholder="0.0"
          />
          <View style={styles.divider} />
          <YesNoRow
            label="Shower"
            editing={isEditing}
            value={isEditing ? draft.shower : entry.shower ?? null}
            extraDisplay={!isEditing && entry.shower && entry.showerAt ? `Yes · ${entry.showerAt}` : undefined}
            onChange={(v) => setDraft((d) => ({ ...d, shower: v }))}
          />
          <View style={styles.divider} />
          <YesNoRow
            label="Room Reset"
            editing={isEditing}
            value={isEditing ? draft.roomReset : entry.roomReset ?? null}
            onChange={(v) => setDraft((d) => ({ ...d, roomReset: v }))}
          />
          <View style={styles.divider} />
          <YesNoRow
            label="Finasteride"
            editing={isEditing}
            value={
              (isEditing ? draft.finasteride : entry.finasteride) === 'Yes'
                ? true
                : (isEditing ? draft.finasteride : entry.finasteride) === 'No'
                  ? false
                  : null
            }
            onChange={(v) =>
              setDraft((d) => ({
                ...d,
                finasteride: v === true ? 'Yes' : v === false ? 'No' : null,
              }))
            }
          />
          <View style={styles.divider} />
          <FieldRow
            label="Screen Time"
            editing={isEditing}
            display={entry.screenTime != null ? formatHoursAsHM(entry.screenTime) : '—'}
            value={draft.screenTime}
            onChangeText={(t) => setDraft((d) => ({ ...d, screenTime: t }))}
            keyboardType="decimal-pad"
            unit="hrs"
            placeholder="0.0"
          />
        </View>

        {/* Work & Study */}
        <Text style={styles.groupLabel}>WORK & STUDY</Text>
        <View style={styles.groupCard}>
          <YesNoRow
            label="Went to Office"
            editing={isEditing}
            value={isEditing ? draft.wentToOffice : entry.wentToOffice ?? null}
            onChange={(v) => setDraft((d) => ({ ...d, wentToOffice: v }))}
          />
          <View style={styles.divider} />
          <FieldRow
            label="Study Time"
            editing={isEditing}
            display={formatStudyDisplay(studyMins)}
            value={draft.studyMinutes}
            onChangeText={(t) => setDraft((d) => ({ ...d, studyMinutes: t }))}
            keyboardType="number-pad"
            unit="min"
            placeholder="0"
          />
          {(isEditing || Boolean(entry.studyLog)) && (
            <>
              <View style={styles.divider} />
              <TextBlockRow
                label="Study Log"
                editing={isEditing}
                value={isEditing ? draft.studyLog : entry.studyLog ?? ''}
                onChangeText={(t) => setDraft((d) => ({ ...d, studyLog: t }))}
                placeholder="What you studied..."
              />
            </>
          )}
        </View>

        {/* Notes & Day Summary */}
        <Text style={styles.groupLabel}>NOTES & SUMMARY</Text>
        <View style={styles.groupCard}>
          {isEditing && (
            <>
              <TextBlockRow
                label="Day Summary"
                editing
                value={draft.daySummary}
                onChangeText={(t) => setDraft((d) => ({ ...d, daySummary: t }))}
                placeholder="Concise recap of the day..."
              />
              <View style={styles.divider} />
            </>
          )}
          <TextBlockRow
            label="Notes"
            editing={isEditing}
            value={isEditing ? draft.notes : entry.notes ?? ''}
            onChangeText={(t) => setDraft((d) => ({ ...d, notes: t }))}
            placeholder="Add notes for this day..."
            emptyText="No notes"
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

interface FieldRowProps {
  label: string;
  editing: boolean;
  display: string;
  value: string;
  onChangeText: (text: string) => void;
  keyboardType: 'default' | 'number-pad' | 'decimal-pad';
  unit?: string;
  placeholder?: string;
  inputWidth?: number;
}

const FieldRow: React.FC<FieldRowProps> = ({
  label,
  editing,
  display,
  value,
  onChangeText,
  keyboardType,
  unit,
  placeholder,
  inputWidth = 84,
}) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    {editing ? (
      <View style={styles.inputWrap}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          placeholder={placeholder}
          placeholderTextColor={Palette.inkMuted}
          style={[styles.inlineInput, { width: inputWidth }]}
          returnKeyType="done"
        />
        {unit ? <Text style={styles.unitText}>{unit}</Text> : null}
      </View>
    ) : (
      <Text style={[styles.rowVal, display === '—' && styles.rowValMuted]} numberOfLines={1}>
        {display}
      </Text>
    )}
  </View>
);

interface YesNoRowProps {
  label: string;
  editing: boolean;
  value: boolean | null;
  extraDisplay?: string;
  onChange: (next: boolean | null) => void;
}

const YesNoRow: React.FC<YesNoRowProps> = ({
  label,
  editing,
  value,
  extraDisplay,
  onChange,
}) => {
  const display = extraDisplay ?? (value === true ? 'Yes' : value === false ? 'No' : '—');
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      {editing ? (
        <View style={styles.segWrap}>
          {([true, false] as const).map((opt) => {
            const active = value === opt;
            return (
              <Pressable
                key={String(opt)}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  onChange(active ? null : opt);
                }}
                style={[styles.segBtn, active && styles.segBtnActive]}
              >
                <Text style={[styles.segText, active && styles.segTextActive]}>
                  {opt ? 'Yes' : 'No'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Text style={[styles.rowVal, value == null && styles.rowValMuted]} numberOfLines={1}>
          {display}
        </Text>
      )}
    </View>
  );
};

interface ChoiceRowProps<T extends string> {
  label: string;
  editing: boolean;
  value: T | null;
  options: T[];
  onSelect: (next: T | null) => void;
}

function ChoiceRow<T extends string>({
  label,
  editing,
  value,
  options,
  onSelect,
}: ChoiceRowProps<T>) {
  if (!editing) {
    return (
      <View style={styles.row}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={[styles.rowVal, !value && styles.rowValMuted]} numberOfLines={1}>
          {value ?? '—'}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.choiceBlock}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.pillWrap}>
        {options.map((opt) => {
          const active = value === opt;
          return (
            <Pressable
              key={opt}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onSelect(active ? null : opt);
              }}
              style={[styles.choicePill, active && styles.choicePillActive]}
            >
              <Text style={[styles.choicePillText, active && styles.choicePillTextActive]}>
                {opt}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface TextBlockRowProps {
  label: string;
  editing: boolean;
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  emptyText?: string;
}

const TextBlockRow: React.FC<TextBlockRowProps> = ({
  label,
  editing,
  value,
  onChangeText,
  placeholder,
  emptyText = '—',
}) => (
  <View style={styles.textBlock}>
    <Text style={styles.textBlockLabel}>{label}</Text>
    {editing ? (
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Palette.inkMuted}
        multiline
        textAlignVertical="top"
        style={styles.multilineInput}
      />
    ) : (
      <Text style={[styles.textBlockVal, !value && styles.rowValMuted]}>
        {value || emptyText}
      </Text>
    )}
  </View>
);

const styles = createDynamicStyles(() => StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Palette.cream,
    borderBottomWidth: 1,
    borderBottomColor: Palette.borderHairline,
  },
  topLeftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 4,
    minWidth: 74,
  },
  backText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Palette.teal,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.inkSecondary,
    paddingLeft: 4,
  },
  topTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14.5,
    fontWeight: '800',
    color: Palette.teal,
    letterSpacing: -0.15,
  },
  topRightWrap: {
    minWidth: 74,
    alignItems: 'flex-end',
  },
  editPill: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  editPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.teal,
  },
  savePill: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    backgroundColor: Palette.teal,
    minWidth: 62,
    alignItems: 'center',
  },
  savePillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.cream,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 42,
  },
  noticeBox: {
    borderRadius: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  noticeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  heroCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    marginBottom: 20,
    ...Shadows.card,
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroDate: {
    flex: 1,
    minWidth: 0,
    fontSize: 16.5,
    fontWeight: '800',
    color: Palette.teal,
    letterSpacing: -0.25,
  },
  dtPill: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
  },
  dtPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  syncLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 3,
  },
  summaryParagraph: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.ink,
    marginTop: 12,
  },
  genLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingVertical: 4,
  },
  genLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.tealMuted,
  },
  kpiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Palette.borderHairline,
  },
  kpiItem: {
    flex: 1,
    minWidth: 0,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: Palette.inkMuted,
  },
  kpiVal: {
    fontSize: 15,
    fontWeight: '800',
    color: Palette.ink,
    marginTop: 2,
    ...Type.tabular,
  },
  groupLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1,
    color: Palette.tealMuted,
    marginBottom: 7,
    marginLeft: 2,
  },
  groupCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
    marginBottom: 18,
    ...Shadows.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 44,
  },
  rowLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  rowVal: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.ink,
    textAlign: 'right',
    flexShrink: 1,
    ...Type.tabular,
  },
  rowValMuted: {
    color: Palette.inkMuted,
    fontWeight: '500',
  },
  divider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 14,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineInput: {
    backgroundColor: Palette.cream,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    borderRadius: 2,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.ink,
    textAlign: 'right',
    ...Type.tabular,
  },
  unitText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkMuted,
    minWidth: 24,
  },
  segWrap: {
    flexDirection: 'row',
    backgroundColor: Palette.cream,
    borderRadius: Radius.pill,
    padding: 2,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  segBtn: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  segBtnActive: {
    backgroundColor: Palette.teal,
  },
  segText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  segTextActive: {
    color: Palette.cream,
    fontWeight: '700',
  },
  choiceBlock: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    gap: 8,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  choicePill: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
    backgroundColor: Palette.cream,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  choicePillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  choicePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  choicePillTextActive: {
    color: Palette.cream,
    fontWeight: '700',
  },
  textBlock: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 6,
  },
  textBlockLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkMuted,
  },
  textBlockVal: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.ink,
  },
  multilineInput: {
    backgroundColor: Palette.cream,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    borderRadius: 2,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13.5,
    lineHeight: 19,
    color: Palette.ink,
    minHeight: 72,
  },
}));
