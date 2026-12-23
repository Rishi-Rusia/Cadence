import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Palette } from '../theme/colors';
import { getVoiceAmplitude } from '../services/voiceTranscription';

interface VoiceWaveformProps {
  active: boolean;
  paused?: boolean;
  barCount?: number;
  maxHeight?: number;
  color?: string;
}

const MIN_BAR = 0.14;

/**
 * ChatGPT-style live scrolling vertical waveform driven by real microphone amplitude
 * (Android MediaRecorder.maxAmplitude / Web Audio AnalyserNode), with a subtle organic
 * idle baseline when quiet so it feels alive while pausing to think.
 */
export const VoiceWaveform: React.FC<VoiceWaveformProps> = ({
  active,
  paused = false,
  barCount = 28,
  maxHeight = 26,
  color,
}) => {
  const [bars, setBars] = useState<number[]>(() => Array(barCount).fill(MIN_BAR));
  const phaseRef = useRef(0);

  useEffect(() => {
    if (!active) {
      setBars(Array(barCount).fill(MIN_BAR));
      phaseRef.current = 0;
      return;
    }
    if (paused) return;

    let cancelled = false;
    const id = setInterval(async () => {
      const amp = await getVoiceAmplitude();
      if (cancelled) return;
      phaseRef.current += 0.55;
      // Subtle gentle ripple when silent so the scrolling wave stays clearly active
      const idleRipple = MIN_BAR + 0.06 * Math.abs(Math.sin(phaseRef.current));
      const nextLevel = Math.min(1, Math.max(idleRipple, amp));
      setBars((prev) => {
        const sliced = prev.length >= barCount ? prev.slice(prev.length - barCount + 1) : prev;
        return [...sliced, nextLevel];
      });
    }, 85);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [active, paused, barCount]);

  const fill = color ?? Palette.teal;

  return (
    <View style={[styles.wrap, { height: maxHeight }]} accessibilityLabel="Audio waveform">
      {bars.map((level, idx) => {
        const h = Math.max(3, Math.round(level * maxHeight));
        // Slight edge fade on the oldest left-most bars (like ChatGPT's scrolling tape)
        const edgeOpacity = paused
          ? 0.4
          : idx < 4
            ? 0.35 + idx * 0.15
            : 1;
        return (
          <View
            key={idx}
            style={[
              styles.bar,
              {
                height: h,
                backgroundColor: fill,
                opacity: edgeOpacity,
              },
            ]}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2.5,
    overflow: 'hidden',
  },
  bar: {
    width: 2.5,
    borderRadius: 2,
  },
});
