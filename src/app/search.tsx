import { useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/features/auth/AuthProvider';
import { GlobalSearchScreen } from '@/features/search/GlobalSearchScreen';

export default function SearchRoute() {
  const { from, q } = useLocalSearchParams<{ from?: string; q?: string }>();
  const { account } = useAuth();
  return <GlobalSearchScreen key={account?.accountId ?? 'guest'} from={from} initialQuery={typeof q === 'string' ? q : ''} />;
}
