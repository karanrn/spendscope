import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { MISSING_LABELS, isoDate, parseAmount } from '../../core/parsing';
import {
  addExpense, allTags, deleteExpense, getExpense, itemSuggestions, labelChoices, setTag, tagsOf, updateExpense,
} from '../../db/db';
import { dayName, today } from '../../ui/format';
import { Button, Chip, Field, P, Screen } from '../../ui/kit';
import { useData, useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';

const shiftDay = (iso: string, by: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
};

export default function ExpenseEditor() {
  const t = useTheme();
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const isNew = uid === 'new';
  const { preset, changed, syncNow } = useStore();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [item, setItem] = useState('');
  const [label, setLabel] = useState('');
  const [newTag, setNewTag] = useState('');
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const labels = useData(labelChoices, [], [] as string[]);
  const suggestions = useData(() => itemSuggestions(item), [item], []);
  const tags = useData(() => (isNew ? Promise.resolve([]) : tagsOf(uid)), [uid], [] as string[]);
  const knownTags = useData(allTags, [], [] as string[]);

  useEffect(() => {
    if (isNew) return;
    getExpense(uid).then((e) => {
      if (!e) return;
      setAmount(String(e.amount));
      setDate(e.date);
      setItem(e.description ?? '');
      setLabel(MISSING_LABELS.includes(e.category) ? '' : e.category);
      setSynced(e.sync_state === 'synced' && !!e.row_key);
    });
  }, [uid, isNew]);

  const save = async () => {
    const value = parseAmount(amount, preset.currencySymbol, preset.decimalSeparator, preset.currencyCode);
    const [y, m, d] = date.split('-').map(Number);
    if (value === null || value === 0) return setError('Enter an amount.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isoDate(y, m, d)) return setError('Enter the date as YYYY-MM-DD.');
    const draft = { date, amount: value, description: item, category: label };
    if (isNew) await addExpense(draft);
    else await updateExpense(uid, draft);
    changed();
    router.back();
  };

  const remove = () => Alert.alert('Delete this expense?', synced ? 'It is also removed from your Sheet at the next sync.' : undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { await deleteExpense(uid); changed(); router.back(); } },
  ]);

  const toggleTag = async (tag: string, on: boolean) => {
    await setTag(uid, tag, on);
    setNewTag('');
    changed();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'Add expense' : 'Edit expense' }} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
          <Field label={`Amount (${preset.currencySymbol})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad"
            autoFocus={isNew} style={{ fontSize: 28, fontWeight: '600' }} placeholder="0" />

          <Field label={`Date · ${/^\d{4}-\d{2}-\d{2}$/.test(date) ? dayName(preset, date) : 'YYYY-MM-DD'}`} value={date} onChangeText={setDate}
            autoCapitalize="none" placeholder="YYYY-MM-DD" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: -6, marginBottom: 8 }}>
            <Chip label="Today" on={date === today()} onPress={() => setDate(today())} />
            <Chip label="Yesterday" on={date === shiftDay(today(), -1)} onPress={() => setDate(shiftDay(today(), -1))} />
            <Chip label="−1 day" onPress={() => setDate(shiftDay(date, -1))} />
            <Chip label="+1 day" onPress={() => setDate(shiftDay(date, 1))} />
          </View>

          <Field label="Item" value={item} onChangeText={setItem} placeholder="What was it?" />
          {suggestions.filter((s) => s.description.toLowerCase() !== item.trim().toLowerCase()).length > 0 && (
            <View style={{ marginTop: -8, marginBottom: 12 }}>
              {suggestions.map((s) => (
                <Pressable key={s.description} onPress={() => { setItem(s.description); if (!label && !MISSING_LABELS.includes(s.category)) setLabel(s.category); }}
                  style={{ paddingVertical: 8 }}>
                  <Text style={{ color: t.accent }}>{s.description} <Text style={{ color: t.muted }}>· {s.category}</Text></Text>
                </Pressable>
              ))}
            </View>
          )}

          <Text style={{ color: t.muted, fontSize: 13, marginBottom: 6 }}>Label</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {labels.map((l) => <Chip key={l} label={l} on={l.toLowerCase() === label.toLowerCase()} onPress={() => setLabel(l.toLowerCase() === label.toLowerCase() ? '' : l)} />)}
          </View>
          <Field label="Or a new Label" value={labels.some((l) => l.toLowerCase() === label.toLowerCase()) ? '' : label} onChangeText={setLabel}
            placeholder="Added to the Sheet’s dropdown when it syncs" />

          {!isNew && (
            <View style={{ marginBottom: 12 }}>
              <Text style={{ color: t.muted, fontSize: 13, marginBottom: 6 }}>Additional labels</Text>
              {synced ? (
                <>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    {[...new Set([...tags, ...knownTags])].map((g) => (
                      <Chip key={g} label={`#${g}`} on={tags.some((x) => x.toLowerCase() === g.toLowerCase())}
                        onPress={() => toggleTag(g, !tags.some((x) => x.toLowerCase() === g.toLowerCase()))} />
                    ))}
                  </View>
                  <Field label="New additional label" value={newTag} onChangeText={setNewTag} onSubmitEditing={() => toggleTag(newTag, true)}
                    returnKeyType="done" placeholder="trip-goa" />
                </>
              ) : <P muted>Available once this expense has synced to your Sheet.</P>}
            </View>
          )}

          {error && <P style={{ color: t.danger, marginBottom: 8 }}>{error}</P>}
          <Button title={isNew ? 'Add' : 'Save'} onPress={save} />
          {isNew && <Button kind="plain" title="Add and sync now" onPress={async () => { await save(); syncNow('manual'); }} />}
          {!isNew && <Button kind="danger" title="Delete" onPress={remove} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
