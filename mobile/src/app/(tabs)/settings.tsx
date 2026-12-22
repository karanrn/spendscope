import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, View } from 'react-native';

import { PRESETS } from '../../core/presets';
import { workbookTitle } from '../../core/template';
import { getFile } from '../../google/api';
import { Account, restoreSignIn, signIn, signOut } from '../../google/auth';
import { pickSpreadsheets, pickerConfigured } from '../../google/picker';
import { getSetting, lastRun, listWorkbooks, removeWorkbook } from '../../db/db';
import { unregisterBackgroundSync } from '../../sync/background';
import { adoptWorkbook, ensureWorkbook } from '../../sync/workbook';
import { workbookYear } from '../../core/sheet';
import { ago, thisMonth } from '../../ui/format';
import { Button, Card, Chip, H, P, Screen } from '../../ui/kit';
import { useData, useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';

export default function Settings() {
  const t = useTheme();
  const { preset, setPreset, syncing, syncError, syncNow, changed, resetOnboarding } = useStore();
  const [account, setAccount] = useState<Account | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workbooks = useData(listWorkbooks, [], []);
  const run = useData(lastRun, [], null);
  const failures = useData(async () => JSON.parse((await getSetting('parse_failures')) ?? '[]') as { reason: string; tab?: string; row?: number }[], [], []);
  const year = Number(thisMonth().slice(0, 4));

  useEffect(() => {
    restoreSignIn().then(setAccount).catch(() => setAccount(null));
  }, []);

  const act = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
      changed();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const addExisting = () => act('pick', async () => {
    for (const id of await pickSpreadsheets()) {
      const file = await getFile(id);
      const y = workbookYear(file.name);
      if (y === null) throw new Error(`“${file.name}” has no year at the end of its title. Rename it like “Expenses 2025” in Google Sheets, then add it again.`);
      await adoptWorkbook(id, y);
    }
    await syncNow('added');
  });

  const nextYear = Math.max(year, ...workbooks.map((w) => w.year + 1));
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Card>
          <H>Sync</H>
          <P muted>Last sync: {run ? `${ago(run.finished_at)}${run.error ? ' (failed)' : ''}` : 'never'}
            {run && !run.error && run.pushed ? ` · ${run.pushed} sent` : ''}</P>
          {run?.conflicts ? <P style={{ color: t.warn }}>{run.conflicts} of your edits were dropped because the row had changed in the Sheet.</P> : null}
          {syncError ? <P style={{ color: t.danger }}>{syncError}</P> : null}
          {failures.length > 0 && <P muted>{failures.length} Sheet rows couldn’t be read (e.g. {failures[0].reason} in {failures[0].tab} row {failures[0].row}).</P>}
          <Button title="Sync now" onPress={() => syncNow('manual')} busy={syncing} />
        </Card>

        <Card>
          <H>Workbooks</H>
          {workbooks.map((w) => (
            <View key={w.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
              <Pressable style={{ flex: 1 }} onPress={() => w.url && Linking.openURL(w.url)} accessibilityRole="link">
                <Text style={{ color: t.accent, fontSize: 16 }}>{w.title}</Text>
                <Text style={{ color: t.muted, fontSize: 13 }}>{w.year}</Text>
              </Pressable>
              <Pressable hitSlop={10} onPress={() => Alert.alert(`Stop syncing ${w.title}?`, 'The Sheet stays in your Drive; its expenses leave this device.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Stop syncing', style: 'destructive', onPress: () => act('remove', () => removeWorkbook(w.id)) },
              ])}>
                <Text style={{ color: t.danger }}>Remove</Text>
              </Pressable>
            </View>
          ))}
          {pickerConfigured() && <Button kind="plain" title="Add existing Sheets from Drive…" onPress={addExisting} busy={busy === 'pick'} />}
          <Button kind="plain" title={`Create “${workbookTitle(nextYear)}”`} busy={busy === 'create'}
            onPress={() => act('create', async () => { await ensureWorkbook(nextYear, preset.currencyCode); })} />
          {error && <P style={{ color: t.danger }}>{error}</P>}
        </Card>

        <Card>
          <H>Currency and number format</H>
          {PRESETS.map((p) => <Chip key={p.id} label={p.name} on={p.id === preset.id} onPress={() => setPreset(p.id)} />)}
          <P muted>Also how amounts and dates typed into your Sheets are read.</P>
        </Card>

        <Card>
          <H>Google account</H>
          <P muted>{account ? account.email : 'Not signed in'}</P>
          {account ? (
            <Button kind="danger" title="Sign out" onPress={() => Alert.alert('Sign out?', 'Expenses not yet synced stay on this device and go to your Sheet when you sign in again.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Sign out', style: 'destructive', onPress: () => act('signout', async () => {
                await signOut();
                await unregisterBackgroundSync();
                setAccount(null);
                await resetOnboarding();
              }) },
            ])} />
          ) : (
            <Button title="Sign in with Google" onPress={() => act('signin', async () => setAccount(await signIn()))} />
          )}
        </Card>
      </ScrollView>
    </Screen>
  );
}
