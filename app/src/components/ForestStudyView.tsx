import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import {
  DailyGoalItem,
  STUDY_MODE_OPTIONS,
  StudyMode,
  StudySessionRecord,
  StudyTreeSpecies,
  TechSprint,
} from '../types/fitness';
import { getTodaySprintTasks } from '../services/techSprint';
import { getLocalDateKey } from '../services/storage';
import { ForestTreeArt, TREE_SPECIES_META } from './ForestTreeArt';

export interface StartStudyTimerPayload {
  minutes: number;
  topic: string;
  mode: StudyMode;
  strict: boolean;
  treeSpecies: StudyTreeSpecies;
}

interface ForestStudyViewProps {
  todayStudyMinutes: number;
  studySessions: StudySessionRecord[];
  sprint: TechSprint | null;
  pendingGoals: DailyGoalItem[];
  prefillRequest?: { topic: string; minutes?: number; nonce: number } | null;
  onStartStudyTimer: (params: StartStudyTimerPayload) => void;
}

const PRESETS = [25, 45, 60, 90, 120];

export const ForestStudyView: React.FC<ForestStudyViewProps> = ({
  todayStudyMinutes,
  studySessions,
  sprint,
  pendingGoals,
  prefillRequest,
  onStartStudyTimer,
}) => {
  const todayKey = getLocalDateKey();
  const [minutes, setMinutes] = useState(60);
  const [customInput, setCustomInput] = useState('');
  const [topic, setTopic] = useState('');
  const [studyMode, setStudyMode] = useState<StudyMode>('Coding');
  const [strictMode, setStrictMode] = useState(true);
  const [species, setSpecies] = useState<StudyTreeSpecies>('oak');

  // Apply explicit prefill requests from Sprint or To-Do without ever fighting user backspace!
  useEffect(() => {
    if (!prefillRequest) return;
    if (prefillRequest.topic) {
      setTopic(prefillRequest.topic);
    }
    if (prefillRequest.minutes && prefillRequest.minutes >= 5) {
      const clamped = Math.max(5, Math.min(360, Math.round(prefillRequest.minutes)));
      setMinutes(clamped);
      setCustomInput('');
    }
  }, [prefillRequest]);

  const effectiveMinutes = useMemo(() => {
    const parsed = parseInt(customInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 5) return Math.min(360, parsed);
    return minutes;
  }, [customInput, minutes]);

  // Quick-pick topic chips from Today's Sprint subtasks & pending To-Dos (never auto-forces input!)
  const quickSuggestions = useMemo(() => {
    const out: { id: string; label: string; mins?: number; source: 'sprint' | 'todo' }[] = [];
    const seen = new Set<string>();
    const sprintTasks = getTodaySprintTasks(sprint, todayKey).filter((t) => !t.done);
    for (const st of sprintTasks.slice(0, 4)) {
      const key = st.title.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ id: `sp-${st.id}`, label: st.title, mins: st.durationMinutes, source: 'sprint' });
      }
    }
    for (const g of pendingGoals.slice(0, 4)) {
      const key = g.title.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ id: `g-${g.id}`, label: g.title, mins: g.durationMinutes ?? undefined, source: 'todo' });
      }
    }
    return out;
  }, [sprint, pendingGoals, todayKey]);

  const todaySessions = useMemo(
    () => studySessions.filter((s) => s.date === todayKey),
    [studySessions, todayKey]
  );
  const grownCount = useMemo(
    () => todaySessions.filter((s) => s.status !== 'aborted').length,
    [todaySessions]
  );
  const witheredCount = useMemo(
    () => todaySessions.filter((s) => s.status === 'aborted').length,
    [todaySessions]
  );

  // Preview stage scales slightly with chosen duration so longer sessions look grander
  const previewProgress = effectiveMinutes >= 90 ? 1.0 : effectiveMinutes >= 45 ? 0.85 : 0.65;

  const adjustMinutes = (delta: number) => {
    Haptics.selectionAsync().catch(() => {});
    const next = Math.max(5, Math.min(360, effectiveMinutes + delta));
    setMinutes(next);
    setCustomInput('');
  };

  const launchNow = () => {
    const cleanTopic = topic.trim() || quickSuggestions[0]?.label || sprint?.title || 'Deep Work';
    const startPayload: StartStudyTimerPayload = {
      minutes: effectiveMinutes,
      topic: cleanTopic,
      mode: studyMode,
      strict: strictMode,
      treeSpecies: species,
    };

    if (strictMode && effectiveMinutes > 90) {
      Alert.alert(
        `Start ${effectiveMinutes}-Min Strict Lock?`,
        `Your distracting apps will stay locked for ${effectiveMinutes} minutes (Emergency End requires a 15s hold and logs 1 Strike).`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: `Lock In (${effectiveMinutes}m)`,
            style: 'default',
            onPress: () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
              onStartStudyTimer(startPayload);
            },
          },
        ]
      );
      return;
    }

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    onStartStudyTimer(startPayload);
  };

  const formatDurationDigits = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m === 0) return `${h}h 00m`;
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    return `${m}:00`;
  };

  return (
    <View style={styles.wrap}>
      {/* Hero Forest Planting Stage */}
      <LinearGradient
        colors={[Palette.heroStart, Palette.heroEnd]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={styles.heroCard}
      >
        <View style={styles.heroTopRow}>
          <View style={styles.modeToggleWrap}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setStrictMode(true);
              }}
              style={[styles.lockModePill, strictMode && styles.lockModePillActive]}
            >
              <Ionicons
                name="lock-closed"
                size={12}
                color={strictMode ? Palette.heroStart : Palette.heroTextMuted}
              />
              <Text style={[styles.lockModeText, strictMode && styles.lockModeTextActive]}>
                Strict Lock
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setStrictMode(false);
              }}
              style={[styles.lockModePill, !strictMode && styles.lockModePillActive]}
            >
              <Ionicons
                name="leaf-outline"
                size={12}
                color={!strictMode ? Palette.heroStart : Palette.heroTextMuted}
              />
              <Text style={[styles.lockModeText, !strictMode && styles.lockModeTextActive]}>
                Normal Focus
              </Text>
            </Pressable>
          </View>

          <View style={styles.todayChip}>
            <Ionicons name="flame-outline" size={12} color={Palette.heroText} />
            <Text style={styles.todayChipText}>{todayStudyMinutes}m today</Text>
          </View>
        </View>

        {/* Circular Forest Planting Dial */}
        <View style={styles.dialCenter}>
          <Pressable
            onPress={() => adjustMinutes(-5)}
            hitSlop={HIT_SLOP.md}
            style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="remove" size={20} color={Palette.heroText} />
            <Text style={styles.stepLabel}>5m</Text>
          </Pressable>

          <View style={styles.treeRingOuter}>
            <View style={styles.treeRingInner}>
              <ForestTreeArt progress={previewProgress} species={species} size="md" />
            </View>
          </View>

          <Pressable
            onPress={() => adjustMinutes(5)}
            hitSlop={HIT_SLOP.md}
            style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="add" size={20} color={Palette.heroText} />
            <Text style={styles.stepLabel}>5m</Text>
          </Pressable>
        </View>

        <Text style={styles.dialDigits}>{formatDurationDigits(effectiveMinutes)}</Text>
        <Text style={styles.dialSub}>
          {strictMode
            ? 'Blocks phone apps until 00:00 · 15s hold Emergency Mode'
            : 'Tracks study minutes & grows your grove without locking apps'}
        </Text>

        {/* Species Picker */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.speciesRow}
        >
          {TREE_SPECIES_META.map((sp) => {
            const active = species === sp.id;
            return (
              <Pressable
                key={sp.id}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSpecies(sp.id);
                }}
                style={[styles.speciesPill, active && styles.speciesPillActive]}
              >
                <Text style={[styles.speciesText, active && styles.speciesTextActive]}>
                  {sp.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Duration Presets + Custom */}
        <View style={styles.presetRow}>
          {PRESETS.map((p) => {
            const active = !customInput.trim() && minutes === p;
            return (
              <Pressable
                key={p}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setMinutes(p);
                  setCustomInput('');
                }}
                style={[styles.presetPill, active && styles.presetPillActive]}
              >
                <Text style={[styles.presetText, active && styles.presetTextActive]}>
                  {p}m
                </Text>
              </Pressable>
            );
          })}
          <TextInput
            value={customInput}
            onChangeText={(txt) => setCustomInput(txt.replace(/[^0-9]/g, '').slice(0, 3))}
            placeholder="Custom"
            placeholderTextColor={Palette.heroTextMuted}
            keyboardType="number-pad"
            style={styles.customInput}
          />
        </View>

        {/* Primary Plant & Lock In CTA */}
        <Pressable
          onPress={launchNow}
          style={({ pressed }) => [
            styles.plantBtn,
            pressed && { transform: [{ scale: 0.98 }], opacity: 0.92 },
          ]}
        >
          <Ionicons
            name={strictMode ? 'lock-closed' : 'play'}
            size={17}
            color={Palette.heroStart}
          />
          <Text style={styles.plantBtnText}>
            {strictMode
              ? `Plant & Lock In (${effectiveMinutes}m)`
              : `Plant & Start Focus (${effectiveMinutes}m)`}
          </Text>
        </Pressable>
      </LinearGradient>

      {/* Session Focus Topic & Mode Card */}
      <View style={styles.configCard}>
        <View style={styles.configHeaderRow}>
          <Text style={styles.sectionEyebrow}>SESSION FOCUS</Text>
          {topic.trim().length > 0 && (
            <Pressable onPress={() => setTopic('')} hitSlop={HIT_SLOP.sm}>
              <Text style={styles.clearTopicText}>Clear</Text>
            </Pressable>
          )}
        </View>

        <TextInput
          value={topic}
          onChangeText={setTopic}
          placeholder="What are you working on? (e.g. System Design, DSA…)"
          placeholderTextColor={Palette.inkMuted}
          style={styles.topicInput}
          returnKeyType="done"
        />

        {quickSuggestions.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.suggestRow}
          >
            {quickSuggestions.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setTopic(s.label);
                  if (s.mins && s.mins >= 5) {
                    setMinutes(Math.min(360, s.mins));
                    setCustomInput('');
                  }
                }}
                style={styles.suggestChip}
              >
                <Ionicons
                  name={s.source === 'sprint' ? 'rocket-outline' : 'checkbox-outline'}
                  size={12}
                  color={Palette.terracotta}
                />
                <Text style={styles.suggestText} numberOfLines={1}>
                  {s.label}
                </Text>
                {s.mins ? <Text style={styles.suggestMins}>{s.mins}m</Text> : null}
              </Pressable>
            ))}
          </ScrollView>
        )}

        <Text style={[styles.sectionEyebrow, { marginTop: 14 }]}>STUDY MODE</Text>
        <View style={styles.studyModesWrap}>
          {STUDY_MODE_OPTIONS.map((m) => {
            const active = studyMode === m.value;
            return (
              <Pressable
                key={m.value}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setStudyMode(m.value);
                }}
                style={[styles.modeChip, active && styles.modeChipActive]}
              >
                <Ionicons
                  name={m.icon as keyof typeof Ionicons.glyphMap}
                  size={13}
                  color={active ? Palette.cream : Palette.tealMid}
                />
                <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                  {m.value}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Today's Focus Grove (Forest Plot + Session Log) */}
      <View style={styles.groveCard}>
        <View style={styles.groveHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>TODAY’S FOCUS FOREST</Text>
            <Text style={styles.groveTitle}>
              {grownCount === 0 && witheredCount === 0
                ? 'Empty Plot — Plant Your First Tree'
                : `${grownCount} ${grownCount === 1 ? 'Tree' : 'Trees'} Grown · ${todayStudyMinutes}m`}
            </Text>
          </View>
          {witheredCount > 0 && (
            <View style={styles.witherBadge}>
              <Text style={styles.witherBadgeText}>{witheredCount} withered</Text>
            </View>
          )}
        </View>

        {todaySessions.length > 0 ? (
          <>
            {/* Visual Forest Meadow Grid */}
            <View style={styles.meadowPlot}>
              {todaySessions.map((sess) => (
                <View key={sess.id} style={styles.meadowCell}>
                  <ForestTreeArt
                    progress={1}
                    species={sess.treeSpecies ?? 'oak'}
                    withered={sess.status === 'aborted'}
                    size="xs"
                  />
                  <Text
                    style={[
                      styles.meadowMins,
                      sess.status === 'aborted' && styles.meadowMinsWithered,
                    ]}
                  >
                    {sess.status === 'aborted' ? `${sess.minutes}m ×` : `${sess.minutes}m`}
                  </Text>
                </View>
              ))}
            </View>

            {/* Session Log Rows */}
            <View style={styles.logStack}>
              {todaySessions.slice(0, 8).map((sess) => {
                const aborted = sess.status === 'aborted';
                return (
                  <View key={sess.id} style={styles.logRow}>
                    <View
                      style={[
                        styles.logDot,
                        { backgroundColor: aborted ? Palette.crimson : Palette.sage },
                      ]}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.logTopic} numberOfLines={1}>
                        {sess.topic}
                      </Text>
                      <Text style={styles.logMeta}>
                        {sess.mode} · {aborted ? 'Emergency aborted' : 'Completed'}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.logDur,
                        aborted && { color: Palette.crimson },
                      ]}
                    >
                      {sess.minutes}m
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        ) : (
          <View style={styles.emptyMeadow}>
            <ForestTreeArt progress={0.1} species={species} size="sm" />
            <Text style={styles.emptyMeadowText}>
              Every completed focus session plants a permanent tree here and syncs exact minutes to
              your Google Sheet.
            </Text>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = createDynamicStyles(() =>
  StyleSheet.create({
    wrap: {
      gap: 16,
    },
    heroCard: {
      borderRadius: Radius.xl,
      padding: 18,
      borderWidth: 1,
      borderColor: Palette.heroEdge,
      ...Shadows.hero,
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
    },
    modeToggleWrap: {
      flexDirection: 'row',
      backgroundColor: Palette.heroGlass,
      borderRadius: Radius.pill,
      padding: 3,
      borderWidth: 1,
      borderColor: Palette.heroGlassBorder,
    },
    lockModePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: Radius.pill,
    },
    lockModePillActive: {
      backgroundColor: Palette.heroText,
    },
    lockModeText: {
      fontSize: 11,
      fontWeight: '800',
      color: Palette.heroTextMuted,
    },
    lockModeTextActive: {
      color: Palette.heroStart,
    },
    todayChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: Palette.heroGlass,
      borderWidth: 1,
      borderColor: Palette.heroGlassBorder,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: Radius.pill,
    },
    todayChipText: {
      fontSize: 11,
      fontWeight: '800',
      color: Palette.heroText,
      ...Type.tabular,
    },
    dialCenter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 16,
      marginTop: 18,
      marginBottom: 10,
    },
    stepBtn: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: Palette.heroGlass,
      borderWidth: 1,
      borderColor: Palette.heroGlassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepLabel: {
      fontSize: 9,
      fontWeight: '800',
      color: Palette.heroTextMuted,
      marginTop: -2,
    },
    treeRingOuter: {
      width: 156,
      height: 156,
      borderRadius: 78,
      borderWidth: 3,
      borderColor: 'rgba(255, 231, 189, 0.32)',
      backgroundColor: 'rgba(255, 231, 189, 0.06)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    treeRingInner: {
      width: 138,
      height: 138,
      borderRadius: 69,
      borderWidth: 1.5,
      borderColor: 'rgba(136, 144, 99, 0.45)',
      backgroundColor: 'rgba(22, 18, 14, 0.34)',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    dialDigits: {
      fontSize: 42,
      fontWeight: '900',
      letterSpacing: -1.2,
      color: Palette.heroText,
      textAlign: 'center',
      ...Type.tabular,
    },
    dialSub: {
      fontSize: 11.5,
      color: Palette.heroTextMuted,
      textAlign: 'center',
      marginTop: 2,
      marginBottom: 14,
      lineHeight: 16,
    },
    speciesRow: {
      flexDirection: 'row',
      gap: 7,
      paddingBottom: 12,
      justifyContent: 'center',
      flexGrow: 1,
    },
    speciesPill: {
      paddingVertical: 5,
      paddingHorizontal: 11,
      borderRadius: Radius.pill,
      backgroundColor: Palette.heroGlass,
      borderWidth: 1,
      borderColor: Palette.heroGlassBorder,
    },
    speciesPillActive: {
      backgroundColor: 'rgba(136, 144, 99, 0.36)',
      borderColor: Palette.heroText,
    },
    speciesText: {
      fontSize: 11,
      fontWeight: '700',
      color: Palette.heroTextMuted,
    },
    speciesTextActive: {
      color: Palette.heroText,
      fontWeight: '800',
    },
    presetRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      marginBottom: 14,
    },
    presetPill: {
      paddingVertical: 7,
      paddingHorizontal: 11,
      borderRadius: Radius.pill,
      backgroundColor: Palette.heroGlass,
      borderWidth: 1,
      borderColor: Palette.heroGlassBorder,
    },
    presetPillActive: {
      backgroundColor: Palette.heroText,
      borderColor: Palette.heroText,
    },
    presetText: {
      fontSize: 12,
      fontWeight: '800',
      color: Palette.heroText,
      ...Type.tabular,
    },
    presetTextActive: {
      color: Palette.heroStart,
    },
    customInput: {
      minWidth: 66,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: Radius.pill,
      backgroundColor: Palette.heroGlass,
      borderWidth: 1,
      borderColor: Palette.heroGlassBorder,
      color: Palette.heroText,
      fontSize: 12,
      fontWeight: '800',
      textAlign: 'center',
      ...Type.tabular,
    },
    plantBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: Palette.heroText,
      paddingVertical: 14,
      borderRadius: Radius.pill,
      ...Shadows.pill,
    },
    plantBtnText: {
      fontSize: 15,
      fontWeight: '900',
      color: Palette.heroStart,
      letterSpacing: -0.2,
    },
    configCard: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 16,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      ...Shadows.card,
    },
    configHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    sectionEyebrow: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1.1,
      color: Palette.terracotta,
    },
    clearTopicText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: Palette.inkMuted,
    },
    topicInput: {
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingHorizontal: 13,
      paddingVertical: 11,
      fontSize: 14.5,
      fontWeight: '600',
      color: Palette.ink,
    },
    suggestRow: {
      flexDirection: 'row',
      gap: 7,
      marginTop: 9,
      paddingRight: 8,
    },
    suggestChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      maxWidth: 220,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: Radius.pill,
    },
    suggestText: {
      fontSize: 12,
      fontWeight: '700',
      color: Palette.ink,
      flexShrink: 1,
    },
    suggestMins: {
      fontSize: 10.5,
      fontWeight: '800',
      color: Palette.terracotta,
      ...Type.tabular,
    },
    studyModesWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
      marginTop: 8,
    },
    modeChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 7,
      paddingHorizontal: 11,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    modeChipActive: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    modeChipText: {
      fontSize: 12,
      fontWeight: '700',
      color: Palette.ink,
    },
    modeChipTextActive: {
      color: Palette.cream,
    },
    groveCard: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 16,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      ...Shadows.card,
    },
    groveHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 12,
    },
    groveTitle: {
      fontSize: 15.5,
      fontWeight: '800',
      color: Palette.teal,
      marginTop: 2,
    },
    witherBadge: {
      backgroundColor: Palette.crimsonBg,
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: Radius.pill,
    },
    witherBadgeText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: Palette.crimson,
    },
    meadowPlot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.lg,
      padding: 12,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      marginBottom: 12,
    },
    meadowCell: {
      alignItems: 'center',
      width: 58,
    },
    meadowMins: {
      fontSize: 10.5,
      fontWeight: '800',
      color: Palette.sage,
      marginTop: -2,
      ...Type.tabular,
    },
    meadowMinsWithered: {
      color: Palette.crimson,
    },
    logStack: {
      gap: 8,
    },
    logRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 7,
      borderTopWidth: 1,
      borderTopColor: Palette.borderHairline,
    },
    logDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    logTopic: {
      fontSize: 13.5,
      fontWeight: '700',
      color: Palette.ink,
    },
    logMeta: {
      fontSize: 11,
      color: Palette.inkMuted,
      marginTop: 1,
    },
    logDur: {
      fontSize: 12.5,
      fontWeight: '800',
      color: Palette.teal,
      ...Type.tabular,
    },
    emptyMeadow: {
      alignItems: 'center',
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.lg,
      padding: 18,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      gap: 6,
    },
    emptyMeadowText: {
      fontSize: 12.5,
      color: Palette.inkSecondary,
      textAlign: 'center',
      lineHeight: 18,
    },
  })
);
