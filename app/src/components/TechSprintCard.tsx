import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import { TechSprint, TechSprintTask } from '../types/fitness';
import {
  addSprintSubtask,
  buildChatGptReformatPrompt,
  buildChatGptSprintPrompt,
  deleteSprintSubtask,
  getOverdueSprintTasks,
  getSprintDayNumbers,
  getSprintProgress,
  getTasksForSprintDay,
  getTodaySprintTasks,
  parseSprintImportText,
  shiftSprintStartDate,
  updateSprintSubtask,
} from '../services/techSprint';
import { copyToClipboardSafe } from '../services/proofOfWork';
import { getLocalDateKey } from '../services/storage';

interface TechSprintCardProps {
  sprint: TechSprint | null;
  todayStudyMinutes: number;
  compact?: boolean;
  onSaveSprint: (sprint: TechSprint | null) => void;
  onToggleTask: (taskId: string) => void;
  onOpenStudyForest?: (prefill?: { topic: string; minutes?: number }) => void;
}

export const TechSprintCard: React.FC<TechSprintCardProps> = ({
  sprint,
  todayStudyMinutes,
  compact = false,
  onSaveSprint,
  onToggleTask,
  onOpenStudyForest,
}) => {
  const todayKey = getLocalDateKey();
  const progress = useMemo(() => getSprintProgress(sprint), [sprint]);
  const dayNumbers = useMemo(() => getSprintDayNumbers(sprint), [sprint]);
  const todayTasks = useMemo(() => getTodaySprintTasks(sprint, todayKey), [sprint, todayKey]);
  const overdueTasks = useMemo(() => getOverdueSprintTasks(sprint, todayKey), [sprint, todayKey]);

  const defaultActiveDay = useMemo(() => {
    if (todayTasks.length > 0) return todayTasks[0].dayNumber;
    if (dayNumbers.includes(progress.currentDay)) return progress.currentDay;
    return dayNumbers[0] ?? 1;
  }, [todayTasks, dayNumbers, progress.currentDay]);

  const [selectedDay, setSelectedDay] = useState<number>(defaultActiveDay);
  const [showOverdue, setShowOverdue] = useState(true);

  useEffect(() => {
    setSelectedDay(defaultActiveDay);
  }, [sprint?.id, defaultActiveDay]);

  const dayIndex = dayNumbers.indexOf(selectedDay);
  const displayedTasks = useMemo(
    () => getTasksForSprintDay(sprint, selectedDay),
    [sprint, selectedDay]
  );

  // Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [promptMode, setPromptMode] = useState<'new' | 'reformat'>('new');
  const [topicDraft, setTopicDraft] = useState(sprint?.title ?? '');
  const [daysDraft, setDaysDraft] = useState('31');
  const [minsDraft, setMinsDraft] = useState('90');
  const [splitClubbed, setSplitClubbed] = useState(true);
  const [rawImport, setRawImport] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Full Roadmap Modal
  const [listOpen, setListOpen] = useState(false);

  // Add / Edit Subtask Modal
  const [subtaskModal, setSubtaskModal] = useState<{
    open: boolean;
    editingId: string | null;
    title: string;
    minutes: string;
  }>({ open: false, editingId: null, title: '', minutes: '30' });

  const parsedPreview = useMemo(() => {
    if (!rawImport.trim()) return null;
    const dur = Math.max(10, parseInt(minsDraft, 10) || 90);
    return parseSprintImportText(
      rawImport,
      topicDraft || 'Tech Sprint',
      todayKey,
      dur,
      splitClubbed
    );
  }, [rawImport, topicDraft, minsDraft, splitClubbed, todayKey]);

  const promptText = useMemo(
    () =>
      promptMode === 'reformat'
        ? buildChatGptReformatPrompt()
        : buildChatGptSprintPrompt(
            topicDraft || 'System Design & Backend Engineering',
            Math.max(1, Math.min(180, parseInt(daysDraft, 10) || 31)),
            Math.max(15, Math.min(360, parseInt(minsDraft, 10) || 90))
          ),
    [promptMode, topicDraft, daysDraft, minsDraft]
  );

  const handleCopyPrompt = async () => {
    Haptics.selectionAsync().catch(() => {});
    const ok = await copyToClipboardSafe(promptText, 'Cadence Sprint Prompt');
    if (ok) {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2200);
      return;
    }
    // Clean fallback if native clipboard unavailable: open OS share sheet
    try {
      await Share.share({ message: promptText });
    } catch {
      Alert.alert('Copy Prompt', 'Long-press the prompt text box above to select and copy it.');
    }
  };

  const handleCommitImport = () => {
    if (!parsedPreview || parsedPreview.tasks.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const next: TechSprint = {
      id: `sprint-${Date.now()}`,
      title: parsedPreview.title,
      startDate: parsedPreview.startDate,
      totalDays: parsedPreview.totalDays || 1,
      tasks: parsedPreview.tasks,
      createdAt: new Date().toISOString(),
    };
    onSaveSprint(next);
    setRawImport('');
    setImportOpen(false);
  };

  const handleConfirmDeleteSprint = () => {
    if (!sprint) return;
    Alert.alert(
      'Remove Active Sprint?',
      `This deletes “${sprint.title}” and all its subtasks. Your personal To-Do list is separate and will not be touched.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove Sprint',
          style: 'destructive',
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
            onSaveSprint(null);
            setImportOpen(false);
          },
        },
      ]
    );
  };

  const handleShiftStartToToday = () => {
    if (!sprint) return;
    Alert.alert(
      'Reset Sprint Start Date to Today?',
      `Day 1 will start on ${todayKey} and all remaining days will shift forward cleanly. Completed checkmarks stay intact.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Shift to Today',
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            onSaveSprint(shiftSprintStartDate(sprint, todayKey));
          },
        },
      ]
    );
  };

  const openAddSubtask = () => {
    setSubtaskModal({ open: true, editingId: null, title: '', minutes: '30' });
  };

  const openEditSubtask = (task: TechSprintTask) => {
    setSubtaskModal({
      open: true,
      editingId: task.id,
      title: task.title,
      minutes: String(task.durationMinutes || 30),
    });
  };

  const handleSaveSubtask = () => {
    if (!sprint) return;
    const cleanTitle = subtaskModal.title.trim();
    if (!cleanTitle) return;
    const mins = Math.max(5, Math.min(360, parseInt(subtaskModal.minutes, 10) || 30));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (subtaskModal.editingId) {
      onSaveSprint(
        updateSprintSubtask(sprint, subtaskModal.editingId, {
          title: cleanTitle,
          durationMinutes: mins,
        })
      );
    } else {
      onSaveSprint(addSprintSubtask(sprint, selectedDay, cleanTitle, mins));
    }
    setSubtaskModal({ open: false, editingId: null, title: '', minutes: '30' });
  };

  const handleDeleteSubtask = (task: TechSprintTask) => {
    if (!sprint) return;
    Alert.alert('Delete Subtask?', `Remove “${task.title}” from Day ${task.dayNumber}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          Haptics.selectionAsync().catch(() => {});
          onSaveSprint(deleteSprintSubtask(sprint, task.id));
        },
      },
    ]);
  };

  const renderSubtaskRow = (t: TechSprintTask, showDate: boolean = false) => (
    <View key={t.id} style={[styles.taskRow, t.done && styles.taskRowDone]}>
      <Pressable
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          onToggleTask(t.id);
        }}
        style={styles.taskMainTap}
      >
        <View style={[styles.check, t.done && styles.checkDone]}>
          {t.done && <Ionicons name="checkmark" size={13} color={Palette.white} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.taskDayLabel}>
            DAY {t.dayNumber}
            {showDate ? ` · ${t.date}` : ''} · {t.durationMinutes}m
          </Text>
          <Text style={[styles.taskTitle, t.done && styles.taskTitleDone]}>
            {t.title}
          </Text>
        </View>
      </Pressable>

      <View style={styles.taskRowActions}>
        {!t.done && onOpenStudyForest && (
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onOpenStudyForest({ topic: t.title, minutes: t.durationMinutes });
            }}
            hitSlop={HIT_SLOP.sm}
            style={styles.focusMiniBtn}
          >
            <Ionicons name="leaf-outline" size={14} color={Palette.cream} />
          </Pressable>
        )}
        <Pressable
          onPress={() => openEditSubtask(t)}
          hitSlop={HIT_SLOP.sm}
          style={styles.miniIconBtn}
        >
          <Ionicons name="pencil-outline" size={14} color={Palette.inkMuted} />
        </Pressable>
        <Pressable
          onPress={() => handleDeleteSubtask(t)}
          hitSlop={HIT_SLOP.sm}
          style={styles.miniIconBtn}
        >
          <Ionicons name="trash-outline" size={14} color={Palette.inkMuted} />
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={[styles.card, compact && { padding: 14 }]}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 130 }}>
          <View style={styles.eyebrowRow}>
            <Text style={styles.eyebrow}>STUDY SPRINT</Text>
            {todayStudyMinutes > 0 && (
              <View style={styles.focusBadge}>
                <Ionicons name="leaf" size={10} color={Palette.sage} />
                <Text style={styles.focusBadgeText}>{todayStudyMinutes}m today</Text>
              </View>
            )}
          </View>
          <Text style={styles.title} numberOfLines={1}>
            {sprint ? sprint.title : 'No active sprint yet'}
          </Text>
        </View>

        <View style={styles.headerActions}>
          {onOpenStudyForest && (
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                const nextPending =
                  displayedTasks.find((t) => !t.done) ?? overdueTasks[0] ?? null;
                onOpenStudyForest(
                  nextPending
                    ? { topic: nextPending.title, minutes: nextPending.durationMinutes }
                    : undefined
                );
              }}
              hitSlop={HIT_SLOP.sm}
              style={[styles.iconPill, styles.iconPillPrimary]}
            >
              <Ionicons name="leaf-outline" size={14} color={Palette.cream} />
              <Text style={[styles.iconPillText, { color: Palette.cream }]}>Study</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setTopicDraft(sprint?.title ?? '');
              setImportOpen(true);
            }}
            hitSlop={HIT_SLOP.sm}
            style={styles.iconPill}
          >
            <Ionicons name="cloud-download-outline" size={14} color={Palette.teal} />
            <Text style={styles.iconPillText}>{sprint ? 'Manage' : 'Import'}</Text>
          </Pressable>
        </View>
      </View>

      {sprint ? (
        <>
          {/* Progress Bar */}
          <View style={styles.progMeta}>
            <Text style={styles.progText}>
              Day {progress.currentDay} of {progress.totalDays}
            </Text>
            <Text style={styles.progText}>
              {progress.done}/{progress.total} subtasks ({progress.pct}%)
            </Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.trackFill, { width: `${progress.pct}%` }]} />
          </View>

          {/* Overdue Unfinished Sprint Tasks Banner */}
          {overdueTasks.length > 0 && (
            <View style={styles.overdueBox}>
              <Pressable
                onPress={() => setShowOverdue((v) => !v)}
                style={styles.overdueHeader}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Ionicons name="alert-circle-outline" size={15} color={Palette.terracottaDark} />
                  <Text style={styles.overdueTitle}>
                    {overdueTasks.length} overdue sprint{' '}
                    {overdueTasks.length === 1 ? 'task' : 'tasks'}
                  </Text>
                </View>
                <Pressable onPress={handleShiftStartToToday} hitSlop={HIT_SLOP.sm}>
                  <Text style={styles.shiftLink}>Shift to Today</Text>
                </Pressable>
                <Ionicons
                  name={showOverdue ? 'chevron-up' : 'chevron-down'}
                  size={15}
                  color={Palette.inkMuted}
                />
              </Pressable>
              {showOverdue && (
                <View style={{ gap: 6, marginTop: 8 }}>
                  {overdueTasks.slice(0, 6).map((t) => renderSubtaskRow(t, false))}
                </View>
              )}
            </View>
          )}

          {/* Day Navigator Bar */}
          <View style={styles.dayNavRow}>
            <Pressable
              onPress={() => {
                if (dayIndex > 0) {
                  Haptics.selectionAsync().catch(() => {});
                  setSelectedDay(dayNumbers[dayIndex - 1]);
                }
              }}
              disabled={dayIndex <= 0}
              hitSlop={HIT_SLOP.sm}
              style={[styles.dayNavBtn, dayIndex <= 0 && { opacity: 0.35 }]}
            >
              <Ionicons name="chevron-back" size={16} color={Palette.teal} />
            </Pressable>

            <View style={styles.dayNavCenter}>
              <Text style={styles.dayNavLabel} numberOfLines={1}>
                DAY {selectedDay}
                {displayedTasks[0]?.topic ? ` · ${displayedTasks[0].topic.toUpperCase()}` : ''}
              </Text>
              {displayedTasks[0]?.date && (
                <Text style={styles.dayNavDate}>
                  {displayedTasks[0].date === todayKey ? 'Today' : displayedTasks[0].date}
                </Text>
              )}
            </View>

            <Pressable
              onPress={() => {
                if (dayIndex >= 0 && dayIndex < dayNumbers.length - 1) {
                  Haptics.selectionAsync().catch(() => {});
                  setSelectedDay(dayNumbers[dayIndex + 1]);
                }
              }}
              disabled={dayIndex < 0 || dayIndex >= dayNumbers.length - 1}
              hitSlop={HIT_SLOP.sm}
              style={[
                styles.dayNavBtn,
                (dayIndex < 0 || dayIndex >= dayNumbers.length - 1) && { opacity: 0.35 },
              ]}
            >
              <Ionicons name="chevron-forward" size={16} color={Palette.teal} />
            </Pressable>

            {selectedDay !== defaultActiveDay && (
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSelectedDay(defaultActiveDay);
                }}
                style={styles.todayJumpPill}
              >
                <Text style={styles.todayJumpText}>Today</Text>
              </Pressable>
            )}

            <Pressable
              onPress={() => setListOpen(true)}
              hitSlop={HIT_SLOP.sm}
              style={styles.dayNavBtn}
            >
              <Ionicons name="list-outline" size={17} color={Palette.teal} />
            </Pressable>
          </View>

          {/* Subtasks for Selected Day */}
          <View style={{ gap: 7 }}>
            {displayedTasks.length > 0 ? (
              displayedTasks.map((t) => renderSubtaskRow(t, false))
            ) : (
              <Text style={styles.emptyDayText}>No subtasks on Day {selectedDay} yet.</Text>
            )}
          </View>

          <Pressable
            onPress={openAddSubtask}
            style={({ pressed }) => [styles.addSubtaskBtn, pressed && { opacity: 0.78 }]}
          >
            <Ionicons name="add-circle-outline" size={15} color={Palette.teal} />
            <Text style={styles.addSubtaskText}>Add Subtask to Day {selectedDay}</Text>
          </Pressable>
        </>
      ) : (
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setImportOpen(true);
          }}
          style={({ pressed }) => [styles.emptyBtn, pressed && { opacity: 0.85 }]}
        >
          <Ionicons name="sparkles-outline" size={16} color={Palette.terracotta} />
          <Text style={styles.emptyText}>
            Paste a 31-day ChatGPT roadmap → tracked cleanly here, separate from your personal To-Do
          </Text>
        </Pressable>
      )}

      {/* ChatGPT Paste-Import & Sprint Management Modal */}
      <Modal visible={importOpen} animationType="slide" onRequestClose={() => setImportOpen(false)}>
        <SafeAreaView style={styles.modalSafe}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'web' ? undefined : 'padding'}
          >
            <View style={styles.modalBar}>
              <Pressable onPress={() => setImportOpen(false)} style={styles.modalClose}>
                <Ionicons name="close" size={20} color={Palette.white} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {sprint ? 'Manage Tech Sprint' : 'Import Tech Sprint'}
                </Text>
                <Text style={styles.modalSub}>Generate in ChatGPT · Paste here (0 API load)</Text>
              </View>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
            >
              {sprint && (
                <View style={styles.manageStrip}>
                  <Pressable onPress={handleShiftStartToToday} style={styles.manageBtn}>
                    <Ionicons name="calendar-outline" size={15} color={Palette.teal} />
                    <Text style={styles.manageBtnText}>Shift Day 1 to Today</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleConfirmDeleteSprint}
                    style={[styles.manageBtn, styles.manageBtnDanger]}
                  >
                    <Ionicons name="trash-outline" size={15} color={Palette.crimson} />
                    <Text style={[styles.manageBtnText, { color: Palette.crimson }]}>
                      Remove Sprint
                    </Text>
                  </Pressable>
                </View>
              )}

              <Text style={styles.fieldLabel}>STEP 1 — COPY PROMPT FOR CHATGPT</Text>
              <View style={styles.promptModeRow}>
                <Pressable
                  onPress={() => setPromptMode('new')}
                  style={[styles.promptModeBtn, promptMode === 'new' && styles.promptModeBtnActive]}
                >
                  <Text
                    style={[
                      styles.promptModeText,
                      promptMode === 'new' && styles.promptModeTextActive,
                    ]}
                  >
                    New Plan
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setPromptMode('reformat')}
                  style={[
                    styles.promptModeBtn,
                    promptMode === 'reformat' && styles.promptModeBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.promptModeText,
                      promptMode === 'reformat' && styles.promptModeTextActive,
                    ]}
                  >
                    Reformat Existing
                  </Text>
                </Pressable>
              </View>

              {promptMode === 'new' && (
                <>
                  <TextInput
                    value={topicDraft}
                    onChangeText={setTopicDraft}
                    placeholder="e.g. React Native + TypeScript, System Design, Python ML…"
                    placeholderTextColor={Palette.inkMuted}
                    style={styles.input}
                  />
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.miniLabel}>Days</Text>
                      <TextInput
                        value={daysDraft}
                        onChangeText={setDaysDraft}
                        keyboardType="number-pad"
                        style={styles.input}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.miniLabel}>Mins / day</Text>
                      <TextInput
                        value={minsDraft}
                        onChangeText={setMinsDraft}
                        keyboardType="number-pad"
                        style={styles.input}
                      />
                    </View>
                  </View>
                </>
              )}

              <View style={styles.promptBox}>
                <Text style={styles.promptText} selectable>
                  {promptText}
                </Text>
                <Pressable onPress={handleCopyPrompt} style={styles.copyBtn}>
                  <Ionicons
                    name={copiedPrompt ? 'checkmark' : 'copy-outline'}
                    size={14}
                    color={Palette.cream}
                  />
                  <Text style={styles.copyBtnText}>
                    {copiedPrompt ? 'Copied to Clipboard ✓' : 'Copy ChatGPT Prompt'}
                  </Text>
                </Pressable>
              </View>

              <Text style={[styles.fieldLabel, { marginTop: 18 }]}>
                STEP 2 — PASTE CHATGPT OUTPUT BELOW
              </Text>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSplitClubbed((v) => !v);
                }}
                style={styles.splitToggleRow}
              >
                <View style={[styles.miniCheck, splitClubbed && styles.miniCheckOn]}>
                  {splitClubbed && <Ionicons name="checkmark" size={11} color={Palette.cream} />}
                </View>
                <Text style={styles.splitToggleText}>
                  Auto-split comma/semicolon-clubbed lines into separate subtasks
                </Text>
              </Pressable>
              <TextInput
                value={rawImport}
                onChangeText={setRawImport}
                placeholder={
                  'GOAL: System Design\nDay 1 | Topic: Networking & DNS | 90m\n- Read DNS & HTTP basics (30m)\n- Watch load balancer lesson (30m)\n- Draw notes & 5 flashcards (30m)'
                }
                placeholderTextColor={Palette.inkMuted}
                multiline
                style={styles.pasteInput}
              />

              {parsedPreview && (
                <View style={styles.previewCard}>
                  {parsedPreview.tasks.length > 0 ? (
                    <>
                      <Text style={styles.previewOk}>
                        ✓ {parsedPreview.totalDays} days · {parsedPreview.tasks.length} subtasks for “{parsedPreview.title}”
                      </Text>
                      {parsedPreview.tasks.slice(0, 5).map((t) => (
                        <Text key={t.id} style={styles.previewItem} numberOfLines={1}>
                          • D{t.dayNumber} ({t.durationMinutes}m): {t.title}
                        </Text>
                      ))}
                      {parsedPreview.tasks.length > 5 && (
                        <Text style={styles.previewMore}>
                          + {parsedPreview.tasks.length - 5} more subtasks in this Sprint
                        </Text>
                      )}
                    </>
                  ) : (
                    <Text style={styles.previewErr}>
                      {parsedPreview.errors[0] || 'No tasks detected yet.'}
                    </Text>
                  )}
                </View>
              )}

              <Pressable
                onPress={handleCommitImport}
                disabled={!parsedPreview || parsedPreview.tasks.length === 0}
                style={({ pressed }) => [
                  styles.submitBtn,
                  (!parsedPreview || parsedPreview.tasks.length === 0) && { opacity: 0.4 },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Ionicons name="rocket-outline" size={17} color={Palette.cream} />
                <Text style={styles.submitBtnText}>
                  Start Sprint ({parsedPreview?.totalDays ?? 0}d · {parsedPreview?.tasks.length ?? 0} tasks)
                </Text>
              </Pressable>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* Full Roadmap Modal */}
      <Modal visible={listOpen} animationType="slide" onRequestClose={() => setListOpen(false)}>
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalBar}>
            <Pressable onPress={() => setListOpen(false)} style={styles.modalClose}>
              <Ionicons name="close" size={20} color={Palette.white} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>{sprint?.title}</Text>
              <Text style={styles.modalSub}>
                {progress.done}/{progress.total} completed ({progress.pct}%)
              </Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
            {sprint?.tasks.map((t) => renderSubtaskRow(t, true))}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Add / Edit Subtask Modal */}
      <Modal
        visible={subtaskModal.open}
        transparent
        animationType="fade"
        onRequestClose={() => setSubtaskModal((s) => ({ ...s, open: false }))}
      >
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialogCard}>
            <Text style={styles.dialogTitle}>
              {subtaskModal.editingId ? 'Edit Sprint Subtask' : `Add Subtask · Day ${selectedDay}`}
            </Text>
            <Text style={styles.miniLabel}>Subtask Title</Text>
            <TextInput
              value={subtaskModal.title}
              onChangeText={(txt) => setSubtaskModal((s) => ({ ...s, title: txt }))}
              placeholder="e.g. Build REST pagination endpoint"
              placeholderTextColor={Palette.inkMuted}
              style={styles.input}
              autoFocus
            />
            <Text style={[styles.miniLabel, { marginTop: 10 }]}>Estimated Minutes</Text>
            <TextInput
              value={subtaskModal.minutes}
              onChangeText={(txt) =>
                setSubtaskModal((s) => ({ ...s, minutes: txt.replace(/[^0-9]/g, '').slice(0, 3) }))
              }
              keyboardType="number-pad"
              placeholder="30"
              placeholderTextColor={Palette.inkMuted}
              style={styles.input}
            />
            <View style={styles.dialogBtns}>
              <Pressable
                onPress={() => setSubtaskModal((s) => ({ ...s, open: false }))}
                style={styles.dialogCancel}
              >
                <Text style={styles.dialogCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveSubtask}
                disabled={!subtaskModal.title.trim()}
                style={[
                  styles.dialogSave,
                  !subtaskModal.title.trim() && { opacity: 0.4 },
                ]}
              >
                <Text style={styles.dialogSaveText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = createDynamicStyles(() =>
  StyleSheet.create({
    card: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 16,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      marginBottom: 16,
      ...Shadows.card,
    },
    headerRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 8,
    },
    eyebrowRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      flexWrap: 'wrap',
    },
    eyebrow: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1.1,
      color: Palette.terracotta,
    },
    focusBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: Palette.sageBg,
      paddingVertical: 2,
      paddingHorizontal: 7,
      borderRadius: Radius.pill,
    },
    focusBadgeText: {
      fontSize: 9.5,
      fontWeight: '800',
      color: Palette.sage,
      ...Type.tabular,
    },
    title: {
      fontSize: 16,
      fontWeight: '800',
      letterSpacing: -0.25,
      color: Palette.teal,
      marginTop: 2,
    },
    headerActions: {
      flexDirection: 'row',
      gap: 6,
    },
    iconPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    iconPillPrimary: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    iconPillText: {
      fontSize: 11.5,
      fontWeight: '800',
      color: Palette.teal,
      ...Type.tabular,
    },
    progMeta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: 4,
      marginTop: 10,
      marginBottom: 5,
    },
    progText: {
      fontSize: 11,
      fontWeight: '700',
      color: Palette.inkSecondary,
      ...Type.tabular,
    },
    track: {
      height: 6,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
      overflow: 'hidden',
      marginBottom: 12,
    },
    trackFill: {
      height: '100%',
      backgroundColor: Palette.terracotta,
      borderRadius: Radius.pill,
    },
    overdueBox: {
      backgroundColor: Palette.terracottaSoft,
      borderRadius: Radius.lg,
      padding: 11,
      borderWidth: 1,
      borderColor: Palette.accentBorder,
      marginBottom: 12,
    },
    overdueHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    overdueTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: Palette.terracottaDark,
    },
    shiftLink: {
      fontSize: 11.5,
      fontWeight: '800',
      color: Palette.teal,
      textDecorationLine: 'underline',
    },
    dayNavRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 10,
    },
    dayNavBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayNavCenter: {
      flex: 1,
      minWidth: 0,
      paddingHorizontal: 4,
    },
    dayNavLabel: {
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 0.8,
      color: Palette.teal,
    },
    dayNavDate: {
      fontSize: 10.5,
      fontWeight: '600',
      color: Palette.inkMuted,
      ...Type.tabular,
    },
    todayJumpPill: {
      backgroundColor: Palette.teal,
      paddingVertical: 4,
      paddingHorizontal: 9,
      borderRadius: Radius.pill,
    },
    todayJumpText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: Palette.cream,
    },
    taskRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.md,
      paddingVertical: 10,
      paddingHorizontal: 11,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    taskRowDone: {
      opacity: 0.65,
    },
    taskMainTap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minWidth: 0,
    },
    check: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: Palette.tealMid,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkDone: {
      backgroundColor: Palette.sage,
      borderColor: Palette.sage,
    },
    taskDayLabel: {
      fontSize: 9.5,
      fontWeight: '800',
      letterSpacing: 0.7,
      color: Palette.terracotta,
      ...Type.tabular,
    },
    taskTitle: {
      fontSize: 13.5,
      fontWeight: '700',
      color: Palette.ink,
      marginTop: 1,
    },
    taskTitleDone: {
      textDecorationLine: 'line-through',
      color: Palette.inkMuted,
    },
    taskRowActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    focusMiniBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: Palette.teal,
      alignItems: 'center',
      justifyContent: 'center',
    },
    miniIconBtn: {
      padding: 5,
    },
    emptyDayText: {
      fontSize: 12.5,
      color: Palette.inkMuted,
      textAlign: 'center',
      paddingVertical: 12,
    },
    addSubtaskBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: 10,
      paddingVertical: 9,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: Palette.borderSubtle,
    },
    addSubtaskText: {
      fontSize: 12,
      fontWeight: '800',
      color: Palette.teal,
    },
    emptyBtn: {
      marginTop: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.md,
      padding: 12,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    emptyText: {
      flex: 1,
      fontSize: 12.5,
      fontWeight: '600',
      color: Palette.inkSecondary,
      lineHeight: 18,
    },
    modalSafe: {
      flex: 1,
      backgroundColor: Palette.cream,
    },
    modalBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: Palette.teal,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    modalClose: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: 'rgba(255,255,255,0.14)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalTitle: {
      fontSize: 16.5,
      fontWeight: '800',
      color: Palette.white,
    },
    modalSub: {
      fontSize: 11.5,
      color: Palette.heroTextMuted,
      marginTop: 1,
    },
    modalBody: {
      padding: 18,
      paddingBottom: 42,
    },
    manageStrip: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 16,
    },
    manageBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: Radius.md,
      backgroundColor: Palette.surface,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    manageBtnDanger: {
      backgroundColor: Palette.crimsonBg,
      borderColor: 'rgba(200, 75, 58, 0.25)',
    },
    manageBtnText: {
      fontSize: 12,
      fontWeight: '800',
      color: Palette.teal,
    },
    fieldLabel: {
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 1,
      color: Palette.terracotta,
      marginBottom: 8,
    },
    promptModeRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 10,
    },
    promptModeBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: Radius.md,
      backgroundColor: Palette.surface,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      alignItems: 'center',
    },
    promptModeBtnActive: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    promptModeText: {
      fontSize: 12,
      fontWeight: '800',
      color: Palette.teal,
    },
    promptModeTextActive: {
      color: Palette.cream,
    },
    miniLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: Palette.inkSecondary,
      marginBottom: 4,
    },
    input: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: Palette.ink,
    },
    promptBox: {
      marginTop: 10,
      backgroundColor: Palette.surface,
      borderRadius: Radius.lg,
      padding: 12,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      gap: 10,
    },
    promptText: {
      fontSize: 11.5,
      color: Palette.inkSecondary,
      lineHeight: 17,
    },
    copyBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: Palette.teal,
      paddingVertical: 10,
      borderRadius: Radius.pill,
    },
    copyBtnText: {
      fontSize: 12.5,
      fontWeight: '800',
      color: Palette.cream,
    },
    splitToggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 8,
    },
    miniCheck: {
      width: 18,
      height: 18,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: Palette.teal,
      alignItems: 'center',
      justifyContent: 'center',
    },
    miniCheckOn: {
      backgroundColor: Palette.teal,
    },
    splitToggleText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
      color: Palette.inkSecondary,
    },
    pasteInput: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      padding: 12,
      minHeight: 130,
      fontSize: 12.5,
      color: Palette.ink,
      textAlignVertical: 'top',
    },
    previewCard: {
      marginTop: 12,
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.lg,
      padding: 12,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      gap: 4,
    },
    previewOk: {
      fontSize: 12.5,
      fontWeight: '800',
      color: Palette.sage,
      marginBottom: 4,
    },
    previewItem: {
      fontSize: 11.5,
      color: Palette.ink,
    },
    previewMore: {
      fontSize: 11,
      fontWeight: '700',
      color: Palette.inkMuted,
      marginTop: 2,
    },
    previewErr: {
      fontSize: 12,
      color: Palette.crimson,
      lineHeight: 17,
    },
    submitBtn: {
      marginTop: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: Palette.teal,
      paddingVertical: 14,
      borderRadius: Radius.pill,
      ...Shadows.pill,
    },
    submitBtnText: {
      fontSize: 14.5,
      fontWeight: '800',
      color: Palette.cream,
    },
    dialogBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    dialogCard: {
      width: '100%',
      maxWidth: 380,
      backgroundColor: Palette.cream,
      borderRadius: Radius.xl,
      padding: 18,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    dialogTitle: {
      fontSize: 16.5,
      fontWeight: '800',
      color: Palette.teal,
      marginBottom: 12,
    },
    dialogBtns: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
      marginTop: 16,
    },
    dialogCancel: {
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
    },
    dialogCancelText: {
      fontSize: 13,
      fontWeight: '700',
      color: Palette.inkSecondary,
    },
    dialogSave: {
      paddingVertical: 10,
      paddingHorizontal: 20,
      borderRadius: Radius.pill,
      backgroundColor: Palette.teal,
    },
    dialogSaveText: {
      fontSize: 13,
      fontWeight: '800',
      color: Palette.cream,
    },
  })
);
