import { AI_GENERATED_CONTENT_LABEL } from '@icao/contracts';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppModal } from '@/components/platform/AppModal';
import { AppText, Button } from '@/components/ui';
import { GuideAnchor } from '@/features/usage-guide/GuideBindings';
import { colors, radii, spacing } from '@/theme';
import { AI_REVIEW_CONSENT_DESCRIPTION } from './ai-consent-description';

export function LearningReviewConsent({ visible, onChoice }: {
  visible: boolean;
  onChoice: (accepted: boolean) => void;
}) {
  return <AppModal animationType="fade" onRequestClose={() => onChoice(false)} transparent visible={visible}>
    <View style={styles.overlay}>
      <View accessibilityLabel="AI 数据处理提示" style={styles.dialog}>
        <GuideAnchor id="study-ai-consent" />
        <AppText variant="sectionTitle">AI 数据处理提示</AppText>
        <ScrollView style={styles.body} contentContainerStyle={styles.copy}>
          <AppText>{AI_REVIEW_CONSENT_DESCRIPTION}</AppText>
          <AppText>输入或修改回答后重新评分，只提交回答文字，保留原录音。模考开启 AI 报告后，交卷时仅提交所选模块的已答题。</AppText>
          <AppText color={colors.mutedForeground} variant="caption">回答文字与点评可能随学习记录同步。点评标有“{AI_GENERATED_CONTENT_LABEL}”。你可以在设置的“隐私与数据”中撤回同意，继续使用其他练习功能。</AppText>
        </ScrollView>
        <Button onPress={() => onChoice(true)}>同意并继续</Button>
        <Button onPress={() => onChoice(false)} variant="outline">暂不使用</Button>
      </View>
    </View>
  </AppModal>;
}

const styles = StyleSheet.create({
  overlay: { alignItems: 'center', backgroundColor: colors.overlay, flex: 1, justifyContent: 'center', padding: spacing[5] },
  body: { flexShrink: 1 },
  copy: { gap: spacing[3] },
  dialog: { backgroundColor: colors.card, borderRadius: radii.xl, gap: spacing[4], maxHeight: '90%', maxWidth: 420, padding: spacing[5], width: '100%' },
});
