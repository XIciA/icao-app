import { CollaborationRuntime } from '@/features/learning-collaboration/CollaborationRuntime';
import type { PropsWithChildren } from 'react';

import { RadioMiniPlayer } from '@/features/radio-player/RadioMiniPlayer';
import { RadioPlayerProvider } from '@/features/radio-player/RadioPlayerProvider';

export function AppRuntime({ children }: PropsWithChildren) {
  return <RadioPlayerProvider><CollaborationRuntime />{children}<RadioMiniPlayer /></RadioPlayerProvider>;
}
