import { teachingAttachmentErrorMessage } from './teaching-attachment';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';
import { captureCollaborationOwner, collaborationRequest } from './client';
import { pickTeachingFiles, type PickSource, type Selection } from './teaching-image-source';
import { UploadActions, UploadTray } from './TeachingUploadUI';
import { PhotoPreview } from './TeachingPhotoPreview';

type Row = {
  key: string;
  name: string;
  uri?: string;
  status: 'uploading' | 'ready' | 'failed';
  error?: string;
  source?: Selection;
  id?: string;
};
type Props = {
  disabled: boolean;
  ids: string[];
  onChange: (ids: string[]) => void;
  onBusy: (busy: boolean) => void;
  imagesOnly?: boolean;
};

export function TeachingFilePicker({ disabled, ids, onChange, onBusy, imagesOnly = false }: Props) {
  const [rows, setRows] = useState<Row[]>(() =>
    ids.map((id) => ({ key: id, id, name: '课堂笔记', status: 'ready' })),
  );
  const [error, setError] = useState('');
  const [active, setActive] = useState(false);
  const [preview, setPreview] = useState<string>();
  const list = useRef(rows);
  const running = useRef(false);
  const mounted = useRef(false);
  const notify = useRef({ onChange, onBusy });
  notify.current = { onChange, onBusy };
  const initial = useRef(ids);
  useEffect(() => {
    mounted.current = true;
    let canceled = false;
    // Previously committed photos are removable even when their thumbnails fail.
    for (const id of initial.current) {
      void collaborationRequest<CollaborationMedia>('/media/' + id)
        .then((m) => {
          if (canceled) return;
          list.current = list.current.map((r) => (r.key === id ? { ...r, name: m.name, uri: m.url } : r));
          setRows(list.current);
        })
        .catch(() => {
          if (!canceled) setError('部分笔记预览加载失败，已保留原图。');
        });
    }
    return () => {
      mounted.current = false;
      canceled = true;
      list.current.forEach((row) => row.source?.release?.());
    };
  }, []);
  function update(next: Row[]) {
    list.current = next;
    setRows(next);
    notify.current.onChange(next.flatMap((r) => (r.id ? [r.id] : [])));
    notify.current.onBusy(running.current || next.some((r) => r.status !== 'ready'));
  }
  function remove(key: string) {
    if (disabled || running.current) return;
    list.current.find((row) => row.key === key)?.source?.release?.();
    update(list.current.filter((row) => row.key !== key));
    setError('');
  }
  async function processBatch(pick: PickSource | Row) {
    if (disabled || running.current) return;
    const check = captureCollaborationOwner();
    running.current = true;
    setActive(true);
    setError('');
    notify.current.onBusy(true);
    try {
      const remaining = 9 - list.current.length;
      let batch: Row[];
      if (typeof pick === 'string') {
        if (remaining <= 0) return;
        const selected = await pickTeachingFiles(pick, remaining, imagesOnly);
        if (!mounted.current || selected.length > remaining) {
          selected.forEach((s) => s.release?.());
          if (mounted.current) setError('还可添加 ' + remaining + (imagesOnly ? ' 张图片，请重新选择' : ' 个附件，请重新选择'));
          return;
        }
        try {
          check();
        } catch (e) {
          selected.forEach((s) => s.release?.());
          throw e;
        }
        if (!selected.length) return;
        batch = selected.map((source) => ({
          key: randomUUID(),
          source,
          name: source.name,
          uri: source.uri,
          status: 'uploading',
        }));
        update([...list.current, ...batch]);
      } else {
        batch = [pick];
        update(list.current.map((r) => (r === pick ? { ...r, status: 'uploading', error: undefined } : r)));
      }
      // Serialize large camera images and keep their original order and retry UUID.
      for (const row of batch) {
        if (!mounted.current) return;
        check();
        try {
          const media = await row.source!.send(row.key);
          if (!mounted.current) return;
          check();
          update(
            list.current.map((r) =>
              r.key === row.key
                ? {
                    ...r,
                    id: media.id,
                    status: 'ready',
                    error: undefined,
                    uri: media.mimeType.startsWith('image/') ? media.url || r.uri : undefined,
                  }
                : r,
            ),
          );
        } catch (e) {
          if (!mounted.current) return;
          check();
          const message =
            e instanceof Error && /^(请选择|此浏览器|空文件)/.test(e.message)
              ? e.message
              : teachingAttachmentErrorMessage(e);
          update(list.current.map((r) => (r.key === row.key ? { ...r, status: 'failed', error: message } : r)));
        }
      }
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof Error && /^(请|还可)/.test(e.message) ? e.message : '暂时无法选择附件，请检查权限后重试。',
        );
    } finally {
      running.current = false;
      if (mounted.current) {
        setActive(false);
        notify.current.onBusy(list.current.some((r) => r.status !== 'ready'));
      }
    }
  }
  const photos = rows.filter((r) => r.uri);
  return (
    <View style={{ gap: 8 }}>
      <UploadTray
        items={rows}
        disabled={disabled || active}
        onPreview={setPreview}
        onRemove={remove}
        onRetry={(key) => {
          const row = rows.find((r) => r.key === key);
          if (row?.source && row.status === 'failed') void processBatch(row);
        }}
      />
      <UploadActions
        imagesOnly={imagesOnly}
        disabled={disabled || active || rows.length >= 9}
        remaining={9 - rows.length}
        onAlbum={() => void processBatch('album')}
        onCamera={() => void processBatch('camera')}
        onFile={() => void processBatch('file')}
      />
      {error ? (
        <AppText variant="caption" accessibilityRole="alert" color={colors.destructive}>
          {error}
        </AppText>
      ) : null}
      {preview && photos.some((r) => r.key === preview) ? (
        <PhotoPreview items={photos} start={preview} onClose={() => setPreview(undefined)} />
      ) : null}
    </View>
  );
}
