import { router } from 'expo-router';
import { ScrollView } from 'react-native';

import { PRESETS } from '../../core/presets';
import { Button, Card, Chip, H, P, Screen } from '../../ui/kit';
import { useStore } from '../../ui/store';

export default function Welcome() {
  const { preset, setPreset } = useStore();
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20 }}>
        <H size={26}>SpendScope</H>
        <P>Track your spending on your phone, kept in your own yearly “Expenses YYYY” Google Sheets.</P>
        <P muted style={{ marginTop: 8 }}>
          Expenses are saved on this device first, so adding one is instant and works offline. They go to your Sheet when
          the app syncs: when you open it, when you tap Sync, and once a day in the background. Your other devices, and the
          SpendScope desktop dashboard, read the same Sheets.
        </P>
        <Card style={{ marginTop: 20 }}>
          <H>Currency and number format</H>
          {PRESETS.map((p) => <Chip key={p.id} label={p.name} on={p.id === preset.id} onPress={() => setPreset(p.id)} />)}
        </Card>
        <Button title="Continue" onPress={() => router.push('/onboarding/google')} />
      </ScrollView>
    </Screen>
  );
}
