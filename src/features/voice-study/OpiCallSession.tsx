import { queueStudentRecording } from '@/features/learning-collaboration/recording-archive';
import { useEffect, useRef } from 'react';
import { useStudySession } from '@/features/question-bank/hooks/useStudySession.native';
import type { QuestionBankStudyPackage } from '@/features/question-bank/types';
import { bindVoiceStudyBridge } from './study-bridge';
import { reportVoiceSessionError, stopVoiceSession } from './voice-session';
import { VoiceCallSurface } from './VoiceStudyPanel';

/** A call uses the same study persistence as the question page, never a parallel history store. */
export function OpiCallSession({ scope, onSelect, returnDestination }: { scope: QuestionBankStudyPackage; onSelect: (categoryId?: string, topicId?: string) => Promise<void>; returnDestination?: string }) {
  const session = useStudySession({ studyPackage: scope });
  const latest = useRef(session); latest.current = session;
  const studyTarget = session.item ?? scope.items[0];
  const fallbackDestination =
    studyTarget?.dataset?.id && studyTarget?.category?.id && studyTarget?.topic?.id
      ? `/question-bank/${encodeURIComponent(studyTarget.dataset.id)}/study/${encodeURIComponent(studyTarget.category.id)}/${encodeURIComponent(studyTarget.topic.id)}${studyTarget.card?.id ? `?cardId=${encodeURIComponent(studyTarget.card.id)}&voice=opi` : '?voice=opi'}`
      : undefined;
  const pendingNavigation = useRef<{ id: string; resolve: () => void } | undefined>(undefined);
  useEffect(() => {
    if (pendingNavigation.current?.id === session.item?.id) { pendingNavigation.current.resolve(); pendingNavigation.current = undefined; }
  }, [session.item]);
  useEffect(() => {
    if (!session.hydrated || !session.item) return;
    const item = session.item;
    return bindVoiceStudyBridge({
      key: item.id, sessionId: session.sessionId,
      context: JSON.stringify({ current: session.currentIndex + 1, total: session.items.length, title: item.topic.name, question: item.card.audioText ?? item.card.taskTitle, reference: item.card.referenceText ?? '' }),
      async saveAnswer(asset, transcript) {
        await queueStudentRecording(asset, item);
        if (!await latest.current.recordAnswer(asset)) throw new Error('voice_answer_save_failed');
        latest.current.updateAnswer(transcript);
        await latest.current.saveCheckpoint();
      },
      async execute(action) {
        if (action.action === 'next') {
          if (latest.current.currentIndex + 1 >= latest.current.items.length) return '本范围问题已经完成，请告知学生并结束练习。';
          await latest.current.saveCheckpoint();
          const targetIndex = latest.current.currentIndex + 1;
          const target = latest.current.items[targetIndex];
          await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => { pendingNavigation.current = undefined; reject(new Error('voice_navigation_timeout')); }, 3000);
            pendingNavigation.current = { id: target.id, resolve: () => { clearTimeout(timeout); resolve(); } };
            latest.current.goTo(targetIndex, false);
          });
          return '已进入下一题，请根据新的题目资料继续提问。';
        }
        return '回答已经保存。请根据原题给予简短口语反馈，不编造正式考试评分。';
      },
    });
  }, [session.hydrated, session.item, session.currentIndex, session.sessionId, session.items.length]);
  useEffect(() => () => { void stopVoiceSession().then(ok => { if (ok) return latest.current.finish('abort'); }).catch(() => reportVoiceSessionError(new Error('voice_learning_record_save_failed'))); }, []);
  return <VoiceCallSurface ready={session.hydrated && !!session.item} onRestart={() => onSelect(scope.items[0].category.id, scope.items.every(item => item.topic.id === scope.items[0].topic.id) ? scope.items[0].topic.id : undefined)} mode="opi" scenarioLabel={scope.record.topicTitle} onSelectScenario={onSelect} onEnded={async () => { await latest.current.finish('abort'); }} returnDestination={returnDestination} fallbackDestination={fallbackDestination} />;
}
