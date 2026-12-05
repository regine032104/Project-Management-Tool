import Ionicons from '@expo/vector-icons/Ionicons';
import { radius, space, type } from '@cohivra/shared';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { OptionSheet } from './Board';
import { selectionHaptic, useColors } from './ui';

export function FilterBar({ children, active, onClear }: { children: ReactNode; active: boolean; onClear: () => void }) {
  const c = useColors();
  return (
    <View style={styles.bar}>
      {children}
      {active && (
        <Pressable accessibilityRole="button" onPress={() => { selectionHaptic(); onClear(); }} style={styles.pill}>
          <Text style={{ color: c.accent, fontWeight: '600', fontSize: type.body }}>Clear filters</Text>
        </Pressable>
      )}
    </View>
  );
}

/** A pill that opens a list of choices. The first choice means "no filter", and the pill is tinted otherwise. */
export function Filter<V extends string>({ label, value, options, onChange, plain }: { label: string; value: V; options: readonly { id: V; label: string }[]; onChange: (v: V) => void; plain?: boolean }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const active = !plain && value !== options[0]?.id;
  const shown = options.find((o) => o.id === value)?.label ?? label;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} onPress={() => { selectionHaptic(); setOpen(true); }}
        style={({ pressed }) => [styles.pill, { backgroundColor: active ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 }]}>
        <Text numberOfLines={1} style={{ color: active ? c.accent : c.ink, fontWeight: active ? '600' : '400', fontSize: type.body, flexShrink: 1 }}>{shown}</Text>
        <Ionicons name="chevron-down" size={14} color={active ? c.accent : c.muted} />
      </Pressable>
      {open && <OptionSheet title={label} selected={value} options={options} onPick={onChange} onClose={() => setOpen(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pill: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, maxWidth: '100%', minHeight: 40, borderRadius: radius.pill, paddingHorizontal: space.lg },
});
