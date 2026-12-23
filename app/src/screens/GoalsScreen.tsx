import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { DURATION, EASE_OUT, HIT_SLOP, useReducedMotion } from '../theme/motion';
import {
  DailyGoalItem,
  GOAL_DEADLINE_PRESETS,
  GoalCategory,
  GoalPriority,
  StudySessionRecord,
  TechSprint,
} from '../types/fitness';
import { TechSprintCard } from '../components/TechSprintCard';
import { ForestStudyView, StartStudyTimerPayload } from '../components/ForestStudyView';
import {
  computeGoalProgress,
  getCarriedOverDays,
  getGoalsForDate,
} from '../services/goalsDiary';
import { formatReadableDate, getLocalDateKey } from '../services/storage';

export type GoalsViewMode = 'todo' | 'study' | 'sprint';

interface GoalsScreenProps {
  goals: DailyGoalItem[];
  syncingGoals: boolean;
  sprint?: TechSprint | null;
  todayStudyMinutes?: number;
  studySessions?: StudySessionRecord[];
  requestedViewMode?: { mode: GoalsViewMode; topic?: string; minutes?: number; nonce: number } | null;
  onAddGoal: (params: {
    date: string;
    title: string;
    priority: GoalPriority;
    category: GoalCategory;
    deadline: string | null;
  }) => Promise<void>;
  onUpdateGoal: (
    goalId: string,
    patch: { title?: string; priority?: GoalPriority; deadline?: string | null }
  ) => Promise<void>;
  onToggleGoal: (goalId: string) => Promise<void>;
  onDeleteGoal: (goalId: string) => Promise<void>;
  onClearGoals: (mode: 'completed' | 'all', dateKey: string) => Promise<void>;
  onSaveSprint?: (sprint: TechSprint | null) => void;
  onToggleSprintTask?: (taskId: string) => void;
  onStartStudyTimer?: (params: StartStudyTimerPayload) => void;
}

export const GoalsScreen: React.FC<GoalsScreenProps> = ({
  goals,
  syncingGoals,
  sprint = null,
  todayStudyMinutes = 0,
  studySessions = [],
  requestedViewMode = null,
  onAddGoal,
  onUpdateGoal,
  onToggleGoal,
  onDeleteGoal,
  onClearGoals,
  onSaveSprint,
  onToggleSprintTask,
  onStartStudyTimer,
}) => {
  const insets = useSafeAreaInsets();
  const todayKey = getLocalDateKey();

  const [viewMode, setViewMode] = useState<GoalsViewMode>('todo');
  const [studyPrefill, setStudyPrefill] = useState<{
    topic: string;
    minutes?: number;
    nonce: number;
  } | null>(null);

  // Add To-Do draft state
  const [titleDraft, setTitleDraft] = useState('');
  const [priorityDraft, setPriorityDraft] = useState<GoalPriority>('must');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [deadlinePickerOpen, setDeadlinePickerOpen] = useState(false);

  // Edit To-Do Modal state
  const [editingGoal, setEditingGoal] = useState<{
    id: string;
    title: string;
    priority: GoalPriority;
    deadline: string | null;
  } | null>(null);

  useEffect(() => {
    if (!requestedViewMode) return;
    setViewMode(requestedViewMode.mode);
    if (requestedViewMode.mode === 'study' && requestedViewMode.topic) {
      setStudyPrefill({
        topic: requestedViewMode.topic,
        minutes: requestedViewMode.minutes,
        nonce: requestedViewMode.nonce,
      });
    }
  }, [requestedViewMode]);

  const todayGoals = useMemo(
    () => getGoalsForDate(goals, todayKey),
    [goals, todayKey]
  );
  const pendingGoals = useMemo(
    () => todayGoals.filter((g) => !g.done),
    [todayGoals]
  );
  const completedGoals = useMemo(
    () => todayGoals.filter((g) => g.done),
    [todayGoals]
  );
  const progress = useMemo(() => computeGoalProgress(todayGoals), [todayGoals]);

  const reducedMotion = useReducedMotion();
  const barAnim = useRef(new Animated.Value(reducedMotion ? (progress.scorePct ?? 0) : 0)).current;
  useEffect(() => {
    const nextVal = progress.scorePct ?? 0;
    if (reducedMotion) {
      barAnim.setValue(nextVal);
      return;
    }
    Animated.timing(barAnim, {
      toValue: nextVal,
      duration: DURATION.normal,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start();
  }, [progress.scorePct, barAnim, reducedMotion]);

  const barWidth = barAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const openStudyForestWith = (prefill?: { topic: string; minutes?: number }) => {
    if (prefill?.topic) {
      setStudyPrefill({
        topic: prefill.topic,
        minutes: prefill.minutes,
        nonce: Date.now(),
      });
    }
    setViewMode('study');
  };

  const handleAdd = async () => {
    const clean = titleDraft.trim();
    if (!clean) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setTitleDraft('');
    const pickedDeadline = deadline;
    const pickedPriority = priorityDraft;
    setDeadline(null);
    setDeadlinePickerOpen(false);
    await onAddGoal({
      date: todayKey,
      title: clean,
      priority: pickedPriority,
      category: pickedPriority === 'must' ? 'Work / Study' : 'Personal',
      deadline: pickedDeadline,
    });
  };

  const handleSaveEdit = async () => {
    if (!editingGoal || !editingGoal.title.trim()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await onUpdateGoal(editingGoal.id, {
      title: editingGoal.title.trim(),
      priority: editingGoal.priority,
      deadline: editingGoal.deadline,
    });
    setEditingGoal(null);
  };

  const handleConfirmClearAll = () => {
    if (todayGoals.length === 0) return;
    Alert.alert(
      'Clear Today’s To-Do List?',
      `Permanently remove all ${todayGoals.length} items from today’s To-Do (and sync to Google Sheets)?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
            onClearGoals('all', todayKey);
          },
        },
      ]
    );
  };

  const renderTodoRow = (item: DailyGoalItem) => {
    const carriedDays = getCarriedOverDays(item, todayKey);
    const isMust = item.priority === 'must';
    return (
      <View key={item.id} style={[styles.todoRow, item.done && styles.todoRowDone]}>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(
              item.done
                ? Haptics.ImpactFeedbackStyle.Light
                : Haptics.ImpactFeedbackStyle.Medium
            ).catch(() => {});
            onToggleGoal(item.id);
          }}
          style={({ pressed }) => [
            styles.todoCheckArea,
            pressed && { opacity: 0.78 },
          ]}
        >
          <View style={[styles.checkbox, item.done && styles.checkboxDone]}>
            {item.done && <Ionicons name="checkmark" size={15} color={Palette.white} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.todoTitle, item.done && styles.todoTitleDone]}>
              {item.title}
            </Text>
            <View style={styles.todoMetaRow}>
              <View style={[styles.priorityChip, !isMust && styles.priorityChipNormal]}>
                <Text style={[styles.priorityChipText, !isMust && styles.priorityChipTextNormal]}>
                  {isMust ? 'Must-Do' : 'Normal'}
                </Text>
              </View>
              {carriedDays > 0 && !item.done ? (
                <View style={styles.carryBadge}>
                  <Text style={styles.carryBadgeText}>Day +{carriedDays}</Text>
                </View>
              ) : null}
              {item.deadline ? (
                <View style={styles.deadlineChip}>
                  <Ionicons name="time-outline" size={11} color={Palette.terracottaDark} />
                  <Text style={styles.deadlineChipText}>by {item.deadline}</Text>
                </View>
              ) : null}
              {item.done && item.completedAt ? (
                <Text style={styles.doneAtText}>Done {item.completedAt}</Text>
              ) : null}
            </View>
          </View>
        </Pressable>

        <View style={styles.rowActions}>
          {!item.done && (
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                openStudyForestWith({
                  topic: item.title,
                  minutes: item.durationMinutes ?? undefined,
                });
              }}
              hitSlop={HIT_SLOP.sm}
              style={styles.rowActionBtn}
            >
              <Ionicons name="leaf-outline" size={16} color={Palette.sage} />
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setEditingGoal({
                id: item.id,
                title: item.title,
                priority: item.priority,
                deadline: item.deadline ?? null,
              });
            }}
            hitSlop={HIT_SLOP.sm}
            style={styles.rowActionBtn}
          >
            <Ionicons name="pencil-outline" size={15} color={Palette.inkMuted} />
          </Pressable>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onDeleteGoal(item.id);
            }}
            hitSlop={HIT_SLOP.sm}
            style={styles.rowActionBtn}
          >
            <Ionicons name="close" size={18} color={Palette.inkMuted} />
          </Pressable>
        </View>
      </View>
    );
  };

  const screenTitle =
    viewMode === 'todo' ? 'To-Do' : viewMode === 'study' ? 'Study Forest' : 'Sprint';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Clean Minimalist Header */}
        <View style={styles.headerRow}>
          <View style={{ minWidth: 0, flexShrink: 1 }}>
            <Text style={styles.dateEyebrow} numberOfLines={1}>
              {formatReadableDate(todayKey).toUpperCase()}
            </Text>
            <Text style={styles.title} numberOfLines={1}>
              {screenTitle}
            </Text>
          </View>
        </View>

        {/* Clean 3-Way Segmented Mode Bar: To-Do | Study | Sprint */}
        <View style={styles.modeSwitch}>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setViewMode('todo');
            }}
            style={[styles.modeBtn, viewMode === 'todo' && styles.modeBtnActive]}
          >
            <Ionicons
              name="checkbox-outline"
              size={14}
              color={viewMode === 'todo' ? Palette.cream : Palette.tealMid}
            />
            <Text
              style={[styles.modeBtnText, viewMode === 'todo' && styles.modeBtnTextActive]}
              numberOfLines={1}
            >
              {syncingGoals
                ? 'To-Do…'
                : progress.total > 0
                  ? `To-Do (${progress.done}/${progress.total})`
                  : 'To-Do'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setViewMode('study');
            }}
            style={[styles.modeBtn, viewMode === 'study' && styles.modeBtnActive]}
          >
            <Ionicons
              name="leaf-outline"
              size={14}
              color={viewMode === 'study' ? Palette.cream : Palette.tealMid}
            />
            <Text
              style={[styles.modeBtnText, viewMode === 'study' && styles.modeBtnTextActive]}
              numberOfLines={1}
            >
              {todayStudyMinutes > 0 ? `Study (${todayStudyMinutes}m)` : 'Study'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setViewMode('sprint');
            }}
            style={[styles.modeBtn, viewMode === 'sprint' && styles.modeBtnActive]}
          >
            <Ionicons
              name="rocket-outline"
              size={14}
              color={viewMode === 'sprint' ? Palette.cream : Palette.tealMid}
            />
            <Text
              style={[styles.modeBtnText, viewMode === 'sprint' && styles.modeBtnTextActive]}
              numberOfLines={1}
            >
              Sprint
            </Text>
          </Pressable>
        </View>

        {viewMode === 'study' && onStartStudyTimer ? (
          <ForestStudyView
            todayStudyMinutes={todayStudyMinutes}
            studySessions={studySessions}
            sprint={sprint}
            pendingGoals={pendingGoals}
            prefillRequest={studyPrefill}
            onStartStudyTimer={onStartStudyTimer}
          />
        ) : viewMode === 'sprint' && onSaveSprint && onToggleSprintTask ? (
          <TechSprintCard
            sprint={sprint}
            todayStudyMinutes={todayStudyMinutes}
            onSaveSprint={onSaveSprint}
            onToggleTask={onToggleSprintTask}
            onOpenStudyForest={openStudyForestWith}
          />
        ) : (
          <>
            {/* Subtle Progress Track */}
            {progress.total > 0 && (
              <View style={styles.progressTrack}>
                <Animated.View style={[styles.progressFill, { width: barWidth }]} />
              </View>
            )}

            {/* Quick-Add To-Do Input Bar */}
            <View style={styles.addCard}>
              <View style={styles.inputRow}>
                <TextInput
                  value={titleDraft}
                  onChangeText={setTitleDraft}
                  placeholder="Add a personal to-do…"
                  placeholderTextColor={Palette.inkMuted}
                  style={styles.input}
                  returnKeyType="done"
                  onSubmitEditing={handleAdd}
                />
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setDeadlinePickerOpen((v) => !v);
                  }}
                  style={[
                    styles.clockBtn,
                    (deadline || deadlinePickerOpen) && styles.clockBtnActive,
                  ]}
                >
                  <Ionicons
                    name="time-outline"
                    size={18}
                    color={deadline || deadlinePickerOpen ? Palette.cream : Palette.tealMid}
                  />
                </Pressable>
                <Pressable
                  onPress={handleAdd}
                  disabled={!titleDraft.trim()}
                  style={({ pressed }) => [
                    styles.addBtn,
                    !titleDraft.trim() && { opacity: 0.4 },
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons name="add" size={22} color={Palette.cream} />
                </Pressable>
              </View>

              {/* Priority Toggle Row (Must-Do vs Normal) */}
              <View style={styles.priorityAddRow}>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setPriorityDraft('must');
                  }}
                  style={[
                    styles.prioPill,
                    priorityDraft === 'must' && styles.prioPillMustActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.prioPillText,
                      priorityDraft === 'must' && styles.prioPillTextActive,
                    ]}
                  >
                    Must-Do
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setPriorityDraft('bonus');
                  }}
                  style={[
                    styles.prioPill,
                    priorityDraft === 'bonus' && styles.prioPillNormalActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.prioPillText,
                      priorityDraft === 'bonus' && styles.prioPillTextActive,
                    ]}
                  >
                    Normal
                  </Text>
                </Pressable>

                {deadline && !deadlinePickerOpen && (
                  <View style={styles.selectedDeadlineInline}>
                    <Ionicons name="time-outline" size={12} color={Palette.tealMid} />
                    <Text style={styles.selectedDeadlineText}>{deadline}</Text>
                    <Pressable onPress={() => setDeadline(null)} hitSlop={8}>
                      <Ionicons name="close-circle" size={14} color={Palette.inkMuted} />
                    </Pressable>
                  </View>
                )}
              </View>

              {deadlinePickerOpen && (
                <View style={styles.deadlineWrap}>
                  <Text style={styles.deadlineLabel}>OPTIONAL DEADLINE</Text>
                  <View style={styles.deadlinePills}>
                    <Pressable
                      onPress={() => {
                        setDeadline(null);
                        setDeadlinePickerOpen(false);
                      }}
                      style={[styles.dlPill, deadline === null && styles.dlPillActive]}
                    >
                      <Text
                        style={[styles.dlPillText, deadline === null && styles.dlPillTextActive]}
                      >
                        None
                      </Text>
                    </Pressable>
                    {GOAL_DEADLINE_PRESETS.map((dl) => {
                      const active = deadline === dl;
                      return (
                        <Pressable
                          key={dl}
                          onPress={() => {
                            Haptics.selectionAsync().catch(() => {});
                            setDeadline(dl);
                            setDeadlinePickerOpen(false);
                          }}
                          style={[styles.dlPill, active && styles.dlPillActive]}
                        >
                          <Text style={[styles.dlPillText, active && styles.dlPillTextActive]}>
                            {dl}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>

            {/* Active To-Do Checklist */}
            {pendingGoals.length === 0 && completedGoals.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="checkbox-outline" size={34} color={Palette.terracotta} />
                <Text style={styles.emptyTitle}>Nothing on your list yet</Text>
                <Text style={styles.emptySub}>
                  Personal To-Dos carry over day-to-day until checked off or deleted. Your Tech
                  Sprint stays separate in the Sprint tab.
                </Text>
              </View>
            ) : (
              <>
                {pendingGoals.length > 0 && (
                  <View style={styles.sectionBlock}>
                    <View style={styles.sectionHeaderRow}>
                      <Text style={styles.completedHeader}>
                        PENDING ({pendingGoals.length})
                      </Text>
                      <Pressable onPress={handleConfirmClearAll} hitSlop={HIT_SLOP.sm}>
                        <Text style={styles.clearLink}>Clear All</Text>
                      </Pressable>
                    </View>
                    <View style={styles.listStack}>
                      {pendingGoals.map(renderTodoRow)}
                    </View>
                  </View>
                )}

                {completedGoals.length > 0 && (
                  <View style={styles.completedSection}>
                    <View style={styles.sectionHeaderRow}>
                      <Text style={styles.completedHeader}>
                        COMPLETED ({completedGoals.length})
                      </Text>
                      <Pressable
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          onClearGoals('completed', todayKey);
                        }}
                        hitSlop={HIT_SLOP.sm}
                      >
                        <Text style={styles.clearLink}>Clear Completed</Text>
                      </Pressable>
                    </View>
                    <View style={styles.listStack}>
                      {completedGoals.map(renderTodoRow)}
                    </View>
                  </View>
                )}
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* Edit To-Do Modal */}
      <Modal
        visible={Boolean(editingGoal)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingGoal(null)}
      >
        <View style={styles.editBackdrop}>
          <View style={styles.editCard}>
            <Text style={styles.editTitle}>Edit To-Do</Text>
            <Text style={styles.editLabel}>TASK TITLE</Text>
            <TextInput
              value={editingGoal?.title ?? ''}
              onChangeText={(txt) =>
                setEditingGoal((prev) => (prev ? { ...prev, title: txt } : null))
              }
              placeholder="Task title"
              placeholderTextColor={Palette.inkMuted}
              style={styles.editInput}
              autoFocus
            />

            <Text style={[styles.editLabel, { marginTop: 12 }]}>PRIORITY</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() =>
                  setEditingGoal((prev) => (prev ? { ...prev, priority: 'must' } : null))
                }
                style={[
                  styles.prioPill,
                  editingGoal?.priority === 'must' && styles.prioPillMustActive,
                ]}
              >
                <Text
                  style={[
                    styles.prioPillText,
                    editingGoal?.priority === 'must' && styles.prioPillTextActive,
                  ]}
                >
                  Must-Do (Enforced)
                </Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  setEditingGoal((prev) => (prev ? { ...prev, priority: 'bonus' } : null))
                }
                style={[
                  styles.prioPill,
                  editingGoal?.priority === 'bonus' && styles.prioPillNormalActive,
                ]}
              >
                <Text
                  style={[
                    styles.prioPillText,
                    editingGoal?.priority === 'bonus' && styles.prioPillTextActive,
                  ]}
                >
                  Normal
                </Text>
              </Pressable>
            </View>

            <Text style={[styles.editLabel, { marginTop: 12 }]}>DEADLINE</Text>
            <View style={styles.deadlinePills}>
              <Pressable
                onPress={() =>
                  setEditingGoal((prev) => (prev ? { ...prev, deadline: null } : null))
                }
                style={[styles.dlPill, editingGoal?.deadline === null && styles.dlPillActive]}
              >
                <Text
                  style={[
                    styles.dlPillText,
                    editingGoal?.deadline === null && styles.dlPillTextActive,
                  ]}
                >
                  None
                </Text>
              </Pressable>
              {GOAL_DEADLINE_PRESETS.map((dl) => {
                const active = editingGoal?.deadline === dl;
                return (
                  <Pressable
                    key={dl}
                    onPress={() =>
                      setEditingGoal((prev) => (prev ? { ...prev, deadline: dl } : null))
                    }
                    style={[styles.dlPill, active && styles.dlPillActive]}
                  >
                    <Text style={[styles.dlPillText, active && styles.dlPillTextActive]}>
                      {dl}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.editFooter}>
              <Pressable onPress={() => setEditingGoal(null)} style={styles.editCancelBtn}>
                <Text style={styles.editCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveEdit}
                disabled={!editingGoal?.title.trim()}
                style={[
                  styles.editSaveBtn,
                  !editingGoal?.title.trim() && { opacity: 0.4 },
                ]}
              >
                <Text style={styles.editSaveText}>Save Changes</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = createDynamicStyles(() =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Palette.cream,
    },
    content: {
      padding: 20,
      paddingBottom: 38,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    dateEyebrow: {
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 1.15,
      color: Palette.terracotta,
    },
    title: {
      fontSize: 28,
      fontWeight: '800',
      letterSpacing: -0.7,
      color: Palette.teal,
      marginTop: 2,
    },
    modeSwitch: {
      flexDirection: 'row',
      backgroundColor: Palette.surface,
      borderRadius: Radius.pill,
      padding: 4,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      marginBottom: 16,
      gap: 4,
      ...Shadows.pill,
    },
    modeBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderRadius: Radius.pill,
    },
    modeBtnActive: {
      backgroundColor: Palette.teal,
    },
    modeBtnText: {
      fontSize: 11.5,
      fontWeight: '800',
      color: Palette.tealMid,
      ...Type.tabular,
    },
    modeBtnTextActive: {
      color: Palette.cream,
    },
    progressTrack: {
      height: 6,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
      overflow: 'hidden',
      marginBottom: 16,
    },
    progressFill: {
      height: '100%',
      borderRadius: Radius.pill,
      backgroundColor: Palette.teal,
    },
    addCard: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 12,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      marginBottom: 18,
      ...Shadows.card,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    input: {
      flex: 1,
      minHeight: 44,
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 15.5,
      color: Palette.ink,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
    },
    clockBtn: {
      width: 44,
      height: 44,
      borderRadius: Radius.md,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    clockBtnActive: {
      backgroundColor: Palette.tealMid,
      borderColor: Palette.tealMid,
    },
    addBtn: {
      width: 44,
      height: 44,
      borderRadius: Radius.md,
      backgroundColor: Palette.teal,
      alignItems: 'center',
      justifyContent: 'center',
      ...Shadows.pill,
    },
    priorityAddRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 9,
    },
    prioPill: {
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    prioPillMustActive: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    prioPillNormalActive: {
      backgroundColor: Palette.tealMid,
      borderColor: Palette.tealMid,
    },
    prioPillText: {
      fontSize: 11,
      fontWeight: '800',
      color: Palette.inkSecondary,
    },
    prioPillTextActive: {
      color: Palette.cream,
    },
    selectedDeadlineInline: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginLeft: 'auto',
    },
    selectedDeadlineText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: Palette.tealMid,
      ...Type.tabular,
    },
    deadlineWrap: {
      marginTop: 11,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: Palette.borderHairline,
    },
    deadlineLabel: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1,
      color: Palette.inkSecondary,
      marginBottom: 8,
    },
    deadlinePills: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    dlPill: {
      paddingVertical: 6,
      paddingHorizontal: 11,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    dlPillActive: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    dlPillText: {
      fontSize: 12,
      fontWeight: '700',
      color: Palette.ink,
      ...Type.tabular,
    },
    dlPillTextActive: {
      color: Palette.cream,
    },
    emptyCard: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 30,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      ...Shadows.card,
    },
    emptyTitle: {
      fontSize: 16.5,
      fontWeight: '800',
      letterSpacing: -0.25,
      color: Palette.teal,
      marginTop: 10,
    },
    emptySub: {
      fontSize: 13,
      color: Palette.inkSecondary,
      textAlign: 'center',
      marginTop: 5,
      lineHeight: 19,
    },
    sectionBlock: {
      marginTop: 2,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 9,
      paddingHorizontal: 2,
    },
    clearLink: {
      fontSize: 11.5,
      fontWeight: '800',
      color: Palette.terracotta,
    },
    listStack: {
      gap: 9,
    },
    todoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: Palette.surface,
      borderRadius: Radius.lg,
      paddingVertical: 13,
      paddingHorizontal: 13,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      ...Shadows.card,
    },
    todoRowDone: {
      backgroundColor: Palette.surfaceAlt,
      borderColor: Palette.borderHairline,
      opacity: 0.78,
      shadowOpacity: 0,
      elevation: 0,
    },
    todoCheckArea: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minWidth: 0,
    },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: Palette.tealMid,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxDone: {
      backgroundColor: Palette.sage,
      borderColor: Palette.sage,
    },
    todoTitle: {
      fontSize: 15,
      fontWeight: '700',
      letterSpacing: -0.15,
      color: Palette.ink,
      lineHeight: 20,
    },
    todoTitleDone: {
      textDecorationLine: 'line-through',
      color: Palette.inkMuted,
    },
    todoMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 4,
    },
    priorityChip: {
      backgroundColor: Palette.tealSoft,
      paddingVertical: 2,
      paddingHorizontal: 7,
      borderRadius: Radius.pill,
    },
    priorityChipNormal: {
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    priorityChipText: {
      fontSize: 10,
      fontWeight: '800',
      color: Palette.teal,
    },
    priorityChipTextNormal: {
      color: Palette.inkMuted,
    },
    carryBadge: {
      backgroundColor: Palette.terracottaSoft,
      paddingVertical: 2,
      paddingHorizontal: 7,
      borderRadius: Radius.pill,
    },
    carryBadgeText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: Palette.terracottaDark,
      ...Type.tabular,
    },
    deadlineChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingVertical: 2,
      paddingHorizontal: 8,
      borderRadius: Radius.pill,
    },
    deadlineChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: Palette.terracottaDark,
      ...Type.tabular,
    },
    doneAtText: {
      fontSize: 11,
      fontWeight: '700',
      color: Palette.sage,
      ...Type.tabular,
    },
    rowActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      marginLeft: 4,
    },
    rowActionBtn: {
      padding: 6,
    },
    completedSection: {
      marginTop: 22,
    },
    completedHeader: {
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1.1,
      color: Palette.tealMuted,
    },
    pressed: {
      transform: [{ scale: 0.96 }],
      opacity: 0.9,
    },
    editBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 22,
    },
    editCard: {
      width: '100%',
      maxWidth: 390,
      backgroundColor: Palette.cream,
      borderRadius: Radius.xl,
      padding: 18,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    editTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: Palette.teal,
      marginBottom: 12,
    },
    editLabel: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1,
      color: Palette.terracotta,
      marginBottom: 6,
    },
    editInput: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 15,
      color: Palette.ink,
    },
    editFooter: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
      marginTop: 18,
    },
    editCancelBtn: {
      paddingVertical: 10,
      paddingHorizontal: 15,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
    },
    editCancelText: {
      fontSize: 13,
      fontWeight: '700',
      color: Palette.inkSecondary,
    },
    editSaveBtn: {
      paddingVertical: 10,
      paddingHorizontal: 18,
      borderRadius: Radius.pill,
      backgroundColor: Palette.teal,
    },
    editSaveText: {
      fontSize: 13,
      fontWeight: '800',
      color: Palette.cream,
    },
  })
);
