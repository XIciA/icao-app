import spellingByCase from '@/features/question-bank/static-word-lookup/data/context-initialisms.json';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AppText, BottomSheet, Button } from '@/components/ui';
import { AlertCircle, BookOpen, Plane, Star, Volume2, X } from '@/components/ui/icons';
import { vocabularyTerms } from '@icao/contracts/vocabulary-live';
import { definitionFor, matchContext, type SelectedWord } from '@/features/question-bank/static-word-lookup/context';
import { VocabularyLearningDetails } from '@/features/vocabulary/components/VocabularyLearningDetails';
import { extensionHeadword } from '@/features/vocabulary/discovery-extensions';
import type { FavoriteSource } from '@/features/vocabulary/favorites';
import { currentVocabularyRelease, subscribeVocabularyCatalog } from '@/features/vocabulary/live-catalog';
import { originalExamplesFor } from '@/features/vocabulary/original-examples';
import type { VocabularyWord } from '@/features/vocabulary/types';
import { useWordLookupUpdates } from '@/features/question-bank/static-word-lookup/use-word-lookup';
import { useWordFavorites } from '@/features/vocabulary/progress-store';
import { speakVocabulary, stopVocabularySpeech } from '@/features/vocabulary/speech';
import { colors, motion, radii, spacing } from '@/theme';

export type WordLookupProps = SelectedWord & {
  source?: FavoriteSource;
  readOnly?: boolean;
  vocabularyWord?: VocabularyWord;
  onLookedUp?: (word: string) => void;
  onFavorited?: (word: string) => void;
  onClose: () => void;
};

type WordFavoritesResult = ReturnType<typeof useWordFavorites> & {
  error?: boolean;
  retry?: () => void;
};

type SpeechPhase = 'idle' | 'playing' | 'error';

type SentenceSegment = {
  text: string;
  highlight: boolean;
};

const AMBER_SOFT_BG = 'rgba(183, 118, 16, 0.12)';
const DESTRUCTIVE_SOFT_BG = 'rgba(215, 0, 21, 0.08)';
const BODY_SECONDARY_INK = '#3A3A3C';

const contextInitialisms = new Set(spellingByCase);
const letterIpa = 'eɪ biː siː diː iː ɛf dʒiː eɪtʃ aɪ dʒeɪ keɪ ɛl ɛm ɛn oʊ piː kjuː ɑr ɛs tiː juː viː dʌbəljuː ɛks waɪ ziː'.split(' ');

function cleanDisplayWord(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const stripped = trimmed.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').trim();
  return stripped || trimmed;
}

function hasPronounceableContent(value: string): boolean {
  return /[A-Za-z0-9]/.test(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSentenceSegments(sentence: string, candidates: readonly string[]): SentenceSegment[] {
  for (const candidate of candidates) {
    const target = candidate.trim();
    if (!target) continue;
    const startsWord = /^[A-Za-z0-9]/.test(target);
    const endsWord = /[A-Za-z0-9]$/.test(target);
    const pattern = `${startsWord ? '\\b' : ''}${escapeRegExp(target)}${endsWord ? '\\b' : ''}`;
    const parts = sentence.split(new RegExp(`(${pattern})`, 'gi'));
    if (parts.length > 1) {
      const lowerTarget = target.toLowerCase();
      return parts
        .filter((part) => part.length > 0)
        .map((part) => ({
          text: part,
          highlight: part.toLowerCase() === lowerTarget,
        }));
    }
  }
  return [{ text: sentence, highlight: false }];
}

function resolveFavoriteErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/learning_owner_or_generation_changed|auth|unauthorized|401|sign[_-]?in/i.test(message)) {
    return '当前账号状态已更新，请登录后重试收藏。';
  }
  return '收藏保存尚未完成，请稍后重试。';
}

export function WordLookup({
  word, sentence, offset, translation, source, readOnly, vocabularyWord, onLookedUp, onFavorited, onClose,
}: WordLookupProps) {
  const release = useSyncExternalStore(subscribeVocabularyCatalog, currentVocabularyRelease, currentVocabularyRelease);
  const lookupRevision = useWordLookupUpdates();
  const wordFavorites: WordFavoritesResult = useWordFavorites();

  const displayWord = useMemo(() => cleanDisplayWord(word), [word]);
  // Explicit headwords (word list, favorites, search) should not be replaced
  // by a different phrase which happens to appear in their example.
  const [singleWord, setSingleWord] = useState(() => offset == null &&
    (Boolean(vocabularyWord) || source === 'search' || source === 'vocabulary' || !source));
  const match = useMemo(() => {
    void lookupRevision;
    void release;
    return matchContext({ word: displayWord, sentence, offset });
  }, [displayWord, sentence, offset, lookupRevision, release]);
  const phrase = singleWord ? undefined : match.phrase;
  const { entry, book } = useMemo(() => {
    void lookupRevision;
    void release;
    return definitionFor(phrase?.word ?? displayWord, phrase ? undefined : vocabularyWord);
  }, [displayWord, vocabularyWord, phrase, lookupRevision, release]);
  const trimmedSentence = sentence.trim();
  // The question bank normalizes lookup keys. Preserve the surface spelling
  // of a selected acronym without splitting its shared favorite identity.
  const surface = match.tokenRange ? sentence.slice(match.tokenRange.start, match.tokenRange.end) : displayWord;
  const initialism = !phrase && contextInitialisms.has(surface);
  const ipa = initialism
    ? '/' + Array.from(surface, c => letterIpa[c.charCodeAt(0) - 65]).join(' ') + '/'
    : entry?.ipa;
  const headword = initialism ? surface : entry?.word ?? (displayWord || '未选中词条');
  const extension = extensionHeadword(book);
  const pronounceWord = initialism ? surface : book && (book.word === headword || extension)
    ? book.pronunciationText || vocabularyTerms(book)[0] || headword : entry?.word ?? displayWord;
  const related = book ? [...new Set([
    ...vocabularyTerms(book).filter(term => term.toLowerCase() !== headword.toLowerCase() && !headword.includes('/')),
    ...(book.relatedExpressions ?? []),
  ])] : [];
  const canPronounce = hasPronounceableContent(pronounceWord);
  // The vocabulary publisher verifies recorded, source-backed example files.
  // A selected transcript sentence is NOT an independently playable asset.
  const recordedExample = book && (source === 'vocabulary' || source === 'search' || !source)
    && originalExamplesFor(book).some(example => example.text.trim() === trimmedSentence
      && (example.source.kind === 'question-bank' || book.example === example.text));
  const canonicalFavoriteWord = readOnly ? undefined : extension ?? entry?.word;
  const favoriteWordId = extension ? undefined : book?.id;
  const onLookupRef = useRef(onLookedUp);
  onLookupRef.current = onLookedUp;
  useEffect(() => {
    if (entry?.word) onLookupRef.current?.(entry.word);
  }, [entry?.word]);

  const showSourceWordHint = Boolean(
    entry && !phrase &&
      displayWord &&
      displayWord.replace(/\u2019/g, "'").toLowerCase() !==
        entry.word.replace(/\u2019/g, "'").toLowerCase(),
  );

  const sentenceSegments = useMemo(() => {
    if (!trimmedSentence) return [];
    const range = phrase ? match : match.tokenRange;
    if (range?.start != null && range.end != null) return [
      { text: sentence.slice(0, range.start).trimStart(), highlight: false },
      { text: sentence.slice(range.start, range.end), highlight: true },
      { text: sentence.slice(range.end).trimEnd(), highlight: false },
    ];
    const candidates = entry ? [displayWord, entry.word] : [displayWord];
    return buildSentenceSegments(trimmedSentence, candidates);
  }, [trimmedSentence, displayWord, entry, sentence, match, phrase]);

  const [speechPhase, setSpeechPhase] = useState<SpeechPhase>('idle');
  const speechGenerationRef = useRef(0);
  const speechBusyRef = useRef(false);
  const mountedRef = useRef(true);

  const [savingFavorite, setSavingFavorite] = useState(false);
  const savingFavoriteRef = useRef(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);

  const stopPronunciation = useCallback(() => {
    // A sheet that never started speech must not stop the next screen's audio.
    if (!speechBusyRef.current) return;
    speechGenerationRef.current += 1;
    speechBusyRef.current = false;
    void Promise.resolve(stopVocabularySpeech()).catch(() => undefined);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setSpeechPhase('idle');
    setFavoriteError(null);
    return () => {
      stopPronunciation();
    };
  }, [pronounceWord, stopPronunciation]);

  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        stopPronunciation();
        if (mountedRef.current) setSpeechPhase('idle');
      }
    });

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const onVisibilityChange = () => {
        if (document.hidden) {
          stopPronunciation();
          if (mountedRef.current) setSpeechPhase('idle');
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      return () => {
        appStateSub.remove();
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }

    return () => {
      appStateSub.remove();
    };
  }, [stopPronunciation]);

  const handleClose = useCallback(() => {
    stopPronunciation();
    onClose();
  }, [onClose, stopPronunciation]);

  const handlePlayPronunciation = useCallback(async (text = pronounceWord) => {
    if (!canPronounce || speechBusyRef.current) return;
    speechBusyRef.current = true;
    const requestId = ++speechGenerationRef.current;
    setSpeechPhase('playing');
    try {
      const played = await speakVocabulary(text);
      if (mountedRef.current && requestId === speechGenerationRef.current) {
        setSpeechPhase(played ? 'idle' : 'error');
      }
    } catch {
      if (mountedRef.current && requestId === speechGenerationRef.current) {
        setSpeechPhase('error');
      }
    } finally {
      if (requestId === speechGenerationRef.current) {
        speechBusyRef.current = false;
      }
    }
  }, [canPronounce, pronounceWord]);

  const isFavorited = Boolean(
    canonicalFavoriteWord &&
      wordFavorites.ready &&
      wordFavorites.isFavorite({ word: canonicalFavoriteWord, wordId: favoriteWordId }),
  );
  const favoriteReadError = !readOnly && Boolean(wordFavorites.error);
  const favoriteDisabled =
    !canonicalFavoriteWord ||
    !wordFavorites.ready ||
    savingFavorite ||
    favoriteReadError;

  const handleToggleFavorite = useCallback(async () => {
    if (!canonicalFavoriteWord || savingFavoriteRef.current || !wordFavorites.ready || favoriteReadError) {
      return;
    }
    savingFavoriteRef.current = true;
    setSavingFavorite(true);
    setFavoriteError(null);
    try {
      await wordFavorites.toggleFavorite({
        word: canonicalFavoriteWord,
        ...(source ? { source } : {}),
        ...(favoriteWordId ? { wordId: favoriteWordId } : {}),
      });
      if (!isFavorited && mountedRef.current) onFavorited?.(canonicalFavoriteWord);
    } catch (error) {
      if (mountedRef.current) {
        setFavoriteError(resolveFavoriteErrorMessage(error));
      }
    } finally {
      savingFavoriteRef.current = false;
      if (mountedRef.current) {
        setSavingFavorite(false);
      }
    }
  }, [canonicalFavoriteWord, favoriteReadError, wordFavorites, source, favoriteWordId, isFavorited, onFavorited]);

  const hasAviationMeaning = Boolean(entry?.aviationMeaning?.trim());
  const hasGeneralMeaning = Boolean(entry?.generalMeaning?.trim());
  const hasEntryMeanings = Boolean(entry && (hasAviationMeaning || hasGeneralMeaning));

  return (
    <BottomSheet
      accessibilityLabel="查词结果"
      dismissOnHandleDrag
      onClose={handleClose}
      scrollable
      visible
    >
      <View style={styles.sheetContent} testID="discovery-word-lookup">
        {match.phrase ? (
          <View style={styles.actionsRow}>
            {['短语 · ' + match.phrase.word, '单词 · ' + displayWord].map((label, index) => {
              const selected = singleWord === Boolean(index);
              return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected }}
                disabled={savingFavorite} onPress={() => setSingleWord(Boolean(index))}
                style={[styles.actionPill, selected ? styles.speakPill : styles.favoritePill]}>
                <AppText style={styles.actionPillLabel} color={selected ? colors.primary : colors.foreground}>
                  {label}
                </AppText>
              </Pressable>;
            })}
          </View>
        ) : null}
        <View style={styles.headerRow}>
          <View style={styles.wordColumn}>
            <AppText accessibilityRole="header" selectable style={styles.headword} testID="word-lookup-headword">
              {headword}
            </AppText>
            {ipa ? (
              <AppText color={colors.mutedForeground} selectable style={styles.ipa} testID="word-lookup-ipa">
                {ipa}
              </AppText>
            ) : null}
            {showSourceWordHint ? (
              <AppText color={colors.mutedForeground} variant="caption">
                {`原文：${displayWord}`}
              </AppText>
            ) : null}
          </View>
          <Pressable
            accessibilityLabel="关闭查词"
            accessibilityRole="button"
            onPress={handleClose}
            style={({ pressed }) => [styles.closeButton, pressed ? styles.pressed : null]}
            testID="word-lookup-close"
          >
            <X color={colors.mutedForeground} size={18} />
          </Pressable>
        </View>

        {canPronounce || canonicalFavoriteWord ? (
          <View style={styles.actionsRow}>
            {canPronounce ? (
              <Pressable
                accessibilityLabel={`播放${pronounceWord}发音`}
                accessibilityRole="button"
                accessibilityState={{
                  busy: speechPhase === 'playing',
                  disabled: speechPhase === 'playing',
                }}
                disabled={speechPhase === 'playing'}
                onPress={() => {
                  void handlePlayPronunciation();
                }}
                style={({ pressed }) => [
                  styles.actionPill,
                  styles.speakPill,
                  pressed || speechPhase === 'playing' ? styles.actionPillActive : null,
                ]}
                testID="word-lookup-pronounce"
              >
                <Volume2 color={colors.primary} size={17} />
                <AppText color={colors.primary} style={styles.actionPillLabel}>
                  {speechPhase === 'playing' ? '朗读中…' : '发音'}
                </AppText>
              </Pressable>
            ) : null}

            {canonicalFavoriteWord ? (
              <Pressable
                accessibilityLabel={isFavorited ? '取消收藏' : '收藏'}
                accessibilityRole="button"
                accessibilityState={{
                  busy: savingFavorite || !wordFavorites.ready,
                  disabled: favoriteDisabled,
                  selected: isFavorited,
                }}
                disabled={favoriteDisabled}
                onPress={() => {
                  void handleToggleFavorite();
                }}
                style={({ pressed }) => [
                  styles.actionPill,
                  isFavorited ? styles.favoritePillSaved : styles.favoritePill,
                  pressed && !favoriteDisabled ? styles.actionPillActive : null,
                  favoriteDisabled && !savingFavorite ? styles.actionPillDisabled : null,
                ]}
                testID="word-lookup-favorite"
              >
                {savingFavorite || !wordFavorites.ready ? (
                  <ActivityIndicator
                    color={isFavorited ? colors.accent : colors.mutedForeground}
                    size="small"
                  />
                ) : (
                  <Star
                    color={isFavorited ? colors.accent : colors.mutedForeground}
                    fill={isFavorited ? colors.accent : 'transparent'}
                    size={16}
                  />
                )}
                <AppText
                  color={isFavorited ? colors.accent : colors.foreground}
                  style={styles.actionPillLabel}
                >
                  {!wordFavorites.ready
                    ? '加载中…'
                    : savingFavorite
                      ? '保存中…'
                      : isFavorited
                        ? '已收藏'
                        : '收藏'}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {speechPhase === 'error' ? (
          <AppText
            accessibilityLiveRegion="polite"
            color={colors.destructive}
            style={styles.inlineNotice}
            variant="caption"
          >
            发音暂不可用，请重试
          </AppText>
        ) : null}

        {favoriteReadError ? (
          <View style={styles.errorBanner}>
            <View style={styles.errorBannerCopy}>
              <AlertCircle color={colors.destructive} size={16} />
              <AppText color={colors.destructive} style={styles.errorBannerText} variant="caption">
                收藏暂时无法读取，请重试后再修改收藏。
              </AppText>
            </View>
            {wordFavorites.retry ? (
              <Button onPress={wordFavorites.retry} size="sm" variant="tinted">
                重试读取收藏
              </Button>
            ) : null}
          </View>
        ) : null}

        {favoriteError ? (
          <View style={styles.errorBanner} testID="word-lookup-favorite-error">
            <View style={styles.errorBannerCopy}>
              <AlertCircle color={colors.destructive} size={16} />
              <AppText
                accessibilityLiveRegion="polite"
                color={colors.destructive}
                style={styles.errorBannerText}
                variant="caption"
              >
                {favoriteError}
              </AppText>
            </View>
            <Button
              disabled={savingFavorite}
              onPress={() => {
                void handleToggleFavorite();
              }}
              size="sm"
              variant="tinted"
            >
              重试
            </Button>
          </View>
        ) : null}

        {hasEntryMeanings ? (
          <View style={styles.sectionStack}>
            {hasAviationMeaning ? (
              <View style={styles.surfaceCard}>
                <View style={styles.eyebrowRow}>
                  <Plane color={colors.primary} size={13} />
                  <AppText color={colors.primary} style={styles.eyebrowLabel}>
                    航空释义
                  </AppText>
                </View>
                <AppText selectable style={styles.meaningPrimary}>
                  {entry?.aviationMeaning}
                </AppText>
              </View>
            ) : null}

            {hasGeneralMeaning ? (
              <View style={styles.surfaceCard}>
                <View style={styles.eyebrowRow}>
                  <BookOpen color={colors.mutedForeground} size={13} />
                  <AppText color={colors.mutedForeground} style={styles.eyebrowLabel}>
                    常用释义
                  </AppText>
                </View>
                <AppText selectable style={styles.meaningGeneral}>
                  {entry?.generalMeaning}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.notFoundCard} testID="word-lookup-not-found">
            <AppText style={styles.notFoundTitle}>
              词典暂未收录该词条的详细释义
            </AppText>
            <AppText color={colors.mutedForeground} style={styles.notFoundHint}>
              {canPronounce
                ? '仍可点击上方「发音」收听读音，或结合当前语境继续学习。'
                : '请点击正文中完整的英文单词进行查询。'}
            </AppText>
          </View>
        )}

        {trimmedSentence ? (
          <View style={styles.surfaceCard} testID="word-lookup-sentence">
            <View style={styles.eyebrowRow}>
              <AppText color={colors.mutedForeground} style={styles.eyebrowLabel}>当前例句</AppText>
              {canPronounce && recordedExample && <Pressable accessibilityRole="button" accessibilityLabel="朗读例句"
                disabled={speechPhase === 'playing'} hitSlop={10} onPress={() => void handlePlayPronunciation(trimmedSentence)}>
                <Volume2 color={colors.primary} size={17} />
              </Pressable>}
            </View>
            <Text selectable style={styles.sentenceText}>
              {sentenceSegments.map((segment, index) =>
                segment.highlight ? (
                  <Text key={index} style={[styles.sentenceHighlight, phrase ? styles.phraseHighlight : styles.tokenHighlight]}>
                    {segment.text}
                  </Text>
                ) : (
                  <Fragment key={index}>{segment.text}</Fragment>
                ),
              )}
            </Text>
            {translation?.trim() ? <AppText selectable color={colors.mutedForeground}>{translation.trim()}</AppText> : null}
          </View>
        ) : null}
        {extension && book && book.meaning !== entry?.aviationMeaning ? <View style={styles.surfaceCard}>
          <AppText color={colors.mutedForeground} style={styles.eyebrowLabel}>精读与精听拓展</AppText>
          <AppText selectable style={styles.meaningGeneral}>{book.meaning}</AppText>
        </View> : null}
        {book ? <VocabularyLearningDetails word={book} excludeExample={trimmedSentence} onPlay={text => void handlePlayPronunciation(text)} /> : null}
        {related.length > 0 ? <View style={styles.surfaceCard}>
          <AppText color={colors.mutedForeground} style={styles.eyebrowLabel}>相关表达</AppText>
          {related.map(item => <AppText selectable key={item} style={styles.meaningGeneral}>{item}</AppText>)}
        </View> : null}

        {!hasEntryMeanings ? (
          <Button
            onPress={handleClose}
            style={styles.notFoundCloseButton}
            testID="word-lookup-not-found-close"
            variant="secondary"
          >
            关闭
          </Button>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheetContent: {
    gap: spacing[3.5],
    paddingBottom: spacing[2],
  },
  headerRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing[3],
    justifyContent: 'space-between',
  },
  wordColumn: {
    flex: 1,
    gap: spacing[1],
    minWidth: 0,
  },
  headword: {
    color: colors.foreground,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.6,
    lineHeight: 34,
  },
  ipa: {
    fontSize: 14.5,
    lineHeight: 20,
  },
  closeButton: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: radii.full,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  pressed: {
    opacity: 0.72,
    transform: [{ scale: motion.pressScale }],
  },
  actionsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  actionPill: {
    alignItems: 'center',
    borderRadius: radii.full,
    flexDirection: 'row',
    gap: spacing[1.5],
    minHeight: 44,
    maxWidth: '100%',
    paddingHorizontal: spacing[3.5],
    paddingVertical: spacing[2],
  },
  speakPill: {
    backgroundColor: colors.primary10,
  },
  favoritePill: {
    backgroundColor: colors.secondary,
  },
  favoritePillSaved: {
    backgroundColor: AMBER_SOFT_BG,
  },
  actionPillActive: {
    opacity: 0.72,
    transform: [{ scale: motion.pressScale }],
  },
  actionPillDisabled: {
    opacity: 0.55,
  },
  actionPillLabel: {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 18,
  },
  inlineNotice: {
    marginTop: -spacing[1.5],
  },
  errorBanner: {
    alignItems: 'center',
    backgroundColor: DESTRUCTIVE_SOFT_BG,
    borderRadius: radii.lg,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2.5],
    justifyContent: 'space-between',
    paddingHorizontal: spacing[3.5],
    paddingVertical: spacing[3],
  },
  errorBannerCopy: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing[2],
    minWidth: 160,
  },
  errorBannerText: {
    flex: 1,
  },
  sectionStack: {
    gap: spacing[2.5],
  },
  surfaceCard: {
    backgroundColor: colors.secondary,
    borderRadius: radii.lg,
    gap: spacing[1.5],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3.5],
  },
  eyebrowRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing[1.5],
  },
  eyebrowLabel: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  meaningPrimary: {
    color: colors.foreground,
    fontSize: 15.5,
    lineHeight: 24,
  },
  meaningGeneral: {
    color: BODY_SECONDARY_INK,
    fontSize: 15,
    lineHeight: 23,
  },
  notFoundCard: {
    backgroundColor: colors.secondary,
    borderRadius: radii.lg,
    gap: spacing[1.5],
    padding: spacing[4],
  },
  notFoundTitle: {
    color: colors.foreground,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
  },
  notFoundHint: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  sentenceText: {
    color: BODY_SECONDARY_INK,
    fontSize: 14.5,
    lineHeight: 22,
  },
  phraseHighlight: { backgroundColor: colors.primary10 },
  tokenHighlight: { textDecorationLine: 'underline' },
  sentenceHighlight: {
    color: colors.primary,
    fontWeight: '600',
  },
  notFoundCloseButton: {
    marginTop: spacing[0],
  },
});
