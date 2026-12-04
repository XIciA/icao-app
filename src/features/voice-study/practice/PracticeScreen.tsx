import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  View,
  Pressable,
  ScrollView,
  StyleSheet,
  AppState,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import type {
  PracticeLevel,
  PracticeMode,
  PracticeReportSummary,
} from '@icao/contracts/voice-practice';
import { Screen, AppText, BottomSheet, Button } from '@/components/ui';
import {
  ArrowLeft,
  ChevronDown,
  ClipboardList,
  Mic,
  MicOff,
  X,
  ImageIcon,
  Plus,
} from '@/components/ui/icons';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { colors, radii, spacing } from '@/theme';
import { hasAiConsent, acceptAiConsent } from '@/features/ai/ai-client.native';
import {
  getNativeCommerceEnvironmentState,
  subscribeNativeCommerceEnvironment,
} from '@/features/native-commercial-testflight/commerce-environment.native';
import { SharedMaterial } from '@/features/learning-collaboration/SharedQuestionView';
import {
  clearVoiceConversation,
  prepareVoiceSessionAudio,
  startVoiceSession,
  stopVoiceSession,
  toggleVoiceMute,
  interruptVoiceResponse,
  subscribeVoiceSession,
  voiceSnapshot,
} from '../voice-session';
import { PracticeRuntime } from './runtime';
import { PracticeChooser } from './PracticeChooser';
import { PracticeRecorder } from './PracticeRecorder';
import { PracticeReportView } from './PracticeReportView';
import { examQuestions, practiceScope } from './catalog';
import { listPracticeReports, deletePracticeReport } from './client';
const levels: Record<PracticeLevel, string> = {
  preview: '考前预习',
  icao4: 'ICAO 4 基础',
  icao5: 'ICAO 5 冲刺',
};
type Sheet =
  | 'report'
  | 'add'
  | 'custom'
  | 'retry'
  | 'level'
  | 'history'
  | 'exam'
  | 'consent'
  | 'delete'
  | undefined;
export function PracticeScreen(props: {
  initialCategoryId?: string;
  initialTopicId?: string;
}) {
  const owner = useSyncExternalStore(
    subscribeNativeCommerceEnvironment,
    getNativeCommerceEnvironmentState,
    getNativeCommerceEnvironmentState,
  );
  return (
    <OwnedPracticeScreen
      key={`${owner.accountId}:${owner.generation}`}
      {...props}
    />
  );
}
function OwnedPracticeScreen({
  initialCategoryId,
  initialTopicId,
}: {
  initialCategoryId?: string;
  initialTopicId?: string;
}) {
  const initial = useRef({initialCategoryId,initialTopicId}).current;
  const [runtime] = useState(() => new PracticeRuntime());
  const {
    report,
    error: reportError,
    analyzing,
  } = useSyncExternalStore(
    runtime.subscribe,
    runtime.snapshot,
    runtime.snapshot,
  );
  const voice = useSyncExternalStore(
      subscribeVoiceSession,
      voiceSnapshot,
      voiceSnapshot,
    ),
    router = useAppRouter();
  const [sheet, setSheet] = useState<Sheet>(),
    [level, setLevel] = useState<PracticeLevel>('icao4'),
    [mode, setMode] = useState<PracticeMode>('list'),
    [captions, setCaptions] = useState(true),
    [picture, setPicture] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [history, setHistory] = useState<PracticeReportSummary[]>([]),
    [removed, setRemoved] = useState<string>(),
    [retry, setRetry] = useState<string>(),
    [deleteId, setDeleteId] = useState<string>(),
    [seconds, setSeconds] = useState(900);
  const mounted = useRef(true),
    working = useRef(false),
    expiring = useRef(false),
    chat = useRef<ScrollView>(null),
    following = useRef(true);
  const active = voice.status === 'connected' || voice.status === 'connecting',
    r = report,
    current = r?.questions.find((q) => q.id === r.currentId && !q.removed),
    exam = r?.mode === 'exam' && !r.endedAt;
  const visible =
      r?.questions.filter((q) => !q.removed && q.kind === 'practice') ?? [],
    done = visible.filter((q) =>
      r?.attempts.some((a) => a.questionId === q.id),
    ).length;
  async function run(fn: () => Promise<unknown>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      if (mounted.current)
        setError(e instanceof Error ? e.message : '操作未完成，请重试');
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function pause() {
    if (!(await stopVoiceSession()))
      throw new Error('录音尚未保存，请重试后再继续');
  }
  async function ensure() {
    if (!runtime.snapshot().report || runtime.snapshot().report?.endedAt) {
      clearVoiceConversation();
      await runtime.create(level, mode === 'exam' ? 'list' : mode, []);
    }
  }
  useEffect(() => {
    mounted.current = true;
    clearVoiceConversation();
    void run(async () => {
      const h = await listPracticeReports();
      if (!mounted.current) return;
      setHistory(h);
      if (initial.initialCategoryId) {
        const qs = await practiceScope(initial.initialCategoryId!, initial.initialTopicId);
        await runtime.create('icao4', 'list', qs);
      } else {
        const latest = h.find((v) => !v.endedAt);
        if (latest) {
          await runtime.open(latest.id);
          setLevel(latest.level);
          setMode(latest.mode);
        }
      }
    });
    return () => {
      mounted.current = false;
      void stopVoiceSession().then((saved) => {
        if (saved) runtime.dispose();
      });
    };
  }, [runtime, initial]); // The route owns one runtime for its entire lifetime.
  useFocusEffect(
    useCallback(() => {
      if(runtime.snapshot().report)void run(()=>runtime.open(runtime.snapshot().report!.id));
      const listener = AppState.addEventListener('change', (v) => {
        if (v === 'active' && runtime.snapshot().report)
          void run(() => runtime.open(runtime.snapshot().report!.id));
      });
      return () => {
        listener.remove();
        void stopVoiceSession();
      };
    }, [runtime]),
  );
  useEffect(() => {
    setPicture(false);
  }, [current?.id]);
  useEffect(() => {
    if (!r?.deadline || r.endedAt) return;
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((Date.parse(r.deadline!) - Date.now()) / 1000),
      );
      setSeconds(left);
      if (!left && !expiring.current) {
        expiring.current = true;
        void pause()
          .then(() => runtime.finish())
          .then(() => setSheet('report'))
          .catch(() => setError('模考已到时，录音待保存，请重试结束。'))
          .finally(() => {
            expiring.current = false;
          });
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [r?.id, r?.deadline, r?.endedAt, runtime]);
  useEffect(()=>{
    if(!r?.endedAt)return;
    void stopVoiceSession().then(saved=>{if(saved&&mounted.current)setSheet('report');});
  },[r?.endedAt]);
  async function connect() {
    await prepareVoiceSessionAudio();
    if (!(await hasAiConsent())) await acceptAiConsent();
    await ensure();
    if (
      runtime.snapshot().report?.mode === 'list' &&
      !runtime.snapshot().report?.currentId
    ) {
      setSheet('add');
      return;
    }
    setSheet(undefined);
    await startVoiceSession('practice');
  }
  async function finish() {
    await pause();
    if (runtime.snapshot().report) await runtime.finish();
    setSheet('report');
  }
  async function switchMode(value: 'list' | 'free') {
    await pause();
    if (r && !r.endedAt) await runtime.mode(value);
    setMode(value);
  }
  function reportView() {
    return r ? (
      <PracticeReportView
        report={r}
        analyzing={analyzing}
        onAnalyze={(id) => {
          void runtime.analyze(id);
        }}
        onChoose={(id) => {
          void run(async () => {
            await pause();
            await runtime.choose(id);
            setSheet(undefined);
          });
        }}
        onRemove={(id) => {
          void run(async () => {
            await pause();
            await runtime.remove(id);
            setRemoved(id);
          });
        }}
        onRetry={(id) => {
          void run(async () => {
            await pause();
            setRetry(id);
            setSheet('retry');
          });
        }}
      />
    ) : (
      <View style={s.empty}>
        <ClipboardList size={32} color={colors.mutedForeground} />
        <AppText variant="cardTitle">还没有练习报告</AppText>
        <Button onPress={() => setSheet('add')}>添加练习</Button>
      </View>
    );
  }
  return (
    <Screen>
      <View style={s.page}>
        <View style={s.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="返回"
            style={s.icon}
            onPress={() => {
              void run(async () => {
                await pause();
                router.back();
              });
            }}
          >
            <ArrowLeft size={24} color={colors.foreground} />
          </Pressable>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || !!exam}
            trailing={<ChevronDown size={14} color={colors.foreground} />}
            onPress={() => setSheet('level')}
          >
            {levels[r?.level ?? level]}
          </Button>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={captions ? '关闭字幕' : '显示字幕'}
            style={s.icon}
            onPress={() => setCaptions((v) => !v)}
          >
            <AppText color={captions ? colors.primary : colors.mutedForeground}>
              字
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="显示题目图片"
            style={s.icon}
            disabled={!current?.image}
            onPress={() => setPicture((v) => !v)}
          >
            <ImageIcon
              size={20}
              color={
                current?.image ? colors.foreground : colors.mutedForeground
              }
            />
          </Pressable>
        </View>
        <View style={s.segments}>
          {(
            [
              ['list', '清单练习'],
              ['free', '自由练习'],
              ['exam', '模拟考试'],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={(r?.mode ?? mode) === value ? 'secondary' : 'ghost'}
              disabled={busy || !!exam}
              onPress={() =>
                value === 'exam'
                  ? setSheet('exam')
                  : void run(() => switchMode(value))
              }
            >
              {label}
            </Button>
          ))}
        </View>
        <View style={s.status}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              voice.phase === 'speaking' ? '打断老师' : '麦克风音量'
            }
            onPress={() => {
              if (voice.phase === 'speaking') interruptVoiceResponse();
            }}
            style={s.waveButton}
          >
            <View style={s.wave}>
            {[0.5, 0.8, 1, 0.8, 0.5].map((scale, i) => (
              <View
                key={i}
                style={[
                  s.bar,
                  { height: voice.muted ? 6 : 8 + (0.55 + voice.level * 0.45) * 26 * scale },
                ]}
              />
            ))}
            </View>
          </Pressable>
          <AppText
            variant="caption"
            color={
              error || reportError ? colors.destructive : colors.mutedForeground
            }
          >
            {error ||
              reportError ||
              (busy
                ? '正在处理…'
                : r?.endedAt
                  ? '报告已保存'
                  : voice.muted && active
                    ? '麦克风已关闭'
                    : voice.message || '准备开始')}
            {exam
              ? ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
              : ''}
          </AppText>
        </View>
        {picture && current?.image ? (
          <SharedMaterial
            bankId="opi"
            uri={current.image}
            label={current.imageAlt}
          />
        ) : null}
        <ScrollView
          ref={chat}
          style={{ flex: 1 }}
          contentContainerStyle={s.chat}
          onScroll={(event) => {
            const { contentOffset, layoutMeasurement, contentSize } =
              event.nativeEvent;
            following.current =
              contentOffset.y + layoutMeasurement.height >=
              contentSize.height - 80;
          }}
          scrollEventThrottle={100}
          onContentSizeChange={() => {
            if (following.current)
              chat.current?.scrollToEnd({ animated: true });
          }}
        >
          {captions
            ? voice.messages.map((m) => (
                <View key={`${m.role}:${m.id}`} style={{ gap: spacing[2] }}>
                  <AppText variant="caption" color={colors.mutedForeground}>
                    {m.role === 'teacher' ? 'ICAO Teacher' : 'You'}
                  </AppText>
                  <AppText
                    color={
                      m.role === 'teacher'
                        ? colors.foreground
                        : colors.mutedForeground
                    }
                  >
                    {m.text}
                  </AppText>
                </View>
              ))
            : null}
          {!active && !voice.messages.length ? (
            <View style={s.empty}>
              <ClipboardList size={30} color={colors.mutedForeground} />
              <AppText variant="cardTitle">
                {r?.endedAt
                  ? '本轮练习已结束'
                  : current
                    ? '准备好就开始对练'
                    : (r?.mode ?? mode) === 'free'
                      ? '聊聊你的飞行经历'
                      : '把想练的题目加入清单'}
              </AppText>
              {current ? (
                <AppText>{current.text}</AppText>
              ) : (
                <Button variant="outline" onPress={() => setSheet('add')}>
                  添加练习
                </Button>
              )}
            </View>
          ) : null}
        </ScrollView>
        <View style={s.progress}>
          <Button
            variant="outline"
            size="sm"
            leading={<ClipboardList size={16} color={colors.foreground} />}
            onPress={() => setSheet('report')}
          >
            对练报告 · {done}/{visible.length}
          </Button>
          {!exam ? (
            <Button
              variant="outline"
              size="sm"
              leading={<Plus size={16} color={colors.foreground} />}
              onPress={() => setSheet('add')}
            >
              添加练习
            </Button>
          ) : null}
        </View>
        <View style={s.controls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={active ? '切换麦克风' : '开始对练'}
            disabled={busy || !!r?.endedAt || (!!exam && seconds === 0)}
            style={s.control}
            onPress={() => {
              if (active) void run(toggleVoiceMute);
              else setSheet('consent');
            }}
          >
            {active && voice.muted ? (
              <MicOff size={28} color={colors.foreground} />
            ) : (
              <Mic size={28} color={colors.primary} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="结束本轮"
            disabled={busy}
            style={s.control}
            onPress={() => {
              void run(finish);
            }}
          >
            <X size={28} color={colors.destructive} />
          </Pressable>
        </View>
        <View style={s.progress}>
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              void run(async () => {
                setHistory(await listPracticeReports());
                setSheet('history');
              });
            }}
          >
            历史报告
          </Button>
          {r?.endedAt ? (
            <Button
              variant="outline"
              size="sm"
              onPress={() => {
                void run(async () => {
                  await pause();
                  clearVoiceConversation();
                  await runtime.create(level, 'list', []);
                  setSheet('add');
                });
              }}
            >
              新一轮练习
            </Button>
          ) : null}
        </View>
      </View>
      <BottomSheet
        visible={!!sheet}
        onClose={() => {
          if (!busy) setSheet(undefined);
        }}
        accessibilityLabel="对练面板"
      >
        <View style={{ gap: spacing[4] }}>
          {sheet === 'report' ? (
            <>
              <AppText variant="sectionTitle">对练报告</AppText>
              {removed ? (
                <Button
                  variant="outline"
                  onPress={() => {
                    void run(async () => {
                      await runtime.remove(removed, false);
                      setRemoved(undefined);
                    });
                  }}
                >
                  已移除题目 · 撤销
                </Button>
              ) : null}
              {reportView()}
            </>
          ) : null}
          {sheet === 'level' ? (
            <>
              <AppText variant="sectionTitle">练习等级</AppText>
              {(Object.keys(levels) as PracticeLevel[]).map((value) => (
                <Button
                  key={value}
                  variant="outline"
                  disabled={busy}
                  onPress={() => {
                    void run(async () => {
                      await pause();
                      if (r && !r.endedAt)
                        await runtime.change((r) => ({ ...r, level: value }));
                      setLevel(value);
                      setSheet(undefined);
                    });
                  }}
                >
                  {levels[value]}
                </Button>
              ))}
            </>
          ) : null}
          {sheet === 'add' ? (
            <>
              <View style={s.progress}>
                <Button
                  variant="outline"
                  onPress={() => {
                    void run(async () => {
                      await pause();
                      await ensure();
                      setSheet('custom');
                    });
                  }}
                >
                  语音添加自定义问题
                </Button>
              </View>
              <PracticeChooser
                onAdd={async (qs) => {
                  await pause();
                  await ensure();
                  await runtime.add(qs);
                  setSheet('report');
                }}
              />
            </>
          ) : null}
          {sheet === 'custom' ? (
            <PracticeRecorder
              label="说出你想练习的问题"
              onSave={async (_asset, text) => {
                await runtime.add([
                  {
                    id: randomUUID(),
                    text,
                    category: '自定义',
                    kind: 'practice',
                  },
                ]);
                setSheet('report');
              }}
            />
          ) : null}
          {sheet === 'retry' && retry ? (
            <PracticeRecorder
              label="再次回答"
              onSave={async (asset, text) => {
                await runtime.answer(retry, asset, text);
                setSheet('report');
              }}
            />
          ) : null}
          {sheet === 'consent' ? (
            <>
              <AppText variant="sectionTitle">开启语音对练</AppText>
              <AppText>
                麦克风声音和练习内容将发送给豆包实时语音服务。原始回答录音、转写和
                AI
                建议保存在你的私人报告中，可跨端回看并删除，不会自动共享给老师。
              </AppText>
              <Button
                disabled={busy}
                onPress={() => {
                  void run(connect);
                }}
              >
                同意并开始
              </Button>
            </>
          ) : null}
          {sheet === 'exam' ? (
            <>
              <AppText variant="sectionTitle">15 分钟 OPI 模拟考试</AppText>
              <AppText>
                从全部有权限的 OPI 题库抽取 10
                道题，按顺序作答。离线、切后台或退出仍继续计时，返回后恢复。可重听当前题，纠错和讲解在结束后查看。
              </AppText>
              <Button
                disabled={busy}
                onPress={() => {
                  void run(async () => {
                    await pause();
                    const questions = await examQuestions();
                    clearVoiceConversation();
                    await runtime.create(level, 'exam', questions);
                    setMode('exam');
                    setSheet('consent');
                  });
                }}
              >
                抽题并开始计时
              </Button>
            </>
          ) : null}
          {sheet === 'history' ? (
            <>
              <AppText variant="sectionTitle">历史报告</AppText>
              {history.length ? (
                history.map((h) => (
                  <View key={h.id} style={s.history}>
                    <Button
                      style={{ flex: 1 }}
                      variant="outline"
                      onPress={() => {
                        void run(async () => {
                          await pause();
                          clearVoiceConversation();
                          await runtime.open(h.id);
                          setLevel(h.level);
                          setMode(h.mode);
                          setSheet(h.endedAt ? 'report' : undefined);
                        });
                      }}
                    >
                      {h.mode === 'exam' ? '模拟考试' : '口语对练'} ·{' '}
                      {new Date(h.createdAt).toLocaleDateString()} ·{' '}
                      {h.answered}/{h.total}
                      {h.endedAt ? '' : ' · 可恢复'}
                    </Button>
                    <Button
                      variant="outline"
                      onPress={() => {
                        setDeleteId(h.id);
                        setSheet('delete');
                      }}
                    >
                      删除
                    </Button>
                  </View>
                ))
              ) : (
                <View style={s.empty}>
                  <ClipboardList size={28} color={colors.mutedForeground} />
                  <AppText variant="cardTitle">还没有历史报告</AppText>
                </View>
              )}
            </>
          ) : null}
          {sheet === 'delete' ? (
            <>
              <AppText variant="sectionTitle">删除这份报告？</AppText>
              <AppText>这份报告的全部录音、转写和建议将被删除。</AppText>
              <Button
                variant="destructive"
                disabled={busy}
                onPress={() => {
                  void run(async () => {
                    await pause();
                    await deletePracticeReport(deleteId!);
                    setHistory(await listPracticeReports());
                    if (r?.id === deleteId)runtime.reset();
                    setSheet('history');
                  });
                }}
              >
                删除整份报告
              </Button>
            </>
          ) : null}
          {error ? (
            <AppText accessibilityRole="alert" color={colors.destructive}>
              {error}
            </AppText>
          ) : null}
        </View>
      </BottomSheet>
    </Screen>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, minHeight: 480 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  icon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segments: {
    flexDirection: 'row',
    justifyContent: 'center',
    backgroundColor: colors.muted,
    borderRadius: radii.full,
    padding: spacing[1],
  },
  chat: { gap: spacing[5], paddingVertical: spacing[6] },
  empty: { gap: spacing[4], paddingVertical: spacing[8], alignItems: 'center' },
  status: {
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 132,
    paddingTop: spacing[5],
    justifyContent: 'center',
  },
  waveButton: { width: 64, height: 64, borderRadius: radii.lg, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  wave: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 4 },
  bar: { width: 4, borderRadius: radii.full, backgroundColor: colors.primary },
  progress: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
    flexWrap: 'wrap',
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    paddingVertical: spacing[4],
  },
  control: {
    width: 72,
    height: 72,
    borderRadius: radii.full,
    backgroundColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  history: { flexDirection: 'row', gap: spacing[2], alignItems: 'center' },
});
