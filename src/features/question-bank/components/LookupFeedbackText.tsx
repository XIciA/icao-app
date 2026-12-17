import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, type TextProps } from 'react-native';

import { colors } from '@/theme';

type Props = TextProps & { feedbackEnabled: boolean };

// Keep the same native Text and its pressability; only Android needs a visual
// pressed state. This is transient UI state, separate from saved highlights.
function AndroidLookupFeedbackText({ feedbackEnabled, onPressIn, onPressOut, style, ...props }: Props) {
  const [pressed, setPressed] = useState(false);
  useEffect(() => { if (!feedbackEnabled) setPressed(false); }, [feedbackEnabled]);
  return <Text {...props} style={[style, feedbackEnabled && pressed ? styles.pressed : null]}
    onPressIn={(event) => { if (feedbackEnabled) setPressed(true); onPressIn?.(event); }}
    onPressOut={(event) => { setPressed(false); onPressOut?.(event); }} />;
}

export function LookupFeedbackText({ feedbackEnabled, ...props }: Props) {
  // React Native Web's Text ignores long presses. Pressable cancels the lookup
  // on a drag/scroll and suppresses the option click following a long press.
  if (Platform.OS === 'web' && props.onLongPress) {
    const { accessibilityLabel, onLayout, onLongPress, onPress, onPressIn, onPressOut, ...textProps } = props;
    return <Pressable accessibilityLabel={accessibilityLabel} tabIndex={-1} delayLongPress={420} style={styles.webTarget}
      onLayout={onLayout} onLongPress={onLongPress} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut}>
      <Text {...textProps} />
    </Pressable>;
  }
  return Platform.OS === 'android'
    ? <AndroidLookupFeedbackText {...props} feedbackEnabled={feedbackEnabled} />
    : <Text {...props} />;
}

const styles = StyleSheet.create({
  pressed: { backgroundColor: colors.border },
  webTarget: { alignSelf: 'baseline', cursor: 'auto' },
});
