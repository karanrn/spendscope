import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { budgetStatus } from '../../core/budgets';
import { listBudgets, monthTotals, pendingCount, spendByLabel } from '../../db/db';
import { money, monthName, shiftMonth, thisMonth } from '../../ui/format';
import { Bar, Card, H, P, Screen } from '../../ui/kit';
import { useData, useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';

export default function Overview() {
  const t = useTheme();
  const { preset, syncing, syncError, syncNow } = useStore();
  const [month, setMonth] = useState(thisMonth());
  const byLabel = useData(() => spendByLabel(month), [month], new Map<string, number>());
  const trend = useData(() => monthTotals(24), [], [] as { month: string; total: number }[]);
  const budgets = useData(listBudgets, [], []);
  const pending = useData(pendingCount, [], 0);

  const total = [...byLabel.values()].reduce((a, b) => a + b, 0);
  const prev = trend.find((r) => r.month === shiftMonth(month, -1))?.total ?? 0;
  const status = budgetStatus(budgets, byLabel, month);
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(month, i - 11));
  const peak = Math.max(1, ...months.map((m) => trend.find((r) => r.month === m)?.total ?? 0));
  const fmt = (n: number) => money(preset, n);

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 96 }}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={() => syncNow('pull')} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <Pressable onPress={() => setMonth(shiftMonth(month, -1))} hitSlop={12}><Text style={{ color: t.accent, fontSize: 22 }}>‹</Text></Pressable>
          <Text style={{ color: t.text, fontSize: 18, fontWeight: '600' }}>{monthName(preset, month)}</Text>
          <Pressable onPress={() => setMonth(shiftMonth(month, 1))} hitSlop={12} disabled={month >= thisMonth()}>
            <Text style={{ color: month >= thisMonth() ? t.border : t.accent, fontSize: 22 }}>›</Text>
          </Pressable>
        </View>

        {(syncError || pending > 0) && (
          <Card style={{ borderColor: syncError ? t.danger : t.border }}>
            {syncError ? <P style={{ color: t.danger }}>Sync failed: {syncError}</P> : null}
            {pending > 0 ? <P muted>{pending} change{pending > 1 ? 's' : ''} waiting to go to your Sheet. Pull down to sync.</P> : null}
          </Card>
        )}

        <Card>
          <P muted>Spent</P>
          <Text style={{ color: t.text, fontSize: 32, fontWeight: '700' }}>{fmt(total)}</Text>
          {prev > 0 && (
            <P muted>{total >= prev ? '▲' : '▼'} {fmt(Math.abs(total - prev))} vs {monthName(preset, shiftMonth(month, -1), true)}</P>
          )}
        </Card>

        {status.rows.length > 0 && (
          <Card>
            <H>Budgets</H>
            {status.rows.map((b) => (
              <View key={b.label} style={{ marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <P>{b.label}</P>
                  <P muted>{fmt(b.spent)} / {fmt(b.amount)}</P>
                </View>
                <Bar ratio={b.ratio} color={b.ratio > 1 ? t.danger : b.ratio > 0.85 ? t.warn : t.ok} />
              </View>
            ))}
          </Card>
        )}

        <Card>
          <H>By Label</H>
          {byLabel.size === 0 && <P muted>No expenses this month.</P>}
          {[...byLabel].map(([label, amount]) => (
            <Pressable key={label} onPress={() => router.push({ pathname: '/transactions', params: { month, label } })} style={{ marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <P>{label === 'Uncategorized' || label === '' ? 'Unlabeled' : label}</P>
                <P muted>{fmt(amount)}</P>
              </View>
              <Bar ratio={amount / Math.max(total, 1)} />
            </Pressable>
          ))}
        </Card>

        <Card>
          <H>Last 12 months</H>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120 }}>
            {months.map((m) => {
              const v = trend.find((r) => r.month === m)?.total ?? 0;
              return (
                <Pressable key={m} onPress={() => setMonth(m)} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}
                  accessibilityLabel={`${monthName(preset, m)}: ${fmt(v)}`}>
                  <View style={{ width: '60%', height: `${(v / peak) * 85}%`, minHeight: v ? 2 : 0, borderRadius: 3,
                    backgroundColor: m === month ? t.accent : t.bar }} />
                  <Text style={{ color: t.muted, fontSize: 9, marginTop: 4 }}>{monthName(preset, m, true).slice(0, 3)}</Text>
                </Pressable>
              );
            })}
          </View>
        </Card>
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel="Add expense" onPress={() => router.push('/expense/new')}
        style={{ position: 'absolute', right: 20, bottom: 24, width: 60, height: 60, borderRadius: 30, backgroundColor: t.accent,
          alignItems: 'center', justifyContent: 'center', elevation: 4 }}>
        <Text style={{ color: t.accentText, fontSize: 30, marginTop: -2 }}>+</Text>
      </Pressable>
    </Screen>
  );
}
