import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import {
  cancelVoiceRecording,
  formatRecordingTime,
  startVoiceRecording,
  stopAndTranscribeVoice,
} from '../services/voiceTranscription';
import { DayTypeColors, Palette, Shadows, createDynamicStyles } from '../theme/colors';
import { AppSettings, CheckInMode, DailyEntry } from '../types/fitness';
import {
  CoachMessage,
  ExtractedFitnessData,
  buildOpeningGreeting,
  runCoachTurn,
} from '../services/geminiCoach';
import { formatReadableDate, getLocalDateKey } from '../services/storage';

interface AiCoachModalProps {
  visible: boolean;
  mode: CheckInMode;
  dateKey: string;
  initialEntry?: DailyEntry;
  lastKnownWeight: number;
  liveGoogleFitSteps: number | null;
  liveScreenTimeHours: number | null;
  recentSummary: string;
  settings: AppSettings;
  onClose: () => void;
  onSwitchToManual: () => void;
  onOpenSettings: () => void;
  onComplete: (
    dateKey: string,
    mode: CheckInMode,
    patch: Partial<DailyEntry>,
    fieldsToSync: (keyof DailyEntry)[]
  ) => Promise<{ synced: boolean; message: string }>;
}

export const AiCoachModal: React.FC<AiCoachModalProps> = ({
  visible,
  mode,
  dateKey,
  initialEntry,
  lastKnownWeight,
  liveGoogleFitSteps,
  liveScreenTimeHours,
  recentSummary,
  settings,
  onClose,
  onSwitchToManual,
  onOpenSettings,
  onComplete,
}) => {
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [extracted, setExtracted] = useState<ExtractedFitnessData>({});
  const [readyToConfirm, setReadyToConfirm] = useState(false);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [textInput, setTextInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(true);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [doneBanner, setDoneBanner] = useState<{ synced: boolean; message: string } | null>(null);

  const wasVisibleRef = useRef(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const latestTranscriptRef = useRef('');
  const pendingSendRef = useRef(false);

  // Refs to read fresh state inside speech callbacks
  const messagesRef = useRef<CoachMessage[]>([]);
  const extractedRef = useRef<ExtractedFitnessData>({});
  messagesRef.current = messages;
  extractedRef.current = extracted;

  // Pulsing voice orb animations
  const orbScale = useRef(new Animated.Value(1)).current;
  const ringScale = useRef(new Animated.Value(1)).current;
  const ringOpacity = useRef(new Animated.Value(0)).current;
  const doneScale = useRef(new Animated.Value(0.6)).current;
  const doneOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!isListening) return;
    const id = setInterval(() => setRecordingSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isListening]);

  const stopAllAudio = useCallback(() => {
    Speech.stop();
    setIsSpeaking(false);
    cancelVoiceRecording().catch(() => {});
    setIsListening(false);
    setRecordingSec(0);
  }, []);

  const startListening = useCallback(async () => {
    if (!settings.geminiApiKey.trim()) return;
    setVoiceError(null);
    Speech.stop();
    setIsSpeaking(false);

    const res = await startVoiceRecording();
    if (!wasVisibleRef.current) return;
    if (!res.ok) {
      setIsListening(false);
      setVoiceError(res.error || 'Mic unavailable — type your reply below!');
      return;
    }

    latestTranscriptRef.current = '';
    setLiveTranscript('');
    setRecordingSec(0);
    setIsListening(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, [settings.geminiApiKey]);

  const speakText = useCallback(
    (text: string, autoListenAfter: boolean) => {
      if (voiceMuted || !text.trim()) {
        if (autoListenAfter && settings.voiceAutoListen && wasVisibleRef.current) {
          setTimeout(() => {
            if (wasVisibleRef.current) {
              startListening();
            }
          }, 450);
        }
        return;
      }
      Speech.stop();
      setIsSpeaking(true);
      Speech.speak(text, {
        language: 'en-IN',
        rate: 1.02,
        pitch: 1.0,
        onDone: () => {
          setIsSpeaking(false);
          if (autoListenAfter && settings.voiceAutoListen && wasVisibleRef.current) {
            setTimeout(() => {
              if (wasVisibleRef.current) {
                startListening();
              }
            }, 300);
          }
        },
        onStopped: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    },
    [voiceMuted, settings.voiceAutoListen, startListening]
  );

  const sendUserMessage = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean || thinking || saving) return;

      Speech.stop();
      setIsSpeaking(false);
      setLiveTranscript('');
      setTextInput('');
      setVoiceError(null);

      const userMsg: CoachMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: clean,
        timestamp: new Date().toISOString(),
      };
      const nextMessages = [...messagesRef.current, userMsg];
      setMessages(nextMessages);
      setThinking(true);

      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

      const result = await runCoachTurn({
        apiKey: settings.geminiApiKey,
        mode,
        dateKey,
        settings,
        messages: nextMessages,
        currentExtracted: extractedRef.current,
        recentSummary,
      });

      if (!wasVisibleRef.current) return;
      setThinking(false);
      setExtracted(result.extracted);
      setReadyToConfirm(result.readyToConfirm);

      const aiMsg: CoachMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: result.reply,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, aiMsg]);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);

      // Keep hands-free loop flowing until readyToConfirm is reached
      speakText(result.reply, result.ok && !result.readyToConfirm);
    },
    [thinking, saving, settings, mode, dateKey, recentSummary, speakText]
  );

  const finishAndTranscribeCheckIn = useCallback(async () => {
    if (!isListening || isTranscribing) return;
    setIsListening(false);
    setIsTranscribing(true);
    setVoiceError(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    const res = await stopAndTranscribeVoice({
      apiKey: settings.geminiApiKey,
      preferredModel: 'gemini-3.8-flash',
      contextHint: `Daily fitness check-in (${mode}): weight, steps, calories, protein, sleep, workout, wake-up time.`,
    });
    if (!wasVisibleRef.current) return;
    setIsTranscribing(false);
    setRecordingSec(0);

    if (!res.ok || !res.text.trim()) {
      setVoiceError(res.error || 'Could not transcribe audio. Tap mic to retry.');
      return;
    }
    sendUserMessage(res.text);
  }, [isListening, isTranscribing, settings.geminiApiKey, mode, sendUserMessage]);

  // Initialize session strictly on closed -> open
  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      wasVisibleRef.current = true;
      setSaving(false);
      setDoneBanner(null);
      setThinking(false);
      setLiveTranscript('');
      setTextInput('');
      setVoiceError(null);
      setReadyToConfirm(false);

      // Pre-populate already logged fields + live Google Fit steps + auto-fetched phone Screen Time
      const seed: ExtractedFitnessData = {};
      if (initialEntry?.wakeUpTime) seed.wakeUpTime = initialEntry.wakeUpTime;
      if (initialEntry?.weight != null) seed.weight = initialEntry.weight;
      if (initialEntry?.finasteride != null) seed.finasteride = initialEntry.finasteride;
      if (initialEntry?.sleep != null) seed.sleep = initialEntry.sleep;
      const isToday = dateKey === getLocalDateKey();
      if (initialEntry?.steps != null) {
        seed.steps = initialEntry.steps;
      } else if (isToday && liveGoogleFitSteps != null && (mode === 'evening' || mode === 'full')) {
        seed.steps = liveGoogleFitSteps;
      }
      if (isToday && liveScreenTimeHours != null && (mode === 'evening' || mode === 'full')) {
        seed.screenTime = liveScreenTimeHours;
      } else if (initialEntry?.screenTime != null) {
        seed.screenTime = initialEntry.screenTime;
      }
      if (initialEntry?.workout != null) seed.workout = initialEntry.workout;
      if (initialEntry?.calories != null) seed.calories = initialEntry.calories;
      if (initialEntry?.protein != null) seed.protein = initialEntry.protein;
      if (initialEntry?.dayType != null) seed.dayType = initialEntry.dayType;
      if (initialEntry?.trigger != null) seed.trigger = initialEntry.trigger;
      if (initialEntry?.notes) seed.notes = initialEntry.notes;
      setExtracted(seed);

      const greeting = buildOpeningGreeting(
        mode,
        settings.userName,
        lastKnownWeight,
        isToday ? (liveGoogleFitSteps ?? initialEntry?.steps ?? null) : (initialEntry?.steps ?? null),
        initialEntry
      );
      setMessages([
        {
          id: 'opening',
          role: 'assistant',
          text: greeting,
          timestamp: new Date().toISOString(),
        },
      ]);

      if (settings.geminiApiKey.trim()) {
        setTimeout(() => {
          speakText(greeting, true);
        }, 350);
      }
    } else if (!visible && wasVisibleRef.current) {
      wasVisibleRef.current = false;
      stopAllAudio();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mode, dateKey]);

  useEffect(() => {
    if (!visible || Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const sub = Keyboard.addListener(showEvent, () => {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    });
    return () => sub.remove();
  }, [visible]);

  // Animate orb when listening or speaking
  useEffect(() => {
    if (isListening || isSpeaking) {
      const pulse = Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(orbScale, {
              toValue: isListening ? 1.12 : 1.06,
              duration: 550,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(orbScale, {
              toValue: 1,
              duration: 550,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.parallel([
              Animated.timing(ringScale, {
                toValue: 1.55,
                duration: 1100,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
              }),
              Animated.timing(ringOpacity, {
                toValue: 0,
                duration: 1100,
                useNativeDriver: true,
              }),
            ]),
            Animated.parallel([
              Animated.timing(ringScale, { toValue: 1, duration: 0, useNativeDriver: true }),
              Animated.timing(ringOpacity, { toValue: 0.45, duration: 0, useNativeDriver: true }),
            ]),
          ]),
        ])
      );
      ringOpacity.setValue(0.45);
      pulse.start();
      return () => pulse.stop();
    } else {
      orbScale.setValue(1);
      ringScale.setValue(1);
      ringOpacity.setValue(0);
    }
  }, [isListening, isSpeaking, orbScale, ringScale, ringOpacity]);

  useEffect(() => {
    if (!doneBanner) return;
    doneScale.setValue(0.55);
    doneOpacity.setValue(0);
    Animated.parallel([
      Animated.spring(doneScale, { toValue: 1, tension: 65, friction: 7, useNativeDriver: true }),
      Animated.timing(doneOpacity, { toValue: 1, duration: 280, useNativeDriver: true }),
    ]).start();
  }, [doneBanner, doneScale, doneOpacity]);

  const handleToggleMic = () => {
    if (isTranscribing || thinking || saving) return;
    if (isListening) {
      finishAndTranscribeCheckIn().catch(() => {});
      return;
    }
    startListening();
  };

  const handleConfirmSync = async () => {
    if (saving) return;
    stopAllAudio();
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    const patch: Partial<DailyEntry> = {};
    const fieldsToSync: (keyof DailyEntry)[] = [];

    const keys: (keyof ExtractedFitnessData)[] = [
      'wakeUpTime',
      'weight',
      'steps',
      'workout',
      'calories',
      'protein',
      'dayType',
      'finasteride',
      'sleep',
      'trigger',
      'notes',
      'screenTime',
    ];

    for (const k of keys) {
      if (extracted[k] !== undefined && extracted[k] !== null) {
        (patch as Record<string, unknown>)[k] = extracted[k];
        fieldsToSync.push(k);
      }
    }

    if (mode === 'morning' || mode === 'full' || extracted.weight != null || extracted.finasteride != null) {
      patch.morningCompleted = true;
    }
    if (mode === 'evening' || mode === 'full' || extracted.calories != null || extracted.workout != null) {
      patch.eveningCompleted = true;
    }

    const res = await onComplete(dateKey, mode, patch, fieldsToSync);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setSaving(false);
    setDoneBanner(res);
  };

  const handleClose = () => {
    stopAllAudio();
    onClose();
  };

  const extractedChips: { label: string; value: string; accent?: string }[] = [];
  if (extracted.wakeUpTime != null) extractedChips.push({ label: 'Wake-Up', value: extracted.wakeUpTime });
  if (extracted.weight != null) extractedChips.push({ label: 'Weight', value: `${extracted.weight} kg` });
  if (extracted.finasteride != null) extractedChips.push({ label: 'Finasteride', value: extracted.finasteride });
  if (extracted.sleep != null) extractedChips.push({ label: 'Sleep', value: `${extracted.sleep}h` });
  if (extracted.steps != null) extractedChips.push({ label: 'Steps', value: extracted.steps.toLocaleString() });
  if (extracted.screenTime != null) extractedChips.push({ label: 'Screen Time', value: `${extracted.screenTime.toFixed(1)}h` });
  if (extracted.workout != null) extractedChips.push({ label: 'Workout', value: extracted.workout });
  if (extracted.calories != null) extractedChips.push({ label: 'Calories', value: `${extracted.calories.toLocaleString()} kcal` });
  if (extracted.protein != null) extractedChips.push({ label: 'Protein', value: `${extracted.protein}g` });
  if (extracted.dayType != null) {
    extractedChips.push({
      label: 'Diet',
      value: extracted.dayType,
      accent: DayTypeColors[extracted.dayType]?.fg,
    });
  }
  if (extracted.trigger != null) extractedChips.push({ label: 'Mood', value: extracted.trigger });

  const hasApiKey = Boolean(settings.geminiApiKey.trim());

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleClose}>
      <SafeAreaView style={styles.safeArea}>
        {doneBanner ? (
          <View style={styles.doneContainer}>
            <Animated.View
              style={[
                styles.doneCircle,
                {
                  backgroundColor: doneBanner.synced ? Palette.teal : Palette.terracotta,
                  transform: [{ scale: doneScale }],
                  opacity: doneOpacity,
                },
              ]}
            >
              <Ionicons
                name={doneBanner.synced ? 'cloud-done-outline' : 'checkmark-done'}
                size={48}
                color={Palette.cream}
              />
            </Animated.View>
            <Text style={styles.doneTitle}>Logged & Synced!</Text>
            <Text style={styles.doneMessage}>{doneBanner.message}</Text>
            <Pressable
              onPress={handleClose}
              style={({ pressed }) => [styles.doneBtn, pressed && styles.pressed]}
            >
              <Text style={styles.doneBtnText}>Back to Dashboard</Text>
            </Pressable>
          </View>
        ) : (
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'web' ? undefined : 'padding'}
            keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
          >
            {/* Header */}
            <View style={styles.topBar}>
              <Pressable onPress={handleClose} style={styles.iconBtn}>
                <Ionicons name="close" size={22} color={Palette.teal} />
              </Pressable>
              <View style={styles.topCenter}>
                <Text style={styles.modeEyebrow}>
                  AI VOICE COACH · {mode.toUpperCase()}
                </Text>
                <Text style={styles.dateSub}>{formatReadableDate(dateKey)}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => {
                    if (!voiceMuted) Speech.stop();
                    setVoiceMuted((v) => !v);
                  }}
                  style={styles.iconBtn}
                >
                  <Ionicons
                    name={voiceMuted ? 'volume-mute-outline' : 'volume-high-outline'}
                    size={20}
                    color={voiceMuted ? Palette.inkMuted : Palette.teal}
                  />
                </Pressable>
                <Pressable
                  onPress={() => {
                    stopAllAudio();
                    onSwitchToManual();
                  }}
                  style={styles.switchPill}
                >
                  <Text style={styles.switchPillText}>Manual</Text>
                </Pressable>
              </View>
            </View>

            {/* Missing Gemini Key Notice */}
            {!hasApiKey ? (
              <View style={styles.setupCardWrap}>
                <View style={styles.setupCard}>
                  <View style={styles.setupIcon}>
                    <Ionicons name="sparkles" size={28} color={Palette.cream} />
                  </View>
                  <Text style={styles.setupTitle}>Connect Gemini 4 Hydrogen</Text>
                  <Text style={styles.setupSub}>
                    Add your free Google AI Studio API key in Settings to unlock hands-free voice check-ins and automatic meal calorie estimation.
                  </Text>
                  <Pressable
                    onPress={() => {
                      stopAllAudio();
                      onClose();
                      onOpenSettings();
                    }}
                    style={styles.setupPrimaryBtn}
                  >
                    <Text style={styles.setupPrimaryText}>Add Gemini API Key in Settings</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      stopAllAudio();
                      onSwitchToManual();
                    }}
                    style={styles.setupSecondaryBtn}
                  >
                    <Text style={styles.setupSecondaryText}>Use Tap-Only Check-In Instead</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <>
                {/* Conversation Stream */}
                <ScrollView
                  ref={scrollRef}
                  contentContainerStyle={styles.chatContent}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  {messages.map((m) => {
                    const isAi = m.role === 'assistant';
                    return (
                      <View
                        key={m.id}
                        style={[
                          styles.bubble,
                          isAi ? styles.aiBubble : styles.userBubble,
                        ]}
                      >
                        {isAi && (
                          <Text style={styles.bubbleSender}>COACH</Text>
                        )}
                        <Text
                          style={[
                            styles.bubbleText,
                            isAi ? styles.aiBubbleText : styles.userBubbleText,
                          ]}
                        >
                          {m.text}
                        </Text>
                      </View>
                    );
                  })}

                  {/* Live partial transcript bubble while user speaks */}
                  {isListening && (
                    <View style={[styles.bubble, styles.userBubble, styles.liveBubble]}>
                      <Text style={[styles.bubbleText, styles.userBubbleText]}>
                        {liveTranscript || 'Listening… speak naturally'}
                      </Text>
                    </View>
                  )}

                  {thinking && (
                    <View style={[styles.bubble, styles.aiBubble, styles.thinkingBubble]}>
                      <ActivityIndicator size="small" color={Palette.teal} />
                      <Text style={styles.thinkingText}>Understanding & calculating…</Text>
                    </View>
                  )}

                  {/* Live Extracted Summary Preview Card */}
                  {extractedChips.length > 0 && (
                    <View
                      style={[
                        styles.extractCard,
                        readyToConfirm && styles.extractCardReady,
                      ]}
                    >
                      <View style={styles.extractHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Ionicons
                            name="document-text-outline"
                            size={16}
                            color={Palette.teal}
                          />
                          <Text style={styles.extractTitle}>
                            READY FOR GOOGLE SHEETS
                          </Text>
                        </View>
                        {readyToConfirm && (
                          <View style={styles.readyBadge}>
                            <Text style={styles.readyBadgeText}>Ready ✓</Text>
                          </View>
                        )}
                      </View>

                      <View style={styles.chipGrid}>
                        {extractedChips.map((c) => (
                          <View key={c.label} style={styles.dataChip}>
                            <Text style={styles.dataChipLabel}>{c.label}</Text>
                            <Text
                              style={[
                                styles.dataChipVal,
                                c.accent ? { color: c.accent } : undefined,
                              ]}
                            >
                              {c.value}
                            </Text>
                          </View>
                        ))}
                      </View>

                      {extracted.notes ? (
                        <Text style={styles.extractedNote}>Note: {extracted.notes}</Text>
                      ) : null}

                      <Pressable
                        onPress={handleConfirmSync}
                        disabled={saving}
                        style={({ pressed }) => [
                          styles.confirmSyncBtn,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Ionicons name="cloud-upload-outline" size={18} color={Palette.cream} />
                        <Text style={styles.confirmSyncText}>
                          Confirm & Sync to Google Sheets
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </ScrollView>

                {voiceError ? <Text style={styles.voiceErrorText}>{voiceError}</Text> : null}

                {/* Hands-Free Voice Orb + Optional Text Input Dock */}
                <View style={styles.voiceDock}>
                  <View style={styles.orbSection}>
                    <View style={styles.orbContainer}>
                      <Animated.View
                        style={[
                          styles.orbRing,
                          {
                            backgroundColor: isListening ? Palette.terracotta : Palette.teal,
                            transform: [{ scale: ringScale }],
                            opacity: ringOpacity,
                          },
                        ]}
                      />
                      <Animated.View style={{ transform: [{ scale: orbScale }] }}>
                        <Pressable
                          onPress={handleToggleMic}
                          disabled={thinking || saving || isTranscribing}
                          style={[
                            styles.orbBtn,
                            isListening && styles.orbBtnListening,
                            isSpeaking && styles.orbBtnSpeaking,
                          ]}
                        >
                          <Ionicons
                            name={
                              isListening
                                ? 'stop'
                                : isSpeaking
                                  ? 'volume-high'
                                  : 'mic'
                            }
                            size={30}
                            color={Palette.cream}
                          />
                        </Pressable>
                      </Animated.View>
                    </View>
                    <Text style={styles.orbStatus}>
                      {isTranscribing
                        ? 'Transcribing with Gemini…'
                        : isListening
                          ? `Recording ${formatRecordingTime(recordingSec)} — tap Stop when done`
                          : isSpeaking
                            ? 'Coach speaking… tap mic to reply'
                            : thinking
                              ? 'Thinking…'
                              : 'Tap mic to speak (no auto-cutoff)'}
                    </Text>
                  </View>

                  <View style={styles.inputRow}>
                    <TextInput
                      value={textInput}
                      onChangeText={setTextInput}
                      placeholder="Or type your answer here..."
                      placeholderTextColor={Palette.inkMuted}
                      style={styles.textInput}
                      returnKeyType="send"
                      onSubmitEditing={() => sendUserMessage(textInput)}
                    />
                    <Pressable
                      onPress={() => sendUserMessage(textInput)}
                      disabled={!textInput.trim() || thinking}
                      style={[
                        styles.sendBtn,
                        (!textInput.trim() || thinking) && { opacity: 0.45 },
                      ]}
                    >
                      <Ionicons name="arrow-up" size={20} color={Palette.cream} />
                    </Pressable>
                  </View>
                </View>

                {/* Syncing Overlay */}
                {saving && (
                  <View style={styles.savingOverlay}>
                    <View style={styles.savingCard}>
                      <View style={styles.savingOrb}>
                        <ActivityIndicator size="large" color={Palette.cream} />
                      </View>
                      <Text style={styles.savingTitle}>Syncing to Google Sheets</Text>
                      <Text style={styles.savingSub}>
                        Writing your AI check-in to Fitness Log…
                      </Text>
                    </View>
                  </View>
                )}
              </>
            )}
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Palette.sandLight,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCenter: {
    alignItems: 'center',
  },
  modeEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: Palette.terracotta,
  },
  dateSub: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
    marginTop: 1,
  },
  switchPill: {
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.teal,
  },
  setupCardWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  setupCard: {
    backgroundColor: Palette.surface,
    borderRadius: 10,
    padding: 26,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Palette.sand,
    ...Shadows.card,
  },
  setupIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  setupTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: Palette.teal,
    textAlign: 'center',
  },
  setupSub: {
    fontSize: 14,
    color: Palette.inkSecondary,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  setupPrimaryBtn: {
    marginTop: 22,
    width: '100%',
    backgroundColor: Palette.teal,
    paddingVertical: 14,
    borderRadius: 6,
    alignItems: 'center',
  },
  setupPrimaryText: {
    fontSize: 14,
    fontWeight: '800',
    color: Palette.cream,
  },
  setupSecondaryBtn: {
    marginTop: 10,
    width: '100%',
    backgroundColor: Palette.cream,
    paddingVertical: 13,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    alignItems: 'center',
  },
  setupSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.teal,
  },
  chatContent: {
    padding: 18,
    paddingBottom: 24,
    gap: 12,
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 15,
    ...Shadows.pill,
  },
  aiBubble: {
    alignSelf: 'flex-start',
    backgroundColor: Palette.surface,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    borderTopLeftRadius: 6,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: Palette.teal,
    borderTopRightRadius: 6,
  },
  liveBubble: {
    backgroundColor: Palette.terracotta,
    opacity: 0.92,
  },
  thinkingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thinkingText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  bubbleSender: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: Palette.terracotta,
    marginBottom: 4,
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 22,
  },
  aiBubbleText: {
    color: Palette.ink,
    fontWeight: '500',
  },
  userBubbleText: {
    color: Palette.cream,
    fontWeight: '600',
  },
  extractCard: {
    marginTop: 6,
    backgroundColor: Palette.surface,
    borderRadius: 8,
    padding: 16,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    ...Shadows.card,
  },
  extractCardReady: {
    borderColor: Palette.terracotta,
    borderWidth: 2,
  },
  extractHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  extractTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
  },
  readyBadge: {
    backgroundColor: Palette.sageBg,
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 4,
  },
  readyBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: Palette.sage,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dataChip: {
    backgroundColor: Palette.cream,
    borderRadius: 6,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: Palette.sandLight,
  },
  dataChipLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: Palette.inkMuted,
  },
  dataChipVal: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.teal,
    marginTop: 1,
  },
  extractedNote: {
    fontSize: 12,
    color: Palette.inkSecondary,
    fontStyle: 'italic',
    marginTop: 10,
  },
  confirmSyncBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.terracotta,
    paddingVertical: 14,
    borderRadius: 6,
    ...Shadows.pill,
  },
  confirmSyncText: {
    fontSize: 15,
    fontWeight: '800',
    color: Palette.cream,
  },
  voiceErrorText: {
    fontSize: 12,
    color: Palette.crimson,
    textAlign: 'center',
    paddingHorizontal: 18,
    paddingBottom: 6,
  },
  voiceDock: {
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.sand,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
  },
  orbSection: {
    alignItems: 'center',
    marginBottom: 12,
  },
  orbContainer: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbRing: {
    position: 'absolute',
    width: 66,
    height: 66,
    borderRadius: 33,
  },
  orbBtn: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: Palette.teal,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.hero,
  },
  orbBtnListening: {
    backgroundColor: Palette.terracotta,
  },
  orbBtnSpeaking: {
    backgroundColor: Palette.tealMid,
  },
  orbStatus: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
    marginTop: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  textInput: {
    flex: 1,
    backgroundColor: Palette.cream,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    color: Palette.ink,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Palette.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(26, 76, 89, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  savingCard: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: Palette.surface,
    borderRadius: 10,
    paddingVertical: 30,
    paddingHorizontal: 24,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Palette.sand,
    ...Shadows.hero,
  },
  savingOrb: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: Palette.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  savingTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: Palette.teal,
  },
  savingSub: {
    fontSize: 13,
    color: Palette.inkSecondary,
    textAlign: 'center',
    marginTop: 6,
  },
  doneContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  doneCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    ...Shadows.hero,
  },
  doneTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Palette.teal,
  },
  doneMessage: {
    fontSize: 15,
    color: Palette.inkSecondary,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 22,
  },
  doneBtn: {
    marginTop: 28,
    backgroundColor: Palette.teal,
    paddingVertical: 15,
    paddingHorizontal: 30,
    borderRadius: 8,
    ...Shadows.card,
  },
  doneBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: Palette.cream,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
}));
