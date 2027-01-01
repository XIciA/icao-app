import { uploadTeachingFile } from './teaching-attachment';
import { captureCollaborationOwner } from './client';
import type { PickSource, Selection } from './teaching-image-source';

// Safari may supply the original HEIF file instead of a compatible JPEG.
async function browserJPEG(file: File): Promise<File> {
  const uri = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = uri;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
    if (!blob) throw new Error('conversion_failed');
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    throw new Error('此浏览器无法转换 HEIC，请在手机相册中选择或改用 JPG');
  } finally {
    URL.revokeObjectURL(uri);
  }
}

export function pickTeachingFiles(
  source: PickSource,
  remaining: number,
  imagesOnly: boolean,
): Promise<Selection[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept =
      source !== 'file'
        ? 'image/*'
        : '.jpg,.jpeg,.png,.webp,.heic,.heif' + (imagesOnly ? '' : ',.pdf,.txt,.docx,.xlsx,.zip');
    input.multiple = source !== 'camera' && remaining > 1;
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.oncancel = () => resolve([]);
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      if (files.length > remaining) {
        reject(new Error('还可添加 ' + remaining + ' 个附件，请重新选择'));
        return;
      }
      resolve(
        files.map((original) => {
          const heic = /\.hei[cf]$/i.test(original.name) || /^image\/hei[cf]/i.test(original.type);
          const isPicture = heic || /^image\/(jpeg|png|webp)$/i.test(original.type);
          const uri = isPicture ? URL.createObjectURL(original) : undefined;
          let file = original;
          return {
            name: file.name,
            uri,
            release: () => {
              if (uri) URL.revokeObjectURL(uri);
            },
            send: async (id: string) => {
              const check = captureCollaborationOwner();
              if (!file.size) throw new Error('空文件无法上传');
              if ((imagesOnly || source !== 'file') && !isPicture)
                throw new Error('请选择 JPG、PNG、WebP 或 HEIC 照片');
              if (file.size > 32 * 1024 * 1024) throw new Error('附件不能超过 32 MB');
              if (heic && file === original) file = await browserJPEG(file);
              check();
              return uploadTeachingFile(file, id);
            },
          };
        }),
      );
    };
    input.click();
  });
}

export async function saveTeachingPhoto(url: string, mime: string) {
  const check = captureCollaborationOwner();
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('下载失败，请重新打开图片');
  const blob = await response.blob();
  check();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download =
    '课堂图片-' + Date.now() + '.' + (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
