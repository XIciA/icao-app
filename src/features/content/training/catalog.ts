import sourceTopics from './assets/topics.json';
import sourcePhrases from './assets/phrases.json';

export type TrainingItem = { id: string; answer: string; prompt?: string; audioKey?: string };
export type TrainingTopic = { id: string; name: string; description: string; kind: 'listening' | 'phrases'; items: TrainingItem[] };

/** Content is copied unchanged from the approved teaching workbench, not generated exam questions. */
export const trainingTopics: TrainingTopic[] = [
  ...sourceTopics.map(topic => ({ id: topic.id, name: topic.name, description: topic.subtitle, kind: 'listening' as const,
    items: topic.items.map((answer, index) => ({ id: `${topic.id}-${index}`, answer, audioKey: `${topic.id}-${index}` })),
  })),
  { id: 'phrases', name: '900 句退阶', description: '看中文说英文，逐步掌握关键短语', kind: 'phrases',
    items: sourcePhrases.map((phrase, index) => ({ id: `phrases-${index}`, answer: phrase.en, prompt: phrase.cn })),
  },
];

export const trainingItemIds = new Set(trainingTopics.flatMap(topic => topic.items.map(item => item.id)));
