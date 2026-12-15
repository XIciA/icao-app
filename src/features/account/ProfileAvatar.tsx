import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { UserRound } from '@/components/ui/icons';
import { colors, radii } from '@/theme';

export function ProfileAvatar({ uri, size = 56, name, teacher }: { uri: string | null; name?: string; teacher?: boolean; size?: number }) {
  const [failedUri, setFailedUri] = useState<string>();
  return (
    <View accessibilityLabel="用户头像" style={[styles.avatar, { width: size, height: size }, name ? {backgroundColor:teacher ? '#1d7a36' : '#1d2538'} : null]}>
      {uri && uri !== failedUri ? (
        <Image onError={() => setFailedUri(uri)} source={{ uri }} style={{ width: size, height: size }} />
      ) : name ? <AppText color="#fff" style={{fontSize:size*.39,lineHeight:size*.49,fontWeight:'600'}}>{Array.from(name)[0]}</AppText> : <UserRound color={colors.primary} size={size / 2} />}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.primary10, borderRadius: radii.full },
});
