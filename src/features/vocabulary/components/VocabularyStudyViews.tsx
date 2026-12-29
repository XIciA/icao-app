import { WordLookup } from '@/features/discovery-next/WordLookup';
import type { SelectedWord } from '@/features/question-bank/static-word-lookup/context';
import { VocabularyLearningDetails } from './VocabularyLearningDetails';
import { OfflineBadge } from '@/features/question-bank/components/OfflineBadge';
import { Check, CheckCircle2, ChevronLeft, RotateCcw, SlidersHorizontal, Star, Volume2 } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen, Tag } from '@/components/ui';
import { colors, spacing } from '@/theme';

import { isWordFavorite } from '../favorites';
import { progressFor } from '../progress-store';
import { primaryOriginalExampleFor } from '../original-examples';
import { speakVocabulary, speakVocabularyWithFeedback, stopVocabularySpeech } from '../speech';
import {
  resolveVocabularySpeechPlan,
  useVocabularySpeechSettings,
  type VocabularySpeechPlan,
} from '../speech-settings';
import type { VocabularyState, VocabularyWord, VocabularyWordStatus } from '../types';
import { VocabularyFrequency } from './VocabularyFrequency';
import { VocabularyProgress } from './VocabularyProgress';
import { VocabularySpeechSettingsSheet } from './VocabularySpeechSettingsSheet';

export type VocabularySessionSummary = Record<'known' | 'vague' | 'forgot' | 'wrong', number>;

function speakByPlan(plan: VocabularySpeechPlan) {
  if (plan.word && plan.example) {
    return speakVocabulary(plan.word, plan.example);
  }
  if (plan.word) {
    return speakVocabulary(plan.word);
  }
  if (plan.example) {
    return speakVocabulary(plan.example);
  }
  return Promise.resolve(false);
}

const statusChipStyles: Record<
  Exclude<VocabularyWordStatus, 'new'>,
  { bg: string; color: string; label: string }
> = {
  forgot: { bg: '#ffecee', color: '#d70015', label: '忘记' },
  vague: { bg: '#fff3e5', color: '#c96000', label: '模糊' },
  known: { bg: '#e6f7ec', color: '#248a3d', label: '认识' },
  wrong: { bg: '#ffecee', color: '#d70015', label: '已标记：记错' },
};

export function VocabularyStudyView({
  bookName,
  offline = false,
  busy = false,
  savedStatus,
  words,
  index,
  revealed,
  state,
  onExit,
  onChoose,
  onWrong,
  onNext,
  onToggleFavorite,
}: {
  bookName?: string;
  offline?: boolean;
  busy?: boolean;
  savedStatus?: VocabularyWordStatus;
  words: VocabularyWord[];
  index: number;
  revealed: boolean;
  state: VocabularyState;
  onExit: () => void;
  onChoose: (status: Exclude<VocabularyWordStatus, 'new' | 'wrong'>) => Promise<unknown> | unknown;
  onWrong: () => Promise<unknown> | unknown;
  onNext: () => void;
  onToggleFavorite: () => Promise<unknown> | unknown;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useLayoutDimensions();
  const narrow = width <= 380;
  const shortLandscape = height <= 540;
  const word = words[index];
  const [speechLoading, setSpeechLoading] = useState(false);
  const [lookup, setLookup] = useState<SelectedWord>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const speechRequest = useRef(0);
  const speechPending = useRef(false);
  const { settings, ready: speechReady, setSetting } = useVocabularySpeechSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const enteredWordKeyRef = useRef<string | undefined>(undefined);

  const activeWordId = word?.id;
  const activePronunciation = word ? (word.pronunciationText ?? word.word) : undefined;
  const entryKey = activeWordId ? `${activeWordId}:${index}` : undefined;
  const progress = word ? progressFor(word.id, state) : undefined;
  const markedWrong = savedStatus === 'wrong';
  const learned = words.filter(item => (state.words[item.id]?.status ?? 'new') !== 'new').length;
  const favorite = word ? isWordFavorite({ word: word.word, wordId: word.id }, state) : false;
  const muted = !settings.auto;

  useEffect(() => {
    const requests = speechRequest;
    return () => {
      requests.current++;
      speechPending.current = false;
      void stopVocabularySpeech();
    };
  }, [activeWordId]);

  useEffect(() => {
    if (!speechReady || !entryKey || !activePronunciation) return;
    if (enteredWordKeyRef.current === entryKey) return;
    enteredWordKeyRef.current = entryKey;
    speechRequest.current++;
    speechPending.current = false;
    setSpeechLoading(false);
    const plan = resolveVocabularySpeechPlan(settingsRef.current, 'enter', activePronunciation);
    void speakByPlan(plan);
  }, [speechReady, entryKey, activePronunciation]);

  const stopActiveSpeech = () => {
    speechRequest.current++;
    speechPending.current = false;
    setSpeechLoading(false);
    void stopVocabularySpeech();
  };

  const openLookup = (selection: SelectedWord) => {
    stopActiveSpeech();
    setLookup(selection);
  };
  const openHeadword = () => {
    if (!word || !revealed) return;
    const example = primaryOriginalExampleFor(word);
    openLookup({ word: word.word, sentence: example?.text ?? '', translation: example?.translation });
  };
  useEffect(() => setLookup(undefined), [entryKey]);

  const openSpeechSettings = () => {
    stopActiveSpeech();
    setSettingsOpen(true);
  };

  const playWord = () => {
    if (!word || speechPending.current) return;
    const request = ++speechRequest.current;
    speechPending.current = true;
    setSpeechLoading(true);
    const release = () => {
      if (request !== speechRequest.current) return false;
      speechPending.current = false;
      setSpeechLoading(false);
      return true;
    };
    void speakVocabularyWithFeedback(word.pronunciationText ?? word.word, undefined, release).finally(release);
  };

  const choose = (status: Exclude<VocabularyWordStatus, 'new' | 'wrong'>) => {
    if (!word) return;
    void onChoose(status);
    const plan = resolveVocabularySpeechPlan(
      settingsRef.current,
      'reveal',
      word.pronunciationText ?? word.word,
      primaryOriginalExampleFor(word)?.text,
    );
    void speakByPlan(plan);
  };

  const chip = savedStatus && savedStatus !== 'new' ? statusChipStyles[savedStatus] : undefined;

  return (
    <Screen canvas={colors.secondary} contentStyle={styles.zero}>
      <View style={[styles.topBar, shortLandscape && styles.topBarCompact]}>
        <Pressable
          accessibilityLabel="返回上一页"
          accessibilityRole="button"
          disabled={busy}
          hitSlop={8}
          onPress={() => {
            stopActiveSpeech();
            onExit();
          }}
          style={[styles.iconButton, (narrow || shortLandscape) && styles.iconButtonCompact]}
        >
          <ChevronLeft color={colors.foreground} size={21} />
        </Pressable>

        <View style={styles.progressSlot}>
          <View style={[styles.progressPill, narrow && styles.progressPillNarrow]}>
            <AppText
              accessibilityHint={word ? '第 ' + (index + 1) + ' 词' : undefined}
              numberOfLines={1}
              style={[styles.progressText, narrow && styles.progressTextNarrow]}
              variant="button"
            >
              已学 {learned} / {words.length}
            </AppText>
          </View>
          <OfflineBadge offline={offline} />
        </View>

        {word ? (
          <View style={[styles.topRightActions, narrow && styles.topRightActionsNarrow]}>
            <Pressable
              accessibilityLabel={favorite ? '取消收藏' : '收藏'}
              accessibilityRole="button"
              accessibilityState={{ busy, selected: favorite }}
              disabled={busy}
              hitSlop={6}
              onPress={() => void onToggleFavorite()}
              style={[styles.iconButton, (narrow || shortLandscape) && styles.iconButtonCompact]}
            >
              <Star
                color={favorite ? '#e08e00' : '#8e8e93'}
                fill={favorite ? '#e08e00' : 'transparent'}
                size={20}
              />
            </Pressable>

            <Pressable
              accessibilityLabel={muted ? '背词设置（自动朗读已关闭）' : '背词设置'}
              accessibilityRole="button"
              accessibilityState={{ busy }}
              disabled={busy}
              hitSlop={6}
              onPress={openSpeechSettings}
              style={[
                styles.iconButton,
                (narrow || shortLandscape) && styles.iconButtonCompact,
                muted && styles.iconButtonMuted,
              ]}
              testID="vocabulary-speech-settings-button"
            >
              <SlidersHorizontal
                color={muted ? colors.accent : colors.foreground}
                size={18}
              />
              {muted ? (
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={styles.muteDot}
                  testID="vocabulary-speech-muted-dot"
                />
              ) : null}
            </Pressable>
          </View>
        ) : (
          <View style={styles.topRightSpacer} />
        )}
      </View>

      <VocabularyProgress thin value={words.length ? learned / words.length : 0} />

      {word ? (
        <>
          <ScrollView
            key={word.id}
            contentContainerStyle={[
              styles.studyContent,
              shortLandscape && styles.studyContentCompact,
            ]}
            showsVerticalScrollIndicator={false}
          >
            <View
              style={[
                styles.card,
                narrow && styles.cardNarrow,
                shortLandscape && styles.cardCompact,
              ]}
            >
              <View style={styles.between}>
                <AppText numberOfLines={1} style={styles.book}>{bookName}</AppText>
                <VocabularyFrequency compact word={word} />
              </View>

              <View
                style={[
                  styles.wordCenter,
                  revealed && styles.wordCenterRevealed,
                  shortLandscape && styles.wordCenterCompact,
                ]}
              >
                <AppText
                  accessibilityRole="header"
                  accessibilityHint={revealed ? '点按查词' : undefined}
                  onPress={revealed ? openHeadword : undefined}
                  style={[styles.studyWord, shortLandscape && styles.studyWordCompact]}
                  variant="pageTitle"
                >
                  {word.word}
                </AppText>
                <Pressable
                  accessibilityLabel={'播放' + word.word + '发音'}
                  accessibilityRole="button"
                  accessibilityState={{ busy: speechLoading }}
                  disabled={speechLoading}
                  hitSlop={5}
                  onPress={playWord}
                  style={styles.sound}
                >
                  <Volume2 color="#007aff" size={15} />
                  <AppText style={styles.playText}>{speechLoading ? '加载中' : '播放发音'}</AppText>
                </Pressable>
                {!revealed ? (
                  <View style={styles.prompt}>
                    <AppText style={styles.recallHint}>先回忆中文释义，再点下方自评</AppText>
                    {progress && progress.status !== 'new' ? (
                      <Tag tone="muted">上次：{statusText[progress.status]}</Tag>
                    ) : null}
                  </View>
                ) : null}
              </View>

              {revealed ? (
                <View style={styles.reveal}>
                  <View style={styles.between}>
                    <AppText style={styles.sectionLabel}>释义</AppText>
                    {chip ? (
                      <View style={[styles.statusChip, { backgroundColor: chip.bg }]}>
                        <AppText style={[styles.statusChipText, { color: chip.color }]}>
                          {chip.label}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  <AppText style={styles.meaning}>
                    {word.learningContent?.partOfSpeech ? (
                      <AppText style={styles.partOfSpeech}>
                        {word.learningContent.partOfSpeech}{' '}
                      </AppText>
                    ) : null}
                    {word.meaning}
                  </AppText>
                  <VocabularyLearningDetails word={word} onLookup={openLookup} />
                </View>
              ) : null}
            </View>
          </ScrollView>

          <View
            style={[
              styles.actionsWrap,
              { paddingBottom: Math.max(insets.bottom, spacing[4]) },
            ]}
          >
            <View style={styles.actionsInner}>
              {revealed ? (
                <View key={word.id + ':revealed'} style={styles.actionRow}>
                  <Pressable
                    accessibilityLabel={markedWrong ? '已标记记错' : '记错了'}
                    accessibilityRole="button"
                    accessibilityState={{ busy, disabled: busy || markedWrong }}
                    disabled={busy || markedWrong}
                    onPress={() => void onWrong()}
                    style={[
                      styles.flexButton,
                      styles.wrongButton,
                      markedWrong && styles.markedWrong,
                    ]}
                  >
                    {markedWrong ? <Check color="#fff" size={15} /> : null}
                    <AppText color={markedWrong ? '#fff' : '#d70015'} variant="button">
                      {markedWrong ? '已标记记错' : '记错了'}
                    </AppText>
                  </Pressable>
                  <Button
                    disabled={busy}
                    onPress={() => {
                      stopActiveSpeech();
                      onNext();
                    }}
                    style={[styles.flexButton, styles.blue, styles.next]}
                  >
                    {index === words.length - 1 ? '完成本轮' : '下一词'}
                  </Button>
                </View>
              ) : (
                <View key={word.id + ':rating'} style={styles.actionRow}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => choose('forgot')}
                    style={[styles.flexButton, styles.rateButton, styles.forget]}
                  >
                    <AppText color="#d70015" variant="button">忘记</AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => choose('vague')}
                    style={[styles.flexButton, styles.rateButton, styles.vague]}
                  >
                    <AppText color="#c96000" variant="button">模糊</AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => choose('known')}
                    style={[styles.flexButton, styles.rateButton, styles.known]}
                  >
                    <AppText color="#248a3d" variant="button">认识</AppText>
                  </Pressable>
                </View>
              )}
            </View>
          </View>

          {lookup && revealed && <WordLookup {...lookup} source="vocabulary" onClose={() => setLookup(undefined)}
            vocabularyWord={lookup.word === word.word ? word : undefined} />}
          <VocabularySpeechSettingsSheet
            onChange={(key, value) => {
              void setSetting(key, value);
            }}
            onClose={() => setSettingsOpen(false)}
            settings={settings}
            visible={settingsOpen}
          />
        </>
      ) : null}
    </Screen>
  );
}

const statusText: Record<VocabularyWordStatus, string> = {
  new: '未学',
  known: '认识',
  vague: '模糊',
  forgot: '忘记',
  wrong: '记错',
};

export function VocabularyCompletionView({
  returnLabel = '返回词书',
  total,
  summary,
  onBack,
  onRestart,
  onReview,
  onViewWords,
}: {
  total: number;
  summary: VocabularySessionSummary;
  returnLabel?: string;
  onBack: () => void;
  onRestart: () => void;
  onReview: () => void;
  onViewWords: () => void;
}) {
  const needsReview = summary.vague + summary.forgot + summary.wrong;
  return (
    <Screen scroll contentStyle={styles.completionZero} header={<TopBar title="学习完成" onBack={onBack} />}>
      <View style={styles.completionPage}>
        <View style={styles.done}>
          <View style={styles.medallion}><CheckCircle2 color="#248a3d" size={28} /></View>
          <View style={styles.prompt}>
            <AppText style={styles.doneHeading}>本轮学习完成</AppText>
            <AppText style={styles.book}>本次共学习 {total} 个高频航空词汇</AppText>
          </View>
          <View style={styles.summaryGrid}>
            {(['known', 'vague', 'forgot', 'wrong'] as const).map(key => (
              <View style={styles.summaryCard} key={key}>
                <AppText style={styles.summaryValue}>{summary[key]}</AppText>
                <AppText variant="caption">{statusText[key]}</AppText>
              </View>
            ))}
          </View>
        </View>
        <Button style={[styles.cta, styles.blue]} leading={<RotateCcw size={15} color="#fff" />} disabled={!needsReview} onPress={onReview}>复习本轮薄弱词</Button>
        <View style={styles.actionRow}>
          <Button onPress={onBack} variant="outline" style={[styles.flexButton, styles.soft]}>{returnLabel}</Button>
          <Button onPress={onRestart} variant="outline" style={[styles.flexButton, styles.soft]}>再学一遍</Button>
        </View>
        <Button onPress={onViewWords} variant="ghost">查看本轮单词</Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  zero: { paddingHorizontal: 0, backgroundColor: colors.secondary },
  completionZero: { paddingHorizontal: 0, backgroundColor: '#fff' },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: 14,
    gap: 8,
  },
  topBarCompact: { minHeight: 46 },
  iconButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderColor: 'rgba(15,23,42,0.08)',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0 2px 10px rgba(15,23,42,.06), 0 0.5px 1px rgba(15,23,42,.08)',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  iconButtonCompact: { borderRadius: 18, height: 36, width: 36 },
  iconButtonMuted: {
    backgroundColor: '#fff8ef',
    borderColor: 'rgba(201,96,0,0.22)',
  },
  muteDot: {
    backgroundColor: colors.accent,
    borderColor: '#ffffff',
    borderRadius: 5,
    borderWidth: 1.5,
    height: 9,
    position: 'absolute',
    right: 6,
    top: 6,
    width: 9,
  },
  progressSlot: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minWidth: 0,
  },
  progressPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderColor: 'rgba(15,23,42,0.08)',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    height: 32,
    justifyContent: 'center',
    paddingHorizontal: 13,
  },
  progressPillNarrow: { height: 30, paddingHorizontal: 10 },
  progressText: {
    color: colors.foreground,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  progressTextNarrow: { fontSize: 12.5 },
  topRightActions: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  topRightActionsNarrow: { gap: 6 },
  topRightSpacer: { width: 40 },
  studyContent: {
    alignSelf: 'center',
    flexGrow: 1,
    justifyContent: 'flex-start',
    maxWidth: 680,
    paddingBottom: 24,
    paddingHorizontal: 18,
    paddingTop: 18,
    width: '100%',
  },
  studyContentCompact: { paddingBottom: 14, paddingTop: 10 },
  card: {
    backgroundColor: '#ffffff',
    borderColor: 'rgba(15,23,42,0.06)',
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0 8px 28px rgba(15,23,42,.06), 0 1px 2px rgba(15,23,42,.04)',
    gap: 16,
    paddingHorizontal: 22,
    paddingBottom: 24,
    paddingTop: 18,
  },
  cardNarrow: { borderRadius: 20, paddingHorizontal: 16, paddingBottom: 18, paddingTop: 16 },
  cardCompact: { borderRadius: 20, gap: 12, paddingHorizontal: 18, paddingBottom: 16, paddingTop: 14 },
  between: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  book: { color: '#8e8e93', flexShrink: 1, fontSize: 13, fontWeight: '500', lineHeight: 18 },
  sectionLabel: { color: '#6e6e73', fontSize: 13, fontWeight: '600', lineHeight: 18 },
  wordCenter: {
    alignItems: 'center',
    gap: 13,
    paddingBottom: 12,
    paddingHorizontal: 6,
    paddingTop: 16,
  },
  wordCenterRevealed: { paddingBottom: 6, paddingTop: 12 },
  wordCenterCompact: { gap: 8, paddingBottom: 6, paddingTop: 8 },
  studyWord: {
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: -0.85,
    lineHeight: undefined,
    textAlign: 'center',
  },
  studyWordCompact: { fontSize: 26 },
  sound: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,122,255,.1)',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 7,
    justifyContent: 'center',
    minHeight: 38,
    paddingHorizontal: 16,
  },
  playText: { color: '#007aff', fontSize: 13.5, fontWeight: '600', lineHeight: 18 },
  recallHint: { color: '#8e8e93', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  reveal: {
    borderTopColor: 'rgba(60,60,67,.12)',
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 12,
    paddingTop: 16,
  },
  statusChip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusChipText: { fontSize: 12.5, fontWeight: '600', lineHeight: 16 },
  partOfSpeech: { color: '#007aff', fontSize: 14, fontWeight: '600' },
  meaning: { fontSize: 20, fontWeight: '600', letterSpacing: -0.32, lineHeight: 28 },
  prompt: { alignItems: 'center', gap: 8, marginTop: 2 },
  actionsWrap: {
    backgroundColor: 'rgba(245,245,247,.94)',
    borderTopColor: 'rgba(60,60,67,.09)',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
    width: '100%',
  },
  actionsInner: { alignSelf: 'center', maxWidth: 680, width: '100%' },
  actionRow: { flexDirection: 'row', gap: 10 },
  flexButton: {
    alignItems: 'center',
    borderRadius: 15,
    flex: 1,
    flexDirection: 'row',
    gap: 5,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: 6,
  },
  rateButton: { minHeight: 52 },
  next: { flex: 1.55 },
  forget: { backgroundColor: '#ffecee' },
  vague: { backgroundColor: '#fff3e5' },
  known: { backgroundColor: '#e6f7ec' },
  wrongButton: {
    backgroundColor: '#ffffff',
    borderColor: 'rgba(15,23,42,0.10)',
    borderWidth: StyleSheet.hairlineWidth,
  },
  markedWrong: { backgroundColor: '#d70015', borderColor: 'transparent' },
  cta: { borderRadius: 14, minHeight: 46 },
  soft: { backgroundColor: '#f5f5f7', borderWidth: 0 },
  blue: { backgroundColor: '#007aff', borderWidth: 0 },
  completionPage: { alignSelf: 'center', gap: 16, maxWidth: 776, padding: 18, width: '100%' },
  done: { alignItems: 'center', backgroundColor: '#f5f5f7', borderRadius: 26, gap: 16, paddingBottom: 22, paddingHorizontal: 18, paddingTop: 28 },
  medallion: { alignItems: 'center', backgroundColor: 'rgba(36,138,61,.13)', borderRadius: 18, height: 60, justifyContent: 'center', width: 60 },
  doneHeading: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5, lineHeight: 29 },
  summaryGrid: { borderTopColor: 'rgba(60,60,67,.12)', borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', paddingTop: 14, width: '100%' },
  summaryCard: { alignItems: 'center', flex: 1, gap: 3, paddingVertical: 4 },
  summaryValue: { fontSize: 20, fontVariant: ['tabular-nums'], fontWeight: '700', lineHeight: 26 },
});
