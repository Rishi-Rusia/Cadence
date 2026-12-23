import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import { AppSettings } from '../types/fitness';
import {
  EMPTY_LIFE_STORY_BANK,
  LifeStoryBank,
  LifeStoryChapter,
  TRIGGER_SITUATION_TAGS,
  TriggerPhraseCard,
  TriggerSituationTag,
  loadLifeStoryBank,
  loadPhraseBank,
  saveLifeStoryBank,
  savePhraseBank,
} from '../services/memoryBanks';
import { isSyncConfigured, syncPhrasesToSheets } from '../services/sheetsSync';
import {
  EMPTY_LONG_TERM_MEMORY,
  LifeCoachMessage,
  LongTermMemoryState,
  loadLongTermMemory,
  maybeCompactLongTermMemory,
  saveLongTermMemory,
} from '../services/lifeCoach';

export type VaultTabKey = 'story' | 'phrases' | 'chatMemory';
type VaultRoute =
  | { kind: 'menu' }
  | { kind: 'goals'; editing: boolean }
  | { kind: 'story'; editing: boolean }
  | { kind: 'chapter'; id?: string; editing: boolean }
  | { kind: 'phrases' }
  | { kind: 'phrase'; id?: string; editing: boolean }
  | { kind: 'chatMemory'; editing: boolean };

interface MemoryVaultModalProps {
  visible: boolean;
  initialTab?: VaultTabKey;
  friendName: string;
  settings: AppSettings;
  chatMessages: LifeCoachMessage[];
  onClose: () => void;
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

export const MemoryVaultModal: React.FC<MemoryVaultModalProps> = ({
  visible,
  friendName,
  settings,
  chatMessages,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const [route, setRoute] = useState<VaultRoute>({ kind: 'menu' });
  const [savedToast, setSavedToast] = useState<string | null>(null);

  // Story & Goals
  const [storyBank, setStoryBank] = useState<LifeStoryBank>(EMPTY_LIFE_STORY_BANK);
  const [goalsDraft, setGoalsDraft] = useState('');
  const [mainStoryDraft, setMainStoryDraft] = useState('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterBody, setChapterBody] = useState('');

  // Phrase Bank
  const [phraseCards, setPhraseCards] = useState<TriggerPhraseCard[]>([]);
  const [phraseTitle, setPhraseTitle] = useState('');
  const [phraseIncident, setPhraseIncident] = useState('');
  const [phrasePoke, setPhrasePoke] = useState('');
  const [phraseTags, setPhraseTags] = useState<TriggerSituationTag[]>(['Anytime']);

  // Chat Memory
  const [chatMem, setChatMem] = useState<LongTermMemoryState>(EMPTY_LONG_TERM_MEMORY);
  const [chatMemDraft, setChatMemDraft] = useState('');
  const [compacting, setCompacting] = useState(false);

  const flashSaved = (msg: string) => {
    setSavedToast(msg);
    setTimeout(() => setSavedToast(null), 2200);
  };

  useEffect(() => {
    if (!visible) return;
    setRoute({ kind: 'menu' });
    setSavedToast(null);

    Promise.all([
      loadLifeStoryBank(),
      loadPhraseBank(),
      loadLongTermMemory(),
    ]).then(([story, phrases, mem]) => {
      setStoryBank(story);
      setGoalsDraft(story.longTermGoals);
      setMainStoryDraft(story.mainStory);
      setPhraseCards(phrases);
      setChatMem(mem);
      setChatMemDraft(mem.summary);
    });
  }, [visible]);

  const handleBack = () => {
    Haptics.selectionAsync().catch(() => {});
    if (route.kind === 'menu') {
      onClose();
    } else if (route.kind === 'chapter') {
      if (route.editing && route.id) {
        setRoute({ kind: 'chapter', id: route.id, editing: false });
      } else {
        setRoute({ kind: 'story', editing: false });
      }
    } else if (route.kind === 'phrase') {
      if (route.editing && route.id) {
        setRoute({ kind: 'phrase', id: route.id, editing: false });
      } else {
        setRoute({ kind: 'phrases' });
      }
    } else if (
      (route.kind === 'goals' || route.kind === 'story' || route.kind === 'chatMemory') &&
      route.editing
    ) {
      setGoalsDraft(storyBank.longTermGoals);
      setMainStoryDraft(storyBank.mainStory);
      setChatMemDraft(chatMem.summary);
      setRoute({ kind: route.kind, editing: false });
    } else {
      setRoute({ kind: 'menu' });
    }
  };

  // --- Save handlers ---
  const handleSaveGoals = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const saved = await saveLifeStoryBank({ ...storyBank, longTermGoals: goalsDraft });
    setStoryBank(saved);
    setRoute({ kind: 'goals', editing: false });
    flashSaved('Saved');
  };

  const handleSaveMainStory = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const saved = await saveLifeStoryBank({ ...storyBank, mainStory: mainStoryDraft });
    setStoryBank(saved);
    setRoute({ kind: 'story', editing: false });
    flashSaved('Saved');
  };

  const handleSaveChapter = async (id?: string) => {
    if (!chapterTitle.trim() && !chapterBody.trim()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const now = new Date().toISOString();
    const targetId = id ?? `ch-${Date.now()}`;
    const nextChapters: LifeStoryChapter[] = id
      ? storyBank.chapters.map((c) =>
          c.id === id
            ? {
                ...c,
                title: chapterTitle.trim() || 'Untitled Chapter',
                body: chapterBody.trim(),
                updatedAt: now,
              }
            : c
        )
      : [
          ...storyBank.chapters,
          {
            id: targetId,
            title: chapterTitle.trim() || 'Untitled Chapter',
            body: chapterBody.trim(),
            updatedAt: now,
          },
        ];
    const saved = await saveLifeStoryBank({ ...storyBank, chapters: nextChapters });
    setStoryBank(saved);
    setRoute({ kind: 'chapter', id: targetId, editing: false });
    flashSaved('Chapter saved');
  };

  const handleDeleteChapter = async (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    const nextChapters = storyBank.chapters.filter((c) => c.id !== id);
    const saved = await saveLifeStoryBank({ ...storyBank, chapters: nextChapters });
    setStoryBank(saved);
    setRoute({ kind: 'story', editing: false });
    flashSaved('Chapter removed');
  };

  const toggleTag = (tag: TriggerSituationTag) => {
    Haptics.selectionAsync().catch(() => {});
    setPhraseTags((prev) => {
      if (prev.includes(tag)) {
        const next = prev.filter((t) => t !== tag);
        return next.length > 0 ? next : ['Anytime'];
      }
      if (tag === 'Anytime') return ['Anytime'];
      return [...prev.filter((t) => t !== 'Anytime'), tag];
    });
  };

  const openNewPhrase = () => {
    Haptics.selectionAsync().catch(() => {});
    setPhraseTitle('');
    setPhraseIncident('');
    setPhrasePoke('');
    setPhraseTags(['Anytime']);
    setRoute({ kind: 'phrase', editing: true });
  };

  const openEditPhrase = (card: TriggerPhraseCard) => {
    Haptics.selectionAsync().catch(() => {});
    setPhraseTitle(card.title);
    setPhraseIncident(card.incident);
    setPhrasePoke(card.pokePhrase);
    setPhraseTags(card.tags.length > 0 ? card.tags : ['Anytime']);
    setRoute({ kind: 'phrase', id: card.id, editing: true });
  };

  const handleSavePhrase = async (id?: string) => {
    if (!phraseIncident.trim() && !phrasePoke.trim()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const now = new Date().toISOString();
    const targetId = id ?? `ph-${Date.now()}`;
    const nextCards: TriggerPhraseCard[] = id
      ? phraseCards.map((c) =>
          c.id === id
            ? {
                ...c,
                title: phraseTitle.trim() || 'Untitled',
                incident: phraseIncident.trim(),
                pokePhrase: phrasePoke.trim(),
                tags: phraseTags,
                updatedAt: now,
              }
            : c
        )
      : [
          {
            id: targetId,
            title: phraseTitle.trim() || 'Untitled',
            incident: phraseIncident.trim(),
            pokePhrase: phrasePoke.trim(),
            tags: phraseTags,
            updatedAt: now,
          },
          ...phraseCards,
        ];
    await savePhraseBank(nextCards);
    setPhraseCards(nextCards);
    setRoute({ kind: 'phrase', id: targetId, editing: false });
    if (isSyncConfigured(settings)) {
      syncPhrasesToSheets(nextCards, settings).catch(() => {});
      flashSaved('Saved & synced to Sheet');
    } else {
      flashSaved('Saved');
    }
  };

  const handleDeletePhrase = async (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    const nextCards = phraseCards.filter((c) => c.id !== id);
    await savePhraseBank(nextCards);
    setPhraseCards(nextCards);
    setRoute({ kind: 'phrases' });
    if (isSyncConfigured(settings)) {
      syncPhrasesToSheets(nextCards, settings).catch(() => {});
      flashSaved('Removed & synced');
    } else {
      flashSaved('Removed');
    }
  };

  const handleSaveChatMemory = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const next: LongTermMemoryState = {
      ...chatMem,
      summary: chatMemDraft.trim(),
      updatedAt: new Date().toISOString(),
    };
    await saveLongTermMemory(next);
    setChatMem(next);
    setRoute({ kind: 'chatMemory', editing: false });
    flashSaved('Saved');
  };

  const handleCompactChatNow = async () => {
    Haptics.selectionAsync().catch(() => {});
    setCompacting(true);
    const res = await maybeCompactLongTermMemory({
      messages: chatMessages,
      settings,
      force: true,
    });
    setCompacting(false);
    if (res) {
      setChatMem(res);
      setChatMemDraft(res.summary);
      flashSaved('Compacted older chats');
    } else {
      flashSaved('Need at least 4 chat messages');
    }
  };

  const goalsWords = countWords(storyBank.longTermGoals);
  const totalStoryWords =
    countWords(storyBank.mainStory) +
    storyBank.chapters.reduce((sum, ch) => sum + countWords(ch.body), 0);

  // Header metadata
  const isEditing =
    route.kind === 'goals' ||
    route.kind === 'story' ||
    route.kind === 'chapter' ||
    route.kind === 'phrase' ||
    route.kind === 'chatMemory'
      ? route.editing
      : false;

  const backLabel =
    route.kind === 'menu'
      ? 'More'
      : isEditing
        ? 'Cancel'
        : route.kind === 'chapter'
          ? 'Story'
          : route.kind === 'phrase'
            ? 'Phrases'
            : 'Memory';

  const headerTitle =
    route.kind === 'menu'
      ? 'Memory & Phrase Bank'
      : route.kind === 'goals'
        ? 'Long-Term Goals'
        : route.kind === 'story'
          ? 'Life Story'
          : route.kind === 'chapter'
            ? route.id
              ? 'Chapter'
              : 'New Chapter'
            : route.kind === 'phrases'
              ? 'Phrase Bank'
              : route.kind === 'phrase'
                ? route.id
                  ? 'Trigger Phrase'
                  : 'New Trigger'
                : 'Chat Memory';

  const renderTopRight = () => {
    if (route.kind === 'menu') return null;
    if (route.kind === 'goals') {
      return route.editing ? (
        <Pressable onPress={handleSaveGoals} style={styles.savePill}>
          <Text style={styles.savePillText}>Save</Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={() => {
            setGoalsDraft(storyBank.longTermGoals);
            setRoute({ kind: 'goals', editing: true });
          }}
          style={styles.editPill}
        >
          <Text style={styles.editPillText}>Edit</Text>
        </Pressable>
      );
    }
    if (route.kind === 'story') {
      return route.editing ? (
        <Pressable onPress={handleSaveMainStory} style={styles.savePill}>
          <Text style={styles.savePillText}>Save</Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={() => {
            setMainStoryDraft(storyBank.mainStory);
            setRoute({ kind: 'story', editing: true });
          }}
          style={styles.editPill}
        >
          <Text style={styles.editPillText}>Edit</Text>
        </Pressable>
      );
    }
    if (route.kind === 'chapter') {
      const ch = route.id ? storyBank.chapters.find((c) => c.id === route.id) : undefined;
      return route.editing ? (
        <Pressable
          onPress={() => handleSaveChapter(route.id)}
          disabled={!chapterTitle.trim() && !chapterBody.trim()}
          style={[
            styles.savePill,
            !chapterTitle.trim() && !chapterBody.trim() && { opacity: 0.45 },
          ]}
        >
          <Text style={styles.savePillText}>Save</Text>
        </Pressable>
      ) : ch ? (
        <Pressable
          onPress={() => {
            setChapterTitle(ch.title);
            setChapterBody(ch.body);
            setRoute({ kind: 'chapter', id: ch.id, editing: true });
          }}
          style={styles.editPill}
        >
          <Text style={styles.editPillText}>Edit</Text>
        </Pressable>
      ) : null;
    }
    if (route.kind === 'phrases') {
      return (
        <Pressable onPress={openNewPhrase} style={styles.savePill}>
          <Text style={styles.savePillText}>+ Add</Text>
        </Pressable>
      );
    }
    if (route.kind === 'phrase') {
      const card = route.id ? phraseCards.find((c) => c.id === route.id) : undefined;
      return route.editing ? (
        <Pressable
          onPress={() => handleSavePhrase(route.id)}
          disabled={!phraseIncident.trim() && !phrasePoke.trim()}
          style={[
            styles.savePill,
            !phraseIncident.trim() && !phrasePoke.trim() && { opacity: 0.45 },
          ]}
        >
          <Text style={styles.savePillText}>Save</Text>
        </Pressable>
      ) : card ? (
        <Pressable onPress={() => openEditPhrase(card)} style={styles.editPill}>
          <Text style={styles.editPillText}>Edit</Text>
        </Pressable>
      ) : null;
    }
    if (route.kind === 'chatMemory') {
      return route.editing ? (
        <Pressable onPress={handleSaveChatMemory} style={styles.savePill}>
          <Text style={styles.savePillText}>Save</Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={() => {
            setChatMemDraft(chatMem.summary);
            setRoute({ kind: 'chatMemory', editing: true });
          }}
          style={styles.editPill}
        >
          <Text style={styles.editPillText}>Edit</Text>
        </Pressable>
      );
    }
    return null;
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleBack}
    >
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'web' ? undefined : 'padding'}
          keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
        >
          {/* Single quiet hairline top bar */}
          <View style={styles.topBar}>
            <Pressable
              onPress={handleBack}
              hitSlop={HIT_SLOP.sm}
              style={({ pressed }) => [styles.topLeftBtn, pressed && { opacity: 0.7 }]}
            >
              {!isEditing && <Ionicons name="chevron-back" size={19} color={Palette.teal} />}
              <Text style={isEditing ? styles.cancelText : styles.backText}>{backLabel}</Text>
            </Pressable>
            <Text style={styles.topTitle} numberOfLines={1}>
              {headerTitle}
            </Text>
            <View style={styles.topRightWrap}>{renderTopRight()}</View>
          </View>

          {savedToast ? (
            <View style={styles.toastBar}>
              <Text style={styles.toastText}>{savedToast}</Text>
            </View>
          ) : null}

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* MENU */}
            {route.kind === 'menu' && (
              <>
                <View style={styles.groupCard}>
                  <VaultMenuRow
                    icon="flag-outline"
                    label="Long-Term Goals"
                    subtitle={goalsWords > 0 ? `${goalsWords} words` : 'Empty'}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setRoute({ kind: 'goals', editing: false });
                    }}
                  />
                  <View style={styles.menuDivider} />
                  <VaultMenuRow
                    icon="book-outline"
                    label="Life Story"
                    subtitle={
                      totalStoryWords > 0 || storyBank.chapters.length > 0
                        ? `${totalStoryWords} words${storyBank.chapters.length > 0 ? ` · ${storyBank.chapters.length} ${storyBank.chapters.length === 1 ? 'chapter' : 'chapters'}` : ''}`
                        : 'Empty'
                    }
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setRoute({ kind: 'story', editing: false });
                    }}
                  />
                  <View style={styles.menuDivider} />
                  <VaultMenuRow
                    icon="flame-outline"
                    label="Phrase Bank"
                    subtitle={
                      phraseCards.length > 0
                        ? `${phraseCards.length} saved`
                        : 'No phrases yet'
                    }
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setRoute({ kind: 'phrases' });
                    }}
                  />
                  <View style={styles.menuDivider} />
                  <VaultMenuRow
                    icon="hardware-chip-outline"
                    label="Chat Memory"
                    subtitle={
                      chatMem.compactedCount > 0
                        ? `${chatMem.compactedCount} msgs distilled`
                        : 'Not compacted yet'
                    }
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setRoute({ kind: 'chatMemory', editing: false });
                    }}
                  />
                </View>

                <Text style={styles.footnote}>
                  Stored privately on your device. {friendName} carries this into every chat.
                </Text>
              </>
            )}

            {/* LONG-TERM GOALS */}
            {route.kind === 'goals' && (
              route.editing ? (
                <TextInput
                  value={goalsDraft}
                  onChangeText={setGoalsDraft}
                  placeholder="Write your long-term goals — physique, career, lifestyle, and who you're building toward…"
                  placeholderTextColor={Palette.inkMuted}
                  style={styles.editorInput}
                  multiline
                  textAlignVertical="top"
                  autoFocus
                />
              ) : (
                <View style={styles.readCard}>
                  {storyBank.longTermGoals.trim() ? (
                    <Text style={styles.readBody}>{storyBank.longTermGoals}</Text>
                  ) : (
                    <Text style={styles.emptyBody}>
                      Nothing written yet. Tap Edit to add your long-term direction.
                    </Text>
                  )}
                </View>
              )
            )}

            {/* LIFE STORY */}
            {route.kind === 'story' && (
              route.editing ? (
                <TextInput
                  value={mainStoryDraft}
                  onChangeText={setMainStoryDraft}
                  placeholder="Write your story freely…"
                  placeholderTextColor={Palette.inkMuted}
                  style={styles.editorInput}
                  multiline
                  textAlignVertical="top"
                  autoFocus
                />
              ) : (
                <>
                  <View style={styles.readCard}>
                    {storyBank.mainStory.trim() ? (
                      <Text style={styles.readBody}>{storyBank.mainStory}</Text>
                    ) : (
                      <Text style={styles.emptyBody}>
                        Nothing written yet. Tap Edit to write your story.
                      </Text>
                    )}
                  </View>

                  <View style={styles.sectionHeader}>
                    <Text style={styles.groupLabel}>
                      CHAPTERS{storyBank.chapters.length > 0 ? ` (${storyBank.chapters.length})` : ''}
                    </Text>
                    <Pressable
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setChapterTitle('');
                        setChapterBody('');
                        setRoute({ kind: 'chapter', editing: true });
                      }}
                      hitSlop={HIT_SLOP.sm}
                    >
                      <Text style={styles.addLink}>+ Add</Text>
                    </Pressable>
                  </View>

                  {storyBank.chapters.length === 0 ? (
                    <Text style={styles.footnoteLeft}>
                      Optional separate chapters for specific periods of your life.
                    </Text>
                  ) : (
                    <View style={styles.groupCard}>
                      {storyBank.chapters.map((ch, idx) => (
                        <React.Fragment key={ch.id}>
                          <Pressable
                            onPress={() => {
                              Haptics.selectionAsync().catch(() => {});
                              setRoute({ kind: 'chapter', id: ch.id, editing: false });
                            }}
                            style={({ pressed }) => [
                              styles.simpleRow,
                              pressed && { backgroundColor: Palette.surfaceAlt },
                            ]}
                          >
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.rowLabel} numberOfLines={1}>
                                {ch.title}
                              </Text>
                              <Text style={styles.rowSub} numberOfLines={1}>
                                {countWords(ch.body)} words
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={15} color={Palette.inkMuted} />
                          </Pressable>
                          {idx < storyBank.chapters.length - 1 && <View style={styles.divider} />}
                        </React.Fragment>
                      ))}
                    </View>
                  )}
                </>
              )
            )}

            {/* CHAPTER DETAIL / EDIT */}
            {route.kind === 'chapter' && (() => {
              const ch = route.id ? storyBank.chapters.find((c) => c.id === route.id) : undefined;
              if (route.editing) {
                return (
                  <View style={styles.formStack}>
                    <Text style={styles.fieldLabel}>TITLE</Text>
                    <TextInput
                      value={chapterTitle}
                      onChangeText={setChapterTitle}
                      placeholder="Chapter title…"
                      placeholderTextColor={Palette.inkMuted}
                      style={styles.input}
                    />
                    <Text style={styles.fieldLabel}>DETAILS</Text>
                    <TextInput
                      value={chapterBody}
                      onChangeText={setChapterBody}
                      placeholder="Write this chapter…"
                      placeholderTextColor={Palette.inkMuted}
                      style={styles.editorInput}
                      multiline
                      textAlignVertical="top"
                    />
                  </View>
                );
              }
              if (!ch) return null;
              return (
                <>
                  <View style={styles.readCard}>
                    <Text style={styles.readTitle}>{ch.title}</Text>
                    <Text style={styles.readBody}>{ch.body}</Text>
                  </View>
                  <Pressable
                    onPress={() => handleDeleteChapter(ch.id)}
                    style={styles.deleteBtn}
                  >
                    <Text style={styles.deleteBtnText}>Delete chapter</Text>
                  </Pressable>
                </>
              );
            })()}

            {/* PHRASE BANK LIST */}
            {route.kind === 'phrases' && (
              phraseCards.length === 0 ? (
                <View style={styles.readCard}>
                  <Text style={styles.emptyBody}>
                    No trigger phrases saved yet. Tap + Add to log an incident and reminder line for {friendName} and your app lock screen.
                  </Text>
                </View>
              ) : (
                <View style={styles.groupCard}>
                  {phraseCards.map((card, idx) => (
                    <React.Fragment key={card.id}>
                      <Pressable
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setRoute({ kind: 'phrase', id: card.id, editing: false });
                        }}
                        style={({ pressed }) => [
                          styles.simpleRow,
                          pressed && { backgroundColor: Palette.surfaceAlt },
                        ]}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.rowLabel} numberOfLines={1}>
                            {card.title}
                          </Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {card.pokePhrase || card.incident || card.tags.join(', ')}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={15} color={Palette.inkMuted} />
                      </Pressable>
                      {idx < phraseCards.length - 1 && <View style={styles.divider} />}
                    </React.Fragment>
                  ))}
                </View>
              )
            )}

            {/* PHRASE DETAIL / EDIT */}
            {route.kind === 'phrase' && (() => {
              const card = route.id ? phraseCards.find((c) => c.id === route.id) : undefined;
              if (route.editing) {
                return (
                  <View style={styles.formStack}>
                    <Text style={styles.fieldLabel}>LABEL</Text>
                    <TextInput
                      value={phraseTitle}
                      onChangeText={setPhraseTitle}
                      placeholder="Short name…"
                      placeholderTextColor={Palette.inkMuted}
                      style={styles.input}
                    />

                    <Text style={styles.fieldLabel}>WHAT HAPPENED</Text>
                    <TextInput
                      value={phraseIncident}
                      onChangeText={setPhraseIncident}
                      placeholder="Raw context…"
                      placeholderTextColor={Palette.inkMuted}
                      style={styles.medInput}
                      multiline
                      textAlignVertical="top"
                    />

                    <Text style={styles.fieldLabel}>REMINDER LINE</Text>
                    <TextInput
                      value={phrasePoke}
                      onChangeText={setPhrasePoke}
                      placeholder={`Exact phrase for ${friendName} or app lock…`}
                      placeholderTextColor={Palette.inkMuted}
                      style={styles.medInput}
                      multiline
                      textAlignVertical="top"
                    />

                    <Text style={styles.fieldLabel}>USE WHEN</Text>
                    <View style={styles.tagWrap}>
                      {TRIGGER_SITUATION_TAGS.map((tag) => {
                        const active = phraseTags.includes(tag);
                        return (
                          <Pressable
                            key={tag}
                            onPress={() => toggleTag(tag)}
                            style={[styles.tagPill, active && styles.tagPillActive]}
                          >
                            <Text
                              style={[styles.tagPillText, active && styles.tagPillTextActive]}
                            >
                              {tag}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              }
              if (!card) return null;
              return (
                <>
                  <View style={styles.readCard}>
                    <Text style={styles.readMeta}>{card.tags.join(' · ')}</Text>
                    <Text style={styles.readTitle}>{card.title}</Text>
                    {card.pokePhrase ? (
                      <Text style={styles.quoteText}>“{card.pokePhrase}”</Text>
                    ) : null}
                    {card.incident ? (
                      <Text style={[styles.readBody, { marginTop: 12 }]}>{card.incident}</Text>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => handleDeletePhrase(card.id)}
                    style={styles.deleteBtn}
                  >
                    <Text style={styles.deleteBtnText}>Delete phrase</Text>
                  </Pressable>
                </>
              );
            })()}

            {/* CHAT MEMORY */}
            {route.kind === 'chatMemory' && (
              route.editing ? (
                <TextInput
                  value={chatMemDraft}
                  onChangeText={setChatMemDraft}
                  placeholder="Rolling chat summary…"
                  placeholderTextColor={Palette.inkMuted}
                  style={styles.editorInput}
                  multiline
                  textAlignVertical="top"
                  autoFocus
                />
              ) : (
                <>
                  <View style={styles.readCard}>
                    {chatMem.summary.trim() ? (
                      <Text style={styles.readBody}>{chatMem.summary}</Text>
                    ) : (
                      <Text style={styles.emptyBody}>
                        No older chats compacted yet. Messages beyond the last 12 distill here automatically.
                      </Text>
                    )}
                  </View>

                  <Pressable
                    onPress={handleCompactChatNow}
                    disabled={compacting}
                    style={({ pressed }) => [styles.actionRowBtn, pressed && { opacity: 0.75 }]}
                  >
                    {compacting ? (
                      <ActivityIndicator size="small" color={Palette.teal} />
                    ) : (
                      <Text style={styles.actionRowBtnText}>Compact chat now</Text>
                    )}
                  </Pressable>
                </>
              )
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
};

const VaultMenuRow: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  subtitle: string;
  onPress: () => void;
}> = ({ icon, label, subtitle, onPress }) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: Palette.surfaceAlt }]}
  >
    <View style={styles.iconBox}>
      <Ionicons name={icon} size={17} color={Palette.tealMid} />
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.rowLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.rowSub} numberOfLines={1}>
        {subtitle}
      </Text>
    </View>
    <Ionicons name="chevron-forward" size={16} color={Palette.inkMuted} />
  </Pressable>
);

const styles = createDynamicStyles(() => StyleSheet.create({
  safe: {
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
    paddingHorizontal: 13,
    borderRadius: Radius.pill,
    backgroundColor: Palette.teal,
    minWidth: 56,
    alignItems: 'center',
  },
  savePillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.cream,
  },
  toastBar: {
    backgroundColor: Palette.sageBg,
    paddingVertical: 7,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  toastText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.sage,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 42,
  },
  groupCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
    ...Shadows.card,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 14,
    paddingHorizontal: 15,
  },
  simpleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 4,
    backgroundColor: Palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Palette.ink,
  },
  rowSub: {
    fontSize: 12,
    fontWeight: '500',
    color: Palette.inkMuted,
    marginTop: 1.5,
    ...Type.tabular,
  },
  menuDivider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 62,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 14,
  },
  footnote: {
    fontSize: 11.5,
    color: Palette.inkMuted,
    textAlign: 'center',
    marginTop: 14,
    paddingHorizontal: 12,
    lineHeight: 16,
  },
  footnoteLeft: {
    fontSize: 12,
    color: Palette.inkMuted,
    marginLeft: 2,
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
    marginBottom: 4,
  },
  readTitle: {
    fontSize: 17.5,
    fontWeight: '800',
    color: Palette.teal,
    marginBottom: 8,
  },
  readBody: {
    fontSize: 14.5,
    lineHeight: 22,
    color: Palette.ink,
  },
  quoteText: {
    fontSize: 15,
    fontWeight: '600',
    fontStyle: 'italic',
    lineHeight: 22,
    color: Palette.teal,
  },
  emptyBody: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.inkMuted,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 22,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  groupLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1,
    color: Palette.tealMuted,
  },
  addLink: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.teal,
  },
  formStack: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
    marginTop: 12,
    marginBottom: 6,
    marginLeft: 2,
  },
  input: {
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
  medInput: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.ink,
    minHeight: 96,
  },
  editorInput: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 14.5,
    lineHeight: 22,
    color: Palette.ink,
    minHeight: 260,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  tagPill: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  tagPillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  tagPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  tagPillTextActive: {
    color: Palette.cream,
    fontWeight: '700',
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
  actionRowBtn: {
    marginTop: 12,
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 11,
    alignItems: 'center',
  },
  actionRowBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.teal,
  },
}));
