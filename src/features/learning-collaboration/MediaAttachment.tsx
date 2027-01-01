import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useLocalSearchParams, usePathname } from 'expo-router';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { AppModal } from '@/components/platform/AppModal';
import { AppText, Button } from '@/components/ui';
import {
  AlertCircle,
  ExternalLink,
  FileText,
  ImageIcon,
  X,
} from '@/components/ui/icons';
import { destinationWithQuery, safeAppDestination } from '@/features/auth/guest-access';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';
import { colors, radii, spacing } from '@/theme';
import { MessagePhotos } from './TeachingPhotoPreview';
import { collaborationRequest } from './client';

export type MediaAttachmentTone = 'card' | 'card-tinted' | 'bubble-me' | 'bubble-other';

function fileBadgeMeta(media: CollaborationMedia): { label: string; color: string; bg: string } {
  const ext = media.name.split('.').at(-1)?.toLowerCase() ?? '';
  if (media.mimeType === 'application/pdf' || ext === 'pdf') {
    return { label: 'PDF 文档', color: '#D70015', bg: 'rgba(215, 0, 21, 0.10)' };
  }
  if (ext === 'xlsx' || ext === 'xls' || media.mimeType.includes('spreadsheet')) {
    return { label: '表格文件', color: '#1D7A36', bg: 'rgba(36, 138, 61, 0.11)' };
  }
  if (ext === 'docx' || ext === 'doc' || media.mimeType.includes('wordprocessing')) {
    return { label: 'Word 文档', color: '#007AFF', bg: 'rgba(0, 122, 255, 0.11)' };
  }
  if (ext === 'zip' || media.mimeType.includes('zip')) {
    return { label: '压缩包', color: '#9A6008', bg: 'rgba(183, 118, 16, 0.12)' };
  }
  if (ext === 'txt' || media.mimeType.startsWith('text/')) {
    return { label: '文本文件', color: '#0E7C8C', bg: 'rgba(14, 148, 166, 0.11)' };
  }
  return { label: '附件文件', color: '#636366', bg: 'rgba(118, 118, 128, 0.12)' };
}

function MediaLoginButton({
  compact,
  loginDestination,
  tone,
}: {
  compact: boolean;
  loginDestination?: string;
  tone: MediaAttachmentTone;
}) {
  const login = useLoginEntry();
  const pathname = usePathname();
  const params = useLocalSearchParams();
  const destination = loginDestination ?? safeAppDestination(destinationWithQuery(pathname, params)) ?? '/(tabs)';
  return (
    <Button
      size="sm"
      style={compact ? styles.selfStart : undefined}
      variant={tone === 'bubble-me' ? 'ghost' : 'tinted'}
      textColor={tone === 'bubble-me' ? '#FFFFFF' : undefined}
      onPress={() => login(destination)}
    >
      重新登录
    </Button>
  );
}

export function MediaAttachment({
  id,
  compact = false,
  galleryIds,
  loginDestination,
  tone = 'card',
}: {
  id: string;
  compact?: boolean;
  galleryIds?: string[];
  loginDestination?: string;
  tone?: MediaAttachmentTone;
}) {
  const insets = useSafeAreaInsets();
  const [media, setMedia] = useState<CollaborationMedia>();
  const [error, setError] = useState<unknown>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [imageBroken, setImageBroken] = useState(false);

  useEffect(() => {
    let active = true;
    setMedia(undefined);
    setError(undefined);
    setImageBroken(false);
    void collaborationRequest<CollaborationMedia>(`/media/${encodeURIComponent(id)}`)
      .then((result) => {
        if (active) setMedia(result);
      })
      .catch((cause) => {
        if (active) setError(cause ?? new Error('media_load_failed'));
      });
    return () => {
      active = false;
    };
  }, [id, attempt]);

  const classified = error !== undefined ? classifyRequestError(error) : undefined;
  const isMe = tone === 'bubble-me';

  const openExternal = () => {
    if (!media?.url) {
      setAttempt((n) => n + 1);
      return;
    }
    void Linking.openURL(media.url).catch((cause) => setError(cause ?? new Error('media_open_failed')));
  };

  if (error !== undefined) {
    return (
      <View
        style={[
          styles.statusBox,
          isMe ? styles.statusBoxMe : tone === 'bubble-other' ? styles.statusBoxOther : tone === 'card-tinted' ? styles.statusBoxWhite : styles.statusBoxCard,
        ]}
      >
        <View style={styles.statusRow}>
          <AlertCircle size={15} color={isMe ? 'rgba(255,255,255,0.92)' : colors.destructive} />
          <AppText variant="caption" style={[styles.statusCopy, isMe && styles.whiteText]}>
            {formatInlineRequestError(error, '附件暂时无法读取。') || '附件暂时无法读取。'}
          </AppText>
        </View>
        {classified?.action === 'login' ? (
          <MediaLoginButton compact={compact} loginDestination={loginDestination} tone={tone} />
        ) : classified?.action === 'none' ? null : (
          <Button
            size="sm"
            style={compact ? styles.selfStart : undefined}
            variant={isMe ? 'ghost' : 'tinted'}
            textColor={isMe ? '#FFFFFF' : undefined}
            onPress={() => setAttempt((n) => n + 1)}
          >
            重新加载
          </Button>
        )}
      </View>
    );
  }

  if (!media) {
    return (
      <View
        style={[
          styles.loadingRow,
          isMe ? styles.statusBoxMe : tone === 'bubble-other' ? styles.statusBoxOther : tone === 'card-tinted' ? styles.statusBoxWhite : styles.statusBoxCard,
        ]}
      >
        <ActivityIndicator size="small" color={isMe ? '#FFFFFF' : colors.primary} />
        <AppText variant="caption" style={isMe ? styles.whiteMuted : undefined}>
          正在加载附件
        </AppText>
      </View>
    );
  }

  if (media.mimeType.startsWith('audio/')) {
    return (
      <View
        style={[
          styles.audioCard,
          tone === 'card' ? styles.audioCardMuted : styles.audioCardLight,
        ]}
      >
        <StudyAudioPlayer
          uri={media.url}
          label="语音消息"
          playbackKey={`collaboration:${id}:${attempt}`}
          durationHint={media.durationMillis > 0 ? media.durationMillis / 1000 : undefined}
          onRetry={() => setAttempt(n => n + 1)}
        />
      </View>
    );
  }

  if (media.mimeType.startsWith('image/')) {
    return (
      <View
        style={[
          styles.imageCard,
          isMe ? styles.fileCardMe : tone === 'bubble-other' ? styles.fileCardOther : tone === 'card-tinted' ? styles.fileCardWhite : styles.fileCardDefault,
        ]}
      >
        {media.url && !imageBroken ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`查看图片 ${media.name}`}
            onPress={() => setPreviewOpen(true)}
            style={({ pressed }) => [styles.imagePreviewWrap, pressed && styles.pressedSoft]}
          >
            <Image
              source={{ uri: media.url }}
              style={[styles.imageThumb, compact ? styles.imageThumbCompact : styles.imageThumbRegular]}
              resizeMode="cover"
              accessibilityLabel={media.name}
              onError={() => setImageBroken(true)}
            />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`打开图片 ${media.name}`}
          onPress={galleryIds ? () => setPreviewOpen(true) : openExternal}
          style={({ pressed }) => [styles.imageFooter, pressed && styles.pressedSoft]}
        >
          <View style={[styles.fileIconBadge, isMe ? styles.fileIconBadgeMe : { backgroundColor: 'rgba(0, 122, 255, 0.11)' }]}>
            <ImageIcon size={15} color={isMe ? '#FFFFFF' : colors.primary} />
          </View>
          <View style={styles.fileCopy}>
            <AppText numberOfLines={1} style={[styles.fileName, isMe && styles.whiteText]}>
              {media.name}
            </AppText>
            <AppText style={[styles.fileKind, isMe && styles.whiteMuted]}>图片附件 · 点击查看</AppText>
          </View>
          <ExternalLink size={15} color={isMe ? 'rgba(255,255,255,0.78)' : '#8E8E93'} />
        </Pressable>

        {galleryIds ? (previewOpen && <MessagePhotos current={media} ids={galleryIds} onClose={()=>setPreviewOpen(false)}/>) : media.url ? (
          <AppModal visible={previewOpen} transparent animationType="fade" onRequestClose={() => setPreviewOpen(false)}>
            <View style={[styles.lightbox, {
              paddingTop: Math.max(48, insets.top + 8),
              paddingBottom: Math.max(32, insets.bottom + 8),
              paddingLeft: Math.max(18, insets.left + 8),
              paddingRight: Math.max(18, insets.right + 8),
            }]}>
              <Pressable accessibilityLabel="关闭图片预览" style={StyleSheet.absoluteFill} onPress={() => setPreviewOpen(false)} />
              <View style={styles.lightboxTop}>
                <AppText numberOfLines={1} style={styles.lightboxTitle}>
                  {media.name}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭预览"
                  hitSlop={8}
                  onPress={() => setPreviewOpen(false)}
                  style={({ pressed }) => [styles.lightboxClose, pressed && styles.pressed]}
                >
                  <X size={20} color="#FFFFFF" />
                </Pressable>
              </View>
              <View pointerEvents="box-none" style={styles.lightboxStage}>
                <Image
                  source={{ uri: media.url }}
                  style={styles.lightboxImage}
                  resizeMode="contain"
                  accessibilityLabel={media.name}
                />
              </View>
              <View style={styles.lightboxBottom}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setPreviewOpen(false);
                    openExternal();
                  }}
                  style={({ pressed }) => [styles.lightboxOpenBtn, pressed && styles.pressed]}
                >
                  <ExternalLink size={15} color="#FFFFFF" />
                  <AppText style={styles.lightboxOpenText}>打开原图</AppText>
                </Pressable>
              </View>
            </View>
          </AppModal>
        ) : null}
      </View>
    );
  }

  const badge = fileBadgeMeta(media);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`打开附件 ${media.name}`}
      onPress={openExternal}
      style={({ pressed }) => [
        styles.fileCard,
        isMe ? styles.fileCardMe : tone === 'bubble-other' ? styles.fileCardOther : tone === 'card-tinted' ? styles.fileCardWhite : styles.fileCardDefault,
        pressed && styles.pressedSoft,
      ]}
    >
      <View style={[styles.fileIconBadge, isMe ? styles.fileIconBadgeMe : { backgroundColor: badge.bg }]}>
        <FileText size={16} color={isMe ? '#FFFFFF' : badge.color} />
      </View>
      <View style={styles.fileCopy}>
        <AppText numberOfLines={1} style={[styles.fileName, isMe && styles.whiteText]}>
          {media.name}
        </AppText>
        <AppText style={[styles.fileKind, isMe && styles.whiteMuted]}>{badge.label}</AppText>
      </View>
      <ExternalLink size={15} color={isMe ? 'rgba(255,255,255,0.78)' : '#8E8E93'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  selfStart: { alignSelf: 'flex-start' },
  pressed: { opacity: 0.72 },
  pressedSoft: { opacity: 0.84 },
  whiteText: { color: '#FFFFFF' },
  whiteMuted: { color: 'rgba(255, 255, 255, 0.78)' },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 42,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  statusBox: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  statusBoxCard: { backgroundColor: '#F5F5F7' },
  statusBoxWhite: { backgroundColor: '#FFFFFF' },
  statusBoxOther: { backgroundColor: 'rgba(60, 60, 67, 0.06)' },
  statusBoxMe: { backgroundColor: 'rgba(255, 255, 255, 0.16)' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusCopy: { flex: 1, minWidth: 0 },
  audioCard: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    width: '100%',
  },
  audioCardMuted: { backgroundColor: '#F5F5F7' },
  audioCardLight: { backgroundColor: '#FFFFFF' },

  imageCard: {
    borderRadius: 14,
    overflow: 'hidden',
    width: '100%',
  },
  imagePreviewWrap: {
    width: '100%',
    backgroundColor: 'rgba(60, 60, 67, 0.06)',
  },
  imageThumb: { width: '100%' },
  imageThumbCompact: { height: 184 },
  imageThumbRegular: { height: 236 },
  imageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },

  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 10,
    width: '100%',
  },
  fileCardDefault: { backgroundColor: '#F5F5F7' },
  fileCardWhite: { backgroundColor: '#FFFFFF' },
  fileCardOther: { backgroundColor: '#FFFFFF' },
  fileCardMe: { backgroundColor: 'rgba(255, 255, 255, 0.16)' },
  fileIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 9.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  fileIconBadgeMe: { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
  fileCopy: { flex: 1, minWidth: 0, gap: 1 },
  fileName: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: colors.foreground },
  fileKind: { fontSize: 12, lineHeight: 16, color: '#8E8E93' },

  lightbox: {
    flex: 1,
    backgroundColor: 'rgba(12, 13, 18, 0.94)',
    justifyContent: 'space-between',
  },
  lightboxTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    zIndex: 2,
  },
  lightboxTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  lightboxClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
  },
  lightboxImage: {
    width: '100%',
    height: '100%',
  },
  lightboxBottom: {
    alignItems: 'center',
    zIndex: 2,
  },
  lightboxOpenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.full,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  lightboxOpenText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
});
