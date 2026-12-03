import { useEffect, useState } from 'react';
import { View, Image, Linking } from 'react-native';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { AppText, Button } from '@/components/ui';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { collaborationRequest } from './client';
export function MediaAttachment({ id }: { id: string }) {
  const [media, setMedia] = useState<CollaborationMedia>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { let active = true; setMedia(undefined); setError(false); void collaborationRequest<CollaborationMedia>(`/media/${encodeURIComponent(id)}`).then(result => { if (active) setMedia(result); }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, [id, attempt]);
  return <View>{error ? <><AppText variant="caption">附件暂时无法读取，可能已失去访问权限。</AppText><Button variant="ghost" onPress={() => setAttempt(n => n + 1)}>重新加载</Button></> : media && !media.mimeType.startsWith('audio/') ? <>{media.mimeType.startsWith('image/')?<Image source={{uri:media.url}} style={{width:'100%',height:240}} resizeMode="contain" accessibilityLabel={media.name}/>:null}<Button variant="outline" onPress={()=>media.url?void Linking.openURL(media.url):setAttempt(n=>n+1)}>{media.name} · 打开附件</Button></> : <StudyAudioPlayer uri={media?.url} label={media?.name ?? '录音'} playbackKey={`collaboration:${id}:${attempt}`} resolving={!media} durationHint={media ? media.durationMillis / 1000 : undefined} onRetry={() => setAttempt(n => n + 1)} />}</View>;
}
