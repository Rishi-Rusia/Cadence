import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Palette, createDynamicStyles } from '../theme/colors';

export interface LineChartPoint {
  id: string;
  label: string;
  value: number;
  projected?: boolean;
  detail?: string;
}

export interface ReferenceLine {
  value: number;
  label: string;
  color: string;
}

interface InteractiveLineGraphProps {
  points: LineChartPoint[];
  unit: string;
  decimals?: number;
  lineColor?: string;
  projectedColor?: string;
  referenceLines?: ReferenceLine[];
  height?: number;
  emptyText?: string;
}

export const InteractiveLineGraph: React.FC<InteractiveLineGraphProps> = ({
  points,
  unit,
  decimals = 1,
  lineColor = Palette.teal,
  projectedColor = Palette.terracotta,
  referenceLines = [],
  height = 176,
  emptyText = 'Log entries to see your trend line here.',
}) => {
  const [chartWidth, setChartWidth] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - chartWidth) > 2) {
      setChartWidth(w);
    }
  };

  const padLeft = 40;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 28;
  const plotW = Math.max(40, chartWidth - padLeft - padRight);
  const plotH = Math.max(60, height - padTop - padBottom);

  const { minVal, maxVal } = useMemo(() => {
    const allVals = [
      ...points.map((p) => p.value),
      ...referenceLines.map((r) => r.value),
    ];
    if (allVals.length === 0) return { minVal: 0, maxVal: 100 };
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const span = Math.max(rawMax - rawMin, decimals === 0 ? 200 : 1.5);
    const pad = span * 0.14;
    return {
      minVal: rawMin - pad,
      maxVal: rawMax + pad,
    };
  }, [points, referenceLines, decimals]);

  const coords = useMemo(() => {
    if (points.length === 0 || chartWidth === 0) return [];
    const spanY = Math.max(0.001, maxVal - minVal);
    return points.map((p, idx) => {
      const x =
        points.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (points.length - 1)) * plotW;
      const y = padTop + (1 - (p.value - minVal) / spanY) * plotH;
      return { ...p, x, y };
    });
  }, [points, chartWidth, minVal, maxVal, plotW, plotH]);

  const selectedPoint =
    coords.find((c) => c.id === selectedId) ?? coords[coords.length - 1] ?? null;

  const yTicks = useMemo(() => {
    const mid = (minVal + maxVal) / 2;
    return [maxVal, mid, minVal];
  }, [minVal, maxVal]);

  if (points.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.emptyText}>{emptyText}</Text>
      </View>
    );
  }

  const formatVal = (v: number) =>
    decimals === 0 ? Math.round(v).toLocaleString() : v.toFixed(decimals);

  // Pick up to 5 evenly spaced x-axis labels so they never collide
  const labelIndices = new Set<number>();
  if (coords.length <= 5) {
    coords.forEach((_, i) => labelIndices.add(i));
  } else {
    labelIndices.add(0);
    labelIndices.add(coords.length - 1);
    labelIndices.add(Math.floor((coords.length - 1) / 2));
    labelIndices.add(Math.floor((coords.length - 1) / 4));
    labelIndices.add(Math.floor(((coords.length - 1) * 3) / 4));
  }

  const spanY = Math.max(0.001, maxVal - minVal);

  return (
    <View>
      {/* Active Point Inspector Pill */}
      {selectedPoint && (
        <View style={styles.tooltipRow}>
          <View
            style={[
              styles.tooltipDot,
              {
                backgroundColor: selectedPoint.projected
                  ? projectedColor
                  : lineColor,
              },
            ]}
          />
          <Text style={styles.tooltipLabel}>
            {selectedPoint.projected ? 'Projected · ' : ''}
            {selectedPoint.label}:{' '}
          </Text>
          <Text style={styles.tooltipVal}>
            {formatVal(selectedPoint.value)} {unit}
          </Text>
          {selectedPoint.detail ? (
            <Text style={styles.tooltipDetail}> · {selectedPoint.detail}</Text>
          ) : null}
        </View>
      )}

      {/* Plot Canvas */}
      <View style={[styles.canvas, { height }]} onLayout={handleLayout}>
        {chartWidth > 0 && (
          <>
            {/* Horizontal grid lines + Y-axis labels */}
            {yTicks.map((tick, idx) => {
              const y = padTop + (1 - (tick - minVal) / spanY) * plotH;
              return (
                <React.Fragment key={`yt-${idx}`}>
                  <View
                    style={[
                      styles.gridLine,
                      { top: y, left: padLeft, width: plotW },
                    ]}
                  />
                  <Text style={[styles.yTickLabel, { top: y - 7 }]}>
                    {decimals === 0
                      ? tick >= 1000
                        ? `${(tick / 1000).toFixed(1)}k`
                        : `${Math.round(tick)}`
                      : tick.toFixed(1)}
                  </Text>
                </React.Fragment>
              );
            })}

            {/* Reference threshold lines (e.g., Goal Weight / Maintenance / Target Steps) */}
            {referenceLines.map((ref) => {
              const y = padTop + (1 - (ref.value - minVal) / spanY) * plotH;
              if (y < padTop - 4 || y > padTop + plotH + 4) return null;
              return (
                <React.Fragment key={ref.label}>
                  <View
                    style={[
                      styles.refLine,
                      {
                        top: y,
                        left: padLeft,
                        width: plotW,
                        borderColor: ref.color,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.refPill,
                      {
                        top: Math.max(2, y - 16),
                        right: padRight,
                        backgroundColor: Palette.surface,
                        borderColor: ref.color,
                      },
                    ]}
                  >
                    <Text style={[styles.refPillText, { color: ref.color }]}>
                      {ref.label}
                    </Text>
                  </View>
                </React.Fragment>
              );
            })}

            {/* Soft vertical drop tint bars underneath each point for depth */}
            {coords.map((pt) => {
              const colHeight = Math.max(0, padTop + plotH - pt.y);
              return (
                <View
                  key={`tint-${pt.id}`}
                  style={[
                    styles.dropStem,
                    {
                      left: pt.x - 1,
                      top: pt.y,
                      height: colHeight,
                      backgroundColor: pt.projected
                        ? 'rgba(91, 145, 163, 0.16)'
                        : 'rgba(19, 27, 43, 0.10)',
                    },
                  ]}
                />
              );
            })}

            {/* Connected line segments (solid for actual, dashed segments for projected) */}
            {coords.slice(0, -1).map((p1, idx) => {
              const p2 = coords[idx + 1];
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const length = Math.hypot(dx, dy);
              const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
              const isProj = Boolean(p1.projected || p2.projected);
              const midX = (p1.x + p2.x) / 2;
              const midY = (p1.y + p2.y) / 2;

              return (
                <View
                  key={`seg-${p1.id}-${p2.id}`}
                  style={[
                    styles.segment,
                    isProj ? styles.segmentDashed : styles.segmentSolid,
                    {
                      width: length,
                      left: midX - length / 2,
                      top: midY - 1.5,
                      borderColor: isProj ? projectedColor : lineColor,
                      backgroundColor: isProj ? 'transparent' : lineColor,
                      transform: [{ rotate: `${angleDeg}deg` }],
                    },
                  ]}
                />
              );
            })}

            {/* Interactive Data Nodes */}
            {coords.map((pt) => {
              const isSelected = selectedPoint?.id === pt.id;
              const col = pt.projected ? projectedColor : lineColor;
              return (
                <Pressable
                  key={`node-${pt.id}`}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setSelectedId(pt.id);
                  }}
                  hitSlop={10}
                  style={[
                    styles.nodeTouch,
                    { left: pt.x - 12, top: pt.y - 12 },
                  ]}
                >
                  <View
                    style={[
                      styles.nodeDot,
                      {
                        borderColor: col,
                        backgroundColor: isSelected
                          ? col
                          : pt.projected
                            ? Palette.cream
                            : Palette.surface,
                        transform: [{ scale: isSelected ? 1.28 : 1 }],
                      },
                    ]}
                  />
                </Pressable>
              );
            })}

            {/* X-axis Labels */}
            {coords.map((pt, idx) => {
              if (!labelIndices.has(idx)) return null;
              return (
                <Text
                  key={`xl-${pt.id}`}
                  style={[
                    styles.xTickLabel,
                    {
                      left: Math.max(padLeft - 8, Math.min(chartWidth - 46, pt.x - 22)),
                      top: padTop + plotH + 8,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {pt.label}
                </Text>
              );
            })}
          </>
        )}
      </View>
    </View>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  emptyWrap: {
    paddingVertical: 22,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 12,
    color: Palette.inkSecondary,
    textAlign: 'center',
  },
  tooltipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    backgroundColor: Palette.cream,
    borderRadius: 6,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: Palette.sandLight,
    marginBottom: 10,
  },
  tooltipDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 7,
  },
  tooltipLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.inkSecondary,
  },
  tooltipVal: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.teal,
  },
  tooltipDetail: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.terracottaDark,
  },
  canvas: {
    position: 'relative',
    width: '100%',
  },
  gridLine: {
    position: 'absolute',
    height: 1,
    backgroundColor: Palette.sandLight,
  },
  yTickLabel: {
    position: 'absolute',
    left: 0,
    width: 34,
    fontSize: 10,
    fontWeight: '700',
    color: Palette.inkMuted,
    textAlign: 'right',
  },
  refLine: {
    position: 'absolute',
    height: 0,
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
    opacity: 0.75,
  },
  refPill: {
    position: 'absolute',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  refPillText: {
    fontSize: 9,
    fontWeight: '800',
  },
  dropStem: {
    position: 'absolute',
    width: 2,
    borderRadius: 1,
  },
  segment: {
    position: 'absolute',
  },
  segmentSolid: {
    height: 2.8,
    borderRadius: 2,
  },
  segmentDashed: {
    height: 0,
    borderTopWidth: 2.5,
    borderStyle: 'dashed',
  },
  nodeTouch: {
    position: 'absolute',
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2.5,
  },
  xTickLabel: {
    position: 'absolute',
    width: 44,
    fontSize: 9,
    fontWeight: '700',
    color: Palette.inkMuted,
    textAlign: 'center',
  },
}));
