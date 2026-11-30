import { contentReleaseOf } from '@/features/question-bank/data/content-version.native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { VoiceCallSurface } from './VoiceStudyPanel';
import { OpiCallSession } from './OpiCallSession';
import { Screen, AppText, Button } from '@/components/ui';
import { loadQuestionBank, questionBankRepository } from '@/features/question-bank/data/repository.native';
import type { QuestionBankStudyPackage, QuestionBankTopic } from '@/features/question-bank/types';
import { setVoiceScenarioContext } from './voice-session';
export function VoiceStudyHomeScreen({ initialCategoryId, initialTopicId }: { initialCategoryId?: string; initialTopicId?: string } = {}) {
  const selectionGeneration = useRef(0);
  useEffect(() => () => { selectionGeneration.current++; }, []);
  const [scope, setScope] = useState<QuestionBankStudyPackage>();
  const [loadError, setLoadError] = useState(false);
  const [initialLoading, setInitialLoading] = useState(Boolean(initialCategoryId));
  const select = useCallback(async (categoryId?: string, topicId?: string) => {
    const generation = ++selectionGeneration.current;
    if (!categoryId) { setVoiceScenarioContext(''); setScope(undefined); return; }
    const result = await loadQuestionBank('opi');
    const category = result?.dataset.categories.find(item => item.id === categoryId);
    if (!result || !category) throw new Error('voice_scenario_missing');
    const topics = category.topics.filter(item => !topicId || item.id === topicId);
    const loaded: QuestionBankTopic[] = [];
    for (let offset = 0; offset < topics.length; offset += 3) {
      if (generation !== selectionGeneration.current) return;
      const batch = await Promise.all(topics.slice(offset, offset + 3).map(async topic => {
        const full = await questionBankRepository.getTopic('opi', category.id, topic.id, contentReleaseOf(result.dataset));
        if (!full || full.cards.length === 0) throw new Error('voice_scenario_unavailable');
        return full;
      }));
      loaded.push(...batch);
    }
    if (generation !== selectionGeneration.current) return;
    const items = loaded.flatMap(topic => topic.cards.filter(card => !card.retired && card.kind !== 'image').map(card => ({ id: `opi/${category.id}/${topic.id}/${card.id}`, dataset: result.dataset, category, topic, card })));
    if (!items.length) throw new Error('voice_scenario_empty');
    setScope({ id: `opi-call-${Date.now()}`, startedAt: new Date().toISOString(), progressMode: 'persistent', items, record: { bankId: 'opi', bankTitle: result.dataset.title, categoryTitle: category.name, topicTitle: topicId ? loaded[0].name : category.name, source: 'question-bank' } });
  }, []);
  useEffect(() => { if (initialCategoryId) void select(initialCategoryId, initialTopicId).catch(() => setLoadError(true)).finally(() => setInitialLoading(false)); }, [initialCategoryId, initialTopicId, select]);
  if (initialLoading || loadError) return <Screen><AppText>{loadError ? '题目暂时无法加载' : '正在准备题目'}</AppText><Button onPress={() => { setLoadError(false); setInitialLoading(true); void select(initialCategoryId, initialTopicId).catch(() => setLoadError(true)).finally(() => setInitialLoading(false)); }}>重试</Button></Screen>;
  return <Screen>{scope ? <OpiCallSession key={scope.id} scope={scope} onSelect={select} /> : <VoiceCallSurface onSelectScenario={select} />}</Screen>;
}
