import { Newsreader_500Medium, useFonts } from '@expo-google-fonts/newsreader';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Gate } from '../components/Gate';
import { BarButton, useColors } from '../components/ui';

const SHEETS = [['new-project', 'New project'], ['new-meeting', 'New meeting'], ['new-reference', 'Add reference']] as const;

export default function RootLayout() {
  const dark = useColorScheme() === 'dark';
  const c = useColors();
  const [loaded, error] = useFonts({ Newsreader_500Medium });
  if (!loaded && !error) return null;
  const base = dark ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, primary: c.accent, background: c.canvas, card: c.canvas, text: c.ink, border: c.line } };
  return (
    <SafeAreaProvider>
      <ThemeProvider value={theme}>
        <StatusBar style="auto" />
        <Gate>
          <Stack screenOptions={{ headerTintColor: c.accent, headerTitleStyle: { color: c.ink }, headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="task/[id]" options={{ title: 'Task' }} />
            <Stack.Screen name="ticket/[id]" options={{ title: 'Ticket' }} />
            <Stack.Screen name="document/[id]" options={{ title: 'Document' }} />
            <Stack.Screen name="meeting/[id]" options={{ title: 'Meeting' }} />
            <Stack.Screen name="settings" options={{ title: 'Settings' }} />
            {SHEETS.map(([name, title]) => (
              <Stack.Screen key={name} name={name} options={{ title, presentation: 'modal', headerLeft: () => <BarButton label="Cancel" onPress={() => router.back()} /> }} />
            ))}
          </Stack>
        </Gate>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
