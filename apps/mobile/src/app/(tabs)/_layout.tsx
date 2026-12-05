import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import { useColors } from '../../components/ui';

/** The system tab bar: SF Symbols and the native material on iOS, Material icons on Android. */
export default function TabsLayout() {
  const c = useColors();
  return (
    <NativeTabs tintColor={c.accent} minimizeBehavior="onScrollDown" {...(Platform.OS === 'android' && { backgroundColor: c.surface, indicatorColor: c.accentSoft })}>
      <NativeTabs.Trigger name="(overview)">
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="tasks">
        <NativeTabs.Trigger.Icon sf={{ default: 'folder', selected: 'folder.fill' }} md="folder" />
        <NativeTabs.Trigger.Label>Projects</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="meetings">
        <NativeTabs.Trigger.Icon sf={{ default: 'calendar', selected: 'calendar' }} md="calendar_month" />
        <NativeTabs.Trigger.Label>Workspace</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="library">
        <NativeTabs.Trigger.Icon sf={{ default: 'books.vertical', selected: 'books.vertical.fill' }} md="menu_book" />
        <NativeTabs.Trigger.Label>References</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
