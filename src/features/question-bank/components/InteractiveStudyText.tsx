import { contextAt, type WordContext } from '../static-word-lookup/context';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayoutRectangle } from 'react-native';
import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { colors, fonts, spacing } from '@/theme';

import { annotationHighlightBackgrounds } from '../annotations/colors';
import { sentenceAround, tokenizeStudyText } from '../annotations/text';
import type { AnnotationDefinition, AnnotationHighlight, AnnotationTextBlockId, AnnotationToneKey } from '../annotations/types';
import type { WordLookupInteraction } from '../lib/word-lookup-interaction';
import { normalizeStaticLookupWord } from '../static-word-lookup/normalize';
import { InteractiveWordTarget } from './InteractiveWordTarget';
import { LookupFeedbackText } from './LookupFeedbackText';

type DragSelection = {
  action: 'apply' | 'remove';
  endWordIndex: number;
  startWordIndex: number;
};

export function InteractiveStudyText({
  activeHighlightId,
  blockId,
  definitions,
  dictionaryMode,
  highlightMode,
  highlights,
  isLookupAvailable,
  lookupInteraction = 'long-press',
  lookupEnabled,
  onHighlight,
  onHighlightRange,
  onLookup,
  onWordPress,
  text,
  translation,
}: {
  activeHighlightId: string;
  blockId: AnnotationTextBlockId;
  definitions: AnnotationDefinition[];
  dictionaryMode: boolean;
  highlightMode: boolean;
  highlights: AnnotationHighlight[];
  isLookupAvailable?: (word: string) => boolean;
  lookupInteraction?: WordLookupInteraction;
  lookupEnabled: boolean;
  onHighlight: (value: { blockId: AnnotationTextBlockId; wordIndex: number; quote: string; sentence: string; sourceText: string }) => void;
  onHighlightRange: (value: { action: 'apply' | 'remove'; blockId: AnnotationTextBlockId; endWordIndex: number; sourceText: string; startWordIndex: number }) => void;
  onLookup: (word: string, context?: WordContext) => void;
  onWordPress?: () => void;
  text: string;
  translation?: string;
}) {
  const lookupHandled = useRef(false);
  // Whitespace, line breaks and dictionary normalization depend on the
  // source text, not on playback ticks or the current highlight preview.
  const words = useMemo(() => {
    const tokens = tokenizeStudyText(text);
    return tokens.flatMap((token, i) => {
      if (token.whitespace) return [];
      const trailingWhitespace = tokens[i + 1]?.whitespace ? tokens[i + 1].text : '';
      const nextToken = trailingWhitespace ? tokens[i + 2] : tokens[i + 1];
      const lineBreaks = trailingWhitespace.match(/\n/g)?.length ?? 0;
      const lookupWord = lookupEnabled ? normalizeStaticLookupWord(token.text) : undefined;
      return [{ token, trailingWhitespace, nextToken, lineBreaks, lookupWord }];
    });
  }, [text, lookupEnabled]);
  const definitionMap = useMemo(() => new Map(definitions.map((definition) => [definition.id, definition])), [definitions]);
  const highlightMap = useMemo(() => new Map(highlights.filter((item) => item.blockId === blockId).map((item) => [item.wordIndex, item])), [blockId, highlights]);
  // A new text block owns fresh layout boxes; the keyed flow remounts its words.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const boxes = useMemo(() => new Map<number, LayoutRectangle>(), [text, blockId]);
  const suppressTapRef = useRef(false);
  const originRef = useRef<{ x: number; y: number } | undefined>(undefined);
  const dragRef = useRef<DragSelection | undefined>(undefined);
  const [dragSelection, setDragSelection] = useState<DragSelection>();
  const [pendingHighlights, setPendingHighlights] = useState<Map<number, string | undefined>>(() => new Map());

  const wordAt = useCallback((x: number, y: number) => {
    for (const [wordIndex, box] of boxes) {
      if (x >= box.x - 3 && x <= box.x + box.width + 3 && y >= box.y - 3 && y <= box.y + box.height + 3) return wordIndex;
    }
    return undefined;
  }, [boxes]);

  const beginDrag = useCallback((x: number, y: number) => {
    const wordIndex = wordAt(x, y);
    if (wordIndex === undefined) return;
    const next: DragSelection = {
      action: 'apply',
      endWordIndex: wordIndex,
      startWordIndex: wordIndex,
    };
    dragRef.current = next;
    setDragSelection(next);
  }, [wordAt]);

  const updateDrag = useCallback((x: number, y: number) => {
    const current = dragRef.current;
    const wordIndex = wordAt(x, y);
    if (!current || wordIndex === undefined || wordIndex === current.endWordIndex) return;
    const next = { ...current, endWordIndex: wordIndex };
    dragRef.current = next;
    setDragSelection(next);
  }, [wordAt]);

  const commitDrag = useCallback(() => {
    const current = dragRef.current;
    if (!current) return;
    // Hand the brush preview to a pending overlay until the persisted props
    // arrive. Finalizing the gesture must not briefly erase the user's stroke.
    setPendingHighlights(previous => {
      const next = new Map(previous);
      for (let index = Math.min(current.startWordIndex, current.endWordIndex); index <= Math.max(current.startWordIndex, current.endWordIndex); index += 1) {
        next.set(index, current.action === 'apply' ? activeHighlightId : undefined);
      }
      return next;
    });
    onHighlightRange({ ...current, blockId, sourceText: text });
  }, [activeHighlightId, blockId, onHighlightRange, text]);

  const clearDrag = useCallback(() => {
    dragRef.current = undefined;
    originRef.current = undefined;
    setDragSelection(undefined);
  }, []);

  useEffect(() => {
    clearDrag();
    setPendingHighlights(new Map());
  }, [text, blockId, clearDrag]);
  useEffect(() => { clearDrag(); }, [highlightMode, activeHighlightId, clearDrag]);
  useEffect(() => {
    setPendingHighlights(previous => {
      if (!previous.size) return previous;
      const next = new Map(previous);
      for (const [index, colorId] of previous) {
        if (highlightMap.get(index)?.colorId === colorId || (colorId && !definitionMap.has(colorId))) next.delete(index);
      }
      return next.size === previous.size ? previous : next;
    });
  }, [definitionMap, highlightMap]);

  const dragGesture = useMemo(() => Gesture.Pan()
    .enabled(highlightMode)
    .minDistance(4)
    .onTouchesDown((event, manager) => {
      suppressTapRef.current = false;
      const touch = event.changedTouches[0];
      if (!touch || wordAt(touch.x, touch.y) === undefined) { manager.fail(); return; }
      originRef.current = { x: touch.x, y: touch.y };
    })
    .onStart((event) => {
      suppressTapRef.current = true;
      const origin = originRef.current;
      if (origin) beginDrag(origin.x, origin.y);
      else beginDrag(event.x - event.translationX, event.y - event.translationY);
      updateDrag(event.x, event.y);
    })
    .onUpdate((event) => updateDrag(event.x, event.y))
    .onEnd((_event, success) => { if (success) commitDrag(); })
    .onFinalize(clearDrag)
    .runOnJS(true)
    .withTestId('highlight-brush'), [beginDrag, clearDrag, commitDrag, highlightMode, updateDrag, wordAt]);

  const previewStart = dragSelection ? Math.min(dragSelection.startWordIndex, dragSelection.endWordIndex) : -1;
  const previewEnd = dragSelection ? Math.max(dragSelection.startWordIndex, dragSelection.endWordIndex) : -1;
  const activeTone = definitionMap.get(activeHighlightId)?.color ?? 'green';
  const toneForWord = (wordIndex: number) => {
    const previewed = wordIndex >= previewStart && wordIndex <= previewEnd;
    if (previewed && dragSelection?.action === 'remove') return undefined;
    if (previewed && dragSelection?.action === 'apply') return activeTone;
    if (pendingHighlights.has(wordIndex)) {
      const id = pendingHighlights.get(wordIndex);
      return id ? definitionMap.get(id)?.color ?? 'green' : undefined;
    }
    const highlight = highlightMap.get(wordIndex);
    return highlight ? definitionMap.get(highlight.colorId)?.color ?? 'green' : undefined;
  };

  return (
    <GestureDetector gesture={dragGesture} touchAction={highlightMode ? 'none' : 'auto'}>
      <View key={`${blockId}:${text}`} collapsable={false} style={styles.textFlow}>
        {words.map(({ token, trailingWhitespace, nextToken, lineBreaks, lookupWord }) => {
          const index = token.wordIndex!;
          const active = highlightMap.get(index);
          const previewed = index >= previewStart && index <= previewEnd;
          const tone = toneForWord(index);
          const backgroundColor = previewed && dragSelection?.action === 'remove'
            ? colors.secondary
            : tone ? annotationHighlightBackgrounds[tone as AnnotationToneKey] : undefined;
          const connectsToNext = Boolean(tone && trailingWhitespace && !lineBreaks && nextToken?.wordIndex !== undefined && toneForWord(nextToken.wordIndex) === tone);
          const lookupAllowed = lookupEnabled && !highlightMode && Boolean(lookupWord) && (isLookupAvailable?.(lookupWord!) ?? true);
          const lookupByTap = lookupAllowed && dictionaryMode && lookupInteraction === 'tap';
          const lookupByLongPress = lookupAllowed && lookupInteraction === 'long-press';
          const highlightByTap = highlightMode && Platform.OS === 'web';
          const wordSpacingStyle = lineBreaks ? null : connectsToNext ? styles.connectedWord : styles.wordSpacing;
          if (lookupByTap || highlightByTap) {
            return (
              <Fragment key={`${index}-${token.text}`}>
                <InteractiveWordTarget
                  accessibilityLabel={lookupByTap ? `查词：${token.text}` : `${active ? '更新或取消' : '添加'}高亮：${token.text}`}
                  emphasize={!highlightMode}
                  onLayout={(event) => boxes.set(index, event.nativeEvent.layout)}
                  onPress={lookupByTap ? () => onLookup(lookupWord!, contextAt(text, token.start + Math.max(0, token.text.search(/[a-z0-9]/i)), translation)) : () => !suppressTapRef.current && onHighlight({
                    blockId,
                    wordIndex: index,
                    quote: token.text,
                    sentence: sentenceAround(text, token.start),
                    sourceText: text,
                  })}
                  style={connectsToNext ? undefined : wordSpacingStyle}
                  // Paint the connecting space on the same Text as the word.
                  // Padding on the outer press target leaves an unpainted seam.
                  textStyle={[styles.word, connectsToNext ? styles.connectedWord : null, backgroundColor ? { backgroundColor } : null]}
                >
                  {token.text}
                </InteractiveWordTarget>
                {lineBreaks ? <View style={[styles.lineBreak, lineBreaks > 1 ? { height: (lineBreaks - 1) * 25 } : null]} /> : null}
              </Fragment>
            );
          }
          return (
            <Fragment key={`${index}-${token.text}`}>
              <LookupFeedbackText
                feedbackEnabled={lookupByLongPress && !backgroundColor}
                suppressHighlighting={highlightMode}
                selectable={false}
                accessibilityLabel={highlightMode ? `${active ? '更新或取消' : '添加'}高亮：${token.text}` : lookupByLongPress ? `长按查词：${token.text}` : undefined}
                onLayout={(event) => boxes.set(index, event.nativeEvent.layout)}
                onPressIn={() => { lookupHandled.current = false; }}
                onLongPress={highlightMode ? () => undefined : lookupByLongPress ? () => { lookupHandled.current = true; onLookup(lookupWord!, contextAt(text, token.start + Math.max(0, token.text.search(/[a-z0-9]/i)), translation)); } : undefined}
                onPress={highlightMode ? () => !suppressTapRef.current && onHighlight({
                  blockId,
                  wordIndex: index,
                  quote: token.text,
                  sentence: sentenceAround(text, token.start),
                  sourceText: text,
                }) : onWordPress ? (event) => { event.stopPropagation(); if (!lookupHandled.current) onWordPress(); } : undefined}
                style={[styles.word, wordSpacingStyle, backgroundColor ? { backgroundColor } : null]}
              >
                {token.text}
              </LookupFeedbackText>
              {lineBreaks ? <View style={[styles.lineBreak, lineBreaks > 1 ? { height: (lineBreaks - 1) * 25 } : null]} /> : null}
            </Fragment>
          );
        })}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  connectedWord: { paddingRight: spacing[1] },
  lineBreak: { flexBasis: '100%', height: 0 },
  textFlow: { alignItems: 'baseline', flexDirection: 'row', flexWrap: 'wrap' },
  word: { color: colors.foreground, fontFamily: fonts.sansRegular, fontSize: 15, lineHeight: 25 },
  wordSpacing: { marginRight: spacing[1] },
});
