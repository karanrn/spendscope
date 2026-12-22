import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { workbookTitle } from '../../core/template';
import { workbookYear } from '../../core/sheet';
import { DriveFile, getFile } from '../../google/api';
import { pickSpreadsheets, pickerConfigured } from '../../google/picker';
import { registerBackgroundSync } from '../../sync/background';
import { adoptWorkbook, discoverWorkbooks, ensureWorkbook } from '../../sync/workbook';
import { thisMonth } from '../../ui/format';
import { Button, Card, Chip, H, P, Screen } from '../../ui/kit';
import { useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';

interface Choice {
  file: DriveFile;
  year: number | null;
  on: boolean;
}

export default function WorkbooksStep() {
  const t = useTheme();
  const { preset, finishOnboarding, syncNow } = useStore();
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const year = Number(thisMonth().slice(0, 4));

  const merge = (found: { file: DriveFile; year: number | null }[], on: boolean) =>
    setChoices((prev) => {
      const list = [...(prev ?? [])];
      for (const f of found) {
        const i = list.findIndex((c) => c.file.id === f.file.id);
        if (i >= 0) list[i] = { ...list[i], on: true };
        else list.push({ ...f, on: on && f.year !== null });
      }
      return list;
    });

  useEffect(() => {
    discoverWorkbooks()
      .then((found) => merge(found, true))
      .catch((e) => {
        setChoices([]);
        setError(e instanceof Error ? e.message : String(e));
      });
  }, []);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const pick = () => run('pick', async () => {
    const ids = await pickSpreadsheets();
    const files = await Promise.all(ids.map((id) => getFile(id)));
    merge(files.map((file) => ({ file, year: workbookYear(file.name) })), true);
  });

  const create = () => run('create', async () => {
    const wb = await ensureWorkbook(year, preset.currencyCode);
    merge([{ file: { id: wb.id, name: wb.title, webViewLink: wb.url ?? undefined }, year: wb.year }], true);
  });

  const selected = (choices ?? []).filter((c) => c.on);
  const finish = () => run('finish', async () => {
    for (const c of selected) await adoptWorkbook(c.file.id, c.year!);
    await finishOnboarding();
    await registerBackgroundSync();
    syncNow('onboarding');
    router.replace('/');
  });

  const hasThisYear = (choices ?? []).some((c) => c.year === year);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20 }}>
        <H size={22}>Your expense workbooks</H>
        <P muted>One Google Sheet per year, laid out like the SpendScope template: a tab per month with Date, Expense,
          Item and Label columns.</P>

        <Card style={{ marginTop: 16 }}>
          <H>Sheets SpendScope can open</H>
          {choices === null && <ActivityIndicator />}
          {choices?.length === 0 && <P muted>None yet. Choose your existing Sheets or create this year’s below.</P>}
          {choices?.map((c) => (
            <View key={c.file.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: t.border }}>
              <Pressable onPress={() => c.year && setChoices((l) => l!.map((x) => (x.file.id === c.file.id ? { ...x, on: !x.on } : x)))}
                accessibilityRole="checkbox" accessibilityState={{ checked: c.on }} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontSize: 20, color: t.accent, marginRight: 10 }}>{c.on ? '☑' : '☐'}</Text>
                <Text style={{ color: t.text, fontSize: 16, flex: 1 }}>{c.file.name}</Text>
              </Pressable>
              {c.year === null && (
                <View style={{ marginTop: 6 }}>
                  <P muted>Which year does it hold?</P>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
                    {[year - 3, year - 2, year - 1, year, year + 1].map((y) => (
                      <Chip key={y} label={String(y)}
                        onPress={() => setChoices((l) => l!.map((x) => (x.file.id === c.file.id ? { ...x, year: y, on: true } : x)))} />
                    ))}
                  </View>
                </View>
              )}
            </View>
          ))}
        </Card>

        {pickerConfigured() && (
          <Button kind="plain" title="Choose existing Sheets from Drive…" onPress={pick} busy={busy === 'pick'} />
        )}
        {!hasThisYear && (
          <Button kind="plain" title={`Create “${workbookTitle(year)}” from the template`} onPress={create} busy={busy === 'create'} />
        )}
        {error && <P style={{ color: t.danger, marginVertical: 8 }}>{error}</P>}
        <Button title={selected.length ? `Use ${selected.length} workbook${selected.length > 1 ? 's' : ''}` : 'Skip for now'}
          onPress={finish} busy={busy === 'finish'} />
        <P muted style={{ marginTop: 8 }}>Without a workbook, the app creates this year’s when you add your first expense.</P>
      </ScrollView>
    </Screen>
  );
}
