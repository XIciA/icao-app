import { useFocusEffect } from '@react-navigation/native';
import type { Href } from 'expo-router';
import { memo, useCallback, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText, Screen } from '@/components/ui';
import { ChevronRight, History, ListMusic, Pause, Play, Zap, type LucideIcon } from '@/components/ui/icons';
import { Artwork } from '@/components/visual/Artwork';
import { PhotoShade } from '@/components/visual/PhotoShade';
import { useProfile } from '@/features/account/profile-store.native';
import { ProfileAvatar } from '@/features/account/ProfileAvatar';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { useMemberAction } from '@/features/auth/use-member-action';
import { useRadioPlayer } from '@/features/radio-player/RadioPlayerProvider';
import { bookArt } from '@/features/search/use-discovery-content';
import { statsForBook, useVocabularyState } from '@/features/vocabulary/progress-store.native';
import type { VocabularyBook, VocabularyBookId, VocabularyBookStats } from '@/features/vocabulary/types';
import { useVocabularyCatalog } from '@/features/vocabulary/use-vocabulary-catalog';
import { trackProductClick } from '@/platform/product-clicks.native';
import { colors } from '@/theme';

export type ToolsHomeScreenProps = {
  onOpenProfile?: () => void;
  onOpenVoiceStudy?: () => void;
  onOpenVoiceHistory?: () => void;
  onOpenMockExam?: () => void;
  onOpenMockHistory?: () => void;
  onOpenRadio?: () => void;
  onOpenRadioQueue?: () => void;
  onOpenVocabHome?: () => void;
  onOpenVocabTest?: () => void;
  onOpenBookDetail?: (bookId: VocabularyBookId) => void;
  onContinueBook?: (bookId: VocabularyBookId) => void;
};

type ToolKind = 'voice' | 'mock' | 'radio';

type HeroToolCardProps = {
  id: ToolKind;
  title: string;
  subtitle: string;
  actionLabel: string;
  moreLabel: string;
  MoreIcon: LucideIcon;
  ActionIcon: LucideIcon;
  light?: boolean;
  wide: boolean;
  compactWide: boolean;
  narrow: boolean;
  onOpen: () => void;
  onMore: () => void;
  onPrimaryAction: () => void;
};

const WHITE = '#FFFFFF';
const PLACEHOLDER_BOOKS = ['preview', 'level4', 'level5'] as const;

const pressedStyle = ({ pressed }: { pressed: boolean }) => pressed && styles.pressed;

function badgeForBook(bookId: VocabularyBookId) {
  if (bookId === 'preview') return '入门';
  if (bookId === 'icao4') return '核心';
  return '进阶';
}

const ToolsHeader = memo(function ToolsHeader({
  narrow,
  onOpenProfile,
}: {
  narrow: boolean;
  onOpenProfile: () => void;
}) {
  const profile = useProfile();
  const auth = useAuth();
  return (
    <View style={[styles.row, styles.header, narrow && styles.headerNarrow]}>
      <AppText accessibilityRole="header" style={[styles.largeTitle, narrow && styles.largeTitleNarrow]} variant="pageTitle">
        工具
      </AppText>
      <Pressable
        accessibilityLabel="个人资料"
        accessibilityRole="button"
        hitSlop={4}
        onPress={onOpenProfile}
        style={pressedStyle}
      >
        <ProfileAvatar
          name={auth.canAccessApp ? profile.displayName : undefined}
          size={36}
          uri={auth.canAccessApp ? profile.avatarUri : null}
        />
      </Pressable>
    </View>
  );
});

const HeroToolCard = memo(function HeroToolCard({
  id,
  title,
  subtitle,
  actionLabel,
  moreLabel,
  MoreIcon,
  ActionIcon,
  light = false,
  wide,
  compactWide,
  narrow,
  onOpen,
  onMore,
  onPrimaryAction,
}: HeroToolCardProps) {
  const titleColor = light ? colors.foreground : WHITE;
  const subColor = light ? colors.mutedForeground : 'rgba(255,255,255,0.84)';
  const ctaTextColor = light ? colors.foreground : WHITE;

  return (
    <View
      style={[
        styles.heroCard,
        id === 'voice' && styles.heroVoice,
        light && styles.heroMock,
        id === 'radio' && styles.heroRadio,
        narrow && styles.heroCardNarrow,
        wide && styles.heroCardWide,
      ]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Artwork id={'discover-' + id} style={styles.fillImage} />
        <PhotoShade tone={id} />
      </View>

      <Pressable
        accessibilityLabel={'打开' + title}
        accessibilityRole="button"
        onPress={onOpen}
        style={({ pressed }) => [
          styles.heroBody,
          narrow && styles.heroBodyNarrow,
          wide && styles.heroBodyWide,
          compactWide && styles.heroBodyCompactWide,
          pressed && styles.pressedSoft,
        ]}
      >
        <AppText
          color={titleColor}
          numberOfLines={1}
          style={[
            styles.heroTitle,
            narrow && styles.heroTitleNarrow,
            compactWide && styles.heroTitleCompactWide,
          ]}
        >
          {title}
        </AppText>
        <AppText
          color={subColor}
          numberOfLines={1}
          style={[styles.heroSub, narrow && styles.heroSubNarrow]}
        >
          {subtitle}
        </AppText>
      </Pressable>

      <Pressable
        accessibilityLabel={moreLabel}
        accessibilityRole="button"
        hitSlop={5}
        onPress={onMore}
        style={({ pressed }) => [
          styles.heroMore,
          light && styles.heroMoreLight,
          narrow && styles.heroMoreNarrow,
          compactWide && styles.heroMoreCompactWide,
          pressed && styles.pressed,
        ]}
      >
        <MoreIcon color={titleColor} size={16} />
      </Pressable>

      <Pressable
        accessibilityLabel={actionLabel + title}
        accessibilityRole="button"
        hitSlop={4}
        onPress={onPrimaryAction}
        style={({ pressed }) => [
          styles.heroCta,
          light && styles.heroCtaLight,
          narrow && styles.heroCtaNarrow,
          wide && styles.heroCtaWide,
          compactWide && styles.heroCtaCompactWide,
          pressed && styles.pressed,
        ]}
      >
        <ActionIcon
          color={ctaTextColor}
          fill={ActionIcon === Play ? ctaTextColor : 'transparent'}
          size={11}
        />
        <AppText color={ctaTextColor} style={styles.heroCtaLabel}>
          {actionLabel}
        </AppText>
      </Pressable>
    </View>
  );
});

/**
 * Isolated Radio playback subscriber: 250ms playback progress ticks stay confined
 * here and never re-render ToolsHomeScreen or recompute vocabulary book stats.
 */
const ToolsRadioCard = memo(function ToolsRadioCard({
  wide,
  compactWide,
  narrow,
  onOpenRadio,
  onOpenRadioQueue,
}: {
  wide: boolean;
  compactWide: boolean;
  narrow: boolean;
  onOpenRadio: () => void;
  onOpenRadioQueue: () => void;
}) {
  const router = useAppRouter();
  const radio = useRadioPlayer();
  const radioRef = useRef(radio);
  radioRef.current = radio;

  const playing = Boolean(radio.playing || radio.waitingForNext);
  const subtitle = radio.currentTrack?.title ?? '选择题库与播放范围';

  const handleToggle = useCallback(() => {
    const current = radioRef.current;
    if (current.currentTrack) {
      void current.toggle();
      return;
    }
    router.push('/content/radio?play=1');
  }, [router]);

  return (
    <HeroToolCard
      ActionIcon={playing ? Pause : Play}
      MoreIcon={ListMusic}
      actionLabel={playing ? '暂停' : '播放'}
      compactWide={compactWide}
      id="radio"
      moreLabel="播放列表"
      narrow={narrow}
      onMore={onOpenRadioQueue}
      onOpen={onOpenRadio}
      onPrimaryAction={handleToggle}
      subtitle={subtitle}
      title="随身听"
      wide={wide}
    />
  );
});

const ToolsBookTile = memo(function ToolsBookTile({
  book,
  stats,
  ready,
  wide,
  compactWide,
  narrow,
  onOpenDetail,
  onContinue,
}: {
  book: VocabularyBook;
  stats: VocabularyBookStats;
  ready: boolean;
  wide: boolean;
  compactWide: boolean;
  narrow: boolean;
  onOpenDetail: (bookId: VocabularyBookId) => void;
  onContinue: (bookId: VocabularyBookId) => void;
}) {
  const artId = bookArt[book.id]!;
  const badge = badgeForBook(book.id);
  const ratio = stats.total > 0 ? Math.max(0, Math.min(1, stats.learned / stats.total)) : 0;
  const percent = `${ratio * 100}%` as `${number}%`;
  const counterLabel = wide
    ? ready
      ? `已学 ${stats.learned} / ${stats.total} 词`
      : `共 ${stats.total} 词`
    : ready
      ? `${stats.learned}/${stats.total} 词`
      : `${stats.total} 词`;

  const handleDetail = useCallback(() => onOpenDetail(book.id), [book.id, onOpenDetail]);
  const handleContinue = useCallback(() => onContinue(book.id), [book.id, onContinue]);

  return (
    <View
      style={[
        styles.bookCard,
        wide && styles.bookCardWide,
        compactWide && styles.bookCardCompactWide,
      ]}
    >
      <View
        style={[
          styles.bookCoverWrap,
          narrow && styles.bookCoverWrapNarrow,
          wide && styles.bookCoverWrapWide,
          compactWide && styles.bookCoverWrapCompactWide,
        ]}
      >
        <Pressable
          accessibilityLabel={book.name}
          accessibilityRole="button"
          onPress={handleDetail}
          style={({ pressed }) => [StyleSheet.absoluteFill, pressed && styles.pressedSoft]}
        >
          <Artwork id={artId} style={styles.fillImage} />
          <PhotoShade tone="book" />
          <View style={styles.spine} />
          <AppText style={[styles.bookBadge, narrow && styles.bookBadgeNarrow]}>{badge}</AppText>
        </Pressable>

        <Pressable
          accessibilityLabel={'直接继续学习' + book.name}
          accessibilityRole="button"
          hitSlop={6}
          onPress={handleContinue}
          style={({ pressed }) => [
            styles.playBook,
            narrow && styles.playBookNarrow,
            wide && styles.playBookWide,
            pressed && styles.pressed,
          ]}
        >
          <Play color={colors.foreground} fill={colors.foreground} size={narrow ? 11 : 12} />
        </Pressable>
      </View>

      <Pressable
        accessibilityLabel={'查看' + book.name + '详情'}
        accessibilityRole="button"
        onPress={handleDetail}
        style={({ pressed }) => [
          styles.bookInfo,
          wide && styles.bookInfoWide,
          pressed && styles.pressedSoft,
        ]}
      >
        <AppText
          numberOfLines={2}
          style={[
            styles.bookName,
            narrow && styles.bookNameNarrow,
            wide && styles.bookNameWide,
            compactWide && styles.bookNameCompactWide,
          ]}
        >
          {book.name}
        </AppText>
        <View
          accessibilityLabel={`进度 ${Math.round(ratio * 100)}%`}
          style={styles.progressTrack}
        >
          <View style={[styles.progressFill, { width: percent }]} />
        </View>
        <AppText
          numberOfLines={1}
          style={[
            styles.bookMeta,
            narrow && styles.bookMetaNarrow,
            wide && styles.bookMetaWide,
          ]}
        >
          {counterLabel}
        </AppText>
      </Pressable>
    </View>
  );
});

const ToolsBooksSection = memo(function ToolsBooksSection({
  wide,
  compactWide,
  narrow,
  onOpenVocabHome,
  onOpenVocabTest,
  onOpenBookDetail,
  onContinueBook,
}: {
  wide: boolean;
  compactWide: boolean;
  narrow: boolean;
  onOpenVocabHome: () => void;
  onOpenVocabTest: () => void;
  onOpenBookDetail: (bookId: VocabularyBookId) => void;
  onContinueBook: (bookId: VocabularyBookId) => void;
}) {
  const { loadResult, loadError, retry } = useVocabularyCatalog();
  const { state, ready } = useVocabularyState();

  const bookEntries = useMemo(() => {
    const books = (loadResult?.dataset.books ?? []).filter((book) => Boolean(bookArt[book.id]));
    return books.map((book) => ({ book, stats: statsForBook(book, state) }));
  }, [loadResult, state]);

  return (
    <View style={[styles.vocabSection, wide && styles.vocabSectionWide]}>
      <View style={styles.sectionHeader}>
        <Pressable
          accessibilityLabel="打开单词学习"
          accessibilityRole="button"
          hitSlop={4}
          onPress={onOpenVocabHome}
          style={({ pressed }) => [styles.sectionHeading, pressed && styles.pressedSoft]}
        >
          <AppText numberOfLines={1} variant="sectionTitle">单词学习</AppText>
          <ChevronRight color="#C7C7CC" size={18} />
        </Pressable>

        <Pressable
          accessibilityLabel="词汇测评"
          accessibilityRole="button"
          hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
          onPress={onOpenVocabTest}
          style={({ pressed }) => [
            styles.testPill,
            narrow && styles.testPillNarrow,
            pressed && styles.pressed,
          ]}
        >
          <Zap color={colors.mutedForeground} size={14} />
          <AppText
            color={colors.foreground}
            numberOfLines={1}
            style={[styles.testPillLabel, narrow && styles.testPillLabelNarrow]}
          >
            词汇测评
          </AppText>
        </Pressable>
      </View>

      {bookEntries.length > 0 ? (
        <View
          style={[
            styles.booksRow,
            narrow && styles.booksRowNarrow,
            wide && styles.booksRowWide,
          ]}
        >
          {bookEntries.map(({ book, stats }) => (
            <ToolsBookTile
              book={book}
              compactWide={compactWide}
              key={book.id}
              narrow={narrow}
              onContinue={onContinueBook}
              onOpenDetail={onOpenBookDetail}
              ready={ready}
              stats={stats}
              wide={wide}
            />
          ))}
        </View>
      ) : loadError ? (
        <Pressable
          accessibilityRole="button"
          onPress={retry}
          style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
        >
          <AppText color={colors.primary} style={styles.retryText}>
            重试加载词书
          </AppText>
        </Pressable>
      ) : (
        <View
          style={[
            styles.booksRow,
            narrow && styles.booksRowNarrow,
            wide && styles.booksRowWide,
          ]}
        >
          {PLACEHOLDER_BOOKS.map((id) => (
            <View
              key={id}
              style={[
                styles.bookCard,
                wide && styles.bookCardWide,
                compactWide && styles.bookCardCompactWide,
              ]}
            >
              <View
                style={[
                  styles.bookCoverWrap,
                  narrow && styles.bookCoverWrapNarrow,
                  wide && styles.bookCoverWrapWide,
                  compactWide && styles.bookCoverWrapCompactWide,
                ]}
              >
                <Artwork id={'vocab-' + id} style={styles.fillImage} />
              </View>
              <View style={[styles.bookInfo, wide && styles.bookInfoWide]}>
                <View style={styles.skeletonLine} />
                <View style={styles.progressTrack} />
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
});

export function ToolsHomeScreen(props: ToolsHomeScreenProps = {}) {
  useFocusEffect(useCallback(()=>{trackProductClick('feature_open','tools');},[]));
  const {
    onOpenProfile,
    onOpenVoiceStudy,
    onOpenVoiceHistory,
    onOpenMockExam,
    onOpenMockHistory,
    onOpenRadio,
    onOpenRadioQueue,
    onOpenVocabHome,
    onOpenVocabTest,
    onOpenBookDetail,
    onContinueBook,
  } = props;

  const router = useAppRouter();
  const login = useLoginEntry();
  const openMember = useMemberAction();
  const auth = useAuth();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const wide = width >= 740;
  const compactWide = wide && width <= 960;
  const narrow = width <= 380;
  const accountKey = auth.account?.accountId ?? 'public';

  const loginRef = useRef(login);
  loginRef.current = login;
  const openMemberRef = useRef(openMember);
  openMemberRef.current = openMember;

  const handleOpenProfile = useCallback(() => {
    if (onOpenProfile) {
      onOpenProfile();
      return;
    }
    loginRef.current('/account/profile');
  }, [onOpenProfile]);

  const handleOpenVoiceStudy = useCallback(() => {
    trackProductClick('feature_open', 'voice-study');
    if (onOpenVoiceStudy) {
      onOpenVoiceStudy();
      return;
    }
    loginRef.current('/content/voice-study');
  }, [onOpenVoiceStudy]);

  const handleOpenVoiceHistory = useCallback(() => {
    if (onOpenVoiceHistory) {
      onOpenVoiceHistory();
      return;
    }
    loginRef.current('/content/voice-study?history=1');
  }, [onOpenVoiceHistory]);

  const handleOpenMockExam = useCallback(() => {
    trackProductClick('feature_open', 'mock-exam');
    if (onOpenMockExam) {
      onOpenMockExam();
      return;
    }
    openMemberRef.current('/content/mock-exam');
  }, [onOpenMockExam]);

  const handleOpenMockHistory = useCallback(() => {
    if (onOpenMockHistory) {
      onOpenMockHistory();
      return;
    }
    loginRef.current('/learning-records?filter=mock_exam');
  }, [onOpenMockHistory]);

  const handleOpenRadio = useCallback(() => {
    trackProductClick('feature_open', 'radio');
    if (onOpenRadio) {
      onOpenRadio();
      return;
    }
    router.push('/content/radio');
  }, [onOpenRadio, router]);

  const handleOpenRadioQueue = useCallback(() => {
    if (onOpenRadioQueue) {
      onOpenRadioQueue();
      return;
    }
    router.push('/content/radio?queue=1');
  }, [onOpenRadioQueue, router]);

  const handleOpenVocabHome = useCallback(() => {
    trackProductClick('feature_open', 'vocab');
    if (onOpenVocabHome) {
      onOpenVocabHome();
      return;
    }
    router.push('/content/vocab');
  }, [onOpenVocabHome, router]);

  const handleOpenVocabTest = useCallback(() => {
    if (onOpenVocabTest) {
      onOpenVocabTest();
      return;
    }
    router.push('/content/vocab?action=test');
  }, [onOpenVocabTest, router]);

  const handleOpenBookDetail = useCallback(
    (bookId: VocabularyBookId) => {
      if (onOpenBookDetail) {
        onOpenBookDetail(bookId);
        return;
      }
      router.push(('/content/vocab?bookId=' + encodeURIComponent(bookId)) as Href);
    },
    [onOpenBookDetail, router],
  );

  const handleContinueBook = useCallback(
    (bookId: VocabularyBookId) => {
      if (onContinueBook) {
        onContinueBook(bookId);
        return;
      }
      router.push(('/content/vocab?bookId=' + encodeURIComponent(bookId) + '&action=continue') as Href);
    },
    [onContinueBook, router],
  );

  return (
    <Screen
      bottomInset
      canvas={colors.background}
      contentStyle={{
        ...styles.page,
        ...(wide ? styles.pageWide : null),
        paddingBottom: Math.max(insets.bottom, 12) + 156,
      }}
      scroll
    >
      <ToolsHeader narrow={narrow} onOpenProfile={handleOpenProfile} />

      <View style={wide ? styles.heroGridWide : styles.heroGridStack}>
        <HeroToolCard
          ActionIcon={Play}
          MoreIcon={History}
          actionLabel="开始"
          compactWide={compactWide}
          id="voice"
          moreLabel="历史记录"
          narrow={narrow}
          onMore={handleOpenVoiceHistory}
          onOpen={handleOpenVoiceStudy}
          onPrimaryAction={handleOpenVoiceStudy}
          subtitle="自由练习与模考"
          title="AI 口语对练"
          wide={wide}
        />

        <HeroToolCard
          ActionIcon={Play}
          MoreIcon={History}
          actionLabel="开始"
          compactWide={compactWide}
          id="mock"
          light
          moreLabel="模拟历史"
          narrow={narrow}
          onMore={handleOpenMockHistory}
          onOpen={handleOpenMockExam}
          onPrimaryAction={handleOpenMockExam}
          subtitle="全真计时与四维评估"
          title="模拟练习"
          wide={wide}
        />

        <ToolsRadioCard
          compactWide={compactWide}
          narrow={narrow}
          onOpenRadio={handleOpenRadio}
          onOpenRadioQueue={handleOpenRadioQueue}
          wide={wide}
        />
      </View>

      <ToolsBooksSection
        compactWide={compactWide}
        key={accountKey}
        narrow={narrow}
        onContinueBook={handleContinueBook}
        onOpenBookDetail={handleOpenBookDetail}
        onOpenVocabHome={handleOpenVocabHome}
        onOpenVocabTest={handleOpenVocabTest}
        wide={wide}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: {
    alignSelf: 'center',
    maxWidth: 1140,
    paddingHorizontal: 18,
    paddingTop: 12,
    width: '100%',
  },
  pageWide: {
    paddingTop: 18,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  header: {
    marginBottom: 14,
  },
  headerNarrow: {
    marginBottom: 12,
  },
  largeTitle: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.85,
    lineHeight: 40,
  },
  largeTitleNarrow: {
    fontSize: 30,
    lineHeight: 35,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.975 }],
  },
  pressedSoft: {
    opacity: 0.88,
  },
  fillImage: {
    height: '100%',
    width: '100%',
  },
  heroGridStack: {
    gap: 10,
  },
  heroGridWide: {
    flexDirection: 'row',
    gap: 16,
  },
  heroCard: {
    borderRadius: 22,
    height: 120,
    overflow: 'hidden',
    position: 'relative',
  },
  heroCardNarrow: {
    borderRadius: 20,
    height: 118,
  },
  heroCardWide: {
    flex: 1,
    height: 174,
  },
  heroVoice: {
    backgroundColor: '#060E1F',
  },
  heroMock: {
    backgroundColor: colors.secondary,
    borderColor: 'rgba(15, 23, 42, 0.08)',
    borderWidth: StyleSheet.hairlineWidth,
  },
  heroRadio: {
    backgroundColor: '#0D1624',
  },
  heroBody: {
    flex: 1,
    gap: 3,
    paddingBottom: 50,
    paddingLeft: 17,
    paddingRight: 58,
    paddingTop: 14,
  },
  heroBodyNarrow: {
    paddingLeft: 15,
    paddingRight: 52,
    paddingTop: 12,
  },
  heroBodyWide: {
    paddingBottom: 56,
    paddingLeft: 20,
    paddingRight: 60,
    paddingTop: 18,
  },
  heroBodyCompactWide: {
    paddingLeft: 16,
    paddingRight: 48,
    paddingTop: 16,
  },
  heroTitle: {
    fontSize: 19.5,
    fontWeight: '700',
    letterSpacing: -0.43,
    lineHeight: 24,
  },
  heroTitleNarrow: {
    fontSize: 18,
    lineHeight: 22,
  },
  heroTitleCompactWide: {
    fontSize: 17.5,
    lineHeight: 22,
  },
  heroSub: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 17.5,
  },
  heroSubNarrow: {
    fontSize: 12.5,
    lineHeight: 16.5,
  },
  heroMore: {
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.38)',
    borderColor: 'rgba(255, 255, 255, 0.28)',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    height: 36,
    justifyContent: 'center',
    position: 'absolute',
    right: 12,
    top: 12,
    width: 36,
  },
  heroMoreLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    borderColor: 'rgba(15, 23, 42, 0.10)',
  },
  heroMoreNarrow: {
    borderRadius: 17,
    height: 34,
    right: 10,
    top: 10,
    width: 34,
  },
  heroMoreCompactWide: {
    borderRadius: 16,
    height: 32,
    right: 11,
    top: 11,
    width: 32,
  },
  heroCta: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderColor: 'rgba(255, 255, 255, 0.30)',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    bottom: 13,
    flexDirection: 'row',
    gap: 5,
    height: 30,
    justifyContent: 'center',
    left: 17,
    paddingHorizontal: 12,
    position: 'absolute',
  },
  heroCtaLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderColor: 'rgba(15, 23, 42, 0.10)',
  },
  heroCtaNarrow: {
    bottom: 12,
    left: 15,
  },
  heroCtaWide: {
    bottom: 18,
    left: 20,
  },
  heroCtaCompactWide: {
    bottom: 16,
    left: 16,
  },
  heroCtaLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 16,
  },
  vocabSection: {
    gap: 11,
    marginTop: 22,
  },
  vocabSectionWide: {
    gap: 12,
    marginTop: 30,
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: 10,
    justifyContent: 'space-between',
    minHeight: 36,
  },
  sectionHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: 3,
    minHeight: 36,
    minWidth: 0,
  },
  testPill: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: 999,
    flexDirection: 'row',
    flexShrink: 0,
    gap: 5,
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 13,
  },
  testPillNarrow: {
    gap: 4,
    paddingHorizontal: 10,
  },
  testPillLabel: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 17,
  },
  testPillLabelNarrow: {
    fontSize: 12.5,
  },
  booksRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 11,
  },
  booksRowNarrow: {
    gap: 8,
  },
  booksRowWide: {
    alignItems: 'stretch',
    gap: 16,
  },
  bookCard: {
    flex: 1,
    minWidth: 0,
  },
  bookCardWide: {
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: 20,
    flexDirection: 'row',
    gap: 14,
    padding: 14,
  },
  bookCardCompactWide: {
    gap: 12,
    padding: 12,
  },
  bookCoverWrap: {
    aspectRatio: 0.75,
    backgroundColor: colors.secondary,
    borderColor: 'rgba(15, 23, 42, 0.08)',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  bookCoverWrapNarrow: {
    borderRadius: 12,
  },
  bookCoverWrapWide: {
    borderRadius: 12,
    flexShrink: 0,
    width: 96,
  },
  bookCoverWrapCompactWide: {
    width: 78,
  },
  spine: {
    borderLeftColor: 'rgba(0,0,0,0.16)',
    borderLeftWidth: 1,
    borderRightColor: 'rgba(255,255,255,0.24)',
    borderRightWidth: 1,
    bottom: 0,
    left: 6,
    position: 'absolute',
    top: 0,
    width: 2,
  },
  bookBadge: {
    backgroundColor: 'rgba(12, 18, 32, 0.48)',
    borderRadius: 999,
    color: WHITE,
    fontSize: 10.5,
    fontWeight: '600',
    left: 8,
    lineHeight: 14,
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    position: 'absolute',
    top: 8,
  },
  bookBadgeNarrow: {
    fontSize: 10,
    left: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    top: 6,
  },
  playBook: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    bottom: 8,
    height: 34,
    justifyContent: 'center',
    paddingLeft: 1.5,
    position: 'absolute',
    right: 8,
    width: 34,
  },
  playBookNarrow: {
    borderRadius: 15,
    bottom: 6,
    height: 30,
    right: 6,
    width: 30,
  },
  playBookWide: {
    borderRadius: 16,
    bottom: 6,
    height: 32,
    right: 6,
    width: 32,
  },
  bookInfo: {
    gap: 5,
    marginTop: 7,
    minWidth: 0,
    paddingHorizontal: 1,
  },
  bookInfoWide: {
    flex: 1,
    gap: 8,
    marginTop: 0,
    paddingHorizontal: 2,
  },
  bookName: {
    color: colors.foreground,
    fontSize: 13.5,
    fontWeight: '600',
    letterSpacing: -0.18,
    lineHeight: 18,
  },
  bookNameNarrow: {
    fontSize: 12.5,
    lineHeight: 16.5,
  },
  bookNameWide: {
    fontSize: 16,
    lineHeight: 21,
  },
  bookNameCompactWide: {
    fontSize: 14.5,
    lineHeight: 19.5,
  },
  progressTrack: {
    backgroundColor: '#E5E5EA',
    borderRadius: 999,
    height: 4,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    backgroundColor: colors.primary,
    borderRadius: 999,
    height: '100%',
  },
  bookMeta: {
    color: colors.mutedForeground,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 15,
  },
  bookMetaNarrow: {
    fontSize: 11,
  },
  bookMetaWide: {
    fontSize: 13,
    lineHeight: 17,
  },
  retryButton: {
    alignSelf: 'flex-start',
    backgroundColor: colors.secondary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '600',
  },
  skeletonLine: {
    backgroundColor: '#E5E5EA',
    borderRadius: 6,
    height: 14,
    width: '72%',
  },
});
