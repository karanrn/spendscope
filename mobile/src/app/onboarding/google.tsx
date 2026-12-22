import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';

import { signIn } from '../../google/auth';
import { Button, Card, H, P, Screen } from '../../ui/kit';
import { useTheme } from '../../ui/theme';

export default function GoogleStep() {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const account = await signIn();
      if (account) router.push('/onboarding/workbooks');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20 }}>
        <H size={22}>Connect Google Sheets</H>
        <P>Sign in with the Google account that holds, or will hold, your expense Sheets.</P>
        <Card style={{ marginTop: 16 }}>
          <H>What SpendScope can see</H>
          <P muted>
            Only the Sheets it creates for you and the ones you choose. It can’t list or open anything else in your Drive.
            Nothing goes to SpendScope’s servers: the app talks to Google directly.
          </P>
        </Card>
        {error && <P style={{ color: t.danger, marginBottom: 8 }}>{error}</P>}
        <Button title="Sign in with Google" onPress={go} busy={busy} />
      </ScrollView>
    </Screen>
  );
}
