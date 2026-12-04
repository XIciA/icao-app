import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { PracticeQuestion } from '@icao/contracts/voice-practice';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import type { OpiHotspotBrief } from '@/features/content/hotspot/types';
import { AppText, Button } from '@/components/ui';
import { practiceDirectory, practiceHotspots, practiceTopic } from './catalog';
export function PracticeChooser({
  onAdd,
}: {
  onAdd: (questions: PracticeQuestion[]) => Promise<void>;
}) {
  const [directory, setDirectory] = useState<QuestionBankDataset>(),
    [hotspots, setHotspots] = useState<OpiHotspotBrief[]>([]),
    [mode, setMode] = useState<'bank' | 'hotspot'>('bank'),
    [category, setCategory] = useState<string>(),
    [questions, setQuestions] = useState<PracticeQuestion[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [title, setTitle] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function load() {
    setBusy(true);
    setError('');
    try {
      const [d, h] = await Promise.all([
        practiceDirectory(),
        practiceHotspots(),
      ]);
      setDirectory(d);
      setHotspots(h);
    } catch {
      setError('题目暂时无法加载，请重试');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function topic(cid: string, tid: string, name: string) {
    setBusy(true);
    setError('');
    try {
      const qs = await practiceTopic(cid, tid);
      setQuestions(qs);
      setSelected([]);
      setTitle(name);
    } catch {
      setError('该专题暂不可用，请检查权限或稍后重试');
    } finally {
      setBusy(false);
    }
  }
  async function hotspot(brief: OpiHotspotBrief) {
    if (!directory) return;
    setBusy(true);
    setError('');
    try {
      const qs: PracticeQuestion[] = [];
      for (const t of brief.topics) {
        const c = directory.categories.find((c) =>
          c.topics.some((v) => v.id === t.topicId),
        );
        if (c)
          qs.push(
            ...(await practiceTopic(c.id, t.topicId)).filter((q) =>
              t.cardIds.includes(q.source!.cardId),
            ),
          );
      }
      setQuestions(qs);
      setTitle(brief.date + ' 热点');
      setSelected([]);
    } catch {
      setError('热点题目暂不可用');
    } finally {
      setBusy(false);
    }
  }
  const current = directory?.categories.find((c) => c.id === category);
  return (
    <View style={{ gap: 12 }}>
      <AppText variant="sectionTitle">添加练习</AppText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          variant={mode === 'bank' ? 'secondary' : 'outline'}
          onPress={() => {
            setMode('bank');
            setQuestions([]);
            setTitle('');
          }}
        >
          题库
        </Button>
        <Button
          variant={mode === 'hotspot' ? 'secondary' : 'outline'}
          onPress={() => {
            setMode('hotspot');
            setQuestions([]);
            setTitle('');
          }}
        >
          热点日期
        </Button>
      </View>
      {title ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() => {
                setTitle('');
                setQuestions([]);
              }}
            >
              返回
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() =>
                setSelected(
                  selected.length === questions.length
                    ? []
                    : questions.map((q) => q.id),
                )
              }
            >
              {selected.length === questions.length ? '取消全选' : '全选'}
            </Button>
            <Button
              size="sm"
              disabled={busy || !selected.length}
              onPress={() => {
                setBusy(true);
                void onAdd(questions.filter((q) => selected.includes(q.id)))
                  .catch(() => setError('添加失败，请重试'))
                  .finally(() => setBusy(false));
              }}
            >
              加入 {selected.length} 题
            </Button>
          </View>
          <AppText variant="cardTitle">{title}</AppText>
          {questions.map((q) => (
            <Button
              key={q.id}
              disabled={busy}
              variant={selected.includes(q.id) ? 'secondary' : 'outline'}
              onPress={() =>
                setSelected((v) =>
                  v.includes(q.id)
                    ? v.filter((id) => id !== q.id)
                    : [...v, q.id],
                )
              }
            >
              {selected.includes(q.id) ? '✓ ' : ''}
              {q.text}
            </Button>
          ))}
          {!questions.length ? <AppText>当前没有可添加的题目。</AppText> : null}
        </>
      ) : mode === 'hotspot' ? (
        hotspots.map((h) => (
          <Button
            key={h.id}
            variant="outline"
            disabled={busy}
            onPress={() => {
              void hotspot(h);
            }}
          >
            {h.date} · {h.title}
          </Button>
        ))
      ) : current ? (
        <>
          <Button
            variant="outline"
            disabled={busy}
            onPress={() => setCategory(undefined)}
          >
            返回分类
          </Button>
          {current.topics.map((t) => (
            <Button
              key={t.id}
              variant="outline"
              disabled={busy}
              onPress={() => {
                void topic(current.id, t.id, t.name);
              }}
            >
              {t.name}
            </Button>
          ))}
        </>
      ) : (
        directory?.categories.map((c) => (
          <Button
            key={c.id}
            variant="outline"
            disabled={busy}
            onPress={() => setCategory(c.id)}
          >
            {c.name}
          </Button>
        ))
      )}
      {error ? (
        <>
          <AppText accessibilityRole="alert">{error}</AppText>
          <Button
            disabled={busy}
            variant="outline"
            onPress={() => {
              void load();
            }}
          >
            重试加载
          </Button>
        </>
      ) : busy ? (
        <AppText variant="caption">正在加载…</AppText>
      ) : null}
    </View>
  );
}
