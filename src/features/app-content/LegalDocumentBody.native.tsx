import type { AppContentLegalDocument } from '@icao/contracts/app-content';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';

/** Renders the supplied immutable document, without fetching or replacing its version. */
export function LegalDocumentBody({ document }: { document: AppContentLegalDocument }) {
  return (
    <View style={styles.legal}>
      <View style={styles.heading}>
        <AppText accessibilityRole="header" style={styles.title}>{document.title}</AppText>
        <AppText style={styles.metadata}>版本 {document.version} · 生效于 {document.effectiveAt}</AppText>
      </View>
      <AppText selectable style={styles.prose}>{document.intro}</AppText>
      {document.sections.map(({ title, body }, index) => (
        <View key={`${index}-${title}`} style={styles.clause}>
          <View style={styles.clauseTitle}>
            <AppText style={styles.number}>{index + 1}.</AppText>
            <AppText accessibilityRole="header" style={styles.subtitle}>{title}</AppText>
          </View>
          <AppText selectable style={[styles.prose, styles.clauseBody]}>{body}</AppText>
        </View>
      ))}
      <AppText style={[styles.metadata, styles.footer]}>云启航科（成都）科技有限公司 · {document.id === 'agreement' ? 'legal' : 'privacy'}@yunqihangke.com</AppText>
    </View>
  );
}
const styles = StyleSheet.create({
  legal: { gap: 16, padding: 18, width: '100%', maxWidth: 716, alignSelf: 'center' },
  heading: { gap: 6, paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -.44 },
  metadata: { fontSize: 13, lineHeight: 19.5, color: '#8e8e93', fontVariant: ['tabular-nums'] },
  prose: { fontSize: 15.5, lineHeight: 27, color: '#1d1d1f' },
  clause: { gap: 8 },
  clauseTitle: { alignItems: 'flex-start', flexDirection: 'row', gap: 6 },
  number: { fontWeight: '600', fontSize: 16, lineHeight: 23, minWidth: 22, fontVariant: ['tabular-nums'] },
  subtitle: { flex: 1, fontWeight: '600', fontSize: 16, lineHeight: 23 },
  clauseBody: { color: '#3a3a3c' },
  footer: { marginTop: 8, textAlign: 'center' },
});
