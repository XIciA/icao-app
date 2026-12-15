import { useLocalSearchParams } from 'expo-router';
import { GuestLearningBoundary } from '@/features/auth/GuestLearningBoundary.native';
import { VoiceStudyHomeScreen } from '@/features/voice-study/VoiceStudyHomeScreen';
export default function VoiceStudyRoute() {
  const { history } = useLocalSearchParams<{ history?: string }>();
  return <GuestLearningBoundary><VoiceStudyHomeScreen initialHistory={history === '1'} /></GuestLearningBoundary>;
}
