import { useEffect, useState } from 'react';
import { View, Image, Linking, ActivityIndicator } from 'react-native';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { AppText, Button } from '@/components/ui';
import { FileText } from '@/components/ui/icons';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { colors, spacing } from '@/theme';
import { collaborationRequest } from './client';
export function MediaAttachment({ id, compact = false }: { id: string; compact?: boolean }) {
  const [media, setMedia] = useState<CollaborationMedia>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { let active = true; setMedia(undefined); setError(false); void collaborationRequest<CollaborationMedia>(`/media/${encodeURIComponent(id)}`).then(result => { if (active) setMedia(result); }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, [id, attempt]);
  return <View style={{ gap: spacing[2] }}>{error ? <><AppText variant="caption">附件暂时无法读取。</AppText><Button style={compact ? { alignSelf: 'flex-start' } : undefined} variant="outline" onPress={() => setAttempt(n => n + 1)}>重新加载</Button></> : !media ? <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'center', minHeight: 44 }}><ActivityIndicator size="small" color={colors.primary} /><AppText variant="caption">正在加载附件</AppText></View> : !media.mimeType.startsWith('audio/') ? <>{media.mimeType.startsWith('image/') ? <Image source={{ uri: media.url }} style={{ width: '100%', height: compact ? 180 : 240 }} resizeMode="contain" accessibilityLabel={media.name} /> : null}<Button style={compact ? { alignSelf: 'flex-start', maxWidth: '100%' } : undefined} variant="outline" leading={<FileText size={16} color={colors.foreground} />} onPress={() => media.url ? void Linking.openURL(media.url).catch(() => setError(true)) : setAttempt(n => n + 1)}>{media.name}</Button></> : <StudyAudioPlayer uri={media.url} label={media.name} playbackKey={`collaboration:${id}:${attempt}`} durationHint={media.durationMillis / 1000} onRetry={() => setAttempt(n => n + 1)} />}</View>;
}
