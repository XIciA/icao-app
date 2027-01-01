import { uploadTeachingAttachment } from './teaching-attachment';
import { randomUUID } from 'expo-crypto';
import { captureCollaborationOwner } from './client';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';

export type PickSource = 'album' | 'camera' | 'file';
export type Selection = {
  name: string;
  uri?: string;
  release?: () => void;
  send: (id: string) => Promise<CollaborationMedia>;
};

const formats: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};

function selection(uri: string, name: string, mime?: string | null, size?: number, imagesOnly = false): Selection {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const mimeType = mime && mime !== 'application/octet-stream' ? mime : (formats[ext] ?? '');
  const convert = /^image\/hei[cf]/i.test(mimeType) || /\.hei[cf]$/i.test(uri);
  const image = mimeType.startsWith('image/') || convert;
  let converted: string | undefined;
  return {
    name,
    uri: image ? uri : undefined,
    send: async (id) => {
      const check = captureCollaborationOwner();
      if ((size ?? 0) > 32 * 1024 * 1024) throw new Error('附件不能超过 32 MB');
      if (size === 0 || (imagesOnly && !image)) throw new Error('请选择有效的图片');
      if (!convert) return uploadTeachingAttachment({ uri, name, mimeType }, id);
      const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
      if (!converted) {
        const ref = await ImageManipulator.manipulate(uri).renderAsync();
        converted = (await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.94 })).uri;
      }
      check();
      return uploadTeachingAttachment(
        { uri: converted, name: name.replace(/\.[^.]+$/, '') + '.jpg', mimeType: 'image/jpeg' },
        id,
      );
    },
  };
}

export async function pickTeachingFiles(
  source: PickSource,
  remaining: number,
  imagesOnly: boolean,
): Promise<Selection[]> {
  if (source === 'file') {
    const picker = await import('expo-document-picker');
    const result = await picker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: remaining > 1,
      type: [...new Set(Object.values(formats).filter((m) => !imagesOnly || m.startsWith('image/')))],
    });
    if (result.canceled) return [];
    if (result.assets.length > remaining) throw new Error('还可添加 ' + remaining + ' 个附件，请重新选择');
    return result.assets.map((asset) => selection(asset.uri, asset.name, asset.mimeType, asset.size, imagesOnly));
  }
  const picker = await import('expo-image-picker');
  if (source === 'camera' && !(await picker.requestCameraPermissionsAsync()).granted)
    throw new Error('请在系统设置中允许使用相机，或从相册选择');
  const result =
    source === 'camera'
      ? await picker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.96 })
      : await picker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 1,
          allowsMultipleSelection: true,
          orderedSelection: true,
          selectionLimit: remaining,
          preferredAssetRepresentationMode: picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        });
  if (result.canceled) return [];
  return result.assets.map((asset, i) => {
    const ext = asset.uri.split('.').pop()?.toLowerCase() ?? '';
    const mime = formats[ext] ?? asset.mimeType ?? 'image/jpeg';
    const name =
      (asset.fileName?.replace(/\.[^.]+$/, '') || '照片-' + (i + 1)) +
      '.' +
      (mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1]);
    return selection(asset.uri, name, mime, asset.fileSize, true);
  });
}

export async function saveTeachingPhoto(url: string, mime: string) {
  const check = captureCollaborationOwner();
  const library = await import('expo-media-library');
  if (!(await library.requestPermissionsAsync(true)).granted) throw new Error('请在系统设置中允许添加照片');
  const { File, Paths } = await import('expo-file-system');
  const dest = new File(
    Paths.cache,
    randomUUID() + '.' + (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'),
  );
  try {
    check();
    await File.downloadFileAsync(url, dest);
    check();
    await library.saveToLibraryAsync(dest.uri);
  } finally {
    if (dest.exists) dest.delete();
  }
}
