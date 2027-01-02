import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useFocusEffect } from '@react-navigation/native';
import type { Href } from 'expo-router';
import { memo, useCallback, useId, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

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
  onOpenHotspot?: () => void;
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

const HotspotScrim = memo(function HotspotScrim() {
  const id = 'hotspotShade' + useId().replace(/[^a-z0-9]/gi, '');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg height="100%" width="100%">
        <Defs>
          <LinearGradient id={id} x1="0%" x2="100%" y1="0%" y2="14%">
            <Stop offset="0" stopColor="#040B1A" stopOpacity={0.78} />
            <Stop offset="0.44" stopColor="#040B1A" stopOpacity={0.44} />
            <Stop offset="0.72" stopColor="#040B1A" stopOpacity={0.08} />
            <Stop offset="1" stopColor="#040B1A" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect fill={`url(#${id})`} height="100%" width="100%" />
      </Svg>
    </View>
  );
});

const BookCoverScrim = memo(function BookCoverScrim() {
  const id = 'bookShade' + useId().replace(/[^a-z0-9]/gi, '');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg height="100%" width="100%">
        <Defs>
          <LinearGradient id={id} x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0" stopColor="#060E1F" stopOpacity={0.18} />
            <Stop offset="0.24" stopColor="#060E1F" stopOpacity={0} />
            <Stop offset="0.42" stopColor="#060E1F" stopOpacity={0} />
            <Stop offset="0.60" stopColor="#060E1F" stopOpacity={0.40} />
            <Stop offset="0.80" stopColor="#060E1F" stopOpacity={0.72} />
            <Stop offset="1" stopColor="#060E1F" stopOpacity={0.88} />
          </LinearGradient>
        </Defs>
        <Rect fill={`url(#${id})`} height="100%" width="100%" />
      </Svg>
    </View>
  );
});

const HotspotHeroCard = memo(function HotspotHeroCard({
  wide,
  compactWide,
  narrow,
  onOpen,
}: {
  wide: boolean;
  compactWide: boolean;
  narrow: boolean;
  onOpen: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel="OPI 热点，最新 OPI 热点速报，查看热点"
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [
        styles.heroCard,
        styles.heroHotspot,
        narrow && styles.heroCardNarrow,
        wide && styles.heroCardWide,
        pressed && styles.pressedSoft,
      ]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Artwork id="discover-hotspot" style={styles.fillImage} />
        <HotspotScrim />
      </View>

      <View
        style={[
          styles.heroBody,
          styles.heroBodyFull,
          narrow && styles.heroBodyNarrow,
          narrow && styles.heroBodyFullNarrow,
          wide && styles.heroBodyWide,
          compactWide && styles.heroBodyCompactWide,
        ]}
      >
        <AppText
          color={WHITE}
          numberOfLines={1}
          style={[
            styles.heroTitle,
            narrow && styles.heroTitleNarrow,
            compactWide && styles.heroTitleCompactWide,
          ]}
        >
          OPI 热点
        </AppText>
        <AppText
          color="rgba(255,255,255,0.88)"
          numberOfLines={1}
          style={[styles.heroSub, narrow && styles.heroSubNarrow]}
        >
          最新 OPI 热点速报
        </AppText>
      </View>

      <View
        pointerEvents="none"
        style={[
          styles.heroCta,
          styles.heroCtaHotspot,
          narrow && styles.heroCtaNarrow,
          wide && styles.heroCtaWide,
          compactWide && styles.heroCtaCompactWide,
        ]}
      >
        <AppText color={WHITE} style={styles.heroCtaLabel}>
          查看热点
        </AppText>
        <ChevronRight color={WHITE} size={13} strokeWidth={2.2} />
      </View>
    </Pressable>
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
  const { width } = useLayoutDimensions();
  const coverTitle = width < 350 ? book.name.replace(/^ICAO(?=考前预习)/, 'ICAO\n') : book.name;
  const artId = bookArt[book.id]!;
  const badge = badgeForBook(book.id);
  const ratio = stats.total > 0 ? Math.max(0, Math.min(1, stats.learned / stats.total)) : 0;
  const percent = `${ratio * 100}%` as `${number}%`;
  const counterLabel = ready ? `${stats.learned}/${stats.total}` : `${stats.total}`;

  const handleDetail = useCallback(() => onOpenDetail(book.id), [book.id, onOpenDetail]);
  const handleContinue = useCallback(() => onContinue(book.id), [book.id, onContinue]);

  return (
    <View style={styles.bookCard}>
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
          style={({ pressed }) => [
            styles.bookCoverPressable,
            narrow && styles.bookCoverPressableNarrow,
            wide && styles.bookCoverPressableWide,
            compactWide && styles.bookCoverPressableCompactWide,
            pressed && styles.pressedSoft,
          ]}
        >
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Artwork id={artId} style={styles.fillImage} />
            <BookCoverScrim />
            <View style={styles.spine} />
          </View>

          <AppText style={[styles.bookBadge, narrow && styles.bookBadgeNarrow]}>{badge}</AppText>

          <View style={[styles.bookOverlayBottom, wide && styles.bookOverlayBottomWide]}>
            <AppText
              numberOfLines={2}
              style={[
                styles.bookName,
                narrow && styles.bookNameNarrow,
                wide && styles.bookNameWide,
                compactWide && styles.bookNameCompactWide,
              ]}
            >
              {coverTitle}
            </AppText>

            <View
              style={[
                styles.bookMetaCol,
                narrow && styles.bookMetaColNarrow,
                wide && styles.bookMetaColWide,
              ]}
            >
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
              <View
                accessibilityLabel={`进度 ${Math.round(ratio * 100)}%`}
                style={styles.progressTrack}
              >
                <View style={[styles.progressFill, { width: percent }]} />
              </View>
            </View>
          </View>
        </Pressable>

        <Pressable
          accessibilityLabel={'直接继续学习' + book.name}
          accessibilityRole="button"
          hitSlop={narrow ? 8 : 7}
          onPress={handleContinue}
          style={({ pressed }) => [
            styles.playBook,
            narrow && styles.playBookNarrow,
            wide && styles.playBookWide,
            pressed && styles.pressed,
          ]}
        >
          <Play color={colors.foreground} fill={colors.foreground} size={narrow ? 10 : wide ? 13 : 11} />
        </Pressable>
      </View>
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
            <View key={id} style={styles.bookCard}>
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
    onOpenHotspot,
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
  const { width } = useLayoutDimensions();

  const wide = isWideLayout(width);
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

  const handleOpenHotspot = useCallback(() => {
    trackProductClick('feature_open', 'hotspot');
    if (onOpenHotspot) {
      onOpenHotspot();
      return;
    }
    router.push('/content/hotspot');
  }, [onOpenHotspot, router]);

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

      {wide ? (
        <View style={styles.heroGridWide}>
          <View style={styles.heroGridRowWide}>
            <HotspotHeroCard
              compactWide={compactWide}
              narrow={narrow}
              onOpen={handleOpenHotspot}
              wide={wide}
            />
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
          </View>
          <View style={styles.heroGridRowWide}>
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
        </View>
      ) : (
        <View style={styles.heroGridStack}>
          <HotspotHeroCard
            compactWide={compactWide}
            narrow={narrow}
            onOpen={handleOpenHotspot}
            wide={wide}
          />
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
      )}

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
    gap: 16,
  },
  heroGridRowWide: {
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
    height: 156,
  },
  heroHotspot: {
    backgroundColor: '#040B1A',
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
  heroBodyFull: {
    paddingRight: 18,
  },
  heroBodyNarrow: {
    paddingLeft: 15,
    paddingRight: 52,
    paddingTop: 12,
  },
  heroBodyFullNarrow: {
    paddingRight: 15,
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
  heroCtaHotspot: {
    gap: 3,
    paddingLeft: 12,
    paddingRight: 9,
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
    alignItems: 'stretch',
    flexDirection: 'row',
    gap: 10,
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
  bookCoverWrap: {
    aspectRatio: 0.75,
    backgroundColor: '#0A1628',
    borderColor: 'rgba(15, 23, 42, 0.08)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  bookCoverWrapNarrow: {
    aspectRatio: 0.72,
    borderRadius: 13,
  },
  bookCoverWrapWide: {
    aspectRatio: 1.6,
    borderRadius: 20,
    minHeight: 164,
  },
  bookCoverWrapCompactWide: {
    aspectRatio: 1.48,
    borderRadius: 16,
    minHeight: 156,
  },
  bookCoverPressable: {
    alignItems: 'stretch',
    flex: 1,
    justifyContent: 'space-between',
    paddingBottom: 9,
    paddingHorizontal: 9,
    paddingTop: 8,
  },
  bookCoverPressableNarrow: {
    paddingBottom: 7,
    paddingHorizontal: 7,
    paddingTop: 6,
  },
  bookCoverPressableWide: {
    paddingBottom: 14,
    paddingHorizontal: 15,
    paddingTop: 13,
  },
  bookCoverPressableCompactWide: {
    paddingBottom: 11,
    paddingHorizontal: 12,
    paddingTop: 10,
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
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(12, 18, 32, 0.48)',
    borderRadius: 999,
    color: WHITE,
    fontSize: 10.5,
    fontWeight: '600',
    lineHeight: 14,
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  bookBadgeNarrow: {
    fontSize: 10,
    lineHeight: 13,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  bookOverlayBottom: {
    gap: 5,
    minWidth: 0,
  },
  bookOverlayBottomWide: {
    gap: 6,
  },
  playBook: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    bottom: 8,
    height: 30,
    justifyContent: 'center',
    paddingLeft: 1.5,
    position: 'absolute',
    right: 8,
    width: 30,
  },
  playBookNarrow: {
    borderRadius: 13,
    bottom: 6,
    height: 26,
    paddingLeft: 1,
    right: 6,
    width: 26,
  },
  playBookWide: {
    borderRadius: 18,
    bottom: 12,
    height: 36,
    paddingLeft: 2,
    right: 12,
    width: 36,
  },
  bookName: {
    color: WHITE,
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 17,
    textShadowColor: 'rgba(4, 10, 24, 0.36)',
    textShadowOffset: { height: 1, width: 0 },
    textShadowRadius: 2,
  },
  bookNameNarrow: {
    fontSize: 12,
    lineHeight: 15,
  },
  bookNameWide: {
    fontSize: 18,
    letterSpacing: -0.35,
    lineHeight: 23,
  },
  bookNameCompactWide: {
    fontSize: 15.5,
    lineHeight: 20,
  },
  bookMetaCol: {
    gap: 4,
    minWidth: 0,
    paddingRight: 38,
  },
  bookMetaColNarrow: {
    gap: 3,
    paddingRight: 31,
  },
  bookMetaColWide: {
    gap: 5,
    paddingRight: 48,
  },
  progressTrack: {
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    borderRadius: 999,
    height: 3,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    backgroundColor: colors.primary,
    borderRadius: 999,
    height: '100%',
  },
  bookMeta: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: 14,
  },
  bookMetaNarrow: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  bookMetaWide: {
    fontSize: 13,
    lineHeight: 16,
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
});
