import { ReactNode, useMemo } from 'react';
import { PanResponder, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInUp,
  FadeOut,
  FadeOutUp,
  LinearTransition,
  ReduceMotion,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui';
import { ChevronDown } from '@/components/ui/icons';
import { colors, motion } from '@/theme';
import { studyMaterial } from './study-material';

const cardLayoutTransition = LinearTransition
  .duration(motion.standard)
  .reduceMotion(ReduceMotion.System);

export function StudyCardStack({
  revealed,
  primary,
  transcript,
  workbench,
  community,
  allowPeek = true,
  onReveal,
  onCollapse,
}: {
  revealed: boolean;
  primary: ReactNode;
  transcript: ReactNode;
  workbench: ReactNode;
  community?: ReactNode;
  allowPeek?: boolean;
  onReveal: () => void;
  onCollapse: () => void;
}) {
  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 12 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 45) onReveal();
      if (gesture.dy < -45) onCollapse();
    },
  }), [onCollapse, onReveal]);

  const peek = allowPeek && !revealed && Boolean(transcript || workbench);
  return (
    <View style={revealed ? styles.root : null}>
      <Animated.View
        {...(allowPeek ? panResponder.panHandlers : {})}
        layout={cardLayoutTransition}
        style={styles.primary}
        testID="study-card-primary"
      >
        {primary}
      </Animated.View>
      {revealed ? (
        <>
          <Animated.View
            entering={FadeInUp.duration(240).reduceMotion(ReduceMotion.System)}
            exiting={FadeOutUp.duration(motion.quick).reduceMotion(ReduceMotion.System)}
            layout={cardLayoutTransition}
            style={styles.transcript}
            testID="study-card-transcript"
          >
            {transcript}
          </Animated.View>
          {workbench ? <Animated.View
            entering={FadeInUp.delay(45).duration(240).reduceMotion(ReduceMotion.System)}
            exiting={FadeOutUp.duration(motion.quick).reduceMotion(ReduceMotion.System)}
            layout={cardLayoutTransition}
            style={styles.workbench}
            testID="study-card-workbench"
          >
            {workbench}
          </Animated.View> : null}
          {community ? <Animated.View entering={FadeInUp.delay(85).duration(240).reduceMotion(ReduceMotion.System)} exiting={FadeOutUp.duration(motion.quick).reduceMotion(ReduceMotion.System)} layout={cardLayoutTransition} style={styles.community} testID="study-card-community">{community}</Animated.View> : null}
        </>
      ) : peek ? (
        <Animated.View entering={FadeIn.duration(motion.standard).reduceMotion(ReduceMotion.System)}
          exiting={FadeOut.duration(motion.quick).reduceMotion(ReduceMotion.System)}>
          <Pressable accessibilityRole="button" accessibilityLabel="展开答案与解析" onPress={onReveal} style={styles.peek}>
            <View pointerEvents="none" style={styles.collapsedTranscript} />
            <View pointerEvents="none" style={styles.collapsedWorkbench} />
            {community ? <View pointerEvents="none" testID="study-card-community-collapsed" style={styles.collapsedCommunity} /> : null}
            <View style={styles.hint}>
              <ChevronDown size={14} color={colors.mutedForeground} />
              <AppText color={colors.mutedForeground} variant="caption">展开答案与解析</AppText>
            </View>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const layer = {
  backgroundColor: colors.card, borderColor: 'rgba(60,60,67,0.05)', borderRadius: 22, borderWidth: 0.5,
  height: 40, position: 'absolute', boxShadow: '0px 4px 14px rgba(15,23,42,0.05)',
} as const;
const styles = StyleSheet.create({
  root: { gap: 14 },
  primary: { ...studyMaterial.card, flexShrink: 0, padding: 18, zIndex: 4 },
  transcript: { ...studyMaterial.card, padding: 18, zIndex: 3 },
  workbench: { ...studyMaterial.card, zIndex: 2 },
  community: { ...studyMaterial.card, zIndex: 1 },
  peek: { paddingTop: 42 },
  hint: { flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center' },
  collapsedTranscript: { ...layer, top: -26, left: 8, right: 8, zIndex: 3 },
  collapsedWorkbench: { ...layer, top: -16, left: 16, right: 16, zIndex: 2, backgroundColor: '#fafafc', opacity: 0.94 },
  collapsedCommunity: { ...layer, top: -6, left: 24, right: 24, zIndex: 1, backgroundColor: '#f2f2f6', opacity: 0.88 },
});
