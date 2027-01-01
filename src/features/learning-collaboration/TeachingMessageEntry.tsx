import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { teachingTimeLabel, type TeachingMessage } from '@icao/contracts/learning-collaboration';
import { AppText, Button, TextField } from '@/components/ui';
import { Pencil } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { MediaAttachment } from './MediaAttachment';

type Props = {
  value: TeachingMessage;
  author?: string;
  onEdit?: (text: string) => Promise<void>;
  variant?: 'card' | 'chat';
  tone?: 'card' | 'card-tinted';
  isMe?: boolean;
  isLastOfGroup?: boolean;
  showAuthor?: boolean;
};

export function TeachingMessageEntry({
  value,
  author,
  onEdit,
  variant = 'card',
  tone = 'card',
  isMe = false,
  isLastOfGroup = true,
  showAuthor = false,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value.text);
  const [busy, setBusy] = useState(false);

  const saveEdit = async () => {
    setBusy(true);
    try {
      await onEdit?.(text.trim());
      setEditing(false);
    } catch (e) {
      Alert.alert('修改失败', e instanceof Error ? e.message : '请重试');
    } finally {
      setBusy(false);
    }
  };

  if (variant === 'chat') {
    if (editing) {
      return (
        <View style={styles.chatEditCard}>
          <TextField label="修改文字" accessibilityLabel="修改文字" value={text} onChangeText={setText} multiline editable={!busy} />
          <View style={styles.actions}>
            <Button size="sm" disabled={busy || (!text.trim() && !value.mediaIds.length)} loading={busy} onPress={() => { void saveEdit(); }}>
              保存修改
            </Button>
            <Button size="sm" disabled={busy} variant="secondary" surface="grouped" onPress={() => setEditing(false)}>
              取消
            </Button>
          </View>
        </View>
      );
    }

    const displayName = author || (value.role === 'teacher' ? '老师' : '学生');
    const hasText = Boolean(value.text);
    const hasMedia = value.mediaIds.length > 0;
    const mediaTone = isMe ? 'bubble-me' : 'bubble-other';

    return (
      <View style={[styles.chatRow, hasMedia && styles.mediaRow, isMe ? styles.chatRowMe : styles.chatRowOther]}>
        {showAuthor && !isMe ? (
          <AppText style={styles.chatSender}>{displayName}</AppText>
        ) : null}
        <View
          style={[
            styles.bubble,
            hasMedia && styles.mediaBubble,
            isMe ? styles.bubbleMe : styles.bubbleOther,
            isLastOfGroup ? (isMe ? styles.bubbleTailMe : styles.bubbleTailOther) : null,
            hasMedia && !hasText ? styles.bubbleMediaOnly : null,
          ]}
        >
          {hasText ? (
            <AppText selectable style={[styles.bubbleText, isMe && styles.bubbleTextMe]}>
              {value.text}
            </AppText>
          ) : null}
          {hasText && hasMedia ? (
            <View style={[styles.bubbleDivider, isMe ? styles.bubbleDividerMe : styles.bubbleDividerOther]} />
          ) : null}
          {hasMedia ? (
            <View style={styles.mediaStack}>
              {value.mediaIds.map((id) => (
                <MediaAttachment key={id} id={id} compact tone={mediaTone} />
              ))}
            </View>
          ) : null}
        </View>
        {value.updatedAt || onEdit ? (
          <View style={[styles.chatMetaRow, isMe && styles.chatMetaRowMe]}>
            {value.updatedAt ? (
              <AppText style={styles.chatMetaText}>已修改 · {teachingTimeLabel(value.updatedAt)}</AppText>
            ) : null}
            {onEdit ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="修改消息"
                hitSlop={8}
                onPress={() => { setText(value.text); setEditing(true); }}
                style={({ pressed }) => [styles.chatEditBtn, pressed && styles.pressed]}
              >
                <Pencil size={11} color="#8E8E93" />
                <AppText style={styles.chatEditText}>修改</AppText>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.message}>
      <View style={styles.meta}>
        <View style={styles.identity}>
          <AppText style={styles.metaLine}>
            {author || (value.role === 'teacher' ? '老师' : '学生')} · {teachingTimeLabel(value.createdAt)}
          </AppText>
          {value.updatedAt ? (
            <AppText style={styles.editedLine}>已修改 · {teachingTimeLabel(value.updatedAt)}</AppText>
          ) : null}
        </View>
        {onEdit && !editing ? (
          <Button
            size="sm"
            variant="ghost"
            textColor={colors.mutedForeground}
            leading={<Pencil size={13} color={colors.mutedForeground} />}
            onPress={() => { setText(value.text); setEditing(true); }}
          >
            修改
          </Button>
        ) : null}
      </View>
      {editing ? (
        <View style={styles.cardEditBox}>
          <TextField label="修改文字" accessibilityLabel="修改文字" value={text} onChangeText={setText} multiline editable={!busy} />
          <View style={styles.actions}>
            <Button size="sm" disabled={busy || (!text.trim() && !value.mediaIds.length)} loading={busy} onPress={() => { void saveEdit(); }}>
              保存修改
            </Button>
            <Button size="sm" disabled={busy} variant="secondary" onPress={() => setEditing(false)}>
              取消
            </Button>
          </View>
        </View>
      ) : value.text ? (
        <AppText selectable style={styles.body}>{value.text}</AppText>
      ) : null}
      {value.mediaIds.length > 0 ? (
        <View style={styles.mediaStack}>
          {value.mediaIds.map((id) => (
            <MediaAttachment key={id} id={id} galleryIds={value.mediaIds} compact tone={tone} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.65 },
  message: { gap: spacing[2.5] },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  identity: { flex: 1, minWidth: 0, gap: 2 },
  metaLine: {
    fontSize: 12.5,
    lineHeight: 17,
    color: '#8E8E93',
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  editedLine: {
    fontSize: 11.5,
    lineHeight: 15,
    color: '#8E8E93',
    fontVariant: ['tabular-nums'],
  },
  body: { fontSize: 15, lineHeight: 23, color: colors.foreground },
  mediaStack: { gap: 8, width: '100%' },
  cardEditBox: { gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },

  chatRow: { maxWidth: '84%', gap: 3 },
  mediaRow: { width: '84%', maxWidth: 360 },
  mediaBubble: { width: '100%' },
  chatRowMe: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  chatRowOther: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  chatSender: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '500',
    color: '#8E8E93',
    paddingHorizontal: 12,
  },
  bubble: {
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    maxWidth: 520,
  },
  bubbleMediaOnly: {
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bubbleMe: { backgroundColor: colors.primary },
  bubbleOther: { backgroundColor: '#E9E9EB' },
  bubbleTailMe: { borderBottomRightRadius: 6 },
  bubbleTailOther: { borderBottomLeftRadius: 6 },
  bubbleText: {
    fontSize: 15.5,
    lineHeight: 22,
    color: colors.foreground,
  },
  bubbleTextMe: { color: '#FFFFFF' },
  bubbleDivider: { height: StyleSheet.hairlineWidth, width: '100%' },
  bubbleDividerMe: { backgroundColor: 'rgba(255, 255, 255, 0.24)' },
  bubbleDividerOther: { backgroundColor: 'rgba(60, 60, 67, 0.14)' },
  chatMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 6,
  },
  chatMetaRowMe: { justifyContent: 'flex-end' },
  chatMetaText: {
    fontSize: 11,
    lineHeight: 15,
    color: '#8E8E93',
    fontVariant: ['tabular-nums'],
  },
  chatEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  chatEditText: {
    fontSize: 11.5,
    lineHeight: 15,
    color: '#8E8E93',
    fontWeight: '500',
  },
  chatEditCard: {
    width: '100%',
    backgroundColor: '#F5F5F7',
    borderRadius: 18,
    padding: 12,
    gap: 10,
  },
});
