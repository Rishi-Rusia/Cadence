import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import {
  cancelVoiceRecording,
  formatRecordingTime,
  startVoiceRecording,
  stopAndTranscribeVoice,
} from '../services/voiceTranscription';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import {
  DIARY_MOOD_OPTIONS,
  DiaryEntry,
  DiaryMood,
} from '../types/fitness';
import { formatReadableDate, getLocalDateKey } from '../services/storage';
import { getNowWakeUpTime } from '../services/screenTime';

export type DiaryViewState =
  | { kind: 'list' }
  | { kind: 'read'; id: string }
  | { kind: 'edit'; id?: string };

interface DiaryScreenProps {
  entries: DiaryEntry[];
  friendName: string;
  geminiApiKey?: string;
  syncingDiary: boolean;
  viewState: DiaryViewState;
  onChangeViewState: (next: DiaryViewState) => void;
  onSaveEntry: (entry: {
    id?: string;
    date: string;
    time: string;
    mood: DiaryMood;
    title: string;
    body: string;
    shareWithSam: boolean;
    syncToSheet: boolean;
  }) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
}

export const DiaryScreen: React.FC<DiaryScreenProps> = ({
  entries,
  friendName,
  geminiApiKey = '',
  syncingDiary,
  viewState,
  onChangeViewState,
  onSaveEntry,
  onDeleteEntry,
}) => {
  const [moodFilter, setMoodFilter] = useState<DiaryMood | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Draft state for inline composer
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [dateDraft, setDateDraft] = useState(getLocalDateKey());
  const [timeDraft, setTimeDraft] = useState(getNowWakeUpTime());
  const [moodDraft, setMoodDraft] = useState<DiaryMood>('Reflective');
  const [titleDraft, setTitleDraft] = useState('');
  const [bodyDraft, setBodyDraft] = useState('');
  const [shareWithSam, setShareWithSam] = useState(true);
  const [syncToSheet, setSyncToSheet] = useState(true);
  const [saving, setSaving] = useState(false);

  // Record-first Gemini Voice-to-Text dictation inside Diary Composer
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [dictateSec, setDictateSec] = useState(0);
  const [dictationNotice, setDictationNotice] = useState<string | null>(null);
  const bodyBeforeVoiceRef = useRef('');

  useEffect(() => {
    if (!isDictating) return;
    const id = setInterval(() => setDictateSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isDictating]);

  useEffect(() => {
    if (viewState.kind !== 'edit' && isDictating) {
      setIsDictating(false);
      setDictateSec(0);
      cancelVoiceRecording().catch(() => {});
    }
  }, [viewState.kind, isDictating]);

  const stopDictation = () => {
    setIsDictating(false);
    setDictateSec(0);
    cancelVoiceRecording().catch(() => {});
  };

  const toggleDictation = async () => {
    if (isTranscribing) return;
    setDictationNotice(null);
    if (isDictating) {
      setIsDictating(false);
      setIsTranscribing(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const res = await stopAndTranscribeVoice({
        apiKey: geminiApiKey,
        preferredModel: 'gemini-3.8-flash',
        contextHint: 'Personal diary journal entry.',
      });
      setIsTranscribing(false);
      setDictateSec(0);
      if (!res.ok || !res.text.trim()) {
        setDictationNotice(res.error || 'Could not transcribe voice note.');
        return;
      }
      const base = bodyBeforeVoiceRef.current.trim();
      setBodyDraft(base ? `${base} ${res.text}` : res.text);
      return;
    }

    const res = await startVoiceRecording();
    if (!res.ok) {
      setDictationNotice(res.error || 'Voice recording unavailable.');
      return;
    }
    bodyBeforeVoiceRef.current = bodyDraft;
    setDictateSec(0);
    setIsDictating(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const openNewComposer = (startVoice = false) => {
    Haptics.selectionAsync().catch(() => {});
    setEditingId(undefined);
    setDateDraft(getLocalDateKey());
    setTimeDraft(getNowWakeUpTime());
    setMoodDraft('Reflective');
    setTitleDraft('');
    setBodyDraft('');
    setShareWithSam(true);
    setSyncToSheet(true);
    setDictationNotice(null);
    onChangeViewState({ kind: 'edit' });
    if (startVoice) {
      setTimeout(() => {
        toggleDictation();
      }, 260);
    }
  };

  const openReadView = (entry: DiaryEntry) => {
    Haptics.selectionAsync().catch(() => {});
    onChangeViewState({ kind: 'read', id: entry.id });
  };

  const openEditComposer = (entry: DiaryEntry) => {
    Haptics.selectionAsync().catch(() => {});
    setEditingId(entry.id);
    setDateDraft(entry.date);
    setTimeDraft(entry.time || getNowWakeUpTime());
    setMoodDraft(entry.mood);
    setTitleDraft(entry.title);
    setBodyDraft(entry.body);
    setShareWithSam(entry.shareWithSam);
    setSyncToSheet(entry.syncToSheet);
    setDictationNotice(null);
    onChangeViewState({ kind: 'edit', id: entry.id });
  };

  const handleSave = async () => {
    if (!bodyDraft.trim() && !titleDraft.trim()) return;
    stopDictation();
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await onSaveEntry({
      id: editingId,
      date: dateDraft,
      time: timeDraft,
      mood: moodDraft,
      title: titleDraft.trim(),
      body: bodyDraft.trim(),
      shareWithSam,
      syncToSheet,
    });
    setSaving(false);
    if (editingId) {
      onChangeViewState({ kind: 'read', id: editingId });
    } else {
      onChangeViewState({ kind: 'list' });
    }
  };

  const handleDelete = async (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    await onDeleteEntry(id);
    onChangeViewState({ kind: 'list' });
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (moodFilter !== 'All' && e.mood !== moodFilter) return false;
      if (q) {
        const hay = `${e.title} ${e.body} ${e.mood} ${e.date}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [entries, moodFilter, searchQuery]);

  // --- In-page Read View ---
  if (viewState.kind === 'read') {
    const item = entries.find((e) => e.id === viewState.id);
    if (item) {
      const metaParts = [
        formatReadableDate(item.date),
        item.time || null,
        item.mood,
        item.shareWithSam ? `Shared with ${friendName}` : 'Private',
        item.syncToSheet ? 'Synced' : 'Phone only',
      ].filter(Boolean);

      return (
        <View style={styles.container}>
          <View style={styles.topBar}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onChangeViewState({ kind: 'list' });
              }}
              hitSlop={HIT_SLOP.sm}
              style={({ pressed }) => [styles.topLeftBtn, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="chevron-back" size={19} color={Palette.teal} />
              <Text style={styles.backText}>Diary</Text>
            </Pressable>
            <Text style={styles.topTitle} numberOfLines={1}>
              {formatReadableDate(item.date)}
            </Text>
            <View style={styles.topRightWrap}>
              <Pressable
                onPress={() => openEditComposer(item)}
                hitSlop={HIT_SLOP.sm}
                style={({ pressed }) => [styles.editPill, pressed && { opacity: 0.75 }]}
              >
                <Text style={styles.editPillText}>Edit</Text>
              </Pressable>
            </View>
          </View>

          <ScrollView
            contentContainerStyle={styles.detailContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.readCard}>
              <Text style={styles.readMeta}>{metaParts.join(' · ')}</Text>
              {item.title ? <Text style={styles.readTitle}>{item.title}</Text> : null}
              <Text style={styles.readBody}>{item.body}</Text>
            </View>

            <Pressable
              onPress={() => handleDelete(item.id)}
              style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.deleteBtnText}>Delete entry</Text>
            </Pressable>
          </ScrollView>
        </View>
      );
    }
  }

  // --- In-page Inline Composer / Editor ---
  if (viewState.kind === 'edit') {
    const canSave = Boolean(bodyDraft.trim() || titleDraft.trim()) && !saving;
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
      >
        <View style={styles.topBar}>
          <Pressable
            onPress={() => {
              stopDictation();
              if (viewState.id) {
                onChangeViewState({ kind: 'read', id: viewState.id });
              } else {
                onChangeViewState({ kind: 'list' });
              }
            }}
            disabled={saving}
            hitSlop={HIT_SLOP.sm}
            style={({ pressed }) => [styles.topLeftBtn, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
          <Text style={styles.topTitle} numberOfLines={1}>
            {editingId ? 'Edit Entry' : 'New Entry'}
          </Text>
          <View style={styles.topRightWrap}>
            <Pressable
              onPress={handleSave}
              disabled={!canSave}
              hitSlop={HIT_SLOP.sm}
              style={({ pressed }) => [
                styles.savePill,
                !canSave && { opacity: 0.45 },
                pressed && { opacity: 0.8 },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={Palette.cream} />
              ) : (
                <Text style={styles.savePillText}>Save</Text>
              )}
            </Pressable>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.detailContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.fieldLabel}>MOOD</Text>
          <View style={styles.moodGrid}>
            {DIARY_MOOD_OPTIONS.map((m) => {
              const active = moodDraft === m.value;
              return (
                <Pressable
                  key={m.value}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setMoodDraft(m.value);
                  }}
                  style={[styles.moodPill, active && styles.moodPillActive]}
                >
                  <Text style={[styles.moodPillText, active && styles.moodPillTextActive]}>
                    {m.value}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>TITLE (OPTIONAL)</Text>
          <TextInput
            value={titleDraft}
            onChangeText={setTitleDraft}
            placeholder="Short title…"
            placeholderTextColor={Palette.inkMuted}
            style={styles.titleInput}
          />

          <View style={styles.entryHeaderRow}>
            <Text style={[styles.fieldLabel, { marginTop: 0, marginBottom: 0 }]}>ENTRY</Text>
            <Pressable
              onPress={toggleDictation}
              disabled={isTranscribing}
              style={[
                styles.dictatePill,
                isDictating && styles.dictatePillActive,
                isTranscribing && { opacity: 0.65 },
              ]}
            >
              <Ionicons
                name={isTranscribing ? 'sparkles-outline' : isDictating ? 'stop' : 'mic-outline'}
                size={13}
                color={isDictating ? Palette.cream : Palette.teal}
              />
              <Text style={[styles.dictateText, isDictating && { color: Palette.cream }]}>
                {isTranscribing
                  ? 'Transcribing…'
                  : isDictating
                    ? `Stop · ${formatRecordingTime(dictateSec)}`
                    : 'Dictate'}
              </Text>
            </Pressable>
          </View>

          {dictationNotice ? (
            <Text style={styles.dictationErr}>{dictationNotice}</Text>
          ) : null}

          <TextInput
            value={bodyDraft}
            onChangeText={setBodyDraft}
            placeholder="Write freely or tap Dictate…"
            placeholderTextColor={Palette.inkMuted}
            style={styles.bodyInput}
            multiline
            textAlignVertical="top"
          />

          <View style={styles.toggleCard}>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.toggleTitle}>Share with {friendName}</Text>
                <Text style={styles.toggleSub}>
                  Include as quiet context in chat
                </Text>
              </View>
              <Switch
                value={shareWithSam}
                onValueChange={setShareWithSam}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>
            <View style={styles.divider} />
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.toggleTitle}>Sync to Google Sheet</Text>
                <Text style={styles.toggleSub}>
                  Off keeps it on this device only
                </Text>
              </View>
              <Switch
                value={syncToSheet}
                onValueChange={setSyncToSheet}
                trackColor={{ false: Palette.sand, true: Palette.sage }}
                thumbColor={Palette.cream}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // --- Quiet List View ---
  const showControls = entries.length > 0 || Boolean(searchQuery) || moodFilter !== 'All';

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {/* Compact top action row */}
      <View style={styles.actionRow}>
        <View style={styles.countWrap}>
          {syncingDiary ? (
            <ActivityIndicator size="small" color={Palette.tealMuted} />
          ) : null}
          <Text style={styles.countText}>
            {syncingDiary
              ? 'Syncing…'
              : `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`}
          </Text>
        </View>
        <View style={styles.actionBtns}>
          <Pressable
            onPress={() => openNewComposer(true)}
            style={({ pressed }) => [styles.voiceBtn, pressed && { opacity: 0.75 }]}
          >
            <Ionicons name="mic-outline" size={14} color={Palette.teal} />
            <Text style={styles.voiceBtnText}>Voice</Text>
          </Pressable>
          <Pressable
            onPress={() => openNewComposer(false)}
            style={({ pressed }) => [styles.newBtn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="add" size={15} color={Palette.cream} />
            <Text style={styles.newBtnText}>New</Text>
          </Pressable>
        </View>
      </View>

      {showControls && (
        <>
          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={15} color={Palette.inkMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search entries…"
              placeholderTextColor={Palette.inkMuted}
              style={styles.searchInput}
            />
            {searchQuery ? (
              <Pressable onPress={() => setSearchQuery('')} hitSlop={HIT_SLOP.md}>
                <Ionicons name="close-circle" size={16} color={Palette.inkMuted} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.filterRow}>
            {(['All', ...DIARY_MOOD_OPTIONS.map((m) => m.value)] as const).map((m) => {
              const active = moodFilter === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setMoodFilter(m);
                  }}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                >
                  <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                    {m}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {filtered.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="book-outline" size={26} color={Palette.inkMuted} />
          <Text style={styles.emptyTitle}>
            {entries.length === 0 ? 'No entries yet' : 'No matching entries'}
          </Text>
          <Text style={styles.emptySub}>
            {entries.length === 0
              ? 'Tap New or Voice above whenever you want to jot something down.'
              : 'Try clearing the search or mood filter.'}
          </Text>
        </View>
      ) : (
        <View style={styles.listCard}>
          {filtered.map((item, idx) => {
            const headline = item.title?.trim() || item.body.trim().split('\n')[0] || 'Untitled';
            return (
              <React.Fragment key={item.id}>
                <Pressable
                  onPress={() => openReadView(item)}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { backgroundColor: Palette.surfaceAlt },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {headline}
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {formatReadableDate(item.date)}
                      {item.time ? ` · ${item.time}` : ''}
                      {!item.shareWithSam ? ' · Private' : ''}
                    </Text>
                  </View>
                  <View style={styles.rowRight}>
                    <Text style={styles.rowMood} numberOfLines={1}>
                      {item.mood}
                    </Text>
                    <Ionicons name="chevron-forward" size={15} color={Palette.inkMuted} />
                  </View>
                </Pressable>
                {idx < filtered.length - 1 && <View style={styles.divider} />}
              </React.Fragment>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  countWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  countText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.inkMuted,
    ...Type.tabular,
  },
  actionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  voiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  voiceBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.teal,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    backgroundColor: Palette.teal,
  },
  newBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.cream,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: Palette.ink,
    padding: 0,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 14,
  },
  filterPill: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  filterPillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  filterPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  filterPillTextActive: {
    color: Palette.cream,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.card,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Palette.teal,
    marginTop: 8,
  },
  emptySub: {
    fontSize: 12.5,
    color: Palette.inkMuted,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  listCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
    ...Shadows.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.ink,
  },
  rowSub: {
    fontSize: 11.5,
    fontWeight: '500',
    color: Palette.inkMuted,
    marginTop: 1.5,
    ...Type.tabular,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  rowMood: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.inkMuted,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 14,
  },
  // Top bar (read / edit)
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
    minWidth: 70,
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
  },
  topRightWrap: {
    minWidth: 70,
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
    minWidth: 58,
    alignItems: 'center',
  },
  savePillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.cream,
  },
  detailContent: {
    padding: 16,
    paddingBottom: 42,
  },
  readCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.card,
  },
  readMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkMuted,
  },
  readTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Palette.teal,
    marginTop: 8,
    letterSpacing: -0.25,
  },
  readBody: {
    fontSize: 14.5,
    lineHeight: 22,
    color: Palette.ink,
    marginTop: 10,
  },
  deleteBtn: {
    alignSelf: 'center',
    marginTop: 18,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  deleteBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.crimson,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
    marginTop: 14,
    marginBottom: 7,
    marginLeft: 2,
  },
  moodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  moodPill: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  moodPillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  moodPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  moodPillTextActive: {
    color: Palette.cream,
    fontWeight: '700',
  },
  titleInput: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    color: Palette.ink,
  },
  entryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 7,
  },
  dictatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  dictatePillActive: {
    backgroundColor: Palette.crimson,
    borderColor: Palette.crimson,
  },
  dictateText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Palette.teal,
    ...Type.tabular,
  },
  dictationErr: {
    fontSize: 11.5,
    color: Palette.crimson,
    marginBottom: 6,
  },
  bodyInput: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 14.5,
    lineHeight: 21,
    color: Palette.ink,
    minHeight: 190,
  },
  toggleCard: {
    marginTop: 16,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  toggleTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.ink,
  },
  toggleSub: {
    fontSize: 11.5,
    color: Palette.inkMuted,
    marginTop: 1,
  },
}));
