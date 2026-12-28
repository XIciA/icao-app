import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppModal } from '@/components/platform/AppModal';
import { AppText } from '@/components/ui';
import { Search, X } from '@/components/ui/icons';
import { colors } from '@/theme';
import { resolveImageSource } from './helpers';
import type { DiscoveryImageSource } from './types';

type Props = {
  source: DiscoveryImageSource;
  caption?: string;
  alt?: string;
  aspectRatio?: number;
  isShort: boolean;
};

const maxZoom = 8;

function FigurePreview({ source, ratio, label, close }: {
  source: NonNullable<ReturnType<typeof resolveImageSource>>;
  ratio: number;
  label: string;
  close: () => void;
}) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const scroll = useRef<ScrollView>(null);
  const lastTap = useRef(0);
  const center = useRef({ x: .5, y: .5 });
  const nativeZoom = Platform.OS === 'ios';
  const { width, height } = box;
  const fitted = Math.min(width, height * ratio);
  const rendered = fitted * (nativeZoom ? 1 : zoom);
  const change = (scale: number) => {
    const next = Math.min(maxZoom, Math.max(1, scale));
    if (nativeZoom) {
      const w = width / next, h = height / next;
      scroll.current?.getScrollResponder()?.scrollResponderZoomTo({
        x: Math.max(0, Math.min(width - w, center.current.x * width - w / 2)),
        y: Math.max(0, Math.min(height - h, center.current.y * height - h / 2)),
        width: w, height: h, animated: false,
      });
    }
    setZoom(next);
  };
  const image = (
    <Pressable accessibilityRole="image" accessibilityLabel={label} onPress={() => {
      const time = Date.now();
      if (time - lastTap.current < 320) {
        lastTap.current = 0;
        change(zoom > 1 ? 1 : 2);
      } else lastTap.current = time;
    }}>
      <Image allowDownscaling={false} source={source} accessible={false} contentFit="contain"
        style={{ width: rendered, height: rendered / ratio }} />
    </Pressable>
  );

  return (
    <AppModal visible animationType="fade" onRequestClose={close}>
      <SafeAreaView style={styles.viewer} accessibilityViewIsModal onAccessibilityEscape={close}>
        <View style={styles.toolbar}>
          <Pressable accessibilityRole="button" accessibilityLabel="缩小图片" disabled={zoom <= 1}
            style={styles.control} onPress={() => change(zoom / 2)}>
            <AppText color={zoom <= 1 ? colors.tertiary : colors.primary} style={styles.symbol}>−</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="还原图片大小"
            accessibilityValue={{ text: Math.round(zoom * 100) + '%' }} style={styles.control} onPress={() => change(1)}>
            <AppText variant="button">{Math.round(zoom * 100)}%</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="放大图片" disabled={zoom >= maxZoom}
            style={styles.control} onPress={() => change(zoom * 2)}>
            <AppText color={zoom >= maxZoom ? colors.tertiary : colors.primary} style={styles.symbol}>＋</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭图片预览"
            style={[styles.control, styles.close]} onPress={close}>
            <X size={22} color={colors.foreground} />
          </Pressable>
        </View>
        <View testID="reader-figure-viewport" style={styles.stage} onLayout={({ nativeEvent: { layout } }) => {
          if (layout.width !== width || layout.height !== height) {
            setBox({ width: layout.width, height: layout.height });
            center.current = { x: .5, y: .5 };
            setZoom(1);
          }
        }}>
          {fitted > 0 && (nativeZoom ? (
            <ScrollView key={width + '/' + height} ref={scroll} style={styles.stage}
              minimumZoomScale={1} maximumZoomScale={maxZoom} bouncesZoom={false}
              scrollEventThrottle={40} onScroll={({ nativeEvent: { zoomScale, contentOffset } }) => {
                if (zoomScale > 0) {
                  center.current = { x: (contentOffset.x / width + .5) / zoomScale, y: (contentOffset.y / height + .5) / zoomScale };
                  setZoom(zoomScale);
                }
              }}>
              <View style={[styles.center, box]}>{image}</View>
            </ScrollView>
          ) : (
            <ScrollView horizontal nestedScrollEnabled style={styles.stage} contentContainerStyle={styles.pan}>
              <ScrollView nestedScrollEnabled style={{ width: Math.max(width, rendered), height }}
                contentContainerStyle={[styles.pan, styles.center]}>{image}</ScrollView>
            </ScrollView>
          ))}
        </View>
      </SafeAreaView>
    </AppModal>
  );
}

export function ReaderFigure({ source, caption, alt, aspectRatio, isShort }: Props) {
  const [shown, setShown] = useState(false);
  const [loaded, setLoaded] = useState<{ source: DiscoveryImageSource; ratio: number }>();
  const resolved = resolveImageSource(source);
  if (!resolved) return null;
  const ratio = loaded && loaded.source === source ? loaded.ratio : aspectRatio;
  const fit = ratio && ratio > 0 ? ratio : 16 / 9;
  const label = alt?.trim() || caption?.trim() || '文章配图';
  return (
    <View style={styles.figure}>
      {ratio === -1 ? (
        <Pressable accessibilityRole="button" style={styles.control} onPress={() => setLoaded(undefined)}>
          <AppText variant="caption" color={colors.primary}>图片未加载，点按重试</AppText>
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={'查看大图，' + label} style={styles.frame}
          onPress={() => setShown(true)}>
          <Image accessible={false} contentFit="contain" source={resolved}
            onError={() => setLoaded({ source, ratio: -1 })}
            onLoad={({ source: { width, height } }) => {
              if (width > 0 && height > 0 && width / height !== fit) setLoaded({ source, ratio: width / height });
            }}
            style={{ width: '100%', aspectRatio: fit, maxHeight: isShort ? 260 : 420 }} />
          <View style={styles.legend}>
            {caption ? <AppText style={styles.caption}>{caption}</AppText> : null}
            <View style={styles.hint}><Search color={colors.primary} size={12} />
              <AppText style={styles.zoomLabel}>查看大图</AppText></View>
          </View>
        </Pressable>
      )}
      {caption && ratio === -1 ? <AppText style={styles.caption}>{caption}</AppText> : null}
      {shown && <FigurePreview source={resolved} ratio={fit} label={label} close={() => setShown(false)} />}
    </View>
  );
}

// Transparent black line drawings must keep their paper background. Width
// alone cannot distinguish a flight mode annunciator from a decorative banner.
const styles = StyleSheet.create({
  figure: { marginBottom: 22, marginTop: 20 },
  frame: {
    backgroundColor: '#FFFFFF', borderColor: 'rgba(60,60,67,0.08)', borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth, minHeight: 44, justifyContent: 'center', overflow: 'hidden',
  },
  caption: { color: colors.mutedForeground, fontSize: 12.5, lineHeight: 18.5, flexShrink: 1 },
  legend: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 10, gap: 8 },
  hint: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 },
  zoomLabel: { color: colors.primary, fontSize: 12.5, lineHeight: 18.5 },
  viewer: { flex: 1, backgroundColor: '#FFFFFF' },
  toolbar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 4 },
  control: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  close: { marginLeft: 'auto' },
  symbol: { fontSize: 24 },
  stage: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  pan: { flexGrow: 1 },
});
