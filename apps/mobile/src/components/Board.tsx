import Ionicons from '@expo/vector-icons/Ionicons';
import { groupColors, radius, space, statusColors, STATUSES, type GroupColor, type Task } from '@cohivra/shared';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Group, selectionHaptic, T, useColors } from './ui';

export interface LabelColors { bg: string; ink: string }
export interface Option<V extends string> { id: V; label: string; colors?: LabelColors }

/** A solid colored value. When it can be changed it is also the button that changes it. */
export function Pill({ label, colors, onPress, accessibilityLabel }: { label: string; colors: LabelColors; onPress?: () => void; accessibilityLabel?: string }) {
  const body = <Text numberOfLines={1} style={[styles.pillText, { color: colors.ink }]}>{label}</Text>;
  if (!onPress) return <View style={[styles.pill, { backgroundColor: colors.bg }]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} hitSlop={6} onPress={() => { selectionHaptic(); onPress(); }}
      style={({ pressed }) => [styles.pill, { backgroundColor: colors.bg, opacity: pressed ? 0.6 : 1 }]}>
      {body}
    </Pressable>
  );
}

/** Bottom sheet of choices, colored where the value has a color. Rendered only while open. */
export function OptionSheet<V extends string>({ title, options, selected, onPick, onClose }: { title: string; options: readonly Option<V>[]; selected?: V; onPick: (id: V) => void; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" style={styles.backdrop} onPress={onClose} />
      <Animated.View entering={SlideInDown.duration(260)} style={[styles.sheet, { backgroundColor: c.surface, paddingBottom: insets.bottom + space.lg }]}>
        <T bold size="lead" style={{ textAlign: 'center' }}>{title}</T>
        <ScrollView style={{ maxHeight: height * 0.6 }} contentContainerStyle={{ gap: space.sm }}>
          {options.map((o) => {
            const colors = o.colors ?? (o.id === selected ? { bg: c.accent, ink: c.accentInk } : { bg: c.sunken, ink: c.ink });
            return (
              <Pressable key={o.id} accessibilityRole="button" accessibilityState={{ selected: o.id === selected }} onPress={() => { selectionHaptic(); onPick(o.id); onClose(); }}
                style={({ pressed }) => [styles.option, { backgroundColor: colors.bg, opacity: pressed ? 0.7 : 1 }]}>
                <Text numberOfLines={2} style={[styles.optionText, { color: colors.ink }]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

/** A collapsible, color-coded board group. */
export function BoardSection({ title, color, count, closed, children, footer }: { title: string; color: GroupColor; count: string; closed?: boolean; children: ReactNode; footer?: ReactNode }) {
  const [open, setOpen] = useState(!closed);
  const tint = groupColors[color];
  return (
    <View style={{ gap: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => { selectionHaptic(); setOpen(!open); }} style={styles.heading}>
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={18} color={tint} />
        <Text style={[styles.title, { color: tint }]}>{title}</Text>
        <T tone="muted" size="caption">{count}</T>
      </Pressable>
      {open && <Group edge={tint}>{children}</Group>}
      {open && footer}
    </View>
  );
}

/** How a group's items are spread across statuses. */
export function StatusBar({ tasks }: { tasks: Task[] }) {
  const c = useColors();
  const parts = STATUSES.map((s) => ({ ...s, count: tasks.filter((t) => t.status === s.id).length })).filter((s) => s.count);
  if (!parts.length) return null;
  return (
    <View accessible accessibilityLabel={parts.map((p) => `${p.label} ${p.count}`).join(', ')} style={[styles.bar, { backgroundColor: c.sunken }]}>
      {parts.map((p) => <View key={p.id} style={{ flex: p.count, backgroundColor: statusColors[p.id].bg }} />)}
    </View>
  );
}

/** The "add" line at the foot of a group: type a name and press Done. */
export function AddLine({ label, onAdd }: { label: string; onAdd: (title: string) => Promise<boolean> }) {
  const c = useColors();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!title.trim() || busy) return;
    setBusy(true);
    if (await onAdd(title.trim())) setTitle('');
    setBusy(false);
  }
  return (
    <View style={styles.addLine}>
      <Ionicons name="add" size={20} color={c.muted} />
      <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={c.muted} selectionColor={c.accent} value={title} onChangeText={setTitle}
        returnKeyType="done" onSubmitEditing={() => void add()} style={[styles.addInput, { color: c.ink }]} />
      {!!title.trim() && <Pill label="Add" colors={{ bg: c.accent, ink: c.accentInk }} onPress={() => void add()} />}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { minWidth: 92, maxWidth: 120, minHeight: 30, borderRadius: radius.sm, paddingHorizontal: space.sm, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: 12, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: space.sm, padding: space.lg, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  option: { minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  optionText: { fontSize: 16, fontWeight: '700' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, marginTop: space.sm },
  title: { fontSize: 18, fontWeight: '700' },
  bar: { flexDirection: 'row', height: 8, borderRadius: radius.pill, overflow: 'hidden', marginHorizontal: space.sm },
  addLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52, paddingHorizontal: space.md },
  addInput: { flex: 1, fontSize: 16, paddingVertical: space.sm },
});
