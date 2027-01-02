import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import {
  AlertCircle,
  FileText,
  FolderOpen,
  ImageIcon,
  RotateCcw,
  X,
} from '@/components/ui/icons';
import { colors, motion, radii, spacing } from '@/theme';

export type UploadActionsProps = {
  onAlbum: () => void;
  onCamera: () => void;
  onFile?: () => void;
  disabled: boolean;
  remaining: number;
  imagesOnly?: boolean;
};

export type UploadTrayStatus = 'uploading' | 'ready' | 'failed';

export type UploadTrayItem = {
  key: string;
  uri?: string;
  name: string;
  status: UploadTrayStatus;
  error?: string;
};

export type UploadTrayProps = {
  items: UploadTrayItem[];
  onPreview: (key: string) => void;
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
  disabled: boolean;
};

const DOCUMENT_EXTENSION_RE = /\.(?:pdf|docx?|xlsx?|txt|zip|csv|pptx?)$/i;

function isDocumentFilename(name: string): boolean {
  return DOCUMENT_EXTENSION_RE.test(name.trim());
}

function displayFilename(name: string): string {
  const trimmed = name.trim();
  return trimmed || '未命名图片';
}

function CameraGlyph({ size, color }: { size: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(Platform.OS === 'web'
        ? { 'aria-hidden': true }
        : { accessibilityElementsHidden: true, importantForAccessibility: 'no' as const })}
    >
      <Path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
      <Circle cx="12" cy="13" r="3" />
    </Svg>
  );
}

function ActionPill({
  label,
  accessibilityLabel,
  icon,
  disabled,
  wide,
  testID,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  icon: ReactNode;
  disabled: boolean;
  wide: boolean;
  testID: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.actionPill,
        wide ? styles.actionPillWide : null,
        disabled ? styles.actionPillDisabled : null,
        pressed && !disabled ? styles.actionPillPressed : null,
      ]}
    >
      {icon}
      <AppText
        style={[
          styles.actionPillText,
          disabled ? styles.actionPillTextDisabled : null,
        ]}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

export function UploadActions({
  onAlbum,
  onCamera,
  onFile,
  disabled,
  remaining,
  imagesOnly,
}: UploadActionsProps) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const safeRemaining = Number.isFinite(remaining) ? Math.max(0, Math.floor(remaining)) : 0;
  const reachedLimit = safeRemaining <= 0;
  const isDisabled = disabled || reachedLimit;
  const iconColor = isDisabled ? DISABLED_INK : colors.primary;
  const unit = onFile && !imagesOnly ? '项' : '张';
  const remainingCopy = reachedLimit ? '已满上限' : `还可添加 ${safeRemaining} ${unit}`;

  return (
    <View style={[styles.actionsRoot, wide ? styles.actionsRootWide : null]} testID="upload-actions">
      <View style={[styles.actionsGroup, wide ? styles.actionsGroupWide : null]}>
        <ActionPill
          label="相册"
          accessibilityLabel={`相册，${remainingCopy}`}
          icon={<ImageIcon size={15} color={iconColor} />}
          disabled={isDisabled}
          wide={wide}
          testID="upload-action-album"
          onPress={onAlbum}
        />
        <ActionPill
          label="拍照"
          accessibilityLabel={`拍照，${remainingCopy}`}
          icon={<CameraGlyph size={15} color={iconColor} />}
          disabled={isDisabled}
          wide={wide}
          testID="upload-action-camera"
          onPress={onCamera}
        />
        {onFile ? (
          <ActionPill
            label="文件"
            accessibilityLabel={`文件，${remainingCopy}`}
            icon={<FolderOpen size={15} color={iconColor} />}
            disabled={isDisabled}
            wide={wide}
            testID="upload-action-file"
            onPress={onFile}
          />
        ) : null}
      </View>

      <View
        style={[
          styles.remainingWrap,
          reachedLimit ? styles.remainingPillFull : null,
        ]}
        testID="upload-actions-remaining"
      >
        <AppText
          style={[
            styles.remainingText,
            reachedLimit ? styles.remainingTextFull : null,
            disabled && !reachedLimit ? styles.remainingTextDisabled : null,
          ]}
        >
          {remainingCopy}
        </AppText>
      </View>
    </View>
  );
}

function ThumbnailTile({
  item,
  tileSize,
  disabled,
  onPreview,
  onRemove,
}: {
  item: UploadTrayItem;
  tileSize: number;
  disabled: boolean;
  onPreview: (key: string) => void;
  onRemove: (key: string) => void;
}) {
  const [brokenUri, setBrokenUri] = useState<string | undefined>(undefined);
  const name = displayFilename(item.name);
  const showImage = Boolean(item.uri && brokenUri !== item.uri);
  const isUploading = item.status === 'uploading';
  const isDoc = !showImage && isDocumentFilename(name);

  const placeholder = (
    <View style={styles.placeholderBox}>
      {isDoc ? (
        <FileText size={22} color={colors.tertiary} />
      ) : (
        <ImageIcon size={22} color={colors.tertiary} />
      )}
    </View>
  );

  return (
    <View style={[styles.tile, { width: tileSize }]} testID={`upload-tray-item-${item.key}`}>
      <View style={[styles.thumbFrame, { width: tileSize, height: tileSize }]}>
        {isUploading ? (
          <View
            accessible
            accessibilityLabel={`${name}，正在上传`}
            accessibilityState={{ busy: true }}
            style={styles.thumbSurface}
          >
            {showImage ? (
              <Image
                source={{ uri: item.uri }}
                style={styles.thumbImage}
                resizeMode="cover"
                accessibilityLabel={name}
                onError={() => setBrokenUri(item.uri)}
              />
            ) : (
              placeholder
            )}
            <View
              style={[
                styles.uploadingOverlay,
                showImage ? styles.uploadingOverlayPhoto : styles.uploadingOverlayBlank,
              ]}
            >
              <ActivityIndicator
                size="small"
                color={showImage ? '#FFFFFF' : colors.primary}
              />
              <AppText
                style={[
                  styles.uploadingLabel,
                  showImage ? styles.uploadingLabelPhoto : styles.uploadingLabelBlank,
                ]}
              >
                上传中
              </AppText>
            </View>
          </View>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`预览 ${name}`}
              onPress={() => onPreview(item.key)}
              testID={`upload-tray-preview-${item.key}`}
              style={({ pressed }) => [
                styles.thumbSurface,
                pressed ? styles.thumbPressed : null,
              ]}
            >
              {showImage ? (
                <Image
                  source={{ uri: item.uri }}
                  style={styles.thumbImage}
                  resizeMode="cover"
                  accessibilityLabel={name}
                  onError={() => setBrokenUri(item.uri)}
                />
              ) : (
                placeholder
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`移除 ${name}`}
              accessibilityState={{ disabled }}
              disabled={disabled}
              hitSlop={8}
              onPress={() => onRemove(item.key)}
              testID={`upload-tray-remove-${item.key}`}
              style={({ pressed }) => [
                styles.removeBadge,
                disabled ? styles.removeBadgeDisabled : null,
                pressed && !disabled ? styles.pressedSoft : null,
              ]}
            >
              <X
                size={12}
                strokeWidth={2.5}
                color={disabled ? 'rgba(255, 255, 255, 0.62)' : '#FFFFFF'}
              />
            </Pressable>
          </>
        )}
      </View>

      <AppText
        numberOfLines={1}
        ellipsizeMode="tail"
        style={styles.tileName}
      >
        {name}
      </AppText>
    </View>
  );
}

function FailedItemCard({
  item,
  disabled,
  onRetry,
  onRemove,
}: {
  item: UploadTrayItem;
  disabled: boolean;
  onRetry: (key: string) => void;
  onRemove: (key: string) => void;
}) {
  const [brokenUri, setBrokenUri] = useState<string | undefined>(undefined);
  const name = displayFilename(item.name);
  const showImage = Boolean(item.uri && brokenUri !== item.uri);
  const errorText = item.error?.trim() || '上传失败，请重试或移除';

  return (
    <View
      accessibilityRole="alert"
      style={styles.failedCard}
      testID={`upload-tray-item-${item.key}`}
    >
      <View style={styles.failedLead}>
        <View style={styles.failedThumbWrap}>
          {showImage ? (
            <Image
              source={{ uri: item.uri }}
              style={styles.failedThumbImage}
              resizeMode="cover"
              accessibilityLabel={name}
              onError={() => setBrokenUri(item.uri)}
            />
          ) : (
            <View style={styles.failedThumbFallback}>
              <AlertCircle size={18} color={colors.destructive} />
            </View>
          )}
          {showImage ? (
            <View style={styles.failedThumbBadge}>
              <AlertCircle size={11} color={colors.destructive} />
            </View>
          ) : null}
        </View>

        <View style={styles.failedCopy}>
          <AppText numberOfLines={1} ellipsizeMode="tail" style={styles.failedName}>
            {name}
          </AppText>
          <AppText style={styles.failedError}>
            {errorText}
          </AppText>
        </View>
      </View>

      <View style={styles.failedActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`重试上传 ${name}`}
          accessibilityState={{ disabled }}
          disabled={disabled}
          hitSlop={4}
          onPress={() => onRetry(item.key)}
          testID={`upload-tray-retry-${item.key}`}
          style={({ pressed }) => [
            styles.retryBtn,
            disabled ? styles.failedBtnDisabled : null,
            pressed && !disabled ? styles.retryBtnPressed : null,
          ]}
        >
          <RotateCcw
            size={12.5}
            color={disabled ? DISABLED_INK : colors.destructive}
          />
          <AppText
            style={[
              styles.retryBtnText,
              disabled ? styles.failedBtnTextDisabled : null,
            ]}
          >
            重试
          </AppText>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`移除 ${name}`}
          accessibilityState={{ disabled }}
          disabled={disabled}
          hitSlop={4}
          onPress={() => onRemove(item.key)}
          testID={`upload-tray-remove-${item.key}`}
          style={({ pressed }) => [
            styles.failedRemoveBtn,
            disabled ? styles.failedBtnDisabled : null,
            pressed && !disabled ? styles.pressedSoft : null,
          ]}
        >
          <X
            size={12.5}
            color={disabled ? DISABLED_INK : colors.mutedForeground}
          />
          <AppText
            style={[
              styles.failedRemoveBtnText,
              disabled ? styles.failedBtnTextDisabled : null,
            ]}
          >
            移除
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

export function UploadTray({
  items,
  onPreview,
  onRemove,
  onRetry,
  disabled,
}: UploadTrayProps) {
  const { width } = useAppViewportDimensions();

  const [trayWidth, setTrayWidth] = useState(0);
  if (items.length === 0) return null;

  const preferred = isWideLayout(width) ? 96 : width < 360 ? 78 : 88;
  const gridGap = width < 360 ? 8 : 10;
  const third = Math.floor((trayWidth - 2 * gridGap) / 3);
  const tileSize = third >= 76 ? Math.min(preferred, third) : preferred;
  const activeItems = items.filter((item) => item.status !== 'failed');
  const failedItems = items.filter((item) => item.status === 'failed');

  return (
    <View
      style={styles.trayRoot}
      testID="upload-tray"
      onLayout={(e) => setTrayWidth(e.nativeEvent.layout.width)}
    >
      {activeItems.length > 0 ? (
        <View style={[styles.grid, { columnGap: gridGap, rowGap: gridGap + 2 }]}>
          {activeItems.map((item) => (
            <ThumbnailTile
              key={item.key}
              item={item}
              tileSize={tileSize}
              disabled={disabled}
              onPreview={onPreview}
              onRemove={onRemove}
            />
          ))}
        </View>
      ) : null}

      {failedItems.length > 0 ? (
        <View style={styles.failedStack}>
          {failedItems.map((item) => (
            <FailedItemCard
              key={item.key}
              item={item}
              disabled={disabled}
              onRetry={onRetry}
              onRemove={onRemove}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const DISABLED_INK = '#AEAEB2';

const styles = StyleSheet.create({
  actionsRoot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
    rowGap: 8,
    flexShrink: 1,
    maxWidth: '100%',
  },
  actionsRootWide: {
    columnGap: 12,
  },
  actionsGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  actionsGroupWide: {
    gap: 8,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4.5,
    minHeight: 36,
    paddingHorizontal: 9.5,
    paddingVertical: 7,
    borderRadius: radii.full,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'rgba(60, 60, 67, 0.14)',
    flexShrink: 0,
  },
  actionPillWide: {
    gap: 5,
    paddingHorizontal: 11.5,
  },
  actionPillPressed: {
    backgroundColor: colors.primary08,
    borderColor: colors.primary20,
    transform: [{ scale: motion.pressScale }],
  },
  actionPillDisabled: {
    backgroundColor: 'rgba(118, 118, 128, 0.08)',
    borderColor: 'rgba(60, 60, 67, 0.08)',
  },
  actionPillText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.foreground,
  },
  actionPillTextDisabled: {
    color: DISABLED_INK,
  },
  remainingWrap: {
    flexShrink: 1,
    maxWidth: '100%',
  },
  remainingPillFull: {
    backgroundColor: 'rgba(118, 118, 128, 0.11)',
    borderRadius: radii.full,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
  },
  remainingText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: colors.mutedForeground,
    fontVariant: ['tabular-nums'],
  },
  remainingTextFull: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.mutedForeground,
  },
  remainingTextDisabled: {
    color: DISABLED_INK,
  },

  trayRoot: {
    gap: spacing[2.5],
    width: '100%',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    width: '100%',
  },
  tile: {
    gap: 5,
    flexShrink: 0,
  },
  thumbFrame: {
    position: 'relative',
  },
  thumbSurface: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#EFEFF4',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(60, 60, 67, 0.14)',
  },
  thumbPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.98 }],
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  placeholderBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFEFF4',
  },
  uploadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 6,
  },
  uploadingOverlayPhoto: {
    backgroundColor: 'rgba(12, 13, 18, 0.46)',
  },
  uploadingOverlayBlank: {
    backgroundColor: 'rgba(242, 242, 247, 0.92)',
  },
  uploadingLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  uploadingLabelPhoto: {
    color: '#FFFFFF',
  },
  uploadingLabelBlank: {
    color: colors.mutedForeground,
  },
  removeBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    zIndex: 2,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(29, 29, 31, 0.78)',
    borderWidth: 1.25,
    borderColor: 'rgba(255, 255, 255, 0.90)',
  },
  removeBadgeDisabled: {
    backgroundColor: 'rgba(142, 142, 147, 0.50)',
    borderColor: 'rgba(255, 255, 255, 0.65)',
  },
  tileName: {
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.mutedForeground,
    paddingHorizontal: 1,
  },
  pressedSoft: {
    opacity: 0.74,
  },

  failedStack: {
    gap: spacing[2],
    width: '100%',
  },
  failedCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 10,
    rowGap: 8,
    padding: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(215, 0, 21, 0.055)',
    borderWidth: 1,
    borderColor: 'rgba(215, 0, 21, 0.20)',
  },
  failedLead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexBasis: 180,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 160,
    maxWidth: '100%',
  },
  failedThumbWrap: {
    width: 44,
    height: 44,
    borderRadius: 10,
    position: 'relative',
    flexShrink: 0,
  },
  failedThumbImage: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(215, 0, 21, 0.24)',
    opacity: 0.85,
  },
  failedThumbFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(215, 0, 21, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(215, 0, 21, 0.20)',
  },
  failedThumbBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 17,
    height: 17,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(215, 0, 21, 0.25)',
  },
  failedCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  failedName: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.foreground,
  },
  failedError: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.destructive,
  },
  failedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    marginLeft: 'auto',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 30,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.full,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'rgba(215, 0, 21, 0.26)',
  },
  retryBtnPressed: {
    backgroundColor: 'rgba(215, 0, 21, 0.08)',
    transform: [{ scale: motion.pressScale }],
  },
  retryBtnText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.destructive,
  },
  failedRemoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3.5,
    minHeight: 30,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.full,
    backgroundColor: 'rgba(60, 60, 67, 0.07)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  failedRemoveBtnText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: colors.mutedForeground,
  },
  failedBtnDisabled: {
    backgroundColor: 'rgba(118, 118, 128, 0.08)',
    borderColor: 'rgba(60, 60, 67, 0.08)',
  },
  failedBtnTextDisabled: {
    color: DISABLED_INK,
  },
});
