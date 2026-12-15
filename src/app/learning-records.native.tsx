import { useLocalSearchParams } from 'expo-router';
import { LearningRecordsScreen } from '@/features/question-bank/components/LearningRecordsScreen.native';

export default function LearningRecordsRoute() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  return <LearningRecordsScreen mockOnly={filter === 'mock_exam'} />;
}
