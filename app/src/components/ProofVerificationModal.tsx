import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Type, createDynamicStyles } from '../theme/colors';
import { AppSettings } from '../types/fitness';
import {
  PhotoProofKind,
  captureLivePhotoSafe,
  verifyAtOfficeSafe,
  verifyPhotoWithGemini,
  verifyTaskOutputTextWithGemini,
} from '../services/proofOfWork';

export type ProofRequest =
  | {
      mode: 'photo';
      kind: PhotoProofKind;
      title: string;
      subtitle: string;
      extraContext?: string;
    }
  | {
      mode: 'office';
      title: string;
      subtitle: string;
    }
  | {
      mode: 'task_output';
      taskTitle: string;
      title: string;
      subtitle: string;
    };

interface ProofVerificationModalProps {
  visible: boolean;
  request: ProofRequest | null;
  settings: AppSettings;
  onVerified: (result: { reason: string; weightKg?: number | null }) => void;
  onClose: () => void;
}

export const ProofVerificationModal: React.FC<ProofVerificationModalProps> = ({
  visible,
  request,
  settings,
  onVerified,
  onClose,
}) => {
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorText, setErrorText] = useState('');
  const [outputDraft, setOutputDraft] = useState('');

  useEffect(() => {
    if (!visible) {
      setBusy(false);
      setStatusText('');
      setErrorText('');
      setOutputDraft('');
    }
  }, [visible, request]);

  if (!request) return null;

  const runLivePhoto = async (kind: PhotoProofKind, extraContext?: string) => {
    setErrorText('');
    setBusy(true);
    setStatusText('Opening live camera…');
    const photo = await captureLivePhotoSafe();
    if (!photo.ok) {
      setBusy(false);
      setStatusText('');
      if (!photo.cancelled) {
        setErrorText(photo.error || 'Could not capture live photo.');
      }
      return;
    }
    setStatusText('Verifying photo with Gemini Vision…');
    const verdict = await verifyPhotoWithGemini({
      kind,
      base64Jpeg: photo.base64 || '',
      apiKey: settings.geminiApiKey,
      preferredModel: settings.aiModel,
      extraContext,
    });
    setBusy(false);
    setStatusText('');
    if (verdict.passed) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onVerified({ reason: verdict.reason, weightKg: verdict.weightKg });
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setErrorText(verdict.reason || 'Proof rejected. Try again with a clear live photo.');
    }
  };

  const runOfficeCheck = async () => {
    setErrorText('');
    setBusy(true);
    setStatusText('Checking GPS & Office Wi-Fi…');
    const res = await verifyAtOfficeSafe({
      officeLat: settings.officeLat,
      officeLng: settings.officeLng,
      radiusMeters: settings.officeRadiusMeters ?? 200,
      officeWifiSsid: settings.officeWifiSsid ?? '',
    });
    setBusy(false);
    setStatusText('');
    if (res.verified) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onVerified({ reason: res.reason });
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setErrorText(res.reason);
    }
  };

  const runOutputTextCheck = async () => {
    if (request.mode !== 'task_output') return;
    setErrorText('');
    setBusy(true);
    setStatusText('Checking proof of output…');
    const res = await verifyTaskOutputTextWithGemini({
      taskTitle: request.taskTitle,
      summary: outputDraft,
      apiKey: settings.geminiApiKey,
      preferredModel: settings.aiModel,
    });
    setBusy(false);
    setStatusText('');
    if (res.passed) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onVerified({ reason: res.reason });
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setErrorText(res.reason);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
      >
        <View style={styles.card}>
          <View style={styles.topRow}>
            <View style={styles.eyebrowPill}>
              <Ionicons name="shield-checkmark" size={12} color={Palette.terracotta} />
              <Text style={styles.eyebrowText}>PROOF REQUIRED</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={10}>
              <Ionicons name="close" size={18} color={Palette.inkMuted} />
            </Pressable>
          </View>

          <Text style={styles.title}>{request.title}</Text>
          <Text style={styles.subtitle}>{request.subtitle}</Text>

          {request.mode === 'task_output' && (
            <View style={{ marginTop: 14 }}>
              <Text style={styles.fieldLabel}>WHAT DID YOU ACTUALLY FINISH / BUILD?</Text>
              <TextInput
                value={outputDraft}
                onChangeText={(t) => {
                  setOutputDraft(t);
                  if (errorText) setErrorText('');
                }}
                placeholder="1 specific concrete sentence (no vague filler)…"
                placeholderTextColor={Palette.inkMuted}
                multiline
                style={styles.input}
                editable={!busy}
              />
            </View>
          )}

          {busy && (
            <View style={styles.statusRow}>
              <ActivityIndicator size="small" color={Palette.teal} />
              <Text style={styles.statusText}>{statusText || 'Verifying…'}</Text>
            </View>
          )}

          {Boolean(errorText) && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={15} color={Palette.crimson} />
              <Text style={styles.errorText}>{errorText}</Text>
            </View>
          )}

          <View style={styles.actions}>
            {request.mode === 'photo' && (
              <Pressable
                disabled={busy}
                onPress={() => runLivePhoto(request.kind, request.extraContext)}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  busy && { opacity: 0.6 },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="camera" size={17} color={Palette.cream} />
                <Text style={styles.primaryBtnText}>Take Live Photo Proof</Text>
              </Pressable>
            )}

            {request.mode === 'office' && (
              <Pressable
                disabled={busy}
                onPress={runOfficeCheck}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  busy && { opacity: 0.6 },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="location" size={17} color={Palette.cream} />
                <Text style={styles.primaryBtnText}>Verify Office GPS / Wi-Fi</Text>
              </Pressable>
            )}

            {request.mode === 'task_output' && (
              <>
                <Pressable
                  disabled={busy}
                  onPress={runOutputTextCheck}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    busy && { opacity: 0.6 },
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons name="checkmark-done" size={17} color={Palette.cream} />
                  <Text style={styles.primaryBtnText}>Verify Written Output</Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() =>
                    runLivePhoto('task_output', `Task being verified: ${request.taskTitle}`)
                  }
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    busy && { opacity: 0.6 },
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons name="camera-outline" size={16} color={Palette.teal} />
                  <Text style={styles.secondaryBtnText}>Or Snap Laptop / Notes Photo</Text>
                </Pressable>
              </>
            )}
          </View>

          <Text style={styles.footnote}>
            {request.mode === 'photo'
              ? 'Live camera only (no gallery uploads). Photo is deleted immediately after verification.'
              : request.mode === 'office'
                ? 'Checks your saved Office Wi-Fi or GPS radius locally on-device.'
                : 'Prevents empty checkbox tapping — configure anytime in Settings.'}
          </Text>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 12, 8, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
    padding: 18,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Palette.terracottaSoft,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: Palette.terracotta,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.surfaceAlt,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: Palette.teal,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    color: Palette.inkSecondary,
    lineHeight: 19,
    marginTop: 4,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
    marginBottom: 6,
  },
  input: {
    minHeight: 74,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
    borderRadius: Radius.md,
    padding: 11,
    fontSize: 13.5,
    color: Palette.ink,
    textAlignVertical: 'top',
  },
  statusRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.teal,
  },
  errorBox: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: Palette.crimsonBg,
    borderWidth: 1,
    borderColor: 'rgba(180, 35, 24, 0.25)',
    borderRadius: Radius.md,
    padding: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Palette.crimson,
    lineHeight: 17,
  },
  actions: {
    marginTop: 16,
    gap: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.teal,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: Radius.md,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: Palette.cream,
    ...Type.tabular,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: Radius.md,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.teal,
  },
  footnote: {
    marginTop: 12,
    fontSize: 11,
    color: Palette.inkMuted,
    lineHeight: 16,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
}));
