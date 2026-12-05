import { Redirect, useLocalSearchParams } from 'expo-router';

export default function Documents() {
  const { view, project } = useLocalSearchParams<{ view?: string; project?: string }>();
  return <Redirect href={{ pathname: '/meetings', params: { view: view === 'files' ? 'files' : 'documents', ...(project ? { project } : {}) } }} />;
}
