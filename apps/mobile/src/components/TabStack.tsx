import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useColors } from './ui';

/** Each tab keeps its own navigation bar so iOS can collapse its large title on scroll. */
export function TabStack({ title }: { title: string }) {
  const c = useColors();
  return (
    <Stack screenOptions={{
      headerTintColor: c.accent,
      headerTitleStyle: { color: c.ink },
      headerLargeTitleStyle: { color: c.ink },
      headerLargeTitleEnabled: true,
      headerLargeTitleShadowVisible: false,
      headerShadowVisible: false,
      contentStyle: { backgroundColor: c.canvas },
      ...(Platform.OS === 'ios' ? { headerTransparent: true, headerBlurEffect: 'systemChromeMaterial' as const } : { headerStyle: { backgroundColor: c.canvas } }),
    }}>
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
