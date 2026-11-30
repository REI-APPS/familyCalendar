import { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { supabase } from './supabase';
import { useFamily } from '../contexts/FamilyContext';
import { useConfirm } from './ConfirmProvider';
import { colors, radius, spacing } from './theme';
import { TaskRepeatModal } from './TaskRepeatModal';

type Props = {
  /** ISO date string yyyy-MM-dd */
  date: string;
  compact?: boolean;
};

/**
 * Lista + adicionar tarefas esporádicas para um dia específico.
 * Reutilizada nas vistas Today, Week e Month (popup).
 *
 * Suporte a SÉRIES de tarefas:
 *   - Botão ↻ em cada tarefa abre modal para duplicar/repetir
 *     (padrões rápidos ou escolha manual de várias datas).
 *   - Tarefas que pertencem a uma série (series_id != null) mostram ícone
 *     de "link" e, ao apagar, perguntam se é só esta ou toda a série.
 */
export function DayTasks({ date, compact = false }: Props) {
  const { t } = useTranslation();
  const { family, tasks, refresh } = useFamily();
  const confirm = useConfirm();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [repeatTitle, setRepeatTitle] = useState('');

  const dayTasks = tasks.filter((tk) => tk.entry_date === date);

  const addTask = async () => {
    if (!family || !input.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('tasks').insert({
      family_id: family.id,
      entry_date: date,
      title: input.trim(),
    });
    setBusy(false);
    if (error) return;
    setInput('');
    refresh();
  };

  const toggleDone = async (id: string, current: boolean) => {
    await supabase.from('tasks').update({ done: !current }).eq('id', id);
    refresh();
  };

  // Delete a task — if it belongs to a series, ask whether to delete only
  // this occurrence or the entire series.
  const removeTask = (id: string, title: string, seriesId: string | null) => {
    if (seriesId) {
      // 3-option confirm: delete this occurrence / delete whole series / cancel
      confirm({
        title: t('tasks.delete_series_title'),
        message: t('tasks.delete_series_msg', { title }),
        confirmLabel: t('tasks.delete_series_this'),
        cancelLabel: t('common.cancel'),
        destructive: true,
        extraLabel: t('tasks.delete_series_all'),
        extraDestructive: true,
        onExtra: async () => {
          await supabase.rpc('delete_task_series', { p_series_id: seriesId });
          refresh();
        },
        onConfirm: async () => {
          await supabase.rpc('delete_task', { task_id_to_delete: id });
          refresh();
        },
      });
    } else {
      confirm({
        title: t('tasks.delete_title'),
        message: t('tasks.delete_msg', { title }),
        confirmLabel: t('common.delete'),
        cancelLabel: t('common.cancel'),
        destructive: true,
        onConfirm: async () => {
          await supabase.rpc('delete_task', { task_id_to_delete: id });
          refresh();
        },
      });
    }
  };

  const openRepeat = (preTitle: string) => {
    setRepeatTitle(preTitle);
    setRepeatOpen(true);
  };

  if (!family) return null;

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      {!compact && <Text style={styles.header}>{t('tasks.header')}</Text>}
      {dayTasks.length === 0 ? (
        <Text style={styles.empty}>{t('tasks.empty')}</Text>
      ) : (
        dayTasks.map((tk) => (
          <View key={tk.id} style={styles.row}>
            <TouchableOpacity onPress={() => toggleDone(tk.id, tk.done)} style={styles.checkBox}>
              <Ionicons
                name={tk.done ? 'checkmark-circle' : 'ellipse-outline'}
                size={20}
                color={tk.done ? colors.brand : colors.textSecondary}
              />
            </TouchableOpacity>
            <View style={styles.titleWrap}>
              <Text style={[styles.title, tk.done && styles.titleDone]} numberOfLines={2}>
                {tk.title}
              </Text>
              {tk.series_id ? (
                <View style={styles.seriesBadge}>
                  <Ionicons name="repeat" size={10} color={colors.brand} />
                </View>
              ) : null}
            </View>
            <TouchableOpacity
              onPress={() => openRepeat(tk.title)}
              style={styles.repeatBtn}
              accessibilityLabel={t('tasks.repeat.title')}
            >
              <Ionicons name="repeat-outline" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => removeTask(tk.id, tk.title, tk.series_id)}
              style={styles.deleteBtn}
            >
              <Ionicons name="close" size={16} color={colors.danger} />
            </TouchableOpacity>
          </View>
        ))
      )}
      <View style={styles.inputRow}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={t('tasks.placeholder')}
          placeholderTextColor={colors.textSecondary}
          style={styles.input}
          onSubmitEditing={addTask}
          returnKeyType="done"
        />
        {input.trim().length > 0 ? (
          <TouchableOpacity
            onPress={() => openRepeat(input.trim())}
            style={styles.addRepeatBtn}
            accessibilityLabel={t('tasks.repeat.title')}
          >
            <Ionicons name="repeat" size={18} color="#fff" />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity onPress={addTask} disabled={busy || !input.trim()} style={[styles.addBtn, (!input.trim() || busy) && { opacity: 0.4 }]}>
          <Ionicons name="add" size={18} color="#fff" />
        </TouchableOpacity>
      </View>

      <TaskRepeatModal
        visible={repeatOpen}
        onClose={() => setRepeatOpen(false)}
        onCreated={() => { setInput(''); refresh(); }}
        familyId={family.id}
        baseDate={date}
        initialTitle={repeatTitle}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  wrapCompact: { padding: spacing.sm, marginTop: 4 },
  header: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 1.2, marginBottom: 8 },
  empty: { color: colors.textSecondary, fontSize: 12, fontStyle: 'italic', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, gap: 4 },
  checkBox: { padding: 2 },
  titleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flex: 1, color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  titleDone: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  seriesBadge: {
    backgroundColor: '#FFE1E7',
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatBtn: { padding: 6 },
  deleteBtn: { padding: 6 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  input: {
    flex: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  addBtn: {
    backgroundColor: colors.brand,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRepeatBtn: {
    backgroundColor: colors.textSecondary,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
