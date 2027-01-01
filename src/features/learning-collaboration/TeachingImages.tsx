import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';
import { collaborationRequest } from './client';
import { TeachingFilePicker } from './TeachingFilePicker';
import { PhotoPreview } from './TeachingPhotoPreview';

export function LessonImagesEditor(props: {
  ids: string[];
  onChange: (ids: string[]) => void;
  onBusy: (busy: boolean) => void;
  disabled: boolean;
}) {
  return <TeachingFilePicker {...props} imagesOnly />;
}

function Thumbnail({ id, index, open }: { id: string; index: number; open: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void collaborationRequest<CollaborationMedia>('/media/' + id).then(
      (m) => {
        if (live && m.url) setUrl(m.url);
        else if (live) setFailed(true);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={failed ? '重试笔记图片' : '查看笔记图片 ' + (index + 1)}
      onPress={() => {
        if (failed) {
          setUrl(undefined);
          setFailed(false);
          setAttempt((n) => n + 1);
        } else open();
      }}
      style={({ pressed }) => ({
        width: '30%',
        maxWidth: 154,
        aspectRatio: 1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(60,60,67,0.14)',
        overflow: 'hidden',
        backgroundColor: '#E8E8ED',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {failed ? (
        <AppText color={colors.primary} variant="caption">
          重新加载
        </AppText>
      ) : url ? (
        <Image
          source={{ uri: url }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <ActivityIndicator />
      )}
    </Pressable>
  );
}

export function TeachingGallery({ ids }: { ids: string[] }) {
  const [start, setStart] = useState<string>();
  if (!ids.length) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      {ids.map((id, index) => (
        <Thumbnail key={id} id={id} index={index} open={() => setStart(id)} />
      ))}
      {start && ids.includes(start) ? (
        <PhotoPreview
          start={start}
          items={ids.map((id) => ({ id, key: id }))}
          onClose={() => setStart(undefined)}
        />
      ) : null}
    </View>
  );
}
