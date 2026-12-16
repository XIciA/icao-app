import sourceTopics from './assets/topics.json';
import sourcePhrases from './assets/emergency-phrases.json';

export type TrainingItem = { id: string; answer: string; prompt?: string; groups?: string[]; audioKey?: string };
export type TrainingTopic = { id: string; name: string; description: string; kind: 'listening' | 'phrases'; items: TrainingItem[] };

/** Stable IDs preserve the original marks. Additional simulations are appended only. */
export const trainingTopics: TrainingTopic[] = [
  ...sourceTopics.map(topic => ({ id: topic.id, name: topic.name, description: topic.subtitle, kind: 'listening' as const,
    items: topic.items.map((answer, index) => ({ id: `${topic.id}-${index}`, answer, audioKey: `${topic.id}-${index}` })),
  })),
  { id: 'phrases', name: '900 句退阶', description: '紧急情况词组记忆与900句原句练习', kind: 'phrases',
    items: sourcePhrases.map(phrase => ({ id: phrase.id, groups: phrase.groups, answer: phrase.en, prompt: phrase.cn })),
  },
];

export const trainingItemIds = new Set(trainingTopics.flatMap(topic => topic.items.map(item => item.id)));
