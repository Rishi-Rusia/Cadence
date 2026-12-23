import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { DayTypeColors, Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import { AppSettings, DailyEntry } from '../types/fitness';
import { DaySummaryView, SaveEntryFn } from '../components/DaySummaryView';
import {
  computeDailyDeficit,
  formatReadableDate,
  getSortedEntries,
} from '../services/storage';

interface HistoryScreenProps {
  entries: Record<string, DailyEntry>;
  settings: AppSettings;
  selectedDateKey: string | null;
  onSelectDate: (dateKey: string | null) => void;
  onSaveEntry: SaveEntryFn;
  onGenerateDaySummary?: (dateKey: string) => Promise<void>;
  generatingSummary?: boolean;
}

type FilterKey = 'all' | 'onPlan' | 'binge' | 'unsynced';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PAGE_SIZE = 25;

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[(m || 1) - 1]} ${y || ''}`.trim();
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  entries,
  settings,
  selectedDateKey,
  onSelectDate,
  onSaveEntry,
  onGenerateDaySummary,
  generatingSummary,
}) => {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const sorted = useMemo(() => getSortedEntries(entries), [entries]);

  const months = useMemo(() => {
    const set = new Set<string>();
    for (const e of sorted) {
      if (e.date && e.date.length >= 7) set.add(e.date.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [sorted]);

  const activeMonth = selectedMonth && months.includes(selectedMonth)
    ? selectedMonth
    : months[0] ?? null;

  const activeMonthIdx = activeMonth ? months.indexOf(activeMonth) : -1;

  const filtered = useMemo(() => {
    let base = sorted;
    if (!showAllMonths && activeMonth && filter === 'all') {
      base = base.filter((e) => e.date.startsWith(activeMonth));
    }
    switch (filter) {
      case 'onPlan':
        return base.filter((e) => e.dayType === 'On Plan' || e.dayType === 'Fast');
      case 'binge':
        return base.filter((e) => e.dayType === 'Binge');
      case 'unsynced':
        return base.filter((e) => e.syncStatus !== 'synced');
      default:
        return base;
    }
  }, [sorted, filter, showAllMonths, activeMonth]);

  const displayed = useMemo(
    () => (showAllMonths || filter !== 'all' ? filtered.slice(0, visibleLimit) : filtered),
    [filtered, showAllMonths, filter, visibleLimit]
  );

  const filters: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'onPlan', label: 'On Plan' },
    { key: 'binge', label: 'Binge' },
    { key: 'unsynced', label: 'Unsynced' },
  ];

  const handleSelectFilter = (next: FilterKey) => {
    Haptics.selectionAsync().catch(() => {});
    setFilter(next);
    setVisibleLimit(PAGE_SIZE);
  };

  const selectedEntry = selectedDateKey ? entries[selectedDateKey] : undefined;
  if (selectedDateKey && selectedEntry) {
    return (
      <DaySummaryView
        entry={selectedEntry}
        settings={settings}
        onBack={() => onSelectDate(null)}
        onSaveEntry={onSaveEntry}
        onGenerateDaySummary={onGenerateDaySummary}
        generatingSummary={generatingSummary}
      />
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Clean wrapped filter pills (no clipping or awkward scroll bar) */}
      <View style={styles.filterRow}>
        {filters.map((f) => {
          const active = filter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => handleSelectFilter(f.key)}
              style={[styles.filterPill, active && styles.filterPillActive]}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Quiet Month Stepper (only when browsing All) */}
      {filter === 'all' && months.length > 0 && (
        <View style={styles.monthBar}>
          <Pressable
            disabled={showAllMonths || activeMonthIdx >= months.length - 1}
            onPress={() => {
              if (activeMonthIdx < months.length - 1) {
                Haptics.selectionAsync().catch(() => {});
                setSelectedMonth(months[activeMonthIdx + 1]);
              }
            }}
            hitSlop={HIT_SLOP.sm}
            style={[
              styles.monthArrow,
              (showAllMonths || activeMonthIdx >= months.length - 1) && { opacity: 0.3 },
            ]}
          >
            <Ionicons name="chevron-back" size={16} color={Palette.teal} />
          </Pressable>

          <View style={styles.monthCenter}>
            <Text style={styles.monthTitle}>
              {showAllMonths ? `All (${sorted.length})` : `${formatMonthLabel(activeMonth!)} · ${filtered.length}d`}
            </Text>
          </View>

          <Pressable
            disabled={showAllMonths || activeMonthIdx <= 0}
            onPress={() => {
              if (activeMonthIdx > 0) {
                Haptics.selectionAsync().catch(() => {});
                setSelectedMonth(months[activeMonthIdx - 1]);
              }
            }}
            hitSlop={HIT_SLOP.sm}
            style={[
              styles.monthArrow,
              (showAllMonths || activeMonthIdx <= 0) && { opacity: 0.3 },
            ]}
          >
            <Ionicons name="chevron-forward" size={16} color={Palette.teal} />
          </Pressable>

          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setShowAllMonths((v) => !v);
              setVisibleLimit(PAGE_SIZE);
            }}
            hitSlop={HIT_SLOP.sm}
            style={styles.allToggle}
          >
            <Text style={styles.allToggleText}>
              {showAllMonths ? 'By month' : 'All'}
            </Text>
          </Pressable>
        </View>
      )}

      {displayed.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="calendar-outline" size={28} color={Palette.inkMuted} />
          <Text style={styles.emptyTitle}>No entries here</Text>
          <Text style={styles.emptySub}>
            {filter === 'all'
              ? 'Complete a check-in to start building your log.'
              : 'No logged days match this filter.'}
          </Text>
        </View>
      ) : (
        <View style={styles.listCard}>
          {displayed.map((entry, idx) => {
            const deficit = computeDailyDeficit(entry, settings);
            const dtStyle = entry.dayType ? DayTypeColors[entry.dayType] : undefined;
            const summaryParts: string[] = [];
            if (entry.weight != null) summaryParts.push(`${entry.weight.toFixed(1)} kg`);
            if (entry.calories != null) summaryParts.push(`${entry.calories.toLocaleString()} kcal`);
            if (entry.steps != null && entry.steps > 0) {
              summaryParts.push(
                entry.steps >= 1000 ? `${(entry.steps / 1000).toFixed(1)}k steps` : `${entry.steps} steps`
              );
            }
            const studyMins =
              typeof entry.studyMinutes === 'number'
                ? entry.studyMinutes
                : typeof entry.focusHours === 'number' && entry.focusHours > 0
                  ? Math.round(entry.focusHours * 60)
                  : 0;
            if (studyMins > 0) summaryParts.push(`${studyMins}m study`);
            if (summaryParts.length === 0 && entry.workout) summaryParts.push(entry.workout);

            return (
              <React.Fragment key={entry.date}>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onSelectDate(entry.date);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { backgroundColor: Palette.surfaceAlt },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.rowTop}>
                      <Text style={styles.rowDate} numberOfLines={1}>
                        {formatReadableDate(entry.date)}
                      </Text>
                      {entry.syncStatus !== 'synced' && (
                        <View style={styles.unsyncedDot} />
                      )}
                    </View>
                    <Text style={styles.rowMetrics} numberOfLines={1}>
                      {summaryParts.length > 0 ? summaryParts.join(' · ') : 'Logged'}
                    </Text>
                  </View>

                  <View style={styles.rowRight}>
                    {entry.dayType && dtStyle ? (
                      <Text style={[styles.dtLabel, { color: dtStyle.fg }]} numberOfLines={1}>
                        {entry.dayType}
                      </Text>
                    ) : deficit !== null ? (
                      <Text
                        style={[
                          styles.dtLabel,
                          { color: deficit >= 0 ? Palette.sage : Palette.crimson },
                        ]}
                      >
                        {deficit >= 0 ? `+${deficit}` : `${deficit}`}
                      </Text>
                    ) : null}
                    <Ionicons name="chevron-forward" size={15} color={Palette.inkMuted} />
                  </View>
                </Pressable>
                {idx < displayed.length - 1 && <View style={styles.divider} />}
              </React.Fragment>
            );
          })}
        </View>
      )}

      {filtered.length > displayed.length && (
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setVisibleLimit((n) => n + PAGE_SIZE);
          }}
          style={({ pressed }) => [styles.moreBtn, pressed && { opacity: 0.75 }]}
        >
          <Text style={styles.moreBtnText}>
            Show more ({filtered.length - displayed.length} left)
          </Text>
        </Pressable>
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
    paddingBottom: 38,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 14,
  },
  filterPill: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  filterPillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.inkSecondary,
  },
  filterTextActive: {
    color: Palette.cream,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginBottom: 14,
    gap: 4,
  },
  monthArrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCenter: {
    flex: 1,
    alignItems: 'center',
  },
  monthTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Palette.teal,
    ...Type.tabular,
  },
  allToggle: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surfaceAlt,
  },
  allToggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.tealMid,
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
    fontSize: 15,
    fontWeight: '700',
    color: Palette.teal,
    marginTop: 8,
  },
  emptySub: {
    fontSize: 12.5,
    color: Palette.inkMuted,
    textAlign: 'center',
    marginTop: 4,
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
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowDate: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.ink,
  },
  unsyncedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Palette.amber,
  },
  rowMetrics: {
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
  dtLabel: {
    fontSize: 11,
    fontWeight: '700',
    ...Type.tabular,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 14,
  },
  moreBtn: {
    marginTop: 12,
    paddingVertical: 11,
    borderRadius: Radius.md,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    alignItems: 'center',
  },
  moreBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Palette.tealMid,
    ...Type.tabular,
  },
}));
