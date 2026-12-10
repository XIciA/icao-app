import { useEffect, useState } from 'react';
import { View, Image, Linking, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, usePathname } from 'expo-router';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { AppText, Button } from '@/components/ui';
import { FileText } from '@/components/ui/icons';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { destinationWithQuery, safeAppDestination } from '@/features/auth/guest-access';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';
import { colors, spacing } from '@/theme';
import { collaborationRequest } from './client';

function MediaLoginButton({ compact, loginDestination }: { compact: boolean; loginDestination?: string }) {
  const login = useLoginEntry();
  const pathname = usePathname();
  const params = useLocalSearchParams();
  const destination = loginDestination ?? safeAppDestination(destinationWithQuery(pathname, params)) ?? '/(tabs)';
  return <Button style={compact ? { alignSelf: 'flex-start' } : undefined} variant="outline" onPress={() => login(destination)}>重新登录</Button>;
}

export function MediaAttachment({ id, compact = false, loginDestination }: { id: string; compact?: boolean; loginDestination?: string }) {
  const [media, setMedia] = useState<CollaborationMedia>();
  const [error, setError] = useState<unknown>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { let active = true; setMedia(undefined); setError(undefined); void collaborationRequest<CollaborationMedia>(`/media/${encodeURIComponent(id)}`).then(result => { if (active) setMedia(result); }).catch((cause) => { if (active) setError(cause ?? new Error('media_load_failed')); }); return () => { active = false; }; }, [id, attempt]);
  const classified = error !== undefined ? classifyRequestError(error) : undefined;
  return <View style={{ gap: spacing[2] }}>{error !== undefined ? <><AppText variant="caption">{formatInlineRequestError(error, '附件暂时无法读取。') || '附件暂时无法读取。'}</AppText>{classified?.action === 'login' ? <MediaLoginButton compact={compact} loginDestination={loginDestination} /> : classified?.action === 'none' ? null : <Button style={compact ? { alignSelf: 'flex-start' } : undefined} variant="outline" onPress={() => setAttempt(n => n + 1)}>重新加载</Button>}</> : !media ? <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'center', minHeight: 44 }}><ActivityIndicator size="small" color={colors.primary} /><AppText variant="caption">正在加载附件</AppText></View> : !media.mimeType.startsWith('audio/') ? <>{media.mimeType.startsWith('image/') ? <Image source={{ uri: media.url }} style={{ width: '100%', height: compact ? 180 : 240 }} resizeMode="contain" accessibilityLabel={media.name} /> : null}<Button style={compact ? { alignSelf: 'flex-start', maxWidth: '100%' } : undefined} variant="outline" leading={<FileText size={16} color={colors.foreground} />} onPress={() => media.url ? void Linking.openURL(media.url).catch((cause) => setError(cause ?? new Error('media_open_failed'))) : setAttempt(n => n + 1)}>{media.name}</Button></> : <StudyAudioPlayer uri={media.url} label={media.name} playbackKey={`collaboration:${id}:${attempt}`} durationHint={media.durationMillis / 1000} onRetry={() => setAttempt(n => n + 1)} />}</View>;
}
