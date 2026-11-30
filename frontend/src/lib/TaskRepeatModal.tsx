import { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  addDays,
  addWeeks,
  addMonths as dfAddMonths,
  subMonths as dfSubMonths,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  format,
  getDay,
  isBefore,
  isSameDay,
  parseISO,
} from 'date-fns';
import { useTranslation } from 'react-i18next';
import { supabase } from './supabase';
import { currentDateLocale } from '../i18n';
import { colors, radius, spacing } from './theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onCreated: () => void;
  familyId: string;
  /** Date of origin (today / clicked day) — used as anchor for patterns */
  baseDate: string; // yyyy-MM-dd
  /** Existing task title (duplicating/repeating an existing task) or empty to prompt */
  initialTitle: string;
};

type Mode = 'pattern' | 'custom';
type Pattern = 'daily' | 'weekly' | 'monthly';

/**
 * Modal to create a SERIES of tasks:
 *   - Pattern tab: Daily / Weekly (same weekday) / Monthly (same day of month) × N occurrences
 *   - Custom tab: multi-select mini-calendar (also supports 1→1 duplication to another day)
 *
 * All created tasks share a server-generated `series_id` so the user can later
 * delete the entire series at once.
 */
export function TaskRepeatModal({ visible, onClose, onCreated, familyId, baseDate, initialTitle }: Props) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('pattern');
  const [title, setTitle] = useState(initialTitle);
  const [pattern, setPattern] = useState<Pattern>('weekly');
  const [count, setCount] = useState(4);
  const [cursor, setCursor] = useState(parseISO(baseDate));
  const [selected, setSelected] = useState<Set<string>>(new Set([baseDate]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset state whenever the modal reopens with new props.
  const reset = () => {
    setMode('pattern');
    setTitle(initialTitle);
    setPattern('weekly');
    setCount(4);
    setCursor(parseISO(baseDate));
    setSelected(new Set([baseDate]));
    setBusy(false);
    setError(null);
  };

  // Compute the dates produced by the selected pattern.
  const patternDates = useMemo<string[]>(() => {
    const start = parseISO(baseDate);
    const n = Math.max(1, Math.min(365, Math.floor(count) || 0));
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      let d: Date;
      if (pattern === 'daily') d = addDays(start, i);
      else if (pattern === 'weekly') d = addWeeks(start, i);
      else d = dfAddMonths(start, i);
      out.push(format(d, 'yyyy-MM-dd'));
    }
    return out;
  }, [pattern, count, baseDate]);

  const customDates = useMemo<string[]>(() => Array.from(selected).sort(), [selected]);

  const finalDates = mode === 'pattern' ? patternDates : customDates;

  const toggleDate = (ds: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(ds)) next.delete(ds);
      else next.add(ds);
      return next;
    });
  };

  const handleCreate = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(t('tasks.repeat.err_title'));
      return;
    }
    if (finalDates.length === 0) {
      setError(t('tasks.repeat.err_no_dates'));
      return;
    }
    setBusy(true);
    setError(null);
    const { error: rpcErr } = await supabase.rpc('create_task_series', {
      p_family_id: familyId,
      p_title: cleanTitle,
      p_dates: finalDates,
    });
    setBusy(false);
    if (rpcErr) {
      setError(rpcErr.message || 'Error');
      return;
    }
    onCreated();
    reset();
    onClose();
  };

  // Mini-calendar grid
  const monthDays = useMemo(() => {
    const start = startOfMonth(cursor);
    const end = endOfMonth(cursor);
    return eachDayOfInterval({ start, end });
  }, [cursor]);
  const firstOffset = monthDays.length > 0 ? getDay(monthDays[0]) : 0;
  const weekdayLabels = useMemo(() => {
    // Mon..Sun order visually but render Sun-start grid for simplicity (getDay = 0..6 Sun..Sat)
    return ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
  }, []);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>{t('tasks.repeat.title')}</Text>
            <TouchableOpacity onPress={() => { reset(); onClose(); }} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ paddingBottom: 12 }} keyboardShouldPersistTaps="handled">
            {/* Title input */}
            <Text style={styles.label}>{t('tasks.repeat.task_label')}</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={t('tasks.placeholder')}
              placeholderTextColor={colors.textSecondary}
              style={styles.input}
            />

            {/* Mode tabs */}
            <View style={styles.tabs}>
              <TouchableOpacity
                onPress={() => setMode('pattern')}
                style={[styles.tab, mode === 'pattern' && styles.tabActive]}
              >
                <Ionicons name="repeat" size={14} color={mode === 'pattern' ? '#fff' : colors.textSecondary} />
                <Text style={[styles.tabText, mode === 'pattern' && styles.tabTextActive]}>
                  {t('tasks.repeat.tab_pattern')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setMode('custom')}
                style={[styles.tab, mode === 'custom' && styles.tabActive]}
              >
                <Ionicons name="calendar" size={14} color={mode === 'custom' ? '#fff' : colors.textSecondary} />
                <Text style={[styles.tabText, mode === 'custom' && styles.tabTextActive]}>
                  {t('tasks.repeat.tab_custom')}
                </Text>
              </TouchableOpacity>
            </View>

            {mode === 'pattern' ? (
              <View>
                {/* Pattern pick */}
                <Text style={styles.label}>{t('tasks.repeat.pattern_label')}</Text>
                <View style={styles.pillRow}>
                  {(['daily', 'weekly', 'monthly'] as Pattern[]).map((p) => (
                    <TouchableOpacity
                      key={p}
                      onPress={() => setPattern(p)}
                      style={[styles.pill, pattern === p && styles.pillActive]}
                    >
                      <Text style={[styles.pillText, pattern === p && styles.pillTextActive]}>
                        {t(`tasks.repeat.pattern_${p}`)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Count */}
                <Text style={styles.label}>{t('tasks.repeat.count_label')}</Text>
                <View style={styles.pillRow}>
                  {[2, 4, 7, 12].map((n) => (
                    <TouchableOpacity
                      key={n}
                      onPress={() => setCount(n)}
                      style={[styles.pillSm, count === n && styles.pillActive]}
                    >
                      <Text style={[styles.pillText, count === n && styles.pillTextActive]}>{n}</Text>
                    </TouchableOpacity>
                  ))}
                  <TextInput
                    value={String(count)}
                    onChangeText={(s) => {
                      const n = parseInt(s.replace(/[^0-9]/g, ''), 10);
                      setCount(Number.isFinite(n) ? n : 0);
                    }}
                    keyboardType="number-pad"
                    style={styles.countInput}
                    maxLength={3}
                  />
                </View>

                {/* Preview */}
                <View style={styles.preview}>
                  <Text style={styles.previewTitle}>
                    {t('tasks.repeat.preview_pattern', { n: patternDates.length })}
                  </Text>
                  <Text style={styles.previewText} numberOfLines={3}>
                    {patternDates.slice(0, 4).map((d) => format(parseISO(d), 'EEE d MMM', { locale: currentDateLocale() })).join(' · ')}
                    {patternDates.length > 4 ? ` · +${patternDates.length - 4}` : ''}
                  </Text>
                </View>
              </View>
            ) : (
              <View>
                {/* Calendar nav */}
                <View style={styles.calNav}>
                  <TouchableOpacity onPress={() => setCursor(dfSubMonths(cursor, 1))} style={styles.navBtn}>
                    <Ionicons name="chevron-back" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                  <Text style={styles.calMonth}>
                    {format(cursor, 'MMMM yyyy', { locale: currentDateLocale() })}
                  </Text>
                  <TouchableOpacity onPress={() => setCursor(dfAddMonths(cursor, 1))} style={styles.navBtn}>
                    <Ionicons name="chevron-forward" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>

                {/* Weekday headers */}
                <View style={styles.weekRow}>
                  {weekdayLabels.map((w, i) => (
                    <Text key={i} style={styles.weekLabel}>{w}</Text>
                  ))}
                </View>

                {/* Days grid */}
                <View style={styles.gridWrap}>
                  {Array.from({ length: firstOffset }).map((_, i) => (
                    <View key={`pad-${i}`} style={styles.cell} />
                  ))}
                  {monthDays.map((d) => {
                    const ds = format(d, 'yyyy-MM-dd');
                    const picked = selected.has(ds);
                    const isBase = ds === baseDate;
                    const isPast = isBefore(d, parseISO(baseDate)) && !isSameDay(d, parseISO(baseDate));
                    return (
                      <TouchableOpacity
                        key={ds}
                        onPress={() => !isPast && toggleDate(ds)}
                        disabled={isPast}
                        style={[
                          styles.cell,
                          styles.cellDay,
                          picked && styles.cellPicked,
                          isBase && !picked && styles.cellBase,
                          isPast && styles.cellPast,
                        ]}
                      >
                        <Text style={[styles.cellText, picked && styles.cellTextPicked, isPast && styles.cellTextPast]}>
                          {format(d, 'd')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Selected count */}
                <View style={styles.preview}>
                  <Text style={styles.previewTitle}>
                    {t('tasks.repeat.preview_custom', { n: customDates.length })}
                  </Text>
                  <TouchableOpacity onPress={() => setSelected(new Set([baseDate]))}>
                    <Text style={styles.linkText}>{t('tasks.repeat.reset_selection')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {error ? <Text style={styles.error}>{error}</Text> : null}
          </ScrollView>

          {/* Actions */}
          <View style={styles.actions}>
            <TouchableOpacity onPress={() => { reset(); onClose(); }} style={[styles.actionBtn, styles.cancelBtn]}>
              <Text style={styles.cancelText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleCreate}
              disabled={busy || finalDates.length === 0 || !title.trim()}
              style={[styles.actionBtn, styles.confirmBtn, (busy || finalDates.length === 0 || !title.trim()) && { opacity: 0.4 }]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.confirmText}>
                  {t('tasks.repeat.create_btn', { n: finalDates.length })}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    maxHeight: '92%',
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  closeBtn: { padding: 4 },
  label: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 1.2, marginTop: 12, marginBottom: 6 },
  input: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabs: { flexDirection: 'row', backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: 4, marginTop: 14 },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 8, borderRadius: radius.sm, gap: 6 },
  tabActive: { backgroundColor: colors.brand },
  tabText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  tabTextActive: { color: '#fff' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillSm: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    minWidth: 44,
    alignItems: 'center',
  },
  pillActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  pillText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  pillTextActive: { color: '#fff' },
  countInput: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    width: 70,
    textAlign: 'center',
  },
  preview: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: 12, marginTop: 14 },
  previewTitle: { fontSize: 13, fontWeight: '800', color: colors.textPrimary, marginBottom: 4 },
  previewText: { fontSize: 12, color: colors.textSecondary },
  linkText: { fontSize: 12, color: colors.brand, fontWeight: '700', marginTop: 6 },
  // Calendar
  calNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  navBtn: { padding: 8, borderRadius: radius.sm, backgroundColor: colors.surfaceSecondary },
  calMonth: { fontSize: 15, fontWeight: '800', color: colors.textPrimary, textTransform: 'capitalize' },
  weekRow: { flexDirection: 'row', marginTop: 8 },
  weekLabel: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '800', color: colors.textSecondary },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 2 },
  cellDay: { alignItems: 'center', justifyContent: 'center', borderRadius: 18, margin: 2 },
  cellText: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  cellPicked: { backgroundColor: colors.brand },
  cellBase: { borderWidth: 1.5, borderColor: colors.brand },
  cellPast: { opacity: 0.4 },
  cellTextPicked: { color: '#fff', fontWeight: '800' },
  cellTextPast: { color: '#C8C8C8' },
  // Error / Actions
  error: { color: colors.danger, fontSize: 13, marginTop: 10, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  cancelBtn: { backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
  cancelText: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  confirmBtn: { backgroundColor: colors.brand },
  confirmText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
