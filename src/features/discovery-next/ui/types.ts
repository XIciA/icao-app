import type { ImageSource } from 'expo-image';
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

/** Accepts remote/local URI strings, bundled require() numbers, or expo-image ImageSource objects. */
export type DiscoveryImageSource = ImageSource | string | number | null | undefined;

/**
 * Focal framing preset for 16:9 covers & thumbnails:
 * - 'default': centered cover crop
 * - 'hudson': top-biased crop ('50% 12%') preserving A320 fuselage & skyline on vertical Hudson artwork
 */
export type DiscoveryCoverFocal = 'default' | 'hudson';

/** Approved fallback icon keys mapped internally to `@/components/ui/icons`. */
export type DiscoveryFallbackIconName =
  | 'play'
  | 'headphones'
  | 'book-open'
  | 'file-text'
  | 'radar'
  | 'image';

export type DiscoveryReaderMode = 'listen' | 'read';
export type DiscoveryReaderFontSize = 'sm' | 'md' | 'lg';
export type DiscoverySpeakerRole = 'atc' | 'crew' | 'other';

export interface DiscoveryWordToken {
  kind: 'word' | 'text';
  text: string;
  /** 0-based clickable word index within this line (defined only when `kind === 'word'`). */
  wordIndex?: number;
  /** Lowercase normalized lookup key (defined only when `kind === 'word'`). */
  normalized?: string;
}

export interface DiscoveryWordCoordinate {
  lineIndex: number;
  /** Matches `DiscoveryWordToken.wordIndex` produced by `tokenizeEnglishText(line.en)`. */
  wordIndex: number;
}

export interface DiscoveryWordPressContext {
  rawWord: string;
  normalizedWord: string;
  lineIndex: number;
  wordIndex: number;
  /** Paragraph group id (present in `mode: 'read'`). */
  groupId?: string;
  sentenceText: string;
  offset?: number;
  mode: DiscoveryReaderMode;
}

export interface DiscoveryReaderLine {
  /** Optional stable unique id; falls back to line index. */
  id?: string;
  /** English utterance (ATC) or sentence (Reading). */
  en: string;
  /** Optional Chinese translation. */
  zh?: string;
  /** Start timestamp in seconds. */
  start: number;
  /** End timestamp in seconds. */
  end: number;
  /** Speaker display text for ATC listening (e.g. '管制员', '机组'). */
  who?: string;
  /** Optional explicit role override; auto-inferred from `who` when omitted. */
  role?: DiscoverySpeakerRole;
  /** Magazine paragraph group key for `mode: 'read'`. */
  group?: string | number | null;
  /** Optional heading rendered immediately before this line/paragraph. */
  heading?: string;
  /** Optional inline illustration rendered immediately before this line/paragraph. */
  image?: DiscoveryImageSource;
  /** Optional width/height ratio (e.g. `16 / 9`, or `> 4.5` for thin horizontal banners). */
  imageAspectRatio?: number;
  /** Optional figure caption under `image`. */
  caption?: string;
}

export interface DiscoveryReadingParagraph {
  type: 'paragraph';
  /** 0-based paragraph index (matches `第 P / M 段` display). */
  paragraphIndex: number;
  /** Stable string group id passed to `onPlayParagraph` & `onToggleParagraphTranslation`. */
  groupId: string;
  lines: (DiscoveryReaderLine & { lineIndex: number })[];
  start: number;
  end: number;
  startLineIndex: number;
  endLineIndex: number;
  hasTranslation: boolean;
}

export type DiscoveryReadingBlock =
  | { type: 'heading'; text: string; major: boolean; key: string }
  | {
      type: 'figure';
      source: DiscoveryImageSource;
      caption?: string;
      alt?: string;
      aspectRatio?: number;
      key: string;
    }
  | DiscoveryReadingParagraph;

export interface DiscoveryReadingStructure {
  blocks: DiscoveryReadingBlock[];
  paragraphs: DiscoveryReadingParagraph[];
  /** Maps `lineIndex` -> `paragraphIndex`. */
  lineToParagraphIndex: number[];
}

export interface DiscoverySavedReview {
  /** 0-based saved sentence index. */
  lineIndex: number;
  /** Optional saved playback time in seconds (used in Read resume pill `继续上次 · m:ss`). */
  timeSec?: number;
  /** Optional custom label overriding default (`上次练到第 X 句 · 复听` / `继续上次 · m:ss`). */
  label?: string;
}

export interface DiscoveryCompactPlayerProps {
  mode: DiscoveryReaderMode;
  hasStartedAudio?: boolean;
  visible?: boolean;

  isPlaying: boolean;
  currentTimeSec: number;
  progress?: { subscribe:(listener:()=>void)=>()=>void; read:()=>number };
  durationSec: number;
  playbackRate: number;
  isLooping: boolean;

  currentUnitIndex: number;
  totalUnits: number;

  showLocateCurrent?: boolean;
  locateCurrentLabel?: string;

  audioUnavailable?: boolean;
  audioErrorMessage?: string;

  onTogglePlay: () => void;
  onPrevPress: () => void;
  onNextPress: () => void;
  onSpeedPress: () => void;
  onToggleLoop: () => void;
  onSeek: (timeSec: number) => void;
  onSeekStart?: () => void;
  onScrubPreview?: (timeSec: number) => void;
  onLocateCurrentPress?: () => void;

  includeBottomInset?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export interface DiscoveryReaderViewHandle {
  scrollToLine: (lineIndex: number, animated?: boolean) => void;
  scrollToTop: (animated?: boolean) => void;
}

export interface DiscoveryReaderViewProps {
  mode: DiscoveryReaderMode;
  title: string;
  subtitle?: string;

  /** Concise pure-paragraph situational brief for ATC Listening (`mode: 'listen'`). */
  intro?: string;
  /** Non-source recording label for ATC Listening only (e.g. '真实录音' / '模拟通话'). */
  recordingTypeLabel?: string;

  /** Publication attribution for Aviation Reading (`mode: 'read'`) ONLY (`精读保留署名`). */
  source?: string;
  byline?: string;
  publishedDate?: string;
  credits?: string;

  /** Optional 16:9 cover image for Aviation Reading (`mode: 'read'`). Ignored in `mode: 'listen'`. */
  cover?: DiscoveryImageSource;
  coverFocal?: DiscoveryCoverFocal;

  lines: readonly DiscoveryReaderLine[];
  durationSec?: number;
  fontSize?: DiscoveryReaderFontSize;

  hasStartedAudio?: boolean;
  isPlaying?: boolean;
  activeLineIndex?: number;
  spokenWord?: DiscoveryWordCoordinate | null;
  lookupWord?: DiscoveryWordCoordinate | null;
  audioUnavailable?: boolean;

  savedReview?: DiscoverySavedReview | null;
  onReviewSavedPress?: () => void;

  /** Uncontrolled initial global mask state in `'listen'` mode (defaults to `true`, blind-first). */
  initialMasked?: boolean;
  /** Controlled global mask state in `'listen'` mode. */
  masked?: boolean;
  /** Optional controlled individually revealed line indices while `masked === true`. */
  revealedLineIndices?: readonly number[];
  onToggleAllMask?: (nextMasked: boolean) => void;
  onToggleLineMask?: (lineIndex: number, nextMasked: boolean) => void;
  showTimestamps?: boolean;
  transcriptBarTitle?: string;

  openTranslationLineIndices?: readonly number[];
  onToggleLineTranslation?: (lineIndex: number, nextOpen: boolean) => void;

  openTranslationGroupIds?: readonly string[];
  onToggleParagraphTranslation?: (groupId: string, nextOpen: boolean) => void;

  onPlayLine?: (lineIndex: number) => void;
  onPlayAll?: () => void;
  onPlayParagraph?: (groupId: string, firstLineIndex: number) => void;
  onWordPress?: (word: string, context: DiscoveryWordPressContext) => void;

  autoFollow?: boolean;
  onUserScrollAwayChange?: (scrolledAway: boolean) => void;
  onScrollOffsetChange?: (offsetY: number) => void;

  player?: Omit<DiscoveryCompactPlayerProps, 'mode' | 'hasStartedAudio'> & {
    hasStartedAudio?: boolean;
  };

  footer?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export interface DiscoveryOpiCardProps {
  date: string;
  centers: readonly string[];
  primaryTopic: string;
  secondaryTopics?: string;
  cover?: DiscoveryImageSource;
  fallbackCover?: DiscoveryImageSource;
  layout?: 'rail' | 'list';
  activeCenter?: string;
  topicsCount?: number;
  questionsCount?: number;
  cardWidth?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export type DiscoveryMediaCardVariant = 'media' | 'editorial';

export interface DiscoveryMediaCardProps {
  variant?: DiscoveryMediaCardVariant;
  title: string;
  meta?: string;
  cardSummary?: string;
  summary?: string;
  cover?: DiscoveryImageSource;
  fallbackCover?: DiscoveryImageSource;
  coverFocal?: DiscoveryCoverFocal;
  durationPill?: string;
  fallbackLabel?: string;
  fallbackIcon?: DiscoveryFallbackIconName;
  cardWidth?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export type DiscoveryMediaRailKind = 'media' | 'editorial' | 'opi';

export interface DiscoveryMediaRailEmptyState {
  icon?: DiscoveryFallbackIconName;
  title: string;
  subtitle?: string;
}

export interface DiscoveryMediaRailProps {
  title: string;
  countLabel?: string;
  headerExtra?: ReactNode;
  onHeaderPress?: () => void;
  railKind?: DiscoveryMediaRailKind;
  children?: ReactNode;
  isEmpty?: boolean;
  emptyState?: DiscoveryMediaRailEmptyState;
  initialScrollX?: number;
  onScrollOffsetChange?: (offsetX: number) => void;
  showDesktopArrows?: boolean;
  mobileBleedHorizontal?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export interface DiscoveryCompactListRowItem {
  id: string;
  title: string;
  meta?: string;
  cover?: DiscoveryImageSource;
  fallbackCover?: DiscoveryImageSource;
  coverFocal?: DiscoveryCoverFocal;
  durationPill?: string;
  fallbackIcon?: DiscoveryFallbackIconName;
  accessibilityLabel?: string;
}

export interface DiscoveryCompactListRowProps {
  title: string;
  meta?: string;
  cover?: DiscoveryImageSource;
  fallbackCover?: DiscoveryImageSource;
  coverFocal?: DiscoveryCoverFocal;
  durationPill?: string;
  fallbackIcon?: DiscoveryFallbackIconName;
  showTopDivider?: boolean;
  showChevron?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export interface DiscoveryCompactListProps<
  T extends DiscoveryCompactListRowItem = DiscoveryCompactListRowItem,
> {
  items?: readonly T[];
  onItemPress?: (item: T, index: number) => void;
  children?: ReactNode;
  emptyState?: DiscoveryMediaRailEmptyState;
  maxWidth?: number | null;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}
