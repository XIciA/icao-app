import { contextAt, type WordContext } from '../static-word-lookup/context';
import { Check, X } from '@/components/ui/icons';
import { useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppText } from '@/components/ui';
import { colors, fonts, radii, spacing } from '@/theme';

import type { WordLookupInteraction } from '../lib/word-lookup-interaction';
import { normalizeStaticLookupWord } from '../static-word-lookup/normalize';
import { InteractiveWordTarget } from './InteractiveWordTarget';
import { LookupFeedbackText } from './LookupFeedbackText';

type Props = {
  choices: string[];
  examMode?: boolean;
  highlightMode?: boolean;
  renderChoiceText?: (text: string, index: number) => ReactNode;
  choicesZh?: string[];
  correctChoiceIndex?: number;
  selectedChoiceIndex?: number;
  showResult?: boolean;
  showTranslations?: boolean;
  readOnly?: boolean;
  onSelect: (index: number) => void;
  onLookupWord?: (word: string, context?: WordContext) => void;
  isLookupAvailable?: (word: string) => boolean;
  lookupInteraction?: WordLookupInteraction;
};

type ChoiceRowProps = Pick<Props, 'examMode' | 'highlightMode' | 'renderChoiceText' | 'correctChoiceIndex' | 'selectedChoiceIndex' | 'showResult' | 'showTranslations' | 'readOnly' | 'onSelect' | 'onLookupWord' | 'isLookupAvailable' | 'lookupInteraction'> & {
  choice: string;
  choiceZh?: string;
  index: number;
};

function ChoiceRow({ examMode, highlightMode, renderChoiceText, choice, choiceZh, correctChoiceIndex, selectedChoiceIndex, showResult, showTranslations, readOnly = false, onSelect, onLookupWord, isLookupAvailable, lookupInteraction = 'long-press', index }: ChoiceRowProps) {
  const lookupHandled = useRef(false);
  const selected = selectedChoiceIndex === index;
  const correct = showResult && correctChoiceIndex === index;
  const incorrect = showResult && selected && correctChoiceIndex !== undefined && correctChoiceIndex !== index;
  const translationVisible = Boolean(showTranslations && choiceZh);
  const choose = () => {
    if (readOnly || highlightMode || (lookupInteraction === 'tap' && onLookupWord)) return;
    if (lookupHandled.current) {
      lookupHandled.current = false;
      return;
    }
    onSelect(index);
  };

  return (
    <Pressable
      accessibilityLabel={`选项 ${String.fromCharCode(65 + index)}：${choice}${translationVisible ? `；翻译：${choiceZh}` : ''}`}
      accessible={highlightMode ? false : lookupInteraction === 'tap' && Boolean(onLookupWord) ? false : undefined}
      accessibilityState={{ selected }}
      disabled={readOnly}
      onPress={choose}
      onPressIn={() => { lookupHandled.current = false; }}
      style={({ pressed }) => [
        styles.choice,
        examMode && styles.examChoice,
        selected ? examMode ? styles.examSelected : styles.selected : null,
        correct ? styles.correct : null,
        incorrect ? styles.incorrect : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View testID={`choice-letter-${index}`} style={[
        styles.letter,
        selected ? styles.letterSelected : null,
        correct ? styles.letterCorrect : null,
        incorrect ? styles.letterIncorrect : null,
      ]}>
        <AppText style={styles.letterText} color={correct || incorrect || selected ? colors.primaryForeground : colors.mutedForeground} variant="button">
          {String.fromCharCode(65 + index)}
        </AppText>
      </View>
      <View style={styles.content}>
        {/* Highlighted text wraps its own words and must take the available column width. */}
        {renderChoiceText ? renderChoiceText(choice, index) : lookupInteraction === 'disabled'
          ? <Text style={styles.copyText}>{choice}</Text>
          : <View style={styles.copy}>{choice.split(/(\s+)/).map((token, tokenIndex, parts) => {
          const word = normalizeStaticLookupWord(token);
          const lookupAllowed = Boolean(word && onLookupWord && (isLookupAvailable?.(word) ?? true));
          const lookupByTap = lookupAllowed && lookupInteraction === 'tap';
          const lookupByLongPress = lookupAllowed && lookupInteraction === 'long-press';
          if (lookupByTap) return (
            <InteractiveWordTarget accessibilityLabel={`查词：${word}`} key={`${tokenIndex}:${token}`} onPress={() => onLookupWord!(word!, contextAt(choice, parts.slice(0, tokenIndex).join('').length + Math.max(0, token.search(/[a-z0-9]/i)), choiceZh))} textStyle={styles.copyText}>
              {token}
            </InteractiveWordTarget>
          );
          if (!lookupByTap && !lookupByLongPress) return <Text key={`${tokenIndex}:${token}`} style={styles.copyText}>{token}</Text>;
          return <LookupFeedbackText feedbackEnabled={lookupByLongPress && !highlightMode} accessibilityLabel={`长按查词：${word}`} key={`${tokenIndex}:${token}`} onPressIn={() => { lookupHandled.current = false; }} onPress={(event) => {
            // Native Text owns the touch when it has a long-press handler.
            // Forward its short press to the same choice action as the row.
            event?.stopPropagation();
            choose();
          }} onLongPress={lookupByLongPress ? () => {
            lookupHandled.current = true;
            onLookupWord!(word!, contextAt(choice, parts.slice(0, tokenIndex).join('').length + Math.max(0, token.search(/[a-z0-9]/i)), choiceZh));
          } : undefined} style={styles.copyText}>{token}</LookupFeedbackText>;
        })}</View>}
        {translationVisible ? (
          <View style={styles.translation}>
            <View style={styles.translationDivider} />
            <AppText color={colors.mutedForeground} style={styles.translationText}>{choiceZh}</AppText>
          </View>
        ) : null}
      </View>
      {correct ? <View style={translationVisible ? styles.statusRevealed : null}><Check accessibilityLabel="正确答案" color={colors.answerCorrect} size={18} /></View> : null}
      {incorrect ? <View style={translationVisible ? styles.statusRevealed : null}><X accessibilityLabel="错误答案" color={colors.destructive} size={18} /></View> : null}
    </Pressable>
  );
}

export function ChoiceList({ examMode, highlightMode, renderChoiceText, choices, choicesZh, correctChoiceIndex, selectedChoiceIndex, showResult = false, showTranslations = false, readOnly = false, onSelect, onLookupWord, isLookupAvailable, lookupInteraction }: Props) {
  return (
    <View style={[styles.list, examMode && styles.examList]}>
      {choices.map((choice, index) => <ChoiceRow examMode={examMode} highlightMode={highlightMode} renderChoiceText={renderChoiceText} choice={choice} choiceZh={choicesZh?.[index]} correctChoiceIndex={correctChoiceIndex} index={index} isLookupAvailable={isLookupAvailable} key={`${index}:${choice}`} lookupInteraction={lookupInteraction} onLookupWord={onLookupWord} onSelect={onSelect} readOnly={readOnly} selectedChoiceIndex={selectedChoiceIndex} showResult={showResult} showTranslations={showTranslations} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing[2] },
  choice: {
    alignItems: 'flex-start', backgroundColor: '#f5f5f7', borderColor: 'transparent', borderRadius: 16,
    borderWidth: 1.5, flexDirection: 'row', gap: 11, minHeight: 48, paddingHorizontal: 13, paddingVertical: 12,
  },
  examList: { gap: 9 },
  examChoice: { borderRadius: 14, minHeight: 50, paddingHorizontal: 14 },
  examSelected: { backgroundColor: 'rgba(0,122,255,0.07)', borderColor: colors.primary },
  selected: { borderColor: 'rgba(0,122,255,0.34)', backgroundColor: 'rgba(0,122,255,0.08)' },
  correct: { backgroundColor: colors.answerCorrectBackground, borderColor: colors.answerCorrectBorder },
  incorrect: { backgroundColor: '#ffefef', borderColor: 'rgba(255,59,48,0.28)' },
  letter: { alignItems: 'center', backgroundColor: colors.card, borderRadius: radii.full, height: 24, justifyContent: 'center', width: 24, boxShadow: '0px 1px 2px rgba(15,23,42,0.07)' },
  letterText: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
  letterSelected: { backgroundColor: colors.primary },
  letterCorrect: { backgroundColor: colors.answerCorrect },
  letterIncorrect: { backgroundColor: colors.destructive },
  content: { flex: 1, minWidth: 0 },
  copy: { alignItems: 'baseline', flexDirection: 'row', flexWrap: 'wrap' },
  copyText: { color: colors.foreground, fontFamily: fonts.sansRegular, fontSize: 15, lineHeight: 22 },
  translation: { marginTop: 6 },
  translationDivider: { backgroundColor: colors.border, height: 0.5, marginBottom: 6 },
  translationText: { fontSize: 12.5, lineHeight: 18 },
  statusRevealed: { marginTop: spacing[1] },
  pressed: { opacity: 0.75 },
});
