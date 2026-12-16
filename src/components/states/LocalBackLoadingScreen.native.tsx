import { TopBar } from '@/components/navigation/TopBar';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import { Screen } from '@/components/ui';
import { InlineLoadingState } from './EmptyState';

/** Loading a nested review keeps both navigation controls on the same local exit. */
export function LocalBackLoadingScreen({ title, onBack }: { title?: string; onBack: () => void }) {
  const back = useLocalBack(true, onBack);
  return (
    <Screen header={<TopBar title={title ?? ''} onBack={back} />}>
      <InlineLoadingState />
    </Screen>
  );
}
