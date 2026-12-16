import { View } from 'react-native';
import { AppText } from '@/components/ui';
import { spacing } from '@/theme';
import type { QuestionAnnotationEntry, AnnotationDefinition } from '../annotations/types';
import type { LearningRecord } from '../types';
import { FeedbackReviewContent, hasReview } from './LearningAnalysisView';
import { studySurface } from './study-material';

export function StudyHistoryPersonalContent({ answer, selectedChoiceIndex, recorded, feedback, note, tags, definitions }: {
  answer: string;
  selectedChoiceIndex?: number;
  recorded?: boolean;
  feedback?: LearningRecord['aiResult'];
  note?: QuestionAnnotationEntry['note'];
  tags?: string[];
  definitions: AnnotationDefinition[];
}) {
  const labels = definitions.filter((definition) => tags?.includes(definition.id)).map((definition) => definition.label);
  const reviewed = feedback && hasReview(feedback);
  const analyzed = (feedback?.analyzedTranscript ?? feedback?.display?.answerText ?? feedback?.transcript ?? '').trim();
  const recovered = !reviewed ? feedback?.rawTranscript?.trim() : undefined;
  const currentAnswer = answer.trim() || feedback?.transcript.trim() || analyzed || recovered;
  const previousAnswerFeedback = Boolean(analyzed && analyzed !== currentAnswer);
  return <View style={{ gap: spacing[2], paddingVertical: spacing[2] }}>
    <AppText variant="button">我的回答</AppText>
    <AppText>{currentAnswer || (selectedChoiceIndex !== undefined ? `已选 ${String.fromCharCode(65 + selectedChoiceIndex)}` : recorded ? '本题仅录音，未保存文字回答' : '未作答')}</AppText>
    {recovered && currentAnswer !== recovered ? <><AppText variant="button">原录音内容</AppText><AppText>{recovered}</AppText></> : null}
    {feedback && reviewed ? <>
      {previousAnswerFeedback ? <><AppText variant="button">此前回答的 AI 反馈</AppText><AppText>{analyzed}</AppText></> : null}
      <View style={{ backgroundColor: studySurface, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14 }}>
        <FeedbackReviewContent result={feedback} answer={analyzed} />
      </View>
    </> : null}
    {note?.trim() ? <><AppText variant="button">我的笔记</AppText><AppText>{note}</AppText></> : null}
    {labels.length ? <><AppText variant="button">标签</AppText><AppText>{labels.join(' · ')}</AppText></> : null}
  </View>;
}
