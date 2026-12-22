import '../sync/background'; // defines the background task before anything registers it

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';

import { StoreProvider, useAutoSync, useStore } from '../ui/store';
import { useTheme } from '../ui/theme';

function Root() {
  const { ready } = useStore();
  const t = useTheme();
  useAutoSync();
  if (!ready) {
    return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: t.bg }}><ActivityIndicator /></View>;
  }
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: t.card }, headerTintColor: t.text, contentStyle: { backgroundColor: t.bg } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      <Stack.Screen name="expense/[uid]" options={{ presentation: 'modal', title: 'Expense' }} />
    </Stack>
  );
}

export default function Layout() {
  return (
    <StoreProvider>
      <StatusBar style="auto" />
      <Root />
    </StoreProvider>
  );
}
