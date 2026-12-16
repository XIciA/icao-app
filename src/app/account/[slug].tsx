import { Redirect, useLocalSearchParams } from 'expo-router';
import { Platform } from 'react-native';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { useAuth } from '@/features/auth/AuthProvider';
import { GuestMembershipPage } from '@/features/native-commercial-testflight/GuestMembershipPage';
import { AccountScreen } from '@/features/account/AccountScreen';

export default function AccountRoute() {
  const { slug } = useLocalSearchParams<{ slug?: string }>();
  const auth = useAuth();
  if (slug === 'membership' && !auth.canAccessApp) return <GuestMembershipPage />;
  if (slug === 'downloads' && Platform.OS === 'web' && isEdgeOneProductionWeb()) return <Redirect href="/download" />;
  return <AccountScreen />;
}
