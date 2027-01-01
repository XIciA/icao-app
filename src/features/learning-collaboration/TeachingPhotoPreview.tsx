import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppModal } from '@/components/platform/AppModal';
import { AppText } from '@/components/ui';
import { ChevronLeft, ChevronRight, Download, X } from '@/components/ui/icons';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { collaborationRequest } from './client';
import { saveTeachingPhoto } from './teaching-image-source';

type Photo = { key: string; id?: string; uri?: string };
const readPhoto = (id: string) => collaborationRequest<CollaborationMedia>('/media/' + encodeURIComponent(id));

export function MessagePhotos({
  current,
  ids,
  onClose,
}: {
  current: CollaborationMedia;
  ids: string[];
  onClose: () => void;
}) {
  const [items, setItems] = useState<Photo[]>([{ key: current.id, id: current.id }]);
  const group = ids.join(',');
  useEffect(() => {
    let live = true;
    void Promise.all(
      group.split(',').map(async (id) => {
        if (id === current.id) return { key: id, id };
        try {
          return (await readPhoto(id)).mimeType.startsWith('image/') ? { key: id, id } : undefined;
        } catch {
          return undefined;
        }
      }),
    ).then((values) => {
      if (live) setItems(values.flatMap((v) => (v ? [v] : [])));
    });
    return () => {
      live = false;
    };
  }, [group, current.id]);
  return <PhotoPreview items={items} start={current.id} onClose={onClose} />;
}

function ZoomPhoto({ url, onError, move }: { url: string; onError: () => void; move: (n: number) => void }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const scroll = useRef<ScrollView>(null);
  const start = useRef<number | null>(null);
  const native = Platform.OS === 'ios';
  const horizontal = useRef<ScrollView>(null);
  const vertical = useRef<ScrollView>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || zoom <= 1) return;
    const frame = requestAnimationFrame(() => {
      horizontal.current?.scrollTo({ x: (box.width * (zoom - 1)) / 2, animated: false });
      vertical.current?.scrollTo({ y: (box.height * (zoom - 1)) / 2, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [box.width, box.height, zoom]);

  function change(next: number) {
    next = Math.max(1, Math.min(6, next));
    if (native) {
      const width = box.width / next,
        height = box.height / next;
      scroll.current?.getScrollResponder()?.scrollResponderZoomTo({
        x: (box.width - width) / 2,
        y: (box.height - height) / 2,
        width,
        height,
        animated: false,
      });
    }
    setZoom(next);
  }
  const image = (
    <Image
      source={{ uri: url }}
      onError={onError}
      resizeMode="contain"
      style={{ width: box.width * (native ? 1 : zoom), height: box.height * (native ? 1 : zoom) }}
    />
  );
  return (
    <>
      <View
        style={s.stage}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setBox({ width, height });
        }}
        onTouchStart={(e) => {
          start.current = e.nativeEvent.touches.length === 1 && zoom === 1 ? e.nativeEvent.pageX : null;
        }}
        onTouchEnd={(e) => {
          const dx = e.nativeEvent.pageX - (start.current ?? e.nativeEvent.pageX);
          if (zoom === 1 && Math.abs(dx) > 55) move(dx < 0 ? 1 : -1);
          start.current = null;
        }}
      >
        {native ? (
          <ScrollView
            key={box.width}
            ref={scroll}
            maximumZoomScale={6}
            minimumZoomScale={1}
            bouncesZoom={false}
            scrollEventThrottle={50}
            onScroll={(e) => setZoom(e.nativeEvent.zoomScale || 1)}
          >
            {image}
          </ScrollView>
        ) : zoom === 1 ? (
          image
        ) : (
          <ScrollView ref={horizontal} horizontal nestedScrollEnabled>
            <ScrollView ref={vertical} nestedScrollEnabled style={{ height: box.height }}>
              {image}
            </ScrollView>
          </ScrollView>
        )}
      </View>
      <View style={s.controls}>
        <Pressable
          style={s.button}
          accessibilityRole="button"
          accessibilityLabel="缩小图片"
          onPress={() => change(zoom / 2)}
        >
          <AppText color="white">－</AppText>
        </Pressable>
        <Pressable
          style={s.button}
          accessibilityRole="button"
          accessibilityLabel="还原图片大小"
          onPress={() => change(1)}
        >
          <AppText color="white">{Math.round(zoom * 100)}%</AppText>
        </Pressable>
        <Pressable
          style={s.button}
          accessibilityRole="button"
          accessibilityLabel="放大图片"
          onPress={() => change(zoom * 2)}
        >
          <AppText color="white">＋</AppText>
        </Pressable>
      </View>
    </>
  );
}

export function PhotoPreview({ items, start, onClose }: { items: Photo[]; start: string; onClose: () => void }) {
  const [key, setKey] = useState(start);
  const index = Math.max(
    0,
    items.findIndex((p) => p.key === key),
  );
  const { id, uri } = items[index]!;
  const [photo, setPhoto] = useState<CollaborationMedia>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const move = (delta: number) => {
    const target = items[index + delta];
    if (target && !saving) setKey(target.key);
  };
  useEffect(() => {
    let live = true;
    setPhoto(undefined);
    setFailed(false);
    setMessage('');
    if (id)
      void readPhoto(id).then(
        (m) => {
          if (live) {
            if (m.url) setPhoto(m);
            else setFailed(true);
          }
        },
        () => {
          if (live) setFailed(true);
        },
      );
    return () => {
      live = false;
    };
  }, [id, key, attempt]);
  async function save() {
    if (!id || saving) return;
    setSaving(true);
    setMessage('');
    try {
      // Request a new short-lived URL only after the user chooses Save.
      const file = await readPhoto(id);
      if (!file.url) throw new Error('photo_unavailable');
      await saveTeachingPhoto(file.url, file.mimeType);
      setMessage(Platform.OS === 'web' ? '已开始下载' : '已保存到相册');
    } catch (e) {
      setMessage(e instanceof Error && e.message.startsWith('请在系统') ? e.message : '无法保存图片，请重试');
    } finally {
      setSaving(false);
    }
  }
  const url = id ? (photo?.id === id ? photo.url : undefined) : uri;
  return (
    <AppModal visible animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={s.modal} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <View style={[s.controls, { justifyContent: 'space-between' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭图片预览"
            style={s.button}
            onPress={onClose}
          >
            <X color="white" size={22} />
          </Pressable>
          <AppText color="white">
            {index + 1} / {items.length}
          </AppText>
          {id ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={Platform.OS === 'web' ? '下载图片' : '保存到相册'}
              style={s.button}
              onPress={() => void save()}
              disabled={saving}
            >
              {saving ? <ActivityIndicator color="white" /> : <Download color="white" size={21} />}
            </Pressable>
          ) : (
            <View style={s.button} />
          )}
        </View>
        {failed ? (
          <Pressable style={[s.stage, s.controls]} onPress={() => setAttempt((n) => n + 1)}>
            <AppText color="white">图片加载失败，点击重试</AppText>
          </Pressable>
        ) : url ? (
          <ZoomPhoto key={key} url={url} move={move} onError={() => setFailed(true)} />
        ) : (
          <ActivityIndicator style={s.stage} color="white" />
        )}
        {message ? (
          <AppText variant="caption" style={{ textAlign: 'center', paddingHorizontal: 14, paddingBottom: 10 }} color="white">
            {message}
          </AppText>
        ) : null}
        {items.length > 1 ? (
          <View style={s.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="上一张图片"
              style={s.button}
              disabled={index === 0}
              onPress={() => move(-1)}
            >
              <ChevronLeft color={index ? 'white' : '#555'} size={23} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="下一张图片"
              style={s.button}
              disabled={index === items.length - 1}
              onPress={() => move(1)}
            >
              <ChevronRight color={index < items.length - 1 ? 'white' : '#555'} size={23} />
            </Pressable>
          </View>
        ) : null}
      </SafeAreaView>
    </AppModal>
  );
}
const s = StyleSheet.create({
  modal: { flex: 1, backgroundColor: '#0B0C0F' },
  stage: { flex: 1, overflow: 'hidden' },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 12,
  },
  button: { minWidth: 46, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
});
