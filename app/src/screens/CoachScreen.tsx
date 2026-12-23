import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import {
  cancelVoiceRecording,
  formatRecordingTime,
  pauseVoiceRecording,
  resumeVoiceRecording,
  startVoiceRecording,
  stopAndTranscribeVoice,
} from '../services/voiceTranscription';
import { VoiceWaveform } from '../components/VoiceWaveform';
import { ChatPalette, Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import { AppSettings, DailyEntry, DailyGoalItem, DiaryEntry } from '../types/fitness';
import { AppUsageItem } from '../services/screenTime';
import {
  LifeCoachMessage,
  ProactiveTriggerEvent,
  SamGoalAction,
  clearLifeCoachHistory,
  generateProactiveFriendOpener,
  loadFriendName,
  loadLifeCoachHistory,
  maybeCompactLongTermMemory,
  saveFriendName,
  saveLifeCoachHistory,
  sendLifeCoachMessage,
} from '../services/lifeCoach';

interface CoachScreenProps {
  entries: Record<string, DailyEntry>;
  goals: DailyGoalItem[];
  diaryEntries: DiaryEntry[];
  settings: AppSettings;
  liveGoogleFitSteps: number | null;
  liveScreenTimeHours: number | null;
  liveAppUsage: AppUsageItem[];
  syncingFromSheet: boolean;
  proactiveTrigger?: ProactiveTriggerEvent | null;
  onConsumeProactiveTrigger?: () => void;
  onFriendNameChange?: (name: string) => void;
  onSamGoalActions?: (actions: SamGoalAction[]) => Promise<string[]>;
  onPullFromSheet: () => void;
  onOpenSettings: () => void;
}

const WA = ChatPalette;

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h24 = d.getHours();
  const mins = d.getMinutes();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${ampm}`;
}

export const CoachScreen: React.FC<CoachScreenProps> = ({
  entries,
  goals,
  diaryEntries,
  settings,
  liveGoogleFitSteps,
  liveScreenTimeHours,
  liveAppUsage,
  proactiveTrigger = null,
  onConsumeProactiveTrigger,
  onFriendNameChange,
  onSamGoalActions,
  onPullFromSheet,
  onOpenSettings,
}) => {
  const insets = useSafeAreaInsets();
  const [friendName, setFriendName] = useState('Sam');
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('Sam');
  const [menuOpen, setMenuOpen] = useState(false);

  const [messages, setMessages] = useState<LifeCoachMessage[]>([]);
  const [textInput, setTextInput] = useState('');
  const [inputHeight, setInputHeight] = useState(48);
  const [inputFocused, setInputFocused] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [retryFailedText, setRetryFailedText] = useState<string | null>(null);
  const keyboardOpenRef = useRef(false);

  // Hands-Free Live Speak -> Text Back Mode & Record-First Gemini Voice Input (ZERO auto-cutoff)
  const [liveVoiceMode, setLiveVoiceMode] = useState(false);
  const [livePaused, setLivePaused] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const messagesRef = useRef<LifeCoachMessage[]>([]);
  const liveVoiceRef = useRef(false);
  const livePausedRef = useRef(false);
  const friendNameRef = useRef('Sam');
  const mountedRef = useRef(true);
  const latestTranscriptRef = useRef('');
  const pendingSendRef = useRef(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledTriggerIdRef = useRef<string | null>(null);

  messagesRef.current = messages;
  liveVoiceRef.current = liveVoiceMode;
  livePausedRef.current = livePaused;
  friendNameRef.current = friendName;

  // Animated 3-dot typing indicator + live mic pulse
  const dot1 = useRef(new Animated.Value(0.3)).current;
  const dot2 = useRef(new Animated.Value(0.3)).current;
  const dot3 = useRef(new Animated.Value(0.3)).current;
  const micPulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    mountedRef.current = true;
    Promise.all([loadLifeCoachHistory(), loadFriendName()]).then(([saved, name]) => {
      if (!mountedRef.current) return;
      setFriendName(name);
      setRenameDraft(name);
      if (saved.length > 0 && messagesRef.current.length === 0) {
        setMessages(saved);
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 120);
      }
    });
    return () => {
      mountedRef.current = false;
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      cancelVoiceRecording().catch(() => {});
    };
  }, []);

  // Proactive sheet-aware opener when landing in Chat from a reminder notification or missed call
  useEffect(() => {
    if (!proactiveTrigger) return;
    if (handledTriggerIdRef.current === proactiveTrigger.id) return;
    handledTriggerIdRef.current = proactiveTrigger.id;
    onConsumeProactiveTrigger?.();

    (async () => {
      const [existingHistory, activeFriend] = await Promise.all([
        loadLifeCoachHistory(),
        loadFriendName(),
      ]);
      if (!mountedRef.current) return;
      setFriendName(activeFriend);
      friendNameRef.current = activeFriend;
      if (existingHistory.length > 0 && messagesRef.current.length === 0) {
        setMessages(existingHistory);
        messagesRef.current = existingHistory;
      }

      setIsTyping(true);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

      const res = await generateProactiveFriendOpener({
        trigger: proactiveTrigger,
        messages: existingHistory.length > 0 ? existingHistory : messagesRef.current,
        context: {
          entries,
          goals,
          diaryEntries,
          settings,
          liveGoogleFitSteps,
          liveScreenTimeHours,
          liveAppUsage,
        },
        friendName: activeFriend,
      });

      if (!mountedRef.current) return;
      setIsTyping(false);

      const openerMsg: LifeCoachMessage = {
        id: `pro-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        timestamp: new Date().toISOString(),
      };
      const base = messagesRef.current.length > 0 ? messagesRef.current : existingHistory;
      const updated = [...base, openerMsg];
      setMessages(updated);
      saveLifeCoachHistory(updated);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    })();
  }, [
    proactiveTrigger,
    onConsumeProactiveTrigger,
    entries,
    settings,
    liveGoogleFitSteps,
    liveScreenTimeHours,
    liveAppUsage,
  ]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      keyboardOpenRef.current = true;
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 220);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardOpenRef.current = false;
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!isTyping) return;
    const makeDot = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, { toValue: 1, duration: 320, useNativeDriver: true }),
          Animated.timing(val, { toValue: 0.3, duration: 320, useNativeDriver: true }),
        ])
      );
    const a1 = makeDot(dot1, 0);
    const a2 = makeDot(dot2, 160);
    const a3 = makeDot(dot3, 320);
    a1.start();
    a2.start();
    a3.start();
    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [isTyping, dot1, dot2, dot3]);

  useEffect(() => {
    if (isListening) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(micPulse, { toValue: 1.14, duration: 550, useNativeDriver: true }),
          Animated.timing(micPulse, { toValue: 1, duration: 550, useNativeDriver: true }),
        ])
      );
      loop.start();
      return () => loop.stop();
    } else {
      micPulse.setValue(1);
    }
  }, [isListening, micPulse]);

  // Reset composer height cleanly when message is cleared
  useEffect(() => {
    if (!textInput) setInputHeight(48);
  }, [textInput]);

  // Live recording stopwatch (freezes while paused, never auto-cuts off!)
  useEffect(() => {
    if (!isListening || livePaused) return;
    const id = setInterval(() => {
      setRecordingSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [isListening, livePaused]);

  const stopListening = useCallback(() => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    pendingSendRef.current = false;
    cancelVoiceRecording().catch(() => {});
    setIsListening(false);
    setRecordingSec(0);
    setLiveTranscript('');
  }, []);

  const startListening = useCallback(async () => {
    if (!settings.geminiApiKey.trim()) return;
    setVoiceError(null);
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }

    const res = await startVoiceRecording();
    if (!mountedRef.current) return;
    if (!res.ok) {
      setIsListening(false);
      setVoiceError(res.error || 'Mic unavailable right now.');
      return;
    }

    latestTranscriptRef.current = '';
    setLiveTranscript('');
    setRecordingSec(0);
    setIsListening(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [settings.geminiApiKey]);

  const handleSend = useCallback(
    async (rawText: string, viaVoice = false, isRetry = false) => {
      const clean = rawText.trim();
      if (!clean || isTyping) return;

      setLiveTranscript('');
      setTextInput('');
      setVoiceError(null);
      setRetryFailedText(null);

      let nextMessages: LifeCoachMessage[];
      if (isRetry) {
        nextMessages = [...messagesRef.current];
      } else {
        const userMsg: LifeCoachMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          text: clean,
          timestamp: new Date().toISOString(),
          viaVoice,
        };
        nextMessages = [...messagesRef.current, userMsg];
        setMessages(nextMessages);
        saveLifeCoachHistory(nextMessages);
      }

      setIsTyping(true);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

      const inLiveMode = liveVoiceRef.current;
      const res = await sendLifeCoachMessage({
        messages: nextMessages,
        context: {
          entries,
          goals,
          diaryEntries,
          settings,
          liveGoogleFitSteps,
          liveScreenTimeHours,
          liveAppUsage,
        },
        liveMode: inLiveMode,
        friendName: friendNameRef.current,
      });

      if (!mountedRef.current) return;
      setIsTyping(false);

      if (!res.ok) {
        setRetryFailedText(clean);
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
        return;
      }

      const extraSysMsgs: LifeCoachMessage[] = [];
      if (res.goalActions && res.goalActions.length > 0 && onSamGoalActions) {
        const confirmations = await onSamGoalActions(res.goalActions).catch(() => []);
        confirmations.forEach((txt, idx) => {
          extraSysMsgs.push({
            id: `sys-${Date.now()}-${idx}`,
            role: 'system',
            text: txt,
            timestamp: new Date().toISOString(),
          });
        });
      }

      const friendReply: LifeCoachMessage = {
        id: `f-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        timestamp: new Date().toISOString(),
      };

      const updated = [...nextMessages, friendReply, ...extraSysMsgs];
      setMessages(updated);
      saveLifeCoachHistory(updated);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);

      // Silently compact older messages into durable Long-Term Memory in the background
      maybeCompactLongTermMemory({ messages: updated, settings }).catch(() => {});

      // In Live Mode: NO robotic TTS voice back — wait a short beat to read the text, then auto-listen again!
      if (liveVoiceRef.current && !livePausedRef.current && res.ok) {
        resumeTimerRef.current = setTimeout(() => {
          if (mountedRef.current && liveVoiceRef.current && !livePausedRef.current) {
            startListening();
          }
        }, 1200);
      }
    },
    [
      isTyping,
      entries,
      goals,
      diaryEntries,
      settings,
      liveGoogleFitSteps,
      liveScreenTimeHours,
      liveAppUsage,
      onSamGoalActions,
      startListening,
    ]
  );

  const finishAndTranscribe = useCallback(
    async (autoSend: boolean) => {
      if (!isListening || isTranscribing) return;
      setIsListening(false);
      setIsTranscribing(true);
      setVoiceError(null);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

      const res = await stopAndTranscribeVoice({
        apiKey: settings.geminiApiKey,
        preferredModel: 'gemini-3.8-flash',
        contextHint: `Casual conversation with personal coach ${friendNameRef.current}.`,
      });
      if (!mountedRef.current) return;
      setIsTranscribing(false);
      setRecordingSec(0);
      setLivePaused(false);
      livePausedRef.current = false;

      if (!res.ok || !res.text.trim()) {
        setVoiceError(res.error || 'Could not transcribe audio.');
        return;
      }

      if (autoSend) {
        handleSend(res.text, true);
      } else {
        setTextInput((prev) => (prev.trim() ? `${prev.trim()} ${res.text}` : res.text));
      }
    },
    [isListening, isTranscribing, settings.geminiApiKey, handleSend]
  );

  const handleEnterLiveVoice = () => {
    if (!settings.geminiApiKey.trim()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setMenuOpen(false);
    setVoiceError(null);
    setLivePaused(false);
    livePausedRef.current = false;
    setLiveVoiceMode(true);
    liveVoiceRef.current = true;
    setTimeout(() => {
      if (mountedRef.current && liveVoiceRef.current) {
        startListening();
      }
    }, 220);
  };

  const handleExitLiveVoice = () => {
    Haptics.selectionAsync().catch(() => {});
    stopListening();
    setLiveVoiceMode(false);
    setLivePaused(false);
    liveVoiceRef.current = false;
    livePausedRef.current = false;
  };

  const handleToggleLivePause = () => {
    Haptics.selectionAsync().catch(() => {});
    if (livePaused) {
      setLivePaused(false);
      livePausedRef.current = false;
      if (isListening) {
        resumeVoiceRecording().catch(() => {});
      } else if (!isTyping && !isTranscribing) {
        startListening();
      }
    } else {
      setLivePaused(true);
      livePausedRef.current = true;
      if (isListening) {
        pauseVoiceRecording().catch(() => {});
      }
    }
  };

  const handleToggleSingleMic = () => {
    if (isTranscribing || isTyping) return;
    if (isListening) {
      finishAndTranscribe(false).catch(() => {});
      return;
    }
    startListening();
  };

  const handleSaveFriendName = async () => {
    const saved = await saveFriendName(renameDraft);
    setFriendName(saved);
    setRenameDraft(saved);
    onFriendNameChange?.(saved);
    setRenameOpen(false);
  };

  const handleClearChat = async () => {
    Haptics.selectionAsync().catch(() => {});
    setMenuOpen(false);
    stopListening();
    setMessages([]);
    await clearLifeCoachHistory();
  };

  const hasApiKey = Boolean(settings.geminiApiKey.trim());
  const friendInitial = (friendName.trim()[0] || 'S').toUpperCase();

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
    >
      {/* Solid Midnight WhatsApp Top Header */}
      <View style={styles.waHeader}>
        <Pressable
          onPress={() => {
            setRenameDraft(friendName);
            setRenameOpen(true);
          }}
          style={styles.waContactLeft}
        >
          <View style={styles.waAvatarWrap}>
            <View style={styles.waAvatar}>
              <Text style={styles.waAvatarLetter}>{friendInitial}</Text>
            </View>
            <View style={styles.waOnlineDot} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.waContactName} numberOfLines={1}>
              {friendName}
            </Text>
            <Text style={styles.waContactStatus}>
              {isTyping
                ? 'typing…'
                : isListening
                  ? 'listening…'
                  : liveVoiceMode
                    ? 'live voice · text reply'
                    : 'online'}
            </Text>
          </View>
        </Pressable>

        <View style={styles.waHeaderActions}>
          <Pressable
            onPress={liveVoiceMode ? handleExitLiveVoice : handleEnterLiveVoice}
            disabled={!hasApiKey}
            hitSlop={HIT_SLOP.sm}
            style={({ pressed }) => [
              styles.liveTogglePill,
              liveVoiceMode && styles.liveTogglePillActive,
              !hasApiKey && { opacity: 0.45 },
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name={liveVoiceMode ? 'mic' : 'mic-outline'}
              size={15}
              color={liveVoiceMode ? WA.headerNavy : WA.accentLight}
            />
            <Text
              style={[
                styles.liveToggleText,
                liveVoiceMode && styles.liveToggleTextActive,
              ]}
            >
              {liveVoiceMode ? 'Live ON' : 'Live'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setMenuOpen((o) => !o);
            }}
            hitSlop={HIT_SLOP.sm}
            style={({ pressed }) => [styles.waHeaderIconBtn, pressed && styles.pressed]}
          >
            <Ionicons name="ellipsis-vertical" size={20} color={Palette.white} />
          </Pressable>
        </View>
      </View>

      {/* Dropdown Menu */}
      {menuOpen && (
        <View style={styles.menuCard}>
          <Pressable
            onPress={() => {
              setMenuOpen(false);
              setRenameDraft(friendName);
              setRenameOpen(true);
            }}
            style={styles.menuRow}
          >
            <Ionicons name="person-outline" size={16} color={WA.ink} />
            <Text style={styles.menuRowText}>Rename contact</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setMenuOpen(false);
              onPullFromSheet();
            }}
            style={styles.menuRow}
          >
            <Ionicons name="refresh-outline" size={16} color={WA.ink} />
            <Text style={styles.menuRowText}>Refresh tracker data</Text>
          </Pressable>
          <Pressable onPress={handleClearChat} style={styles.menuRow}>
            <Ionicons name="trash-outline" size={16} color={Palette.crimson} />
            <Text style={[styles.menuRowText, { color: Palette.crimson }]}>
              Clear chat
            </Text>
          </Pressable>
        </View>
      )}

      {!hasApiKey ? (
        <View style={styles.setupWrap}>
          <View style={styles.setupCard}>
            <Text style={styles.setupTitle}>API Key Required</Text>
            <Text style={styles.setupSub}>
              Add your Gemini API key in Settings to start messaging {friendName}.
            </Text>
            <Pressable onPress={onOpenSettings} style={styles.setupBtn}>
              <Text style={styles.setupBtnText}>Open Settings</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          {/* WhatsApp Chat Wallpaper & Message List */}
          <ScrollView
            ref={scrollRef}
            style={styles.threadScroll}
            contentContainerStyle={styles.threadContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            onLayout={() => {
              if (keyboardOpenRef.current) {
                scrollRef.current?.scrollToEnd({ animated: false });
              }
            }}
            onTouchStart={() => {
              if (menuOpen) setMenuOpen(false);
            }}
          >
            <View style={styles.datePill}>
              <Text style={styles.datePillText}>Today</Text>
            </View>

            {messages.length === 0 ? (
              <View style={styles.privacyNotice}>
                <Ionicons name="lock-closed" size={12} color={WA.noticeText} />
                <Text style={styles.privacyNoticeText}>
                  Messages with {friendName} stay private on your device.
                </Text>
              </View>
            ) : (
              messages.map((m) => {
                if (m.role === 'system') {
                  return (
                    <View key={m.id} style={styles.systemCallPill}>
                      <Ionicons name="mic-outline" size={12} color={WA.accentSlate} />
                      <Text style={styles.systemCallText}>{m.text}</Text>
                    </View>
                  );
                }

                const isOut = m.role === 'user';
                return (
                  <View
                    key={m.id}
                    style={[
                      styles.bubble,
                      isOut ? styles.bubbleOut : styles.bubbleIn,
                    ]}
                  >
                    <Text style={styles.bubbleText}>{m.text}</Text>
                    <View style={styles.bubbleMeta}>
                      {isOut && m.viaVoice && (
                        <Ionicons name="mic-outline" size={11} color={WA.timeOut} />
                      )}
                      <Text
                        style={[
                          styles.bubbleTime,
                          { color: isOut ? WA.timeOut : WA.timeIn },
                        ]}
                      >
                        {formatMsgTime(m.timestamp)}
                      </Text>
                      {isOut && (
                        <Ionicons
                          name="checkmark-done"
                          size={15}
                          color={WA.tickRead}
                        />
                      )}
                    </View>
                  </View>
                );
              })
            )}

            {/* Live spoken transcript preview right in the chat thread */}
            {isListening && (
              <View style={[styles.bubble, styles.bubbleOut]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="mic" size={15} color={WA.accentSlate} />
                  <Text style={styles.bubbleText}>
                    {liveTranscript || 'Listening… speak naturally'}
                  </Text>
                </View>
              </View>
            )}

            {/* Animated 3-dot typing bubble */}
            {isTyping && (
              <View style={[styles.bubble, styles.bubbleIn, styles.typingBubble]}>
                <Animated.View style={[styles.typingDot, { opacity: dot1 }]} />
                <Animated.View style={[styles.typingDot, { opacity: dot2 }]} />
                <Animated.View style={[styles.typingDot, { opacity: dot3 }]} />
              </View>
            )}
          </ScrollView>

          {voiceError ? <Text style={styles.voiceErrorText}>{voiceError}</Text> : null}

          {retryFailedText && !isTyping ? (
            <Pressable
              onPress={() => handleSend(retryFailedText, false, true)}
              style={({ pressed }) => [styles.retryBanner, pressed && styles.pressed]}
            >
              <Ionicons name="refresh-circle" size={16} color={Palette.white} />
              <Text style={styles.retryBannerText}>
                Connection hiccup — tap to resend to {friendName}
              </Text>
            </Pressable>
          ) : null}

          {/* Bottom Dock: Either Hands-Free Speak->Text Live Bar OR Standard WhatsApp Composer */}
          {liveVoiceMode ? (
            <View style={styles.liveDock}>
              <View style={styles.liveDockLeft}>
                <Animated.View
                  style={[
                    styles.liveMicBadge,
                    isListening && styles.liveMicBadgeActive,
                    { transform: [{ scale: micPulse }] },
                  ]}
                >
                  {isTyping || isTranscribing ? (
                    <ActivityIndicator size="small" color={Palette.white} />
                  ) : (
                    <Ionicons
                      name={livePaused ? 'mic-off' : 'mic'}
                      size={20}
                      color={Palette.white}
                    />
                  )}
                </Animated.View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.liveDockTitle} numberOfLines={1}>
                    {isTranscribing
                      ? 'Transcribing with Gemini…'
                      : livePaused
                        ? `Paused · ${formatRecordingTime(recordingSec)}`
                        : isTyping
                          ? `${friendName} is texting back…`
                          : isListening
                            ? `Recording · ${formatRecordingTime(recordingSec)}`
                            : 'Ready — tap Mic to speak'}
                  </Text>
                  {isListening && !isTranscribing ? (
                    <View style={{ marginTop: 4 }}>
                      <VoiceWaveform
                        active={isListening}
                        paused={livePaused}
                        barCount={20}
                        maxHeight={15}
                        color={Palette.heroText}
                      />
                    </View>
                  ) : (
                    <Text style={styles.liveDockSub} numberOfLines={1}>
                      You speak · replies appear as text above
                    </Text>
                  )}
                </View>
              </View>

              <View style={styles.liveDockActions}>
                <Pressable
                  onPress={handleToggleLivePause}
                  style={({ pressed }) => [styles.liveDockBtn, pressed && styles.pressed]}
                >
                  <Ionicons
                    name={livePaused ? 'play' : 'pause'}
                    size={17}
                    color={WA.accentLight}
                  />
                </Pressable>

                <Pressable
                  onPress={() => {
                    if (isTranscribing) return;
                    if (isListening) {
                      finishAndTranscribe(true).catch(() => {});
                    } else if (!isTyping) {
                      setLivePaused(false);
                      livePausedRef.current = false;
                      startListening();
                    }
                  }}
                  style={({ pressed }) => [
                    styles.liveDockBtn,
                    { backgroundColor: WA.accentOcean },
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name={isListening ? 'send' : 'mic'}
                    size={17}
                    color={Palette.white}
                  />
                </Pressable>

                <Pressable
                  onPress={handleExitLiveVoice}
                  style={({ pressed }) => [
                    styles.liveDockBtn,
                    { backgroundColor: Palette.crimson },
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons name="close" size={18} color={Palette.white} />
                </Pressable>
              </View>
            </View>
          ) : isListening || isTranscribing ? (
            <View style={styles.composerBar}>
              <View style={styles.recBox}>
                <Pressable
                  onPress={stopListening}
                  disabled={isTranscribing}
                  style={({ pressed }) => [styles.recCancelBtn, isTranscribing && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
                >
                  <Ionicons name="close" size={20} color={Palette.ink} />
                </Pressable>
                <View style={styles.recCenter}>
                  {isTranscribing ? (
                    <>
                      <ActivityIndicator size="small" color={Palette.terracotta} />
                      <Text style={styles.recTimer} numberOfLines={1}>
                        Transcribing…
                      </Text>
                    </>
                  ) : (
                    <>
                      <VoiceWaveform
                        active={isListening}
                        barCount={30}
                        maxHeight={26}
                        color={Palette.ink}
                      />
                      <Text style={styles.recTimer} numberOfLines={1}>
                        {formatRecordingTime(recordingSec)}
                      </Text>
                    </>
                  )}
                </View>
                <Pressable
                  onPress={() => finishAndTranscribe(false)}
                  disabled={isTranscribing}
                  style={({ pressed }) => [styles.recDoneBtn, isTranscribing && { opacity: 0.5 }, pressed && { opacity: 0.85 }]}
                >
                  <Ionicons name="checkmark" size={22} color={Palette.white} />
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.composerBar}>
              <View style={[styles.inputBox, inputFocused && styles.inputBoxFocused]}>
                <TextInput
                  value={textInput}
                  onChangeText={setTextInput}
                  placeholder="Ask anything"
                  placeholderTextColor={Palette.inkMuted}
                  style={[
                    styles.inputField,
                    { height: Math.max(48, Math.min(156, inputHeight)) },
                  ]}
                  multiline
                  scrollEnabled={inputHeight >= 152}
                  maxLength={4000}
                  onContentSizeChange={(e) => {
                    const nextH = Math.ceil(e.nativeEvent.contentSize.height);
                    setInputHeight(Math.max(48, Math.min(156, nextH)));
                  }}
                  onFocus={() => {
                    setInputFocused(true);
                    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 180);
                  }}
                  onBlur={() => setInputFocused(false)}
                  onKeyPress={(e) => {
                    if (Platform.OS === 'web') {
                      const nativeEvent = e.nativeEvent as unknown as {
                        key?: string;
                        shiftKey?: boolean;
                      };
                      if (nativeEvent.key === 'Enter' && !nativeEvent.shiftKey) {
                        e.preventDefault?.();
                        if (textInput.trim()) {
                          handleSend(textInput, false);
                        }
                      }
                    }
                  }}
                />
                {textInput.trim().length > 0 ? (
                  <Pressable
                    onPress={() => handleSend(textInput, false)}
                    disabled={isTyping}
                    style={({ pressed }) => [styles.sendMicBtn, pressed && { opacity: 0.85 }]}
                  >
                    <Ionicons name="send" size={19} color={Palette.white} />
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={handleToggleSingleMic}
                    disabled={isTyping}
                    style={({ pressed }) => [styles.sendMicBtn, pressed && { opacity: 0.85 }]}
                  >
                    <Ionicons name="mic" size={21} color={Palette.white} />
                  </Pressable>
                )}
              </View>
            </View>
          )}
        </>
      )}

      {/* Rename Contact Modal */}
      <Modal
        visible={renameOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'web' ? undefined : 'padding'}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Contact Name</Text>
            <Text style={styles.modalSub}>
              Choose any name you want for this chat.
            </Text>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder="e.g. Sam, Kabir, Alex…"
              placeholderTextColor="#7A8A93"
              style={styles.modalInput}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleSaveFriendName}
            />
            <View style={styles.modalBtnRow}>
              <Pressable
                onPress={() => setRenameOpen(false)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveFriendName}
                style={styles.modalSaveBtn}
              >
                <Text style={styles.modalSaveText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: WA.wallpaper,
  },
  waHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: WA.headerNavy,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Palette.heroEdge,
    elevation: 4,
    shadowColor: '#09101B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
  },
  waContactLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    flex: 1,
  },
  waAvatarWrap: {
    position: 'relative',
  },
  waAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: WA.accentOcean,
    borderWidth: 1.5,
    borderColor: Palette.heroGlassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waAvatarLetter: {
    fontSize: 18,
    fontWeight: '800',
    color: Palette.white,
  },
  waOnlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: WA.onlineDot,
    borderWidth: 2,
    borderColor: WA.headerNavy,
  },
  waContactName: {
    fontSize: 17,
    fontWeight: '700',
    color: Palette.white,
  },
  waContactStatus: {
    fontSize: 12,
    fontWeight: '500',
    color: WA.accentLight,
    marginTop: 1,
  },
  waHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: WA.accentSlate,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
  },
  liveTogglePillActive: {
    backgroundColor: WA.accentLight,
    borderColor: WA.accentLight,
  },
  liveToggleText: {
    fontSize: 12,
    fontWeight: '800',
    color: WA.accentLight,
  },
  liveToggleTextActive: {
    color: WA.headerNavy,
  },
  waHeaderIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuCard: {
    position: 'absolute',
    top: 62,
    right: 12,
    zIndex: 30,
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 6,
    width: 214,
    ...Shadows.dock,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  menuRowText: {
    fontSize: 14,
    fontWeight: '500',
    color: WA.ink,
  },
  threadScroll: {
    flex: 1,
    backgroundColor: WA.wallpaper,
  },
  threadContent: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 6,
  },
  datePill: {
    alignSelf: 'center',
    backgroundColor: WA.datePillBg,
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 4,
    marginBottom: 8,
  },
  datePillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: WA.datePillText,
  },
  privacyNotice: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: WA.noticeBg,
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 4,
    maxWidth: '88%',
    marginTop: 4,
  },
  privacyNoticeText: {
    fontSize: 11.5,
    color: WA.noticeText,
    textAlign: 'center',
    lineHeight: 16,
    flexShrink: 1,
  },
  systemCallPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.surface,
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 4,
    marginVertical: 6,
  },
  systemCallText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: WA.datePillText,
  },
  bubble: {
    maxWidth: '83%',
    borderRadius: 15,
    paddingTop: 9,
    paddingBottom: 6,
    paddingHorizontal: 13,
    shadowColor: '#0E1726',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  bubbleIn: {
    alignSelf: 'flex-start',
    backgroundColor: WA.bubbleIn,
    borderTopLeftRadius: 3,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  bubbleOut: {
    alignSelf: 'flex-end',
    backgroundColor: WA.bubbleOut,
    borderTopRightRadius: 3,
    borderWidth: 1,
    borderColor: 'rgba(47, 74, 99, 0.12)',
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 21.5,
    color: WA.ink,
  },
  bubbleMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 3,
  },
  bubbleTime: {
    fontSize: 10.5,
    fontWeight: '600',
    ...Type.tabular,
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  typingDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: WA.accentOcean,
  },
  voiceErrorText: {
    marginHorizontal: 12,
    marginBottom: 4,
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.crimson,
  },
  retryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: WA.accentSlate,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
  },
  retryBannerText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.white,
  },
  // Hands-Free Speak -> Text Back Live Dock
  liveDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: WA.headerNavy,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: WA.accentSlate,
  },
  liveDockLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  liveMicBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: WA.accentSlate,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveMicBadgeActive: {
    backgroundColor: WA.accentOcean,
  },
  liveDockTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.white,
  },
  liveDockSub: {
    fontSize: 11.5,
    color: WA.accentLight,
    marginTop: 1,
  },
  liveDockActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  liveDockBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: WA.accentSlate,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Spacious WhatsApp Input Bar
  composerBar: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: WA.wallpaper,
    borderTopWidth: 1,
    borderTopColor: Palette.borderHairline,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 50,
    maxHeight: 158,
    backgroundColor: Palette.surface,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
    overflow: 'hidden',
    ...Shadows.pill,
  },
  inputBoxFocused: {
    borderColor: Palette.terracotta,
  },
  inputField: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 22,
    color: WA.ink,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 13,
    textAlignVertical: 'center',
    ...(Platform.OS === 'web'
      ? ({ outlineStyle: 'none', outlineWidth: 0, resize: 'none' } as object)
      : {}),
  },
  sendMicBtn: {
    width: 52,
    height: 48,
    alignSelf: 'flex-end',
    backgroundColor: WA.accentSlate,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setupWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  setupCard: {
    backgroundColor: Palette.surface,
    borderRadius: 6,
    padding: 22,
    alignItems: 'center',
  },
  setupTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: WA.ink,
  },
  setupSub: {
    fontSize: 13.5,
    color: WA.timeIn,
    textAlign: 'center',
    marginTop: 6,
  },
  setupBtn: {
    marginTop: 14,
    backgroundColor: WA.accentSlate,
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 4,
  },
  setupBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.white,
  },
  // Modals
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 17, 28, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: Palette.surface,
    borderRadius: 6,
    padding: 20,
    ...Shadows.hero,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: WA.ink,
  },
  modalSub: {
    fontSize: 12.5,
    color: WA.timeIn,
    marginTop: 4,
    marginBottom: 12,
    lineHeight: 18,
  },
  modalInput: {
    backgroundColor: '#F5F8F8',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CFE0DF',
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
    color: WA.ink,
    ...(Platform.OS === 'web'
      ? ({ outlineStyle: 'none', outlineWidth: 0 } as object)
      : {}),
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 4,
    backgroundColor: '#EAF2F0',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: WA.timeOut,
  },
  modalSaveBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 4,
    backgroundColor: WA.accentSlate,
    alignItems: 'center',
  },
  modalSaveText: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.white,
  },
  vaultLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: WA.accentSlate,
    marginTop: 10,
    marginBottom: 5,
  },
  vaultInput: {
    minHeight: 72,
    textAlignVertical: 'top',
    fontSize: 13.5,
    fontWeight: '500',
    lineHeight: 19,
  },
  memoryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  compactMiniBtn: {
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 4,
    backgroundColor: '#E4F1ED',
  },
  compactMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: WA.accentSlate,
  },
  pressed: {
    transform: [{ scale: 0.96 }],
    opacity: 0.9,
  },
  recBox: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: 50,
    backgroundColor: Palette.surface,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
    overflow: 'hidden',
    ...Shadows.pill,
  },
  recCancelBtn: {
    width: 48,
    height: '100%',
    backgroundColor: Palette.surfaceAlt,
    borderRightWidth: 1,
    borderRightColor: Palette.borderHairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recCenter: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  recDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: Palette.crimson,
  },
  recTimer: {
    fontSize: 15,
    fontWeight: '800',
    color: Palette.ink,
    ...Type.tabular,
  },
  recHint: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkMuted,
  },
  recDoneBtn: {
    width: 52,
    height: '100%',
    backgroundColor: WA.accentSlate,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
