import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';

import { MISSING_LABELS } from '../../core/parsing';
import { allTags, findExpenses, labelChoices, listMonths } from '../../db/db';
import { dayName, money, monthName } from '../../ui/format';
import { Chip, Screen } from '../../ui/kit';
import { useData, useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';

export default function Transactions() {
  const t = useTheme();
  const params = useLocalSearchParams<{ month?: string; label?: string }>();
  const { preset, syncing, syncNow } = useStore();
  const [month, setMonth] = useState<string | undefined>(params.month);
  const [label, setLabel] = useState<string | undefined>(params.label);
  const [unlabeled, setUnlabeled] = useState(false);
  const [tag, setTag] = useState<string | undefined>();
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (params.month) setMonth(params.month);
    if (params.label) {
      const missing = MISSING_LABELS.includes(params.label);
      setUnlabeled(missing);
      setLabel(missing ? undefined : params.label);
    }
  }, [params.month, params.label]);

  const rows = useData(() => findExpenses({ month, label, unlabeled, tag, search }), [month, label, unlabeled, tag, search], []);
  const months = useData(listMonths, [], [] as string[]);
  const labels = useData(labelChoices, [], [] as string[]);
  const tags = useData(allTags, [], [] as string[]);
  const total = rows.reduce((a, r) => a + r.amount, 0);

  return (
    <Screen>
      <View style={{ padding: 12, paddingBottom: 0 }}>
        <TextInput value={search} onChangeText={setSearch} placeholder="Search Items and Labels" placeholderTextColor={t.muted}
          style={{ borderWidth: 1, borderColor: t.border, borderRadius: 8, padding: 10, color: t.text, backgroundColor: t.card, marginBottom: 8 }} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Chip label="All months" on={!month} onPress={() => setMonth(undefined)} />
          {months.slice(0, 24).map((m) => <Chip key={m} label={monthName(preset, m, true)} on={m === month} onPress={() => setMonth(m)} />)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Chip label="Unlabeled" on={unlabeled} onPress={() => { setUnlabeled(!unlabeled); setLabel(undefined); }} />
          {labels.map((l) => <Chip key={l} label={l} on={l === label} onPress={() => { setLabel(l === label ? undefined : l); setUnlabeled(false); }} />)}
          {tags.map((g) => <Chip key={`#${g}`} label={`#${g}`} on={g === tag} onPress={() => setTag(g === tag ? undefined : g)} />)}
        </ScrollView>
        <Text style={{ color: t.muted, marginVertical: 6 }}>{rows.length} expenses · {money(preset, total)}</Text>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.uid}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={() => syncNow('pull')} />}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: '/expense/[uid]', params: { uid: item.uid } })}
            style={{ flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={1}>{item.description || '—'}</Text>
              <Text style={{ color: MISSING_LABELS.includes(item.category) ? t.warn : t.muted, fontSize: 13 }}>
                {dayName(preset, item.date)} · {MISSING_LABELS.includes(item.category) ? 'Unlabeled' : item.category}
                {item.sync_state !== 'synced' ? ' · not synced yet' : ''}
              </Text>
            </View>
            <Text style={{ color: t.text, fontSize: 16, fontVariant: ['tabular-nums'] }}>{money(preset, item.amount, { cents: item.amount % 1 !== 0 })}</Text>
          </Pressable>
        )}
        ListEmptyComponent={<Text style={{ color: t.muted, textAlign: 'center', marginTop: 40 }}>Nothing matches.</Text>}
      />
    </Screen>
  );
}
