import { Redirect } from 'expo-router';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { Platform } from 'react-native';
import { AppDownloadScreen } from '@/features/content/AppDownloadScreen';
import { useAuth } from '@/features/auth/AuthProvider';

export default function DownloadPage() {
  const router = useAppRouter();
  const auth = useAuth();
  if (Platform.OS !== 'web') return <Redirect href="/" />;
  return <AppDownloadScreen onBack={() => {
    if (router.canGoBack()) router.back();
    else router.replace(auth.canAccessApp ? '/(tabs)/discover' : '/auth/login');
  }} />;
}
