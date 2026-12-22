import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { ColorValue, Text } from 'react-native';

import { useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;

export default function TabsLayout() {
  const { onboarded } = useStore();
  const t = useTheme();
  if (!onboarded) return <Redirect href="/onboarding" />;
  return (
    <Tabs screenOptions={{ headerStyle: { backgroundColor: t.card }, headerTintColor: t.text, tabBarActiveTintColor: t.accent,
      tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border }, sceneStyle: { backgroundColor: t.bg } }}>
      <Tabs.Screen name="index" options={{ title: 'Overview', tabBarIcon: icon('◔') }} />
      <Tabs.Screen name="transactions" options={{ title: 'Transactions', tabBarIcon: icon('☰') }} />
      <Tabs.Screen name="budgets" options={{ title: 'Budgets', tabBarIcon: icon('◎') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('⚙') }} />
    </Tabs>
  );
}
