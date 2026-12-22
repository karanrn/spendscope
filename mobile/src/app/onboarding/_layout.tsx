import { Stack } from 'expo-router';

import { useTheme } from '../../ui/theme';

export default function OnboardingLayout() {
  const t = useTheme();
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: t.card }, headerTintColor: t.text, contentStyle: { backgroundColor: t.bg } }}>
      <Stack.Screen name="index" options={{ title: 'Welcome' }} />
      <Stack.Screen name="google" options={{ title: 'Google account' }} />
      <Stack.Screen name="workbooks" options={{ title: 'Your workbooks' }} />
    </Stack>
  );
}
