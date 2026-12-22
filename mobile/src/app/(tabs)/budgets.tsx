import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { budgetsFor } from '../../core/budgets';
import { parseAmount } from '../../core/parsing';
import { labelChoices, listBudgets, setBudget, spendByLabel } from '../../db/db';
import { money, monthName, thisMonth } from '../../ui/format';
import { Bar, Button, Card, Chip, Field, H, P, Screen } from '../../ui/kit';
import { useData, useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';

export default function Budgets() {
  const t = useTheme();
  const { preset, changed } = useStore();
  const month = thisMonth();
  const budgets = useData(listBudgets, [], []);
  const labels = useData(labelChoices, [], [] as string[]);
  const spent = useData(() => spendByLabel(month), [month], new Map<string, number>());
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [onlyThisMonth, setOnly] = useState(false);
  const eff = budgetsFor(budgets, month);
  const spentOf = (l: string) => [...spent].filter(([k]) => k.toLowerCase() === l.toLowerCase()).reduce((a, [, v]) => a + v, 0);

  const save = async () => {
    const value = parseAmount(amount, preset.currencySymbol, preset.decimalSeparator, preset.currencyCode);
    if (!label.trim() || !value || value <= 0) return;
    await setBudget(label, onlyThisMonth ? month : '', value);
    setAmount('');
    changed();
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Card>
          <H>{monthName(preset, month)}</H>
          {eff.size === 0 && <P muted>No budgets yet. Set one below; it applies to every month unless you pick “this month only”.</P>}
          {[...eff.values()].map((b) => {
            const s = spentOf(b.label);
            return (
              <View key={b.label} style={{ marginBottom: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <P>{b.label}{b.only ? ' (this month)' : ''}</P>
                  <P muted>{money(preset, s)} / {money(preset, b.amount)}</P>
                </View>
                <Bar ratio={s / b.amount} color={s > b.amount ? t.danger : t.ok} />
              </View>
            );
          })}
        </Card>

        <Card>
          <H>Set a budget</H>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
            {labels.map((l) => <Chip key={l} label={l} on={l.toLowerCase() === label.toLowerCase()} onPress={() => setLabel(l)} />)}
          </View>
          <Field label="Label" value={label} onChangeText={setLabel} placeholder="Food" />
          <Field label={`Monthly amount (${preset.currencySymbol})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', marginBottom: 6 }}>
            <Chip label="Every month" on={!onlyThisMonth} onPress={() => setOnly(false)} />
            <Chip label={`${monthName(preset, month, true)} only`} on={onlyThisMonth} onPress={() => setOnly(true)} />
          </View>
          <Button title="Save budget" onPress={save} disabled={!label.trim() || !amount.trim()} />
        </Card>

        {budgets.length > 0 && (
          <Card>
            <H>All budgets</H>
            {budgets.map((b) => (
              <View key={`${b.label}|${b.month}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
                <Text style={{ color: t.text, flex: 1 }}>{b.label} · {b.month ? monthName(preset, b.month, true) : 'every month'}</Text>
                <Text style={{ color: t.muted, marginRight: 12 }}>{money(preset, b.amount)}</Text>
                <Pressable accessibilityLabel={`Remove ${b.label} budget`} hitSlop={10}
                  onPress={async () => { await setBudget(b.label, b.month, null); changed(); }}>
                  <Text style={{ color: t.danger }}>Remove</Text>
                </Pressable>
              </View>
            ))}
          </Card>
        )}
        <P muted>Budgets sync to your other devices through a hidden “_spendscope” tab in your newest workbook.</P>
      </ScrollView>
    </Screen>
  );
}
