import { GuestLearningBoundary } from '@/features/auth/GuestLearningBoundary.native';
import { TrainingScreen } from '@/features/content/training/TrainingScreen';

export default function TrainingRoute() {
  return <GuestLearningBoundary><TrainingScreen /></GuestLearningBoundary>;
}
