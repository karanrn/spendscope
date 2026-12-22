import { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native';

import { useTheme } from './theme';

export function Screen({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[{ flex: 1, backgroundColor: t.bg }, style]}>{children}</View>;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[s.card, { backgroundColor: t.card, borderColor: t.border }, style]}>{children}</View>;
}

export function H({ children, size = 18 }: { children: ReactNode; size?: number }) {
  const t = useTheme();
  return <Text style={{ color: t.text, fontSize: size, fontWeight: '600', marginBottom: 8 }}>{children}</Text>;
}

export function P({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: object }) {
  const t = useTheme();
  return <Text style={[{ color: muted ? t.muted : t.text, fontSize: 15, lineHeight: 21 }, style]}>{children}</Text>;
}

export function Button({ title, onPress, kind = 'primary', busy, disabled }: {
  title: string; onPress: () => void; kind?: 'primary' | 'plain' | 'danger'; busy?: boolean; disabled?: boolean;
}) {
  const t = useTheme();
  const primary = kind === 'primary';
  const color = primary ? t.accentText : kind === 'danger' ? t.danger : t.accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [s.button, { backgroundColor: primary ? t.accent : 'transparent', borderColor: primary ? t.accent : t.border,
        opacity: disabled ? 0.5 : pressed ? 0.75 : 1 }]}>
      {busy ? <ActivityIndicator color={color} /> : <Text style={{ color, fontSize: 16, fontWeight: '600' }}>{title}</Text>}
    </Pressable>
  );
}

export function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }}
      style={[s.chip, { borderColor: on ? t.accent : t.border, backgroundColor: on ? t.accent : t.card }]}>
      <Text style={{ color: on ? t.accentText : t.text, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const t = useTheme();
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ color: t.muted, fontSize: 13, marginBottom: 4 }}>{label}</Text>
      <TextInput placeholderTextColor={t.muted} {...rest}
        style={[s.input, { color: t.text, borderColor: t.border, backgroundColor: t.card }, style]} />
    </View>
  );
}

/** A horizontal bar for budgets and Label shares. */
export function Bar({ ratio, color }: { ratio: number; color?: string }) {
  const t = useTheme();
  return (
    <View style={[s.track, { backgroundColor: t.bar }]}>
      <View style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, height: '100%', borderRadius: 4,
        backgroundColor: color ?? t.accent }} />
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 16, marginBottom: 12 },
  button: { borderRadius: 10, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 18, alignItems: 'center', marginVertical: 6 },
  chip: { borderRadius: 16, borderWidth: 1, paddingVertical: 6, paddingHorizontal: 12, marginRight: 8, marginBottom: 8 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 6 },
});
