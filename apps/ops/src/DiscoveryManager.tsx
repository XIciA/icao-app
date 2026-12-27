import { type ChangeEvent, type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { opsApi, opsResponse } from './api';
import './discovery-manager.css';

/* ============================================================================
 * 1. Types & Constants (100% aligned with discovery-schema.ts & resource-contract.md)
 * ========================================================================== */

export const DISCOVERY_KINDS = ['promo', 'opi', 'video', 'listen', 'read', 'article'] as const;
export type DiscoveryKind = typeof DISCOVERY_KINDS[number];
export type DiscoverySectionSource = 'hotspots' | 'resources';
export type DiscoveryLineRole = 'atc' | 'crew' | 'other';
export type DiscoveryAssetExt = 'mp4' | 'm4a' | 'mp3' | 'jpg' | 'png' | 'webp' | 'zip';

export type DiscoveryLine = {
  en: string;
  zh?: string;
  start: number;
  end: number;
  who?: string;
  role?: DiscoveryLineRole;
  group?: string | number;
  heading?: string;
  image?: string;
  caption?: string;
  imageAspectRatio?: number;
};

export type DiscoveryItem = {
  id: string;
  kind: DiscoveryKind;
  title: string;
  subtitle?: string;
  intro?: string;
  source?: string;
  cover?: string;
  duration?: number;
  href?: string;
  package?: string;
  media?: string;
  lines?: DiscoveryLine[];
  body?: string;
  hidden?: boolean;
};

export type DiscoverySection = {
  id: string;
  title: string;
  kind: DiscoveryKind;
  source?: DiscoverySectionSource;
  items: DiscoveryItem[];
  hidden?: boolean;
};

export type DiscoveryHistoryEntry = {
  version: string;
  publishedAt: string;
};

export type DiscoveryAdminState = {
  version: string;
  publishedVersion: string | null;
  history: DiscoveryHistoryEntry[];
  sections: DiscoverySection[];
};

export type DiscoveryPublishedResponse = {
  version: string;
  sections: DiscoverySection[];
};

export type DiscoveryPreviewResponse = {
  sections: DiscoverySection[];
};

export type DiscoveryUploadResponse = {
  id: string;
  offset: number;
  asset?: string;
};

export type ValidationIssue = {
  path: string;
  message: string;
  sectionId?: string;
  itemId?: string;
  lineIndex?: number;
};

export type LinesImportMetadata = {
  title?: string;
  subtitle?: string;
  intro?: string;
  source?: string;
  duration?: number;
};

export type LinesImportResult = {
  ok: boolean;
  format: 'lines-array' | 'item-wrapper' | 'readings-blocks' | 'unknown';
  lines: DiscoveryLine[];
  metadata?: LinesImportMetadata;
  readingsZhBlocks?: string[];
  errors: ValidationIssue[];
  warnings: string[];
};

export type DraftDiffSummary = {
  addedSections: string[];
  updatedSections: string[];
  hiddenOrRemovedSections: string[];
  addedItems: Array<{ sectionTitle: string; title: string; id: string }>;
  updatedItems: Array<{ sectionTitle: string; title: string; id: string }>;
  hiddenOrRemovedItems: Array<{ sectionTitle: string; title: string; id: string }>;
  totalChanges: number;
};

export const DISCOVERY_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const DISCOVERY_ASSET_NAME_RE = /^[a-f0-9]{64}\.(jpg|png|webp|mp4|m4a|mp3)$/;
export const DISCOVERY_IMAGE_ASSET_RE = /^asset:[a-f0-9]{64}\.(jpg|png|webp)$/;
export const DISCOVERY_MEDIA_ASSET_RE = /^asset:[a-f0-9]{64}\.(mp4|m4a|mp3)$/;
export const MAX_CATALOG_BYTES = 11_900_000;
export const UPLOAD_CHUNK_BYTES = 384 * 1024; // 393,216 bytes (multiple of 3, <= 512 KiB backend cap)

const MIB = 1024 * 1024;
export const ASSET_MAX_BYTES: Record<DiscoveryAssetExt, number> = {
  zip: 12 * MIB,
  mp4: 512 * MIB,
  m4a: 128 * MIB,
  mp3: 128 * MIB,
  jpg: 12 * MIB,
  png: 12 * MIB,
  webp: 12 * MIB,
};

export const KIND_META: Record<DiscoveryKind, {
  label: string;
  shortLabel: string;
  description: string;
  compatibility: 'new-only' | 'legacy-compatible';
  compatibilityLabel: string;
  itemUnit: string;
}> = {
  promo: {
    label: '广告与活动',
    shortLabel: '活动轮播',
    description: '外部 HTTPS 活动页、使用指南与横幅推荐，或上传独立网页包',
    compatibility: 'new-only',
    compatibilityLabel: '仅新版可见',
    itemUnit: '条',
  },
  opi: {
    label: 'OPI 热点',
    shortLabel: 'OPI 热点',
    description: '口试热点与考情入口，可绑定 hotspots 兼容既有接口',
    compatibility: 'legacy-compatible',
    compatibilityLabel: '兼容旧版',
    itemUnit: '期',
  },
  video: {
    label: '视频资源',
    shortLabel: '视频',
    description: '16:9 封面 + MP4 成品视频（如 900 句场景演绎），登录后免费观看',
    compatibility: 'new-only',
    compatibilityLabel: '仅新版可见',
    itemUnit: '条',
  },
  listen: {
    label: '对话精听',
    shortLabel: '对话精听',
    description: '16:9 封面 + M4A/MP3 原声 + 双语角色时间轴台词（不保存出处字段）',
    compatibility: 'new-only',
    compatibilityLabel: '仅新版可见',
    itemUnit: '条',
  },
  read: {
    label: '精读文章',
    shortLabel: '精读文章',
    description: '16:9 封面 + 朗读音频 + 分段/插图双语精读时间轴',
    compatibility: 'new-only',
    compatibilityLabel: '仅新版可见',
    itemUnit: '篇',
  },
  article: {
    label: '普通文章',
    shortLabel: '普通文章',
    description: '纯文本分段或外链文章（无音频与台词），可绑定 resources 兼容旧版',
    compatibility: 'legacy-compatible',
    compatibilityLabel: '兼容旧版',
    itemUnit: '篇',
  },
};

const ROLE_LABELS: Record<DiscoveryLineRole, string> = {
  atc: '管制员',
  crew: '机组',
  other: '其他',
};

const ALLOWED_LINE_KEYS = new Set([
  'en', 'zh', 'start', 'end', 'who', 'role', 'group', 'heading', 'image', 'caption', 'imageAspectRatio',
]);

const ERROR_MESSAGES: Record<string, string> = {
  discovery_version_conflict: '检测到版本冲突：其他管理员或终端已更新发现页草稿。您的本地修改已保留，请先导出备份或拉取最新版本后再继续。',
  discovery_writer_busy: '另一位管理员或同步任务正在写入发现页，请稍候 2 秒后重试。',
  discovery_version_not_found: '未找到所选历史版本，请刷新版本列表后重试。',
  invalid_discovery_request: '提交数据不符合发现页接口规范，请检查必填项、ID 格式（仅小写字母/数字/连字符）与时间轴数值。',
  discovery_catalog_too_large: '发现页草稿总大小超过 11.9 MB 上限，请精简文本内容后再保存。',
  discovery_duplicate_id: '存在重复的栏目 ID 或条目 ID（全局唯一），请修改后重试。',
  discovery_source_mismatch: '栏目兼容来源配置与栏目类型不匹配：hotspots 仅限 OPI 热点，resources 仅限普通文章。',
  discovery_kind_mismatch: '条目类型与所属栏目类型不一致，请核对后重试。',
  discovery_no_visible_sections: '至少需要保留 1 个「显示中」的栏目才能预览或正式发布。',
  discovery_incomplete_lesson: '学习资源配置不完整：视频需 16:9 封面 + MP4；精听与精读需封面 + M4A/MP3 音频 + 至少 1 条有效台词/段落，且不可填写外链或文章正文。',
  discovery_invalid_timeline: '台词/段落时间轴校验失败：请确保每句结束时间大于开始时间、按开始时间非递减排列，且不超过总时长（允许 +0.5 秒误差）。',
  discovery_invalid_content: '非学习类条目配置有误：活动/OPI 需有效链接且不可含音视频/台词/正文；普通文章需正文或外链且不可含音视频/台词。',
  discovery_asset_missing: '引用的图片或音视频素材文件在服务端不存在，请重新上传后再预览或发布。',
  discovery_invalid_asset_size: '素材文件大小超出限制（最小 16 字节；图片 ≤ 12 MB，音频 ≤ 128 MB，视频 ≤ 512 MB）。',
  discovery_invalid_asset_format: '素材文件头校验未通过，文件可能已损坏或实际编码与扩展名不符。',
  discovery_asset_hash_mismatch: '素材文件校验和不一致，请重新上传。',
  discovery_asset_corrupt: '服务端素材存储校验异常，请重新上传或联系技术支持。',
  discovery_invalid_chunk: '分片上传参数异常或分片超过 512 KB 上限，请重新上传。',
  discovery_upload_busy: '该文件分片正在写入中，请勿重复提交。',
  discovery_upload_not_found: '上传会话已失效，请重新发起上传。',
  discovery_upload_offset_mismatch: '分片偏移量与服务端不一致，请重新上传。',
  discovery_state_unavailable: '发现页状态文件暂时不可用，请稍后重试。',
  discovery_snapshot_unavailable: '发现页版本快照读取失败，请稍后重试。',
  discovery_root_invalid: '服务端发现页存储目录未正确配置，请联系技术支持。',
  discovery_file_missing: '未找到对应的素材文件。',
  ops_role_forbidden: '当前账号没有发现页管理权限（需要管理员角色）。',
  missing_ops_bearer_token: '登录状态已失效，请重新登录。',
  invalid_ops_response: '服务端返回格式异常，请稍后重试。',
  request_failed: '请求未完成，请检查网络连接后重试。',
  internal_error: '服务暂时不可用，请稍后重试。',
};

export function isLearningKind(kind: DiscoveryKind): boolean {
  return kind === 'video' || kind === 'listen' || kind === 'read';
}

export function extractErrorCode(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === 'string') return cause;
  return 'request_failed';
}

export function isConflictError(cause: unknown): boolean {
  const code = extractErrorCode(cause);
  return code === 'discovery_version_conflict' || code === 'discovery_writer_busy';
}

export function friendlyDiscoveryError(cause: unknown): string {
  const code = extractErrorCode(cause);
  if (ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  if (/[\u3400-\u9fff]/.test(code)) return code;
  return `操作未完成（${code}），请检查输入或网络连接后重试。`;
}

export function formatDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00';
  const mins = Math.floor(seconds / 60);
  const rem = seconds - mins * 60;
  const whole = Math.floor(rem);
  const hundredths = Math.round((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MIB) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / MIB).toFixed(2)} MB`;
}

export function formatBeijingTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function shortVersion(version: string | null | undefined): string {
  if (!version || version === '0') return '初始空版本';
  return version.slice(0, 8);
}

/* ============================================================================
 * 2. Pure Validation, Sanitization, JSON Lines Import & Chunked Upload Helpers
 * ========================================================================== */

export function validateHttpsUrl(raw: string): { valid: boolean; normalized: string; error?: string } {
  const value = raw.trim();
  if (!value) return { valid: false, normalized: '', error: '请填写以 https:// 开头的外部链接。' };
  if (value.length > 2048) return { valid: false, normalized: value, error: '链接长度不可超过 2048 个字符。' };
  if (/[\s\\\u0000-\u001f\u007f]/.test(value)) {
    return { valid: false, normalized: value, error: '链接不可包含空格、反斜杠或控制字符。' };
  }
  if (!/^https:\/\/[^/]/i.test(value)) {
    return { valid: false, normalized: value, error: '仅支持以 https:// 开头的外部 HTTPS 链接（不支持 http://、相对路径或网页包）。' };
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') {
      return { valid: false, normalized: value, error: '仅支持 HTTPS 协议链接。' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, normalized: value, error: '链接不可包含用户名或密码凭据。' };
    }
    if (!parsed.hostname) {
      return { valid: false, normalized: value, error: '链接缺少有效域名。' };
    }
    return { valid: true, normalized: value };
  } catch {
    return { valid: false, normalized: value, error: 'HTTPS 链接格式无效，请核对完整地址。' };
  }
}

export function isValidImageRef(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (DISCOVERY_IMAGE_ASSET_RE.test(value)) return true;
  return validateHttpsUrl(value).valid;
}

export function isValidMediaRef(raw: string, kind: DiscoveryKind): boolean {
  const value = raw.trim();
  if (!DISCOVERY_MEDIA_ASSET_RE.test(value)) return false;
  if (kind === 'video') return value.endsWith('.mp4');
  if (kind === 'listen' || kind === 'read') return value.endsWith('.m4a') || value.endsWith('.mp3');
  return false;
}

export function slugifyDiscoveryId(input: string, fallbackPrefix: string, existingIds: Set<string>): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 52);
  const seed = base && /^[a-z0-9]/.test(base)
    ? base
    : `${fallbackPrefix}-${Math.random().toString(36).slice(2, 8)}`;
  let candidate = seed.slice(0, 64);
  let suffix = 2;
  while (existingIds.has(candidate) || !DISCOVERY_ID_RE.test(candidate)) {
    const tag = `-${suffix}`;
    candidate = `${seed.slice(0, 64 - tag.length)}${tag}`;
    suffix += 1;
  }
  return candidate;
}

export function moveItem<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= list.length || toIndex >= list.length) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return [...list];
  next.splice(toIndex, 0, moved);
  return next;
}

export function normalizeAssetExt(fileName: string, mimeType = ''): DiscoveryAssetExt | null {
  const extMatch = /\.([a-z0-9]+)$/i.exec(fileName.trim());
  const raw = extMatch?.[1]?.toLowerCase() ?? '';
  if (raw === 'jpeg' || raw === 'jpg') return 'jpg';
  if (raw === 'png' || raw === 'webp' || raw === 'mp4' || raw === 'm4a' || raw === 'mp3') return raw;
  const mime = mimeType.toLowerCase();
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'video/mp4') return 'mp4';
  if (mime === 'audio/mp4' || mime === 'audio/x-m4a') return 'm4a';
  if (mime === 'audio/mpeg') return 'mp3';
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const sliceSize = 0x8000;
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const sub = bytes.subarray(i, Math.min(i + sliceSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export type ChunkUploadProgress = {
  uploadedBytes: number;
  totalBytes: number;
  percent: number;
  chunkIndex: number;
  totalChunks: number;
  uploadId?: string;
};

export type ChunkUploadOptions = {
  file: Blob & { name?: string; type?: string };
  ext: DiscoveryAssetExt;
  chunkSize?: number;
  resumeId?: string;
  resumeOffset?: number;
  signal?: AbortSignal;
  onProgress?: (progress: ChunkUploadProgress) => void;
  uploader?: (payload: {
    id?: string;
    offset: number;
    final: boolean;
    data: string;
    ext: DiscoveryAssetExt;
  }, signal?: AbortSignal) => Promise<DiscoveryUploadResponse>;
};

export class ChunkUploadError extends Error {
  readonly code: string;
  readonly uploadId?: string;
  readonly offset: number;
  readonly aborted: boolean;

  constructor(code: string, offset: number, uploadId?: string, aborted = false) {
    super(code);
    this.name = 'ChunkUploadError';
    this.code = code;
    this.offset = offset;
    this.uploadId = uploadId;
    this.aborted = aborted;
  }
}

export async function uploadDiscoveryAssetChunked(options: ChunkUploadOptions): Promise<string> {
  const {
    file,
    ext,
    chunkSize = UPLOAD_CHUNK_BYTES,
    signal,
    onProgress,
  } = options;
  const maxAllowed = ASSET_MAX_BYTES[ext];
  if (file.size < 16 || file.size > maxAllowed) {
    throw new ChunkUploadError('discovery_invalid_asset_size', 0);
  }
  const safeChunkSize = Math.min(Math.max(1024, chunkSize), 512 * 1024);
  const sendChunk = options.uploader ?? ((payload, abortSignal) =>
    opsApi<DiscoveryUploadResponse>('/v1/admin/discovery/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: abortSignal,
    })
  );

  let uploadId = options.resumeId;
  let offset = uploadId && options.resumeOffset && options.resumeOffset > 0 && options.resumeOffset < file.size
    ? options.resumeOffset
    : 0;
  if (offset === 0) uploadId = undefined;

  let restartedOnce = false;
  const totalChunks = Math.max(1, Math.ceil(file.size / safeChunkSize));

  while (offset < file.size) {
    if (signal?.aborted) {
      throw new ChunkUploadError('upload_aborted', offset, uploadId, true);
    }
    const end = Math.min(offset + safeChunkSize, file.size);
    const isFinal = end >= file.size;
    const buffer = await file.slice(offset, end).arrayBuffer();
    const data = bytesToBase64(new Uint8Array(buffer));
    const payload: {
      id?: string;
      offset: number;
      final: boolean;
      data: string;
      ext: DiscoveryAssetExt;
    } = uploadId
      ? { id: uploadId, offset, final: isFinal, data, ext }
      : { offset, final: isFinal, data, ext };

    try {
      const response = await sendChunk(payload, signal);
      uploadId = response.id;
      offset = response.offset;
      const chunkIndex = Math.min(totalChunks, Math.max(1, Math.ceil(offset / safeChunkSize)));
      onProgress?.({
        uploadedBytes: offset,
        totalBytes: file.size,
        percent: Math.min(100, (offset / file.size) * 100),
        chunkIndex,
        totalChunks,
        uploadId,
      });
      if (isFinal) {
        if (!response.asset) throw new ChunkUploadError('invalid_ops_response', offset, uploadId);
        return response.asset;
      }
    } catch (cause) {
      if (signal?.aborted || (cause instanceof DOMException && cause.name === 'AbortError')) {
        throw new ChunkUploadError('upload_aborted', offset, uploadId, true);
      }
      const code = extractErrorCode(cause);
      if (
        !restartedOnce &&
        uploadId &&
        (code === 'discovery_upload_offset_mismatch' || code === 'discovery_upload_not_found')
      ) {
        restartedOnce = true;
        uploadId = undefined;
        offset = 0;
        continue;
      }
      throw new ChunkUploadError(code, offset, uploadId, false);
    }
  }
  throw new ChunkUploadError('invalid_ops_response', offset, uploadId);
}

export function sanitizeLineForApi(line: DiscoveryLine): DiscoveryLine {
  const out: DiscoveryLine = {
    en: line.en.trim(),
    start: Number(line.start),
    end: Number(line.end),
  };
  const zh = line.zh?.trim();
  if (zh) out.zh = zh;
  const who = line.who?.trim();
  if (who) out.who = who;
  if (line.role === 'atc' || line.role === 'crew' || line.role === 'other') out.role = line.role;
  if (typeof line.group === 'number' && Number.isInteger(line.group)) {
    out.group = line.group;
  } else if (typeof line.group === 'string' && line.group.trim()) {
    const trimmed = line.group.trim();
    if (/^-?\d+$/.test(trimmed) && Number.isSafeInteger(Number(trimmed))) {
      out.group = Number(trimmed);
    } else {
      out.group = trimmed;
    }
  }
  const heading = line.heading?.trim();
  if (heading) out.heading = heading;
  const image = line.image?.trim();
  if (image) out.image = image;
  const caption = line.caption?.trim();
  if (caption) out.caption = caption;
  if (
    typeof line.imageAspectRatio === 'number' &&
    Number.isFinite(line.imageAspectRatio) &&
    line.imageAspectRatio > 0 &&
    line.imageAspectRatio <= 100
  ) {
    out.imageAspectRatio = line.imageAspectRatio;
  }
  return out;
}

export function sanitizeItemForApi(item: DiscoveryItem, sectionKind: DiscoveryKind): DiscoveryItem {
  const out: DiscoveryItem = {
    id: item.id.trim(),
    kind: sectionKind,
    title: item.title.trim(),
  };
  const subtitle = item.subtitle?.trim();
  if (subtitle) out.subtitle = subtitle;
  const intro = item.intro?.trim();
  if (intro) out.intro = intro;
  const source = item.source?.trim();
  if (source && sectionKind !== 'listen') out.source = source;
  const cover = item.cover?.trim();
  if (cover) out.cover = cover;
  if (
    typeof item.duration === 'number' &&
    Number.isFinite(item.duration) &&
    item.duration >= 0 &&
    item.duration <= 24 * 60 * 60
  ) {
    out.duration = item.duration;
  }
  if (isLearningKind(sectionKind)) {
    const media = item.media?.trim();
    if (media) out.media = media;
    if (item.lines && item.lines.length > 0 && sectionKind !== 'video') {
      out.lines = item.lines.map(sanitizeLineForApi);
    }
  } else {
    const href = item.href?.trim();
    if(sectionKind==='promo'&&item.package) out.package=item.package;
    else if (href) out.href = href;
    if (sectionKind === 'article') {
      const body = item.body?.trim();
      if (body) out.body = body;
    }
  }
  if (item.hidden) out.hidden = true;
  return out;
}

export function sanitizeSectionsForApi(sections: DiscoverySection[]): DiscoverySection[] {
  return sections.map(section => {
    const out: DiscoverySection = {
      id: section.id.trim(),
      kind: section.kind,
      title: section.title.trim(),
      items: section.items.map(item => sanitizeItemForApi(item, section.kind)),
    };
    if (section.kind === 'opi' && section.source === 'hotspots') out.source = 'hotspots';
    if (section.kind === 'article' && section.source === 'resources') out.source = 'resources';
    if (section.hidden) out.hidden = true;
    return out;
  });
}

export function validateSingleLine(
  raw: unknown,
  index: number,
  previousStart: number,
  itemDuration?: number,
): { line?: DiscoveryLine; errors: ValidationIssue[] } {
  const errors: ValidationIssue[] = [];
  const prefix = `第 ${index + 1} 条`;
  const path = `lines[${index}]`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { errors: [{ path, lineIndex: index, message: `${prefix}：必须是 JSON 对象。` }] };
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_LINE_KEYS.has(key)) {
      errors.push({
        path: `${path}.${key}`,
        lineIndex: index,
        message: `${prefix}：包含协议未定义的字段 "${key}"（服务端采用严格校验）。`,
      });
    }
  }
  const enRaw = typeof obj.en === 'string' ? obj.en.trim() : '';
  if (!enRaw) {
    errors.push({ path: `${path}.en`, lineIndex: index, message: `${prefix}：缺少必填的英文原文 en。` });
  } else if (enRaw.length > 5000) {
    errors.push({ path: `${path}.en`, lineIndex: index, message: `${prefix}：英文原文 en 超过 5000 字符上限。` });
  }

  let zh: string | undefined;
  if (obj.zh !== undefined && obj.zh !== null && obj.zh !== '') {
    if (typeof obj.zh !== 'string') {
      errors.push({ path: `${path}.zh`, lineIndex: index, message: `${prefix}：中文译文 zh 必须是字符串。` });
    } else if (obj.zh.trim().length > 5000) {
      errors.push({ path: `${path}.zh`, lineIndex: index, message: `${prefix}：中文译文 zh 超过 5000 字符上限。` });
    } else if (obj.zh.trim()) {
      zh = obj.zh.trim();
    }
  }

  const start = typeof obj.start === 'number' ? obj.start : Number.NaN;
  const end = typeof obj.end === 'number' ? obj.end : Number.NaN;
  if (!Number.isFinite(start) || start < 0 || start > 86400) {
    errors.push({ path: `${path}.start`, lineIndex: index, message: `${prefix}：start 必须为 0–86400 之间的数字（单位：秒）。` });
  }
  if (!Number.isFinite(end) || end < 0 || end > 86400) {
    errors.push({ path: `${path}.end`, lineIndex: index, message: `${prefix}：end 必须为 0–86400 之间的数字（单位：秒）。` });
  }
  if (Number.isFinite(start) && Number.isFinite(end)) {
    if (end <= start) {
      errors.push({
        path: `${path}.end`,
        lineIndex: index,
        message: `${prefix}：结束时间（${end}s）必须大于开始时间（${start}s）。`,
      });
    }
    if (start < previousStart) {
      errors.push({
        path: `${path}.start`,
        lineIndex: index,
        message: `${prefix}：开始时间（${start}s）不可早于上一句开始时间（${previousStart}s）。`,
      });
    }
    if (itemDuration !== undefined && Number.isFinite(itemDuration) && end > itemDuration + 0.5) {
      errors.push({
        path: `${path}.end`,
        lineIndex: index,
        message: `${prefix}：结束时间（${end}s）超出条目总时长（${itemDuration}s，允许 +0.5s 误差）。`,
      });
    }
  }

  let who: string | undefined;
  if (obj.who !== undefined && obj.who !== null && obj.who !== '') {
    if (typeof obj.who !== 'string' || obj.who.trim().length > 128) {
      errors.push({ path: `${path}.who`, lineIndex: index, message: `${prefix}：发言人 who 须为不超过 128 字符的文本。` });
    } else if (obj.who.trim()) {
      who = obj.who.trim();
    }
  }

  let role: DiscoveryLineRole | undefined;
  if (obj.role !== undefined && obj.role !== null && obj.role !== '') {
    if (obj.role !== 'atc' && obj.role !== 'crew' && obj.role !== 'other') {
      errors.push({ path: `${path}.role`, lineIndex: index, message: `${prefix}：role 仅支持 "atc"、"crew" 或 "other"。` });
    } else {
      role = obj.role;
    }
  }

  let group: string | number | undefined;
  if (obj.group !== undefined && obj.group !== null && obj.group !== '') {
    if (typeof obj.group === 'number') {
      if (!Number.isInteger(obj.group)) {
        errors.push({ path: `${path}.group`, lineIndex: index, message: `${prefix}：group 为数字时必须是整数。` });
      } else {
        group = obj.group;
      }
    } else if (typeof obj.group === 'string') {
      if (obj.group.trim().length > 128) {
        errors.push({ path: `${path}.group`, lineIndex: index, message: `${prefix}：group 文本超过 128 字符上限。` });
      } else if (obj.group.trim()) {
        group = obj.group.trim();
      }
    } else {
      errors.push({ path: `${path}.group`, lineIndex: index, message: `${prefix}：group 须为整数或非空字符串。` });
    }
  }

  let heading: string | undefined;
  if (obj.heading !== undefined && obj.heading !== null && obj.heading !== '') {
    if (typeof obj.heading !== 'string' || obj.heading.trim().length > 1000) {
      errors.push({ path: `${path}.heading`, lineIndex: index, message: `${prefix}：小标题 heading 须为不超过 1000 字符的文本。` });
    } else if (obj.heading.trim()) {
      heading = obj.heading.trim();
    }
  }

  let image: string | undefined;
  if (obj.image !== undefined && obj.image !== null && obj.image !== '') {
    if (typeof obj.image !== 'string' || !isValidImageRef(obj.image)) {
      errors.push({
        path: `${path}.image`,
        lineIndex: index,
        message: `${prefix}：image 必须为已上传的 asset:<hash>.(jpg|png|webp) 或 https:// 图片地址（不支持本地相对路径 "${String(obj.image)}"）。`,
      });
    } else {
      image = obj.image.trim();
    }
  }

  let caption: string | undefined;
  if (obj.caption !== undefined && obj.caption !== null && obj.caption !== '') {
    if (typeof obj.caption !== 'string' || obj.caption.trim().length > 1000) {
      errors.push({ path: `${path}.caption`, lineIndex: index, message: `${prefix}：图注 caption 须为不超过 1000 字符的文本。` });
    } else if (obj.caption.trim()) {
      caption = obj.caption.trim();
    }
  }

  let imageAspectRatio: number | undefined;
  if (obj.imageAspectRatio !== undefined && obj.imageAspectRatio !== null && obj.imageAspectRatio !== '') {
    if (typeof obj.imageAspectRatio !== 'number' || !Number.isFinite(obj.imageAspectRatio) || obj.imageAspectRatio <= 0 || obj.imageAspectRatio > 100) {
      errors.push({ path: `${path}.imageAspectRatio`, lineIndex: index, message: `${prefix}：imageAspectRatio 必须为 (0, 100] 范围内的正数。` });
    } else {
      imageAspectRatio = obj.imageAspectRatio;
    }
  }

  if (errors.length > 0) return { errors };
  const line: DiscoveryLine = { en: enRaw, start, end };
  if (zh) line.zh = zh;
  if (who) line.who = who;
  if (role) line.role = role;
  if (group !== undefined) line.group = group;
  if (heading) line.heading = heading;
  if (image) line.image = image;
  if (caption) line.caption = caption;
  if (imageAspectRatio !== undefined) line.imageAspectRatio = imageAspectRatio;
  return { line, errors: [] };
}

export function parseLinesJsonImport(rawText: string, itemDuration?: number): LinesImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      format: 'unknown',
      lines: [],
      errors: [{ path: 'json', message: '请粘贴 JSON 文本或选择一个 .json 文件。' }],
      warnings: [],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (cause) {
    return {
      ok: false,
      format: 'unknown',
      lines: [],
      errors: [{ path: 'json', message: `JSON 语法解析失败：${cause instanceof Error ? cause.message : '格式无效'}` }],
      warnings: [],
    };
  }

  let format: LinesImportResult['format'] = 'unknown';
  let rawLines: unknown[] | undefined;
  let metadata: LinesImportMetadata | undefined;
  let readingsZhBlocks: string[] | undefined;
  const warnings: string[] = [];

  if (Array.isArray(parsed)) {
    format = 'lines-array';
    rawLines = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.lines)) {
      format = 'item-wrapper';
      rawLines = obj.lines;
      const meta: LinesImportMetadata = {};
      if (typeof obj.title === 'string' && obj.title.trim()) meta.title = obj.title.trim();
      if (typeof obj.subtitle === 'string' && obj.subtitle.trim()) meta.subtitle = obj.subtitle.trim();
      if (typeof obj.intro === 'string' && obj.intro.trim()) meta.intro = obj.intro.trim();
      if (typeof obj.source === 'string' && obj.source.trim()) meta.source = obj.source.trim();
      if (typeof obj.duration === 'number' && Number.isFinite(obj.duration) && obj.duration >= 0) meta.duration = obj.duration;
      if (Object.keys(meta).length > 0) metadata = meta;
    } else if (Array.isArray(obj.blocks)) {
      format = 'readings-blocks';
      const meta: LinesImportMetadata = {};
      if (typeof obj.titleZh === 'string' && obj.titleZh.trim()) meta.title = obj.titleZh.trim();
      if (typeof obj.title === 'string' && obj.title.trim() && !meta.title) meta.title = obj.title.trim();
      if (typeof obj.subtitle === 'string' && obj.subtitle.trim()) meta.subtitle = obj.subtitle.trim();
      if (typeof obj.summary === 'string' && obj.summary.trim()) meta.intro = obj.summary.trim();
      if (typeof obj.authors === 'string' && obj.authors.trim()) meta.source = obj.authors.trim();
      if (Object.keys(meta).length > 0) metadata = meta;

      const blocks = obj.blocks as Array<Record<string, unknown>>;
      const paragraphZhList: string[] = [];
      const converted: Array<Record<string, unknown>> = [];
      let pendingHeading: string | undefined;
      let pendingImage: string | undefined;
      let pendingCaption: string | undefined;
      let pendingAspect: number | undefined;
      let groupNo = 0;
      const blockErrors: ValidationIssue[] = [];

      blocks.forEach((block, idx) => {
        if (!block || typeof block !== 'object') {
          blockErrors.push({ path: `blocks[${idx}]`, lineIndex: idx, message: `第 ${idx + 1} 块：必须是 JSON 对象。` });
          return;
        }
        const kind = typeof block.kind === 'string' ? block.kind : '';
        const srcLineHint = typeof block.line === 'number' ? `（原文第 ${block.line} 行）` : '';
        if (kind === 'h') {
          const text = typeof block.en === 'string' && block.en.trim()
            ? block.en.trim()
            : typeof block.zh === 'string' ? block.zh.trim() : '';
          if (text) pendingHeading = pendingHeading ? `${pendingHeading} / ${text}` : text;
          return;
        }
        if (kind === 'image') {
          if (typeof block.image === 'string' && block.image.trim()) pendingImage = block.image.trim();
          if (typeof block.imageAspectRatio === 'number') pendingAspect = block.imageAspectRatio;
          if (typeof block.caption === 'string' && block.caption.trim()) {
            pendingCaption = block.caption.trim();
          } else if (typeof block.zh === 'string' && block.zh.trim() && !pendingCaption) {
            pendingCaption = block.zh.trim();
          }
          return;
        }
        if (kind === 'caption') {
          const cap = typeof block.en === 'string' && block.en.trim()
            ? block.en.trim()
            : typeof block.zh === 'string' ? block.zh.trim() : '';
          if (cap) {
            const last = converted[converted.length - 1];
            if (last && !last.caption && last.image) {
              last.caption = cap;
            } else {
              pendingCaption = cap;
            }
          }
          return;
        }
        if (kind === 'p' || kind === 'line' || !kind) {
          groupNo += 1;
          const zhText = typeof block.zh === 'string' ? block.zh.trim() : '';
          if (zhText) paragraphZhList.push(zhText);
          const hasEn = typeof block.en === 'string' && block.en.trim().length > 0;
          const hasTimes = typeof block.start === 'number' && typeof block.end === 'number';
          if (!hasEn || !hasTimes) {
            blockErrors.push({
              path: `blocks[${idx}]`,
              lineIndex: idx,
              message: `第 ${idx + 1} 块${srcLineHint}：缺少后端必填字段 ${!hasEn ? 'en（英文原文）' : ''}${!hasEn && !hasTimes ? ' 与 ' : ''}${!hasTimes ? 'start/end（时间轴秒数）' : ''}。`,
            });
          } else {
            const candidate: Record<string, unknown> = {
              en: (block.en as string).trim(),
              start: block.start,
              end: block.end,
              group: typeof block.group === 'number' || typeof block.group === 'string' ? block.group : groupNo,
            };
            if (zhText) candidate.zh = zhText;
            if (pendingHeading) { candidate.heading = pendingHeading; pendingHeading = undefined; }
            if (pendingImage) { candidate.image = pendingImage; pendingImage = undefined; }
            if (pendingCaption) { candidate.caption = pendingCaption; pendingCaption = undefined; }
            if (pendingAspect !== undefined) { candidate.imageAspectRatio = pendingAspect; pendingAspect = undefined; }
            converted.push(candidate);
          }
        }
      });

      if (paragraphZhList.length > 0) readingsZhBlocks = paragraphZhList;
      if (blockErrors.length > 0) {
        warnings.push('检测到精读 blocks 结构（如 .generated/coordination/readings/*.json）。该文件缺少英文原文或音轨起止时间，无法直接替换后端 lines；您可选择「仅导入标题/简介/出处」或先补齐 en 与 start/end 时间轴。');
        return {
          ok: false,
          format,
          lines: [],
          metadata,
          readingsZhBlocks,
          errors: blockErrors,
          warnings,
        };
      }
      rawLines = converted;
      warnings.push(`已将精读 blocks 结构转换为 ${converted.length} 条标准 lines。`);
    }
  }

  if (!rawLines) {
    return {
      ok: false,
      format: 'unknown',
      lines: [],
      errors: [{
        path: 'json',
        message: '未识别到有效结构。请提供 Line[] 数组、包含 lines 数组的对象，或含完整 en/start/end 的精读 blocks JSON。',
      }],
      warnings: [],
    };
  }
  if (rawLines.length === 0) {
    return {
      ok: false,
      format,
      lines: [],
      metadata,
      errors: [{ path: 'lines', message: 'lines 数组不能为空，至少需要 1 条有效台词或段落。' }],
      warnings,
    };
  }
  if (rawLines.length > 5000) {
    return {
      ok: false,
      format,
      lines: [],
      metadata,
      errors: [{ path: 'lines', message: `lines 数量（${rawLines.length}）超过 5000 条上限。` }],
      warnings,
    };
  }

  const effectiveDuration = metadata?.duration ?? itemDuration;
  const validated: DiscoveryLine[] = [];
  const errors: ValidationIssue[] = [];
  let lastStart = -1;
  for (let i = 0; i < rawLines.length; i += 1) {
    const res = validateSingleLine(rawLines[i], i, lastStart, effectiveDuration);
    if (res.errors.length > 0) {
      errors.push(...res.errors);
      const maybeObj = rawLines[i] as Record<string, unknown> | undefined;
      if (maybeObj && typeof maybeObj.start === 'number' && Number.isFinite(maybeObj.start) && maybeObj.start >= lastStart) {
        lastStart = maybeObj.start;
      }
    } else if (res.line) {
      validated.push(res.line);
      lastStart = res.line.start;
    }
  }

  return {
    ok: errors.length === 0,
    format,
    lines: errors.length === 0 ? validated : [],
    metadata,
    readingsZhBlocks,
    errors,
    warnings,
  };
}

export function validateCatalogForDraft(sections: DiscoverySection[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (sections.length > 100) {
    issues.push({ path: 'sections', message: `栏目总数（${sections.length}）超过 100 个上限。` });
  }
  const usedIds = new Set<string>();
  const registerId = (id: string, path: string, label: string, sectionId?: string, itemId?: string) => {
    const trimmed = id.trim();
    if (!DISCOVERY_ID_RE.test(trimmed)) {
      issues.push({
        path,
        sectionId,
        itemId,
        message: `${label} ID "${id}" 格式无效（仅允许小写字母、数字和连字符，以字母或数字开头，最长 64 字符）。`,
      });
      return;
    }
    if (usedIds.has(trimmed)) {
      issues.push({ path, sectionId, itemId, message: `${label} ID "${trimmed}" 重复（栏目与条目 ID 须全局唯一）。` });
      return;
    }
    usedIds.add(trimmed);
  };

  sections.forEach((section, sIdx) => {
    const sPath = `sections[${sIdx}]`;
    registerId(section.id, `${sPath}.id`, `栏目「${section.title || sIdx + 1}」`, section.id);
    if (!section.title.trim() || section.title.trim().length > 100) {
      issues.push({ path: `${sPath}.title`, sectionId: section.id, message: `栏目 #${sIdx + 1} 标题必填且不超过 100 字。` });
    }
    if (section.source === 'hotspots' && section.kind !== 'opi') {
      issues.push({ path: `${sPath}.source`, sectionId: section.id, message: `栏目「${section.title}」的 hotspots 来源仅适用于 OPI 热点类型。` });
    }
    if (section.source === 'resources' && section.kind !== 'article') {
      issues.push({ path: `${sPath}.source`, sectionId: section.id, message: `栏目「${section.title}」的 resources 来源仅适用于普通文章类型。` });
    }
    if (section.items.length > 1000) {
      issues.push({ path: `${sPath}.items`, sectionId: section.id, message: `栏目「${section.title}」条目数超过 1000 上限。` });
    }

    section.items.forEach((item, iIdx) => {
      const iPath = `${sPath}.items[${iIdx}]`;
      registerId(item.id, `${iPath}.id`, `条目「${item.title || iIdx + 1}」`, section.id, item.id);
      if (!item.title.trim() || item.title.trim().length > 300) {
        issues.push({
          path: `${iPath}.title`,
          sectionId: section.id,
          itemId: item.id,
          message: `栏目「${section.title}」第 ${iIdx + 1} 条标题必填且不超过 300 字。`,
        });
      }
      if (item.cover && item.cover.trim() && !isValidImageRef(item.cover)) {
        issues.push({
          path: `${iPath}.cover`,
          sectionId: section.id,
          itemId: item.id,
          message: `条目「${item.title}」封面必须是已上传素材或有效 https:// 图片地址。`,
        });
      }
      if (item.href && item.href.trim()) {
        const href = item.href.trim();
        if (section.kind === 'promo') {
          const check = validateHttpsUrl(href);
          if (!check.valid && href !== '/content/courses') {
            issues.push({
              path: `${iPath}.href`,
              sectionId: section.id,
              itemId: item.id,
              message: `活动条目「${item.title}」跳转链接无效：${check.error}`,
            });
          }
        } else if (href !== '/content/courses' && !validateHttpsUrl(href).valid) {
          issues.push({
            path: `${iPath}.href`,
            sectionId: section.id,
            itemId: item.id,
            message: `条目「${item.title}」外链必须为 https:// 地址或 /content/courses。`,
          });
        }
      }
      if (item.media && item.media.trim() && !DISCOVERY_MEDIA_ASSET_RE.test(item.media.trim())) {
        issues.push({
          path: `${iPath}.media`,
          sectionId: section.id,
          itemId: item.id,
          message: `条目「${item.title}」音视频素材引用格式无效。`,
        });
      }
      if (item.lines && item.lines.length > 0 && section.kind !== 'video') {
        if (item.lines.length > 5000) {
          issues.push({
            path: `${iPath}.lines`,
            sectionId: section.id,
            itemId: item.id,
            message: `条目「${item.title}」台词/段落数超过 5000 条上限。`,
          });
        } else {
          item.lines.forEach((line, lIdx) => {
            if (!line.en.trim()) {
              issues.push({
                path: `${iPath}.lines[${lIdx}].en`,
                sectionId: section.id,
                itemId: item.id,
                lineIndex: lIdx,
                message: `条目「${item.title}」第 ${lIdx + 1} 条缺少英文原文 en。`,
              });
            }
            if (!Number.isFinite(line.start) || line.start < 0 || line.start > 86400 ||
                !Number.isFinite(line.end) || line.end < 0 || line.end > 86400) {
              issues.push({
                path: `${iPath}.lines[${lIdx}]`,
                sectionId: section.id,
                itemId: item.id,
                lineIndex: lIdx,
                message: `条目「${item.title}」第 ${lIdx + 1} 条起止时间数值超出范围。`,
              });
            }
            if (line.image && line.image.trim() && !isValidImageRef(line.image)) {
              issues.push({
                path: `${iPath}.lines[${lIdx}].image`,
                sectionId: section.id,
                itemId: item.id,
                lineIndex: lIdx,
                message: `条目「${item.title}」第 ${lIdx + 1} 条插图地址无效。`,
              });
            }
          });
        }
      }
    });
  });

  const payloadSize = new TextEncoder().encode(JSON.stringify(sanitizeSectionsForApi(sections))).length;
  if (payloadSize > MAX_CATALOG_BYTES) {
    issues.push({
      path: 'sections',
      message: `草稿体积（${formatBytes(payloadSize)}）超过 11.9 MB 服务端上限。`,
    });
  }
  return issues;
}

export function validateItemForPublish(item: DiscoveryItem, sectionKind: DiscoveryKind, sectionId: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (item.hidden) return issues;
  const label = `条目「${item.title || item.id}」`;

  if (isLearningKind(sectionKind)) {
    if (!item.cover || !isValidImageRef(item.cover)) {
      issues.push({ path: `${item.id}.cover`, sectionId, itemId: item.id, message: `${label}缺少有效的 16:9 封面图。` });
    }
    if (!item.media || !isValidMediaRef(item.media, sectionKind)) {
      issues.push({
        path: `${item.id}.media`,
        sectionId,
        itemId: item.id,
        message: sectionKind === 'video'
          ? `${label}缺少已上传的 MP4 视频文件。`
          : `${label}缺少已上传的 M4A 或 MP3 音频文件。`,
      });
    }
    if (sectionKind === 'listen' || sectionKind === 'read') {
      if (!item.lines || item.lines.length === 0) {
        issues.push({ path: `${item.id}.lines`, sectionId, itemId: item.id, message: `${label}至少需要 1 条台词/精读段落。` });
      } else {
        let lastStart = -1;
        item.lines.forEach((line, idx) => {
          const res = validateSingleLine(sanitizeLineForApi(line), idx, lastStart, item.duration);
          if (res.errors.length > 0) {
            for (const err of res.errors) {
              issues.push({ ...err, sectionId, itemId: item.id, message: `${label}${err.message}` });
            }
          }
          if (Number.isFinite(line.start) && line.start >= lastStart) lastStart = line.start;
        });
      }
    }
  } else if (sectionKind === 'promo') {
    const check = validateHttpsUrl(item.href ?? '');
    if (!item.package && item.href!=='/content/courses' && !check.valid) {
      issues.push({
        path: `${item.id}.href`,
        sectionId,
        itemId: item.id,
        message: `${label}需填写有效的外部 HTTPS 跳转地址（${check.error}）。`,
      });
    }
  } else if (sectionKind === 'opi') {
    const href = item.href?.trim() ?? '';
    if (!href || (href !== '/content/courses' && !validateHttpsUrl(href).valid)) {
      issues.push({ path: `${item.id}.href`, sectionId, itemId: item.id, message: `${label}需填写有效的 HTTPS 链接或 /content/courses。` });
    }
  } else if (sectionKind === 'article') {
    const hasBody = Boolean(item.body?.trim());
    const hasHref = Boolean(item.href?.trim());
    if (!hasBody && !hasHref) {
      issues.push({ path: `${item.id}.body`, sectionId, itemId: item.id, message: `${label}至少需要填写文章正文或外部链接之一。` });
    }
  }

  return issues;
}

export function validateCatalogForPublish(sections: DiscoverySection[]): ValidationIssue[] {
  const issues = validateCatalogForDraft(sections);
  const visible = sections.filter(s => !s.hidden);
  if (visible.length === 0) {
    issues.push({ path: 'sections', message: '至少需要 1 个「显示中」的栏目才能预览或发布。' });
    return issues;
  }
  for (const section of visible) {
    for (const item of section.items) {
      issues.push(...validateItemForPublish(item, section.kind, section.id));
    }
  }
  return issues;
}

export function computeDraftDiff(publishedSections: DiscoverySection[], draftSections: DiscoverySection[]): DraftDiffSummary {
  const pubMap = new Map(publishedSections.map(s => [s.id, s]));
  const visibleDraft = sanitizeSectionsForApi(draftSections).filter(s => !s.hidden);
  const draftMap = new Map(visibleDraft.map(s => [s.id, s]));

  const addedSections: string[] = [];
  const updatedSections: string[] = [];
  const hiddenOrRemovedSections: string[] = [];
  const addedItems: DraftDiffSummary['addedItems'] = [];
  const updatedItems: DraftDiffSummary['updatedItems'] = [];
  const hiddenOrRemovedItems: DraftDiffSummary['hiddenOrRemovedItems'] = [];

  for (const sec of visibleDraft) {
    const prev = pubMap.get(sec.id);
    const visItems = sec.items.filter(i => !i.hidden);
    if (!prev) {
      addedSections.push(sec.title);
      for (const item of visItems) addedItems.push({ sectionTitle: sec.title, title: item.title, id: item.id });
      continue;
    }
    if (prev.title !== sec.title || prev.source !== sec.source || prev.kind !== sec.kind) {
      updatedSections.push(sec.title);
    }
    const prevItems = new Map(prev.items.map(i => [i.id, i]));
    const nextItemIds = new Set(visItems.map(i => i.id));
    for (const item of visItems) {
      const prevItem = prevItems.get(item.id);
      if (!prevItem) {
        addedItems.push({ sectionTitle: sec.title, title: item.title, id: item.id });
      } else if (JSON.stringify(prevItem) !== JSON.stringify(item)) {
        updatedItems.push({ sectionTitle: sec.title, title: item.title, id: item.id });
      }
    }
    for (const prevItem of prev.items) {
      if (!nextItemIds.has(prevItem.id)) {
        hiddenOrRemovedItems.push({ sectionTitle: sec.title, title: prevItem.title, id: prevItem.id });
      }
    }
  }

  for (const prev of publishedSections) {
    if (!draftMap.has(prev.id)) {
      hiddenOrRemovedSections.push(prev.title);
      for (const prevItem of prev.items) {
        hiddenOrRemovedItems.push({ sectionTitle: prev.title, title: prevItem.title, id: prevItem.id });
      }
    }
  }

  // Also check section order change when same visible IDs exist
  const pubOrder = publishedSections.map(s => s.id).join(',');
  const draftOrder = visibleDraft.map(s => s.id).join(',');
  if (pubOrder !== draftOrder && addedSections.length === 0 && hiddenOrRemovedSections.length === 0 && updatedSections.length === 0) {
    updatedSections.push('栏目展示顺序已调整');
  }

  const totalChanges =
    addedSections.length +
    updatedSections.length +
    hiddenOrRemovedSections.length +
    addedItems.length +
    updatedItems.length +
    hiddenOrRemovedItems.length;

  return {
    addedSections,
    updatedSections,
    hiddenOrRemovedSections,
    addedItems,
    updatedItems,
    hiddenOrRemovedItems,
    totalChanges,
  };
}

function getItemOnlineStatus(
  item: DiscoveryItem,
  section: DiscoverySection,
  publishedItemMap: Map<string, DiscoveryItem>,
): { kind: 'published' | 'modified' | 'draft' | 'hidden'; label: string } {
  if (section.hidden || item.hidden) {
    return { kind: 'hidden', label: '已下架' };
  }
  const pub = publishedItemMap.get(item.id);
  if (!pub) return { kind: 'draft', label: '草稿' };
  const clean = sanitizeItemForApi(item, section.kind);
  if (JSON.stringify(pub) === JSON.stringify(clean)) {
    return { kind: 'published', label: '已发布' };
  }
  return { kind: 'modified', label: '草稿修改' };
}

function probeMediaDuration(file: File, isVideo: boolean): Promise<number | undefined> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(isVideo ? 'video' : 'audio');
    el.preload = 'metadata';
    const done = (val?: number) => {
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      resolve(val);
    };
    const timer = window.setTimeout(() => done(undefined), 5000);
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const d = el.duration;
      done(Number.isFinite(d) && d > 0 && d <= 86400 ? Math.round(d * 100) / 100 : undefined);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      done(undefined);
    };
    el.src = url;
  });
}

function probeImageAspectRatio(file: File): Promise<number | undefined> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const done = (val?: number) => {
      URL.revokeObjectURL(url);
      resolve(val);
    };
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        done(Math.round((img.naturalWidth / img.naturalHeight) * 1_000_000) / 1_000_000);
      } else {
        done(undefined);
      }
    };
    img.onerror = () => done(undefined);
    img.src = url;
  });
}

/* ============================================================================
 * 3. Reusable UI Subcomponents
 * ========================================================================== */

function ModalDialog({
  title,
  children,
  onClose,
  busy = false,
  danger = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`rules-dialog dm-dialog${danger ? ' confirmation' : ''}`}
      aria-label={title}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="rules-heading">
        <h2>{title}</h2>
        <button type="button" className="link-button" disabled={busy} onClick={onClose}>关闭</button>
      </div>
      <div className="dm-dialog-body">{children}</div>
    </dialog>
  );
}

function DrawerDialog({
  title,
  subtitle,
  children,
  onClose,
  busy = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="user-drawer dm-drawer"
      aria-label={title}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="rules-heading">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p className="muted">{subtitle}</p> : null}
        </div>
        <button type="button" className="link-button" disabled={busy} onClick={onClose}>关闭</button>
      </div>
      <div className="dm-drawer-body">{children}</div>
    </dialog>
  );
}

/**
 * Authenticated media/image preview loader for discovery `asset:<filename>` and `https://` URLs.
 * Audio/video never auto-loads; operator clicks explicitly to avoid preloading media streams.
 */
function DiscoveryAssetPreview({
  value,
  kind,
  alt = '素材预览',
  compact = false,
}: {
  value?: string;
  kind: 'image' | 'audio' | 'video';
  alt?: string;
  compact?: boolean;
}) {
  const [requested, setRequested] = useState(kind === 'image');
  const [retry, setRetry] = useState(0);
  const [objectUrl, setObjectUrl] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const trimmed = value?.trim() ?? '';
  const isAsset = trimmed.startsWith('asset:') && DISCOVERY_ASSET_NAME_RE.test(trimmed.slice(6));
  const directUrl = !isAsset && validateHttpsUrl(trimmed).valid ? trimmed : undefined;

  useEffect(() => {
    setRequested(kind === 'image');
    setFailed(false);
    setObjectUrl(undefined);
  }, [trimmed, kind]);

  useEffect(() => {
    if (!requested || !isAsset) return;
    let alive = true;
    let createdUrl: string | undefined;
    setLoading(true);
    setFailed(false);
    const filename = trimmed.slice(6);
    void opsResponse(`/v1/admin/discovery/assets/${encodeURIComponent(filename)}`)
      .then(res => res.blob())
      .then(blob => {
        if (!alive) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [requested, isAsset, trimmed, retry]);

  if (!trimmed) {
    return kind === 'image'
      ? <div className={`dm-cover-placeholder${compact ? ' compact' : ''}`}>暂无封面</div>
      : null;
  }

  if (kind === 'image') {
    const src = directUrl ?? objectUrl;
    if (failed) {
      return (
        <div className={`dm-cover-placeholder error${compact ? ' compact' : ''}`} role="alert">
          <span>封面加载失败</span>
          {!compact ? (
            <button type="button" className="dm-mini-btn" onClick={() => setRetry(v => v + 1)}>重试</button>
          ) : null}
        </div>
      );
    }
    if (!src) {
      return <div className={`dm-cover-placeholder${compact ? ' compact' : ''}`}>{loading ? '加载中…' : '无效图片地址'}</div>;
    }
    return (
      <img
        className={compact ? 'dm-thumb-img' : 'dm-cover-img'}
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  if (!requested) {
    return (
      <div className="dm-media-demand">
        <button type="button" className="dm-mini-btn" onClick={() => setRequested(true)}>
          {kind === 'video' ? '加载预览视频' : '加载试听音频'}
        </button>
        <span className="muted mono">{trimmed}</span>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="notice error dm-media-error" role="alert">
        <span>音视频资源读取失败（不影响正文与台词编辑）</span>
        <button type="button" className="dm-mini-btn" onClick={() => setRetry(v => v + 1)}>重新加载</button>
      </div>
    );
  }

  if (loading || !objectUrl) {
    return <p className="muted">正在加载{kind === 'video' ? '视频' : '音频'}流…</p>;
  }

  return kind === 'video'
    ? <video className="dm-video-player" controls preload="metadata" src={objectUrl} onError={() => setFailed(true)} />
    : <audio className="dm-audio-player" controls preload="metadata" src={objectUrl} onError={() => setFailed(true)} />;
}

/**
 * Chunked media/image uploader wired 100% to POST /v1/admin/discovery/upload
 * with tabular-nums progress bar, cancel, retry, and in-flight lock.
 */
function ChunkedUploadSlot({
  label,
  accept,
  allowedExts,
  currentValue,
  allowHttpsUrl = false,
  disabled = false,
  hint,
  onUploaded,
  onValueChange,
  onDurationDetected,
  onAspectDetected,
  onBusyChange,
}: {
  label: string;
  accept: string;
  allowedExts: readonly DiscoveryAssetExt[];
  currentValue?: string;
  allowHttpsUrl?: boolean;
  disabled?: boolean;
  hint?: string;
  onUploaded: (assetRef: string) => void;
  onValueChange?: (next: string) => void;
  onDurationDetected?: (seconds: number) => void;
  onAspectDetected?: (ratio: number) => void;
  onBusyChange?: (uploading: boolean) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<ChunkUploadProgress | null>(null);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [failedRetry, setFailedRetry] = useState<{
    file: File;
    ext: DiscoveryAssetExt;
    uploadId?: string;
    offset: number;
  } | null>(null);

  const lockRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const startUpload = useCallback(async (
    file: File,
    ext: DiscoveryAssetExt,
    resumeId?: string,
    resumeOffset = 0,
  ) => {
    if (lockRef.current) return;
    lockRef.current = true;
    setUploading(true);
    onBusyChange?.(true);
    setError('');
    setFileName(file.name);
    setFailedRetry(null);
    const controller = new AbortController();
    abortRef.current = controller;

    // Best-effort metadata probes run in parallel with upload
    if (onDurationDetected && (ext === 'mp4' || ext === 'm4a' || ext === 'mp3')) {
      void probeMediaDuration(file, ext === 'mp4').then(secs => {
        if (secs !== undefined) onDurationDetected(secs);
      });
    }
    if (onAspectDetected && (ext === 'jpg' || ext === 'png' || ext === 'webp')) {
      void probeImageAspectRatio(file).then(ratio => {
        if (ratio !== undefined) onAspectDetected(ratio);
      });
    }

    try {
      setProgress({
        uploadedBytes: resumeOffset,
        totalBytes: file.size,
        percent: file.size > 0 ? Math.min(100, (resumeOffset / file.size) * 100) : 0,
        chunkIndex: Math.max(1, Math.ceil(resumeOffset / UPLOAD_CHUNK_BYTES)),
        totalChunks: Math.max(1, Math.ceil(file.size / UPLOAD_CHUNK_BYTES)),
        uploadId: resumeId,
      });
      const assetRef = await uploadDiscoveryAssetChunked({
        file,
        ext,
        resumeId,
        resumeOffset,
        signal: controller.signal,
        onProgress: next => setProgress(next),
      });
      setProgress(null);
      setFailedRetry(null);
      onUploaded(assetRef);
    } catch (cause) {
      if (cause instanceof ChunkUploadError) {
        if (cause.aborted) {
          setError('已取消上传。');
          setFailedRetry(null);
        } else {
          setError(friendlyDiscoveryError(cause.code));
          setFailedRetry({
            file,
            ext,
            uploadId: cause.uploadId,
            offset: cause.offset,
          });
        }
      } else {
        setError(friendlyDiscoveryError(cause));
        setFailedRetry({ file, ext, offset: 0 });
      }
      setProgress(null);
    } finally {
      abortRef.current = null;
      lockRef.current = false;
      setUploading(false);
      onBusyChange?.(false);
    }
  }, [onAspectDetected, onBusyChange, onDurationDetected, onUploaded]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || lockRef.current) return;
    const ext = normalizeAssetExt(file.name, file.type);
    if (!ext || !allowedExts.includes(ext)) {
      setError(`文件格式不支持，请选择 ${allowedExts.map(e => `.${e}`).join(' / ')} 文件。`);
      return;
    }
    const maxBytes = ASSET_MAX_BYTES[ext];
    if (file.size < 16 || file.size > maxBytes) {
      setError(`文件大小需在 16 B 至 ${formatBytes(maxBytes)} 之间（当前 ${formatBytes(file.size)}）。`);
      return;
    }
    void startUpload(file, ext);
  }

  return (
    <div className="dm-upload-slot">
      <div className="dm-upload-head">
        <span className="dm-upload-label">{label}</span>
        <div className="dm-upload-controls">
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            className="dm-sr-file"
            disabled={disabled || uploading}
            onChange={handleFileChange}
          />
          <button
            type="button"
            className="dm-mini-btn"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? '上传中…' : currentValue ? '替换上传文件' : '选择文件上传'}
          </button>
          {uploading ? (
            <button
              type="button"
              className="dm-mini-btn danger-soft"
              onClick={() => abortRef.current?.abort()}
            >
              取消上传
            </button>
          ) : null}
          {currentValue && !uploading && onValueChange ? (
            <button
              type="button"
              className="dm-mini-btn"
              disabled={disabled}
              onClick={() => onValueChange('')}
            >
              清空
            </button>
          ) : null}
        </div>
      </div>

      {allowHttpsUrl && onValueChange ? (
        <input
          type="text"
          value={currentValue ?? ''}
          disabled={disabled || uploading}
          placeholder="已上传自动生成 asset:... 引用，或直接粘贴 https:// 图片地址"
          onChange={e => onValueChange(e.target.value)}
        />
      ) : currentValue ? (
        <div className="dm-asset-chip mono">{currentValue}</div>
      ) : null}

      {hint ? <small className="muted">{hint}</small> : null}

      {uploading && progress ? (
        <div className="dm-upload-progress" role="status" aria-live="polite">
          <div className="dm-progress-meta">
            <span>正在分片上传：{fileName}</span>
            <span className="dm-nums">
              {formatBytes(progress.uploadedBytes)} / {formatBytes(progress.totalBytes)} · {progress.percent.toFixed(1)}% · 分片 {progress.chunkIndex}/{progress.totalChunks}
            </span>
          </div>
          <div className="dm-progress-track">
            <div className="dm-progress-fill" style={{ width: `${progress.percent}%` }} />
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="notice error dm-upload-error" role="alert">
          <span>{error}</span>
          {failedRetry && !uploading ? (
            <div className="dm-upload-retry-actions">
              {failedRetry.uploadId && failedRetry.offset > 0 ? (
                <button
                  type="button"
                  className="dm-mini-btn"
                  disabled={disabled}
                  onClick={() => void startUpload(failedRetry.file, failedRetry.ext, failedRetry.uploadId, failedRetry.offset)}
                >
                  继续重试（自 {formatBytes(failedRetry.offset)}）
                </button>
              ) : null}
              <button
                type="button"
                className="dm-mini-btn"
                disabled={disabled}
                onClick={() => void startUpload(failedRetry.file, failedRetry.ext)}
              >
                从头重新上传
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Dedicated Dialogue / Close-Reading `lines` JSON import panel.
 */
function LinesJsonImporter({
  kind,
  itemDuration,
  existingLines,
  disabled,
  onApplyLines,
  onApplyMetadata,
  onMergeReadingsZh,
}: {
  kind: 'listen' | 'read';
  itemDuration?: number;
  existingLines: DiscoveryLine[];
  disabled: boolean;
  onApplyLines: (lines: DiscoveryLine[], metadata?: LinesImportMetadata) => void;
  onApplyMetadata: (metadata: LinesImportMetadata) => void;
  onMergeReadingsZh: (zhBlocks: string[], metadata?: LinesImportMetadata) => void;
}) {
  const [rawText, setRawText] = useState('');
  const [applyMeta, setApplyMeta] = useState(true);
  const [result, setResult] = useState<LinesImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleValidate(text: string) {
    setRawText(text);
    if (!text.trim()) {
      setResult(null);
      return;
    }
    setResult(parseLinesJsonImport(text, itemDuration));
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => handleValidate(String(reader.result ?? ''));
    reader.readAsText(file, 'utf-8');
  }

  function exportCurrentJson() {
    const blob = new Blob([JSON.stringify(existingLines, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `discovery-${kind}-lines.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="dm-json-importer">
      <div className="dm-json-importer-head">
        <div>
          <strong>{kind === 'listen' ? '对话台词 lines JSON 导入' : '精读段落 lines JSON 导入'}</strong>
          <p className="muted">
            支持标准 <code>Line[]</code> 数组、含 <code>lines</code> 的条目对象，或精读 <code>blocks</code> 结构（提交前按 <code>resource-contract.md</code> 逐行校验）。
          </p>
        </div>
        <div className="dm-inline-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="dm-sr-file"
            disabled={disabled}
            onChange={handleFile}
          />
          <button type="button" className="dm-mini-btn" disabled={disabled} onClick={() => fileInputRef.current?.click()}>
            选择 JSON 文件
          </button>
          {existingLines.length > 0 ? (
            <button type="button" className="dm-mini-btn" onClick={exportCurrentJson}>
              导出当前 lines
            </button>
          ) : null}
        </div>
      </div>

      <textarea
        rows={7}
        className="dm-json-textarea mono"
        disabled={disabled}
        value={rawText}
        onChange={e => handleValidate(e.target.value)}
        placeholder={kind === 'listen'
          ? '[\n  { "en": "Concord Tower, ...", "zh": "康科德塔台，...", "who": "飞行学员", "role": "crew", "start": 2.35, "end": 8.98 }\n]'
          : '[\n  { "en": "Since the first A320...", "zh": "自首架 A320...", "group": 1, "heading": "INTRODUCTION", "start": 0, "end": 7.03 }\n]'}
      />

      {result ? (
        <div className="dm-import-report">
          {result.warnings.map((w, idx) => (
            <p key={idx} className="notice dm-notice-warn">{w}</p>
          ))}

          {result.ok ? (
            <div className="notice success dm-import-ok">
              <div>
                <strong>校验通过 · 共 {result.lines.length} 条</strong>
                <span className="muted dm-nums">
                  {' '}· 时间跨度 {formatTimestamp(result.lines[0]?.start ?? 0)} – {formatTimestamp(result.lines[result.lines.length - 1]?.end ?? 0)}
                  {result.metadata ? ' · 含可同步元信息' : ''}
                </span>
              </div>
              <div className="dm-inline-actions">
                {result.metadata ? (
                  <label className="dm-checkbox-inline">
                    <input type="checkbox" checked={applyMeta} onChange={e => setApplyMeta(e.target.checked)} />
                    同步填充标题/简介/出处
                  </label>
                ) : null}
                <button
                  type="button"
                  className="primary dm-compact-primary"
                  disabled={disabled}
                  onClick={() => {
                    onApplyLines(result.lines, applyMeta ? result.metadata : undefined);
                    setRawText('');
                    setResult(null);
                  }}
                >
                  应用到当前条目（替换 {existingLines.length} 条）
                </button>
              </div>
            </div>
          ) : (
            <div className="notice error dm-import-errors" role="alert">
              <strong>发现 {result.errors.length} 处校验问题（已阻止写入无效数据）：</strong>
              <ul className="dm-error-list">
                {result.errors.slice(0, 30).map((err, idx) => (
                  <li key={`${err.path}-${idx}`}>{err.message}</li>
                ))}
                {result.errors.length > 30 ? (
                  <li>… 其余 {result.errors.length - 30} 处问题请修正后重新校验</li>
                ) : null}
              </ul>
              {result.format === 'readings-blocks' && (result.metadata || (result.readingsZhBlocks && existingLines.length > 0)) ? (
                <div className="dm-inline-actions dm-import-fallback-actions">
                  {result.metadata ? (
                    <button
                      type="button"
                      className="dm-mini-btn"
                      disabled={disabled}
                      onClick={() => onApplyMetadata(result.metadata!)}
                    >
                      仅导入标题 / 简介 / 出处
                    </button>
                  ) : null}
                  {result.readingsZhBlocks && result.readingsZhBlocks.length > 0 && existingLines.length > 0 ? (
                    <button
                      type="button"
                      className="dm-mini-btn"
                      disabled={disabled}
                      onClick={() => onMergeReadingsZh(result.readingsZhBlocks!, applyMeta ? result.metadata : undefined)}
                    >
                      按顺序合并 {Math.min(result.readingsZhBlocks.length, existingLines.length)} 条中文译文到已有段落
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Isolated Admin Preview Sandbox matching DESIGN_SYSTEM.md V4 visual tokens:
 * pure #ffffff canvas, #f5f5f7 flat cards, #007aff accent, zero <audio>/<video> preload on home view.
 */
function DiscoveryHomePreview({
  sections,
  viewport,
  selectedSectionId,
  onSelectSection,
  onManageSection,
  onInspectItem,
}: {
  sections: DiscoverySection[];
  viewport: 'mobile' | 'desktop';
  selectedSectionId?: string;
  onSelectSection: (sectionId: string) => void;
  onManageSection: (sectionId: string) => void;
  onInspectItem: (section: DiscoverySection, item: DiscoveryItem) => void;
}) {
  const visible = sections.filter(s => !s.hidden);
  return (
    <div className={`dm-preview-stage ${viewport}`}>
      <div className={`dm-preview-sandbox ${viewport}`}>
        <div className="dm-pv-topbar">
          <h3 className="dm-pv-page-title">发现</h3>
          <span className="dm-pv-chip">{viewport === 'mobile' ? '手机 390px' : '宽屏 1280px'}</span>
        </div>

        {visible.length === 0 ? (
          <div className="dm-pv-empty">当前没有显示中的栏目。请在左侧新增或上架栏目。</div>
        ) : (
          visible.map(section => {
            const visibleItems = section.items.filter(i => !i.hidden);
            const active = section.id === selectedSectionId;
            return (
              <div
                key={section.id}
                className={`dm-pv-section${active ? ' active' : ''}`}
                onClick={() => onSelectSection(section.id)}
              >
                <div className="dm-pv-sec-head">
                  <div className="dm-pv-sec-title-wrap">
                    <span className="dm-pv-sec-title">{section.title}</span>
                    <span className="dm-pv-chevron" aria-hidden="true">›</span>
                    <span className="dm-pv-count dm-nums">
                      共 {visibleItems.length} {KIND_META[section.kind].itemUnit}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="dm-pv-manage-btn"
                    onClick={e => {
                      e.stopPropagation();
                      onManageSection(section.id);
                    }}
                  >
                    进入管理 ›
                  </button>
                </div>

                {visibleItems.length === 0 ? (
                  <div className="dm-pv-sec-empty">
                    {section.source
                      ? `动态接入既有接口（${section.source}），当前手工条目 0 条`
                      : '栏内暂无显示中的条目'}
                  </div>
                ) : section.kind === 'promo' ? (
                  <div className={`dm-pv-promo-grid ${viewport}`}>
                    {visibleItems.map(item => (
                      <button
                        type="button"
                        key={item.id}
                        className="dm-pv-promo-card"
                        onClick={e => {
                          e.stopPropagation();
                          onInspectItem(section, item);
                        }}
                      >
                        <div className="dm-pv-promo-media">
                          <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} />
                          <div className="dm-pv-promo-scrim">
                            <strong>{item.title}</strong>
                            {item.subtitle ? <span>{item.subtitle}</span> : null}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : section.kind === 'read' || section.kind === 'article' ? (
                  <div className={`dm-pv-card-rail ${viewport}`}>
                    {visibleItems.map(item => (
                      <button
                        type="button"
                        key={item.id}
                        className="dm-pv-card v3"
                        onClick={e => {
                          e.stopPropagation();
                          onInspectItem(section, item);
                        }}
                      >
                        <div className="dm-pv-cover-16x9">
                          <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} />
                        </div>
                        <div className="dm-pv-v3-body">
                          <strong>{item.title}</strong>
                          {item.intro ? <p>{item.intro}</p> : item.subtitle ? <p>{item.subtitle}</p> : null}
                          <span className="dm-pv-meta dm-nums">
                            {item.source || KIND_META[section.kind].shortLabel}
                            {item.duration !== undefined ? ` · ${formatDuration(item.duration)}` : ''}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className={`dm-pv-card-rail ${viewport}`}>
                    {visibleItems.map(item => (
                      <button
                        type="button"
                        key={item.id}
                        className="dm-pv-card media"
                        onClick={e => {
                          e.stopPropagation();
                          onInspectItem(section, item);
                        }}
                      >
                        <div className="dm-pv-cover-16x9">
                          <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} />
                          {item.duration !== undefined ? (
                            <span className="dm-pv-dur-pill dm-nums">{formatDuration(item.duration)}</span>
                          ) : null}
                        </div>
                        <div className="dm-pv-media-body">
                          <strong>{item.title}</strong>
                          <span className="dm-pv-meta">
                            {item.subtitle || item.intro || KIND_META[section.kind].shortLabel}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}

        {viewport === 'mobile' ? (
          <div className="dm-pv-dock" aria-hidden="true">
            <span>题库</span>
            <span>工具</span>
            <span className="active">发现</span>
            <span>我的</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function DiscoveryItemPreview({
  section,
  item,
  viewport,
  mode,
}: {
  section: DiscoverySection;
  item: DiscoveryItem;
  viewport: 'mobile' | 'desktop';
  mode: 'detail' | 'card';
}) {
  const [showZh, setShowZh] = useState(section.kind === 'listen');
  if (mode === 'card') {
    return (
      <div className={`dm-preview-sandbox item-card-preview ${viewport}`}>
        <div className="dm-pv-single-card-wrap">
          {section.kind === 'promo' ? (
            <div className="dm-pv-promo-card static">
              <div className="dm-pv-promo-media">
                <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} />
                <div className="dm-pv-promo-scrim">
                  <strong>{item.title || '未命名活动'}</strong>
                  {item.subtitle ? <span>{item.subtitle}</span> : null}
                </div>
              </div>
            </div>
          ) : section.kind === 'read' || section.kind === 'article' ? (
            <div className="dm-pv-card v3 static">
              <div className="dm-pv-cover-16x9">
                <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} />
              </div>
              <div className="dm-pv-v3-body">
                <strong>{item.title || '未命名文章'}</strong>
                {item.intro ? <p>{item.intro}</p> : item.subtitle ? <p>{item.subtitle}</p> : null}
                <span className="dm-pv-meta dm-nums">
                  {item.source || KIND_META[section.kind].shortLabel}
                  {item.duration !== undefined ? ` · ${formatDuration(item.duration)}` : ''}
                </span>
              </div>
            </div>
          ) : (
            <div className="dm-pv-card media static">
              <div className="dm-pv-cover-16x9">
                <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} />
                {item.duration !== undefined ? (
                  <span className="dm-pv-dur-pill dm-nums">{formatDuration(item.duration)}</span>
                ) : null}
              </div>
              <div className="dm-pv-media-body">
                <strong>{item.title || '未命名条目'}</strong>
                <span className="dm-pv-meta">{item.subtitle || item.intro || KIND_META[section.kind].shortLabel}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`dm-preview-sandbox item-detail-preview ${viewport}`}>
      <div className="dm-pv-detail-head">
        <span className="dm-pv-kind-tag">{KIND_META[section.kind].label}</span>
        {item.hidden || section.hidden ? <span className="dm-pv-hidden-tag">已下架（线上不可见）</span> : null}
      </div>
      <h3 className="dm-pv-detail-title">{item.title || '未命名条目'}</h3>
      {item.subtitle ? <p className="dm-pv-detail-sub">{item.subtitle}</p> : null}
      {item.source && section.kind !== 'listen' ? <p className="dm-pv-detail-source">{item.source}</p> : null}
      {item.intro ? <p className="dm-pv-detail-intro">{item.intro}</p> : null}

      {item.cover ? (
        <div className="dm-pv-cover-16x9 detail">
          <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} />
        </div>
      ) : null}

      {section.kind === 'video' && item.media ? (
        <div className="dm-pv-dark-stage">
          <DiscoveryAssetPreview value={item.media} kind="video" />
        </div>
      ) : null}

      {(section.kind === 'listen' || section.kind === 'read') && item.media ? (
        <div className="dm-pv-audio-box">
          <DiscoveryAssetPreview value={item.media} kind="audio" />
        </div>
      ) : null}

      {item.href ? (
        <div className="dm-pv-href-box">
          <span>目标链接</span>
          <code className="mono">{item.href}</code>
        </div>
      ) : null}

      {section.kind === 'article' && item.body ? (
        <div className="dm-pv-article-body">
          {item.body.split(/\n{2,}/).map((para, idx) => (
            <p key={idx}>{para}</p>
          ))}
        </div>
      ) : null}

      {(section.kind === 'listen' || section.kind === 'read') && (item.lines?.length ?? 0) > 0 ? (
        <div className="dm-pv-lines-wrap">
          <div className="dm-pv-lines-bar">
            <strong className="dm-nums">共 {item.lines?.length ?? 0} 条{section.kind === 'listen' ? '通话轮次' : '精读段落'}</strong>
            <button type="button" className="dm-mini-btn" onClick={() => setShowZh(v => !v)}>
              {showZh ? '收起译文' : '展开译文'}
            </button>
          </div>
          <div className="dm-pv-lines-list">
            {(item.lines ?? []).slice(0, 60).map((line, idx) => (
              <div key={idx} className="dm-pv-line-card">
                {line.heading ? <h4 className="dm-pv-line-heading">{line.heading}</h4> : null}
                <div className="dm-pv-line-meta">
                  {line.role ? (
                    <span className={`dm-role-pill ${line.role}`}>{ROLE_LABELS[line.role]}</span>
                  ) : null}
                  {line.who ? <span className="dm-pv-who">{line.who}</span> : null}
                  {line.group !== undefined ? <span className="dm-pv-group dm-nums">段 {line.group}</span> : null}
                  <span className="dm-pv-time dm-nums">
                    {formatTimestamp(line.start)} – {formatTimestamp(line.end)}
                  </span>
                </div>
                {line.image ? (
                  <figure className="dm-pv-figure">
                    <DiscoveryAssetPreview value={line.image} kind="image" alt={line.caption || '精读插图'} />
                    {line.caption ? <figcaption>{line.caption}</figcaption> : null}
                  </figure>
                ) : null}
                <p className="dm-pv-line-en">{line.en}</p>
                {showZh && line.zh ? <p className="dm-pv-line-zh">{line.zh}</p> : null}
              </div>
            ))}
            {(item.lines?.length ?? 0) > 60 ? (
              <p className="muted">预览仅展示前 60 条，完整共 {item.lines?.length} 条。</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ============================================================================
 * 4. Main Production Component: export function DiscoveryManager()
 * ========================================================================== */

type ConfirmAction =
  | { kind: 'delete-section'; sectionId: string; title: string; itemCount: number }
  | { kind: 'delete-item'; sectionId: string; itemId: string; title: string }
  | { kind: 'reload-discard' }
  | { kind: 'restore-version'; version: string; publishedAt: string };

export function DiscoveryManager({onDirtyChange}:{onDirtyChange?:(value:boolean)=>void}={}) {
  const [serverState, setServerState] = useState<DiscoveryAdminState | null>(null);
  const [publishedCatalog, setPublishedCatalog] = useState<DiscoveryPublishedResponse | null>(null);
  const [sections, setSections] = useState<DiscoverySection[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState<{ code: string; message: string } | null>(null);

  // Navigation & View state
  const [view, setView] = useState<'overview' | 'section'>('overview');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [showHiddenSections, setShowHiddenSections] = useState(true);
  const [itemSearch, setItemSearch] = useState('');
  const [itemFilter, setItemFilter] = useState<'all' | 'visible' | 'hidden' | 'draft'>('all');
  const [previewViewport, setPreviewViewport] = useState<'mobile' | 'desktop'>('mobile');
  const [itemPreviewMode, setItemPreviewMode] = useState<'detail' | 'card'>('detail');
  const [sectionTab, setSectionTab] = useState<'edit' | 'preview'>('edit');
  const [showRightPreview, setShowRightPreview] = useState(true);
  const [showJsonImport, setShowJsonImport] = useState(false);

  // Server preview verification state
  const [previewMode, setPreviewMode] = useState<'live' | 'verified'>('live');
  const [verifiedPreview, setVerifiedPreview] = useState<DiscoverySection[] | null>(null);
  const [previewInspectItem, setPreviewInspectItem] = useState<{ section: DiscoverySection; item: DiscoveryItem } | null>(null);

  // Dialog states
  const [sectionDialog, setSectionDialog] = useState<{
    mode: 'create' | 'edit';
    editingId?: string;
    id: string;
    title: string;
    kind: DiscoveryKind;
    source: '' | DiscoverySectionSource;
    hidden: boolean;
  } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publishDialog, setPublishDialog] = useState<{
    checking: boolean;
    verifiedSections: DiscoverySection[] | null;
    verifyError: string;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const inFlightRef = useRef(false);

  // Dirty detection against last loaded/saved server sections
  const sanitizedDraft = useMemo(() => sanitizeSectionsForApi(sections), [sections]);
  const sanitizedServer = useMemo(
    () => (serverState ? sanitizeSectionsForApi(serverState.sections) : []),
    [serverState],
  );
  const isDirty = useMemo(
    () => Boolean(serverState) && JSON.stringify(sanitizedDraft) !== JSON.stringify(sanitizedServer),
    [serverState, sanitizedDraft, sanitizedServer],
  );

  // Published lookup maps & diff
  const publishedItemMap = useMemo(() => {
    const map = new Map<string, DiscoveryItem>();
    for (const sec of publishedCatalog?.sections ?? []) {
      for (const item of sec.items) map.set(item.id, item);
    }
    return map;
  }, [publishedCatalog]);

  const diffSummary = useMemo(
    () => computeDraftDiff(publishedCatalog?.sections ?? [], sections),
    [publishedCatalog, sections],
  );

  const draftIssues = useMemo(() => validateCatalogForDraft(sections), [sections]);
  const publishIssues = useMemo(() => validateCatalogForPublish(sections), [sections]);

  useEffect(()=>{onDirtyChange?.(isDirty);},[isDirty,onDirtyChange]);
  // Warn before closing tab if unsaved changes exist
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // Auto-dismiss transient success notice
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [state, published] = await Promise.all([
        opsApi<DiscoveryAdminState>('/v1/admin/discovery'),
        opsApi<DiscoveryPublishedResponse>('/v1/admin/discovery/published'),
      ]);
      setServerState(state);
      setPublishedCatalog(published);
      setSections(structuredClone(state.sections));
      setConflict(null);
      setVerifiedPreview(null);
      setPreviewMode('live');
      setSelectedSectionId(prev => (state.sections.some(s => s.id === prev) ? prev : (state.sections[0]?.id ?? '')));
    } catch (cause) {
      setError(friendlyDiscoveryError(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedSection = useMemo(
    () => sections.find(s => s.id === selectedSectionId),
    [sections, selectedSectionId],
  );

  const selectedItem = useMemo(
    () => selectedSection?.items.find(i => i.id === selectedItemId),
    [selectedSection, selectedItemId],
  );

  // Keep selectedItemId valid when switching sections
  useEffect(() => {
    if (!selectedSection) {
      setSelectedItemId('');
      return;
    }
    if (!selectedSection.items.some(i => i.id === selectedItemId)) {
      setSelectedItemId(selectedSection.items[0]?.id ?? '');
    }
  }, [selectedSection, selectedItemId]);

  const allExistingIds = useMemo(() => {
    const set = new Set<string>();
    for (const sec of sections) {
      set.add(sec.id);
      for (const item of sec.items) set.add(item.id);
    }
    return set;
  }, [sections]);

  const isLocked = busy || loading || uploadingCount > 0;

  const trackUploadBusy = useCallback((isUploading: boolean) => {
    setUploadingCount(c => Math.max(0, c + (isUploading ? 1 : -1)));
  }, []);

  /* ---- Draft Mutations ---- */

  function mutateSections(updater: (prev: DiscoverySection[]) => DiscoverySection[]) {
    setSections(prev => updater(prev));
    setVerifiedPreview(null);
    setPreviewMode('live');
    setError('');
  }

  function updateSection(sectionId: string, patch: Partial<DiscoverySection>) {
    mutateSections(prev => prev.map(sec => (sec.id === sectionId ? { ...sec, ...patch } : sec)));
  }

  function updateItem(sectionId: string, itemId: string, updater: (item: DiscoveryItem) => DiscoveryItem) {
    mutateSections(prev => prev.map(sec => (
      sec.id === sectionId
        ? { ...sec, items: sec.items.map(it => (it.id === itemId ? updater(it) : it)) }
        : sec
    )));
  }

  function openCreateSectionDialog() {
    setSectionDialog({
      mode: 'create',
      id: '',
      title: '',
      kind: 'video',
      source: '',
      hidden: false,
    });
  }

  function openEditSectionDialog(sec: DiscoverySection) {
    setSectionDialog({
      mode: 'edit',
      editingId: sec.id,
      id: sec.id,
      title: sec.title,
      kind: sec.kind,
      source: sec.source ?? '',
      hidden: Boolean(sec.hidden),
    });
  }

  function submitSectionDialog(event: FormEvent) {
    event.preventDefault();
    if (!sectionDialog) return;
    const title = sectionDialog.title.trim();
    if (!title || title.length > 100) {
      setError('栏目名称必填且不超过 100 字。');
      return;
    }
    const existingWithoutSelf = new Set(allExistingIds);
    if (sectionDialog.editingId) existingWithoutSelf.delete(sectionDialog.editingId);

    const id = sectionDialog.id.trim()
      ? sectionDialog.id.trim().toLowerCase()
      : slugifyDiscoveryId(title, sectionDialog.kind, existingWithoutSelf);

    if (!DISCOVERY_ID_RE.test(id)) {
      setError('栏目 ID 仅允许小写字母、数字和连字符，以字母或数字开头，最长 64 字符。');
      return;
    }
    if (existingWithoutSelf.has(id)) {
      setError(`ID "${id}" 已被其他栏目或条目占用，请更换。`);
      return;
    }

    const source: DiscoverySectionSource | undefined =
      sectionDialog.kind === 'opi' && sectionDialog.source === 'hotspots'
        ? 'hotspots'
        : sectionDialog.kind === 'article' && sectionDialog.source === 'resources'
          ? 'resources'
          : undefined;

    if (sectionDialog.mode === 'create') {
      const created: DiscoverySection = {
        id,
        title,
        kind: sectionDialog.kind,
        ...(source ? { source } : {}),
        items: [],
        ...(sectionDialog.hidden ? { hidden: true } : {}),
      };
      mutateSections(prev => [...prev, created]);
      setSelectedSectionId(id);
      setNotice(`已新增栏目「${title}」（暂存本地草稿，记得点击「保存草稿」）。`);
    } else if (sectionDialog.editingId) {
      mutateSections(prev => prev.map(sec => {
        if (sec.id !== sectionDialog.editingId) return sec;
        const nextKind = sec.items.length > 0 ? sec.kind : sectionDialog.kind;
        const nextSource = nextKind === 'opi' && sectionDialog.source === 'hotspots'
          ? 'hotspots'
          : nextKind === 'article' && sectionDialog.source === 'resources'
            ? 'resources'
            : undefined;
        return {
          ...sec,
          id,
          title,
          kind: nextKind,
          source: nextSource,
          hidden: sectionDialog.hidden || undefined,
        };
      }));
      if (selectedSectionId === sectionDialog.editingId) setSelectedSectionId(id);
      setNotice(`已更新栏目「${title}」设置。`);
    }
    setSectionDialog(null);
  }

  function createItemInSection(sec: DiscoverySection) {
    const newId = slugifyDiscoveryId(`${sec.kind}-item`, sec.kind, allExistingIds);
    const created: DiscoveryItem = {
      id: newId,
      kind: sec.kind,
      title: `新建${KIND_META[sec.kind].shortLabel}`,
      hidden: false,
      ...(sec.kind === 'listen' || sec.kind === 'read' ? { lines: [] } : {}),
    };
    mutateSections(prev => prev.map(s => (s.id === sec.id ? { ...s, items: [created, ...s.items] } : s)));
    setSelectedSectionId(sec.id);
    setSelectedItemId(newId);
    setView('section');
    setSectionTab('edit');
    setShowJsonImport(false);
  }

  function executeConfirmedAction() {
    if (!confirmAction) return;
    if (confirmAction.kind === 'delete-section') {
      const targetId = confirmAction.sectionId;
      mutateSections(prev => prev.filter(s => s.id !== targetId));
      if (selectedSectionId === targetId) {
        const remaining = sections.filter(s => s.id !== targetId);
        setSelectedSectionId(remaining[0]?.id ?? '');
        setView('overview');
      }
      setNotice(`已从草稿中删除栏目「${confirmAction.title}」（正式发布前不影响线上）。`);
      setConfirmAction(null);
      return;
    }
    if (confirmAction.kind === 'delete-item') {
      const { sectionId, itemId, title } = confirmAction;
      mutateSections(prev => prev.map(s => (
        s.id === sectionId ? { ...s, items: s.items.filter(it => it.id !== itemId) } : s
      )));
      setNotice(`已从草稿中删除条目「${title}」（正式发布前不影响线上）。`);
      setConfirmAction(null);
      return;
    }
    if (confirmAction.kind === 'reload-discard') {
      setConfirmAction(null);
      void loadAll();
      return;
    }
    if (confirmAction.kind === 'restore-version') {
      const targetVersion = confirmAction.version;
      setConfirmAction(null);
      void handleRestoreVersion(targetVersion);
    }
  }

  /* ---- Server API Operations (with In-Flight Lock & Conflict Detection) ---- */

  async function handleSaveDraft(): Promise<DiscoveryAdminState | null> {
    if (inFlightRef.current || !serverState || uploadingCount > 0) return null;
    if (draftIssues.length > 0) {
      setError(`草稿存在 ${draftIssues.length} 处格式问题：${draftIssues[0]?.message ?? ''}`);
      return null;
    }
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = await opsApi<DiscoveryAdminState>('/v1/admin/discovery/draft', {
        method: 'POST',
        body: JSON.stringify({
          baseVersion: serverState.version,
          sections: sanitizedDraft,
        }),
      });
      setServerState(saved);
      setSections(structuredClone(saved.sections));
      setConflict(null);
      setNotice(`草稿已保存（版本 ${shortVersion(saved.version)}），不影响线上与旧版 App。`);
      return saved;
    } catch (cause) {
      if (isConflictError(cause)) {
        const code = extractErrorCode(cause);
        setConflict({ code, message: friendlyDiscoveryError(code) });
      } else {
        setError(friendlyDiscoveryError(cause));
      }
      return null;
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  async function handleServerPreview() {
    if (inFlightRef.current || uploadingCount > 0) return;
    if (publishIssues.length > 0) {
      setError(`预览前校验发现 ${publishIssues.length} 处问题：${publishIssues[0]?.message ?? ''}`);
      return;
    }
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await opsApi<DiscoveryPreviewResponse>('/v1/admin/discovery/preview', {
        method: 'POST',
        body: JSON.stringify({ sections: sanitizedDraft }),
      });
      setVerifiedPreview(res.sections);
      setPreviewMode('verified');
      setView('overview');
      const totalItems = res.sections.reduce((acc, s) => acc + s.items.length, 0);
      setNotice(`服务端核验预览通过：共 ${res.sections.length} 个可见栏目、${totalItems} 条内容，全部引用素材完整可用。`);
    } catch (cause) {
      setError(friendlyDiscoveryError(cause));
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  async function openPublishModal() {
    if (inFlightRef.current || !serverState || uploadingCount > 0) return;
    if (publishIssues.length > 0) {
      setPublishDialog({
        checking: false,
        verifiedSections: null,
        verifyError: publishIssues.slice(0, 5).map(i => i.message).join('；'),
      });
      return;
    }
    setPublishDialog({ checking: true, verifiedSections: null, verifyError: '' });
    try {
      const res = await opsApi<DiscoveryPreviewResponse>('/v1/admin/discovery/preview', {
        method: 'POST',
        body: JSON.stringify({ sections: sanitizedDraft }),
      });
      setVerifiedPreview(res.sections);
      setPublishDialog({ checking: false, verifiedSections: res.sections, verifyError: '' });
    } catch (cause) {
      setPublishDialog({
        checking: false,
        verifiedSections: null,
        verifyError: friendlyDiscoveryError(cause),
      });
    }
  }

  async function handleConfirmPublish() {
    if (inFlightRef.current || !serverState || uploadingCount > 0) return;
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      let currentBaseVersion = serverState.version;
      if (isDirty) {
        const saved = await opsApi<DiscoveryAdminState>('/v1/admin/discovery/draft', {
          method: 'POST',
          body: JSON.stringify({
            baseVersion: currentBaseVersion,
            sections: sanitizedDraft,
          }),
        });
        setServerState(saved);
        currentBaseVersion = saved.version;
      }
      const published = await opsApi<DiscoveryAdminState>('/v1/admin/discovery/publish', {
        method: 'POST',
        body: JSON.stringify({ baseVersion: currentBaseVersion }),
      });
      const livePublished = await opsApi<DiscoveryPublishedResponse>('/v1/admin/discovery/published');
      setServerState(published);
      setPublishedCatalog(livePublished);
      setSections(structuredClone(published.sections));
      setVerifiedPreview(livePublished.sections);
      setConflict(null);
      setPublishDialog(null);
      setNotice(`已正式发布至版本 ${shortVersion(published.publishedVersion)}！新版客户端下次进入发现页或手动刷新时获取最新内容。`);
    } catch (cause) {
      if (isConflictError(cause)) {
        const code = extractErrorCode(cause);
        setConflict({ code, message: friendlyDiscoveryError(code) });
        setPublishDialog(null);
      } else {
        setPublishDialog(prev => (prev ? { ...prev, verifyError: friendlyDiscoveryError(cause) } : prev));
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  async function handleRestoreVersion(targetVersion: string) {
    if (inFlightRef.current || !serverState || uploadingCount > 0) return;
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      const restored = await opsApi<DiscoveryAdminState>('/v1/admin/discovery/restore', {
        method: 'POST',
        body: JSON.stringify({
          baseVersion: serverState.version,
          version: targetVersion,
        }),
      });
      setServerState(restored);
      setSections(structuredClone(restored.sections));
      setVerifiedPreview(null);
      setPreviewMode('live');
      setConflict(null);
      setHistoryOpen(false);
      setSelectedSectionId(restored.sections[0]?.id ?? '');
      setView('overview');
      setNotice(`已将历史版本 ${shortVersion(targetVersion)} 恢复为当前草稿（线上版本尚未改变）；核对预览后点击「正式发布」即可上线。`);
    } catch (cause) {
      if (isConflictError(cause)) {
        const code = extractErrorCode(cause);
        setConflict({ code, message: friendlyDiscoveryError(code) });
        setHistoryOpen(false);
      } else {
        setError(friendlyDiscoveryError(cause));
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  function downloadDraftBackup() {
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), baseVersion: serverState?.version, sections: sanitizedDraft }, null, 2)],
      { type: 'application/json;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `discovery-draft-backup-${Date.now()}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---- Initial Loading / Fatal Error States ---- */

  if (loading && !serverState) {
    return (
      <section className="dm-page" aria-busy="true">
        <div className="dm-header">
          <div>
            <h1>发现页管理</h1>
            <p className="muted">正在读取发现页栏目与线上发布状态…</p>
          </div>
        </div>
      </section>
    );
  }

  if (!serverState) {
    return (
      <section className="dm-page">
        <div className="dm-header">
          <div>
            <h1>发现页管理</h1>
            <p className="muted">管理新版发现页轮播与动态栏目。</p>
          </div>
        </div>
        <p role="alert" className="notice error">{error || '发现页数据暂时不可用，请重试。'}</p>
        <button type="button" className="primary" onClick={() => void loadAll()}>重新读取</button>
      </section>
    );
  }

  /* ---- Derived Counters & Filtered Lists ---- */

  const visibleSectionsList = sections.filter(s => showHiddenSections || !s.hidden);
  const visibleSectionCount = sections.filter(s => !s.hidden).length;
  const hiddenSectionCount = sections.length - visibleSectionCount;
  const activePublishedEntry = serverState.history.find(h => h.version === serverState.publishedVersion);

  const filteredItems = (selectedSection?.items ?? []).filter(item => {
    const q = itemSearch.trim().toLowerCase();
    if (q && !`${item.title} ${item.subtitle ?? ''} ${item.id}`.toLowerCase().includes(q)) return false;
    const status = selectedSection ? getItemOnlineStatus(item, selectedSection, publishedItemMap).kind : 'draft';
    if (itemFilter === 'visible') return !item.hidden;
    if (itemFilter === 'hidden') return Boolean(item.hidden);
    if (itemFilter === 'draft') return status === 'draft' || status === 'modified';
    return true;
  });

  const selectedItemIssues = selectedSection && selectedItem
    ? [
      ...draftIssues.filter(i => i.itemId === selectedItem.id),
      ...validateItemForPublish(selectedItem, selectedSection.kind, selectedSection.id),
    ]
    : [];

  return (
    <section className="dm-page">
      {/* Top Workbench Header */}
      <div className="dm-header">
        <div className="dm-header-title">
          <div className="dm-title-row">
            <h1>发现页管理</h1>
            <span className={`state-pill ${serverState.publishedVersion ? 'ok' : ''}`}>
              {serverState.publishedVersion
                ? `线上已发布 · ${shortVersion(serverState.publishedVersion)}`
                : '线上尚未发布'}
            </span>
            <span className={`state-pill ${isDirty ? 'hold' : ''}`}>
              {isDirty ? '草稿有未保存修改' : `草稿已同步 · ${shortVersion(serverState.version)}`}
            </span>
          </div>
          <p className="muted">
            管理新版发现页轮播与六类内容栏目。保存草稿与历史恢复均不直接影响线上及旧版 App，核对无误后点击「正式发布」生效。
            {activePublishedEntry ? ` 最近发布：${formatBeijingTime(activePublishedEntry.publishedAt)}。` : ''}
          </p>
        </div>

        <div className="dm-header-actions">
          <button
            type="button"
            disabled={isLocked}
            onClick={() => {
              if (isDirty) setConfirmAction({ kind: 'reload-discard' });
              else void loadAll();
            }}
          >
            刷新
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={() => setHistoryOpen(true)}
          >
            版本历史（<span className="dm-nums">{serverState.history.length}</span>）
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={() => void handleServerPreview()}
          >
            管理员预览校验
          </button>
          <button
            type="button"
            disabled={isLocked || !isDirty}
            onClick={() => void handleSaveDraft()}
          >
            {busy ? '处理中…' : '保存草稿'}
          </button>
          <button
            type="button"
            className="primary"
            disabled={isLocked}
            onClick={() => void openPublishModal()}
          >
            正式发布
          </button>
        </div>
      </div>

      {/* Dedicated Version Conflict Banner (409) */}
      {conflict ? (
        <div className="dm-conflict-banner" role="alert">
          <div className="dm-conflict-text">
            <strong>{conflict.code === 'discovery_writer_busy' ? '写入通道繁忙' : '检测到版本冲突（409）'}</strong>
            <p>{conflict.message}</p>
          </div>
          <div className="dm-inline-actions">
            <button type="button" onClick={downloadDraftBackup}>导出当前草稿备份 JSON</button>
            {conflict.code === 'discovery_writer_busy' ? (
              <button type="button" className="primary" disabled={isLocked} onClick={() => { setConflict(null); void handleSaveDraft(); }}>
                重试保存草稿
              </button>
            ) : (
              <button type="button" className="primary" disabled={isLocked} onClick={() => void loadAll()}>
                拉取最新服务端版本
              </button>
            )}
          </div>
        </div>
      ) : null}

      {notice ? <p role="status" className="notice success">{notice}</p> : null}
      {error ? <p role="alert" className="notice error">{error}</p> : null}
      {uploadingCount > 0 ? (
        <p role="status" className="notice dm-notice-info">
          正在分片上传 {uploadingCount} 个素材文件，上传完成前暂锁定保存、排序与发布操作。
        </p>
      ) : null}

      {/* ====================================================================
       * VIEW A: Home Overview & Section Orchestration
       * ================================================================== */}
      {view === 'overview' ? (
        <div className="dm-overview-grid">
          {/* Left Panel: Section List */}
          <aside className="dm-panel dm-section-pane" aria-label="栏目编排列表">
            <div className="dm-panel-head">
              <div>
                <h2>首页栏目结构</h2>
                <p className="muted dm-nums">
                  共 {sections.length} 栏 · 显示 {visibleSectionCount} · 隐藏 {hiddenSectionCount}
                </p>
              </div>
              <button type="button" className="primary dm-compact-primary" disabled={isLocked} onClick={openCreateSectionDialog}>
                ＋ 新增栏目
              </button>
            </div>

            <div className="dm-pane-toolbar">
              <label className="dm-checkbox-inline">
                <input
                  type="checkbox"
                  checked={showHiddenSections}
                  onChange={e => setShowHiddenSections(e.target.checked)}
                />
                显示已隐藏栏目
              </label>
            </div>

            {visibleSectionsList.length === 0 ? (
              <div className="empty-state">
                <p>暂无栏目。点击「＋ 新增栏目」开始编排发现页。</p>
              </div>
            ) : (
              <div className="dm-section-list">
                {visibleSectionsList.map(sec => {
                  const realIndex = sections.findIndex(s => s.id === sec.id);
                  const visibleItems = sec.items.filter(i => !i.hidden).length;
                  const hiddenItems = sec.items.length - visibleItems;
                  const isSelected = sec.id === selectedSectionId;
                  const kindMeta = KIND_META[sec.kind];
                  const compatBadge = sec.source
                    ? `兼容旧版 · ${sec.source}`
                    : kindMeta.compatibilityLabel;

                  return (
                    <article
                      key={sec.id}
                      className={`dm-section-card${isSelected ? ' selected' : ''}${sec.hidden ? ' is-hidden' : ''}`}
                      onClick={() => setSelectedSectionId(sec.id)}
                      onDoubleClick={() => { setSelectedSectionId(sec.id); setView('section'); }}
                    >
                      <div className="dm-section-card-top">
                        <div className="dm-section-card-title">
                          <strong>{sec.title}</strong>
                          <span className="dm-kind-badge">{kindMeta.shortLabel}</span>
                          <span className={`dm-compat-badge ${sec.source ? 'compat' : 'new'}`}>
                            {compatBadge}
                          </span>
                        </div>
                        <span className={`state-pill ${sec.hidden ? '' : 'ok'}`}>
                          {sec.hidden ? '已隐藏' : '显示中'}
                        </span>
                      </div>

                      <div className="dm-section-card-meta dm-nums">
                        <code className="mono">{sec.id}</code>
                        <span>· {visibleItems} {kindMeta.itemUnit}显示{hiddenItems > 0 ? ` / ${hiddenItems} 隐藏` : ''}</span>
                      </div>

                      {sec.hidden ? (
                        <p className="dm-hidden-note">已隐藏 · 停止在发现页展示，栏内 {sec.items.length} 条内容保留</p>
                      ) : null}

                      <div className="dm-section-card-actions" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          className="dm-mini-btn"
                          disabled={isLocked || realIndex <= 0}
                          aria-label={`上移 ${sec.title}`}
                          onClick={() => mutateSections(prev => moveItem(prev, realIndex, realIndex - 1))}
                        >
                          上移
                        </button>
                        <button
                          type="button"
                          className="dm-mini-btn"
                          disabled={isLocked || realIndex < 0 || realIndex >= sections.length - 1}
                          aria-label={`下移 ${sec.title}`}
                          onClick={() => mutateSections(prev => moveItem(prev, realIndex, realIndex + 1))}
                        >
                          下移
                        </button>
                        <button
                          type="button"
                          className="dm-mini-btn"
                          disabled={isLocked}
                          onClick={() => updateSection(sec.id, { hidden: !sec.hidden || undefined })}
                        >
                          {sec.hidden ? '上架显示' : '下架隐藏'}
                        </button>
                        <button
                          type="button"
                          className="dm-mini-btn"
                          disabled={isLocked}
                          onClick={() => openEditSectionDialog(sec)}
                        >
                          设置
                        </button>
                        <button
                          type="button"
                          className="dm-mini-btn danger-soft"
                          disabled={isLocked}
                          onClick={() => setConfirmAction({
                            kind: 'delete-section',
                            sectionId: sec.id,
                            title: sec.title,
                            itemCount: sec.items.length,
                          })}
                        >
                          删除
                        </button>
                        <button
                          type="button"
                          className="dm-mini-btn primary-soft"
                          onClick={() => {
                            setSelectedSectionId(sec.id);
                            setSelectedItemId(sec.items[0]?.id ?? '');
                            setView('section');
                            setSectionTab('edit');
                          }}
                        >
                          管理条目 ›
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Right Panel: Embedded Admin Home Preview */}
          <div className="dm-panel dm-preview-pane">
            <div className="dm-panel-head dm-preview-head">
              <div>
                <h2>管理员实时预览</h2>
                <p className="muted">
                  {previewMode === 'verified' && verifiedPreview
                    ? '当前显示服务端 POST /v1/admin/discovery/preview 核验后的可见结构。'
                    : '草稿实时结构预览（点击任意板块高亮定位，点「进入管理」维护条目）。'}
                </p>
              </div>
              <div className="dm-preview-controls">
                <div className="dm-segmented" role="group" aria-label="预览画幅">
                  <button
                    type="button"
                    aria-pressed={previewViewport === 'mobile'}
                    onClick={() => setPreviewViewport('mobile')}
                  >
                    手机 390px
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewViewport === 'desktop'}
                    onClick={() => setPreviewViewport('desktop')}
                  >
                    宽屏 1280px
                  </button>
                </div>
                <div className="dm-segmented" role="group" aria-label="预览口径">
                  <button
                    type="button"
                    aria-pressed={previewMode === 'live'}
                    onClick={() => setPreviewMode('live')}
                  >
                    实时草稿
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewMode === 'verified'}
                    disabled={isLocked}
                    onClick={() => {
                      if (verifiedPreview) setPreviewMode('verified');
                      else void handleServerPreview();
                    }}
                  >
                    服务端核验
                  </button>
                </div>
              </div>
            </div>

            <DiscoveryHomePreview
              sections={previewMode === 'verified' && verifiedPreview ? verifiedPreview : sections}
              viewport={previewViewport}
              selectedSectionId={selectedSectionId}
              onSelectSection={id => setSelectedSectionId(id)}
              onManageSection={id => {
                const target = sections.find(s => s.id === id);
                setSelectedSectionId(id);
                setSelectedItemId(target?.items[0]?.id ?? '');
                setView('section');
                setSectionTab('edit');
              }}
              onInspectItem={(section, item) => setPreviewInspectItem({ section, item })}
            />
          </div>
        </div>
      ) : null}

      {/* ====================================================================
       * VIEW B: Section Items Editor & Live Item Preview Workbench
       * ================================================================== */}
      {view === 'section' && selectedSection ? (
        <div className="dm-section-workspace">
          <div className="dm-subbar">
            <div className="dm-subbar-left">
              <button
                type="button"
                className="cw-back dm-back-btn"
                onClick={() => setView('overview')}
              >
                ‹ 返回首页总览
              </button>
              <h2>{selectedSection.title}</h2>
              <span className="dm-kind-badge">{KIND_META[selectedSection.kind].label}</span>
              <span className={`dm-compat-badge ${selectedSection.source ? 'compat' : 'new'}`}>
                {selectedSection.source ? `兼容旧版 · ${selectedSection.source}` : KIND_META[selectedSection.kind].compatibilityLabel}
              </span>
              <span className={`state-pill ${selectedSection.hidden ? '' : 'ok'}`}>
                {selectedSection.hidden ? '栏目已隐藏' : '栏目显示中'}
              </span>
            </div>
            <div className="dm-inline-actions">
              <button
                type="button"
                className="dm-mini-btn dm-toggle-preview-btn"
                onClick={() => setShowRightPreview(v => !v)}
              >
                {showRightPreview ? '收起右侧预览' : '展开右侧预览'}
              </button>
              <button
                type="button"
                className="dm-mini-btn"
                disabled={isLocked}
                onClick={() => openEditSectionDialog(selectedSection)}
              >
                栏目设置
              </button>
              <button
                type="button"
                className="primary dm-compact-primary"
                disabled={isLocked}
                onClick={() => createItemInSection(selectedSection)}
              >
                ＋ 新建条目
              </button>
            </div>
          </div>

          <div className={`dm-editor-grid${showRightPreview ? ' with-preview' : ''}`}>
            {/* Left Column: Section Item List */}
            <aside className="dm-panel dm-item-list-pane" aria-label="栏内条目列表">
              <input
                type="search"
                aria-label="搜索条目"
                placeholder="搜索标题、副标题或 ID…"
                value={itemSearch}
                onChange={e => setItemSearch(e.target.value)}
              />
              <div className="dm-filter-pills" role="group" aria-label="条目状态筛选">
                {([
                  ['all', `全部 ${selectedSection.items.length}`],
                  ['visible', `显示 ${selectedSection.items.filter(i => !i.hidden).length}`],
                  ['hidden', `已下架 ${selectedSection.items.filter(i => i.hidden).length}`],
                  ['draft', `草稿 ${selectedSection.items.filter(i => {
                    const st = getItemOnlineStatus(i, selectedSection, publishedItemMap).kind;
                    return st === 'draft' || st === 'modified';
                  }).length}`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="dm-filter-btn dm-nums"
                    aria-pressed={itemFilter === key}
                    onClick={() => setItemFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredItems.length === 0 ? (
                <div className="empty-state">
                  <p>{selectedSection.items.length === 0 ? '当前栏目还没有条目，点击上方「＋ 新建条目」。' : '没有符合筛选条件的条目。'}</p>
                </div>
              ) : (
                <div className="dm-item-list">
                  {filteredItems.map(item => {
                    const realIdx = selectedSection.items.findIndex(i => i.id === item.id);
                    const status = getItemOnlineStatus(item, selectedSection, publishedItemMap);
                    const hasIssue = validateItemForPublish(item, selectedSection.kind, selectedSection.id).length > 0;
                    const active = item.id === selectedItemId;

                    return (
                      <div
                        key={item.id}
                        className={`dm-item-row${active ? ' selected' : ''}${item.hidden ? ' is-hidden' : ''}`}
                        onClick={() => { setSelectedItemId(item.id); setShowJsonImport(false); }}
                      >
                        <div className="dm-item-thumb">
                          <DiscoveryAssetPreview value={item.cover} kind="image" alt={item.title} compact />
                        </div>
                        <div className="dm-item-row-main">
                          <strong>{item.title || '未命名条目'}</strong>
                          <small className="dm-nums">
                            {item.subtitle || item.id}
                            {item.duration !== undefined ? ` · ${formatDuration(item.duration)}` : ''}
                            {(selectedSection.kind === 'listen' || selectedSection.kind === 'read')
                              ? ` · ${item.lines?.length ?? 0} 句`
                              : ''}
                          </small>
                          <div className="dm-item-row-badges">
                            <span className={`dm-status-tag ${status.kind}`}>{status.label}</span>
                            {hasIssue && !item.hidden ? <span className="dm-status-tag error">待补齐</span> : null}
                          </div>
                        </div>
                        <div className="dm-item-order-btns" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            className="dm-icon-btn"
                            title="上移"
                            aria-label={`上移 ${item.title}`}
                            disabled={isLocked || realIdx <= 0}
                            onClick={() => updateSection(selectedSection.id, {
                              items: moveItem(selectedSection.items, realIdx, realIdx - 1),
                            })}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="dm-icon-btn"
                            title="下移"
                            aria-label={`下移 ${item.title}`}
                            disabled={isLocked || realIdx < 0 || realIdx >= selectedSection.items.length - 1}
                            onClick={() => updateSection(selectedSection.id, {
                              items: moveItem(selectedSection.items, realIdx, realIdx + 1),
                            })}
                          >
                            ↓
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* Center Column: Template-Specific Item Editor */}
            <div className="dm-panel dm-item-editor-pane">
              <div className="dm-narrow-tabs" role="tablist" aria-label="编辑与预览切换">
                <button type="button" role="tab" aria-selected={sectionTab === 'edit'} onClick={() => setSectionTab('edit')}>
                  编辑内容
                </button>
                <button type="button" role="tab" aria-selected={sectionTab === 'preview'} onClick={() => setSectionTab('preview')}>
                  实时预览
                </button>
              </div>

              {!selectedItem ? (
                <div className="empty-state">
                  <p>请在左侧选择一个条目，或点击「＋ 新建条目」。</p>
                </div>
              ) : sectionTab === 'preview' ? (
                <div>
                  <div className="dm-preview-controls dm-inline-bar">
                    <div className="dm-segmented">
                      <button type="button" aria-pressed={itemPreviewMode === 'detail'} onClick={() => setItemPreviewMode('detail')}>详情页</button>
                      <button type="button" aria-pressed={itemPreviewMode === 'card'} onClick={() => setItemPreviewMode('card')}>首页卡片</button>
                    </div>
                    <div className="dm-segmented">
                      <button type="button" aria-pressed={previewViewport === 'mobile'} onClick={() => setPreviewViewport('mobile')}>手机 390px</button>
                      <button type="button" aria-pressed={previewViewport === 'desktop'} onClick={() => setPreviewViewport('desktop')}>宽屏 1280px</button>
                    </div>
                  </div>
                  <DiscoveryItemPreview
                    section={selectedSection}
                    item={selectedItem}
                    viewport={previewViewport}
                    mode={itemPreviewMode}
                  />
                </div>
              ) : (
                <div className="dm-item-form">
                  <div className="dm-editor-head">
                    <div>
                      <div className="dm-title-row">
                        <h3>{selectedItem.title || '未命名条目'}</h3>
                        {(() => {
                          const st = getItemOnlineStatus(selectedItem, selectedSection, publishedItemMap);
                          return <span className={`dm-status-tag ${st.kind}`}>{st.label}</span>;
                        })()}
                      </div>
                      <small className="muted">{KIND_META[selectedSection.kind].description}</small>
                    </div>
                    <div className="dm-inline-actions">
                      <button
                        type="button"
                        className="dm-mini-btn"
                        disabled={isLocked}
                        onClick={() => updateItem(selectedSection.id, selectedItem.id, prev => ({
                          ...prev,
                          hidden: !prev.hidden || undefined,
                        }))}
                      >
                        {selectedItem.hidden ? '上架展示' : '下架隐藏'}
                      </button>
                      <button
                        type="button"
                        className="dm-mini-btn danger-soft"
                        disabled={isLocked}
                        onClick={() => setConfirmAction({
                          kind: 'delete-item',
                          sectionId: selectedSection.id,
                          itemId: selectedItem.id,
                          title: selectedItem.title || selectedItem.id,
                        })}
                      >
                        删除条目
                      </button>
                    </div>
                  </div>

                  {selectedItemIssues.length > 0 ? (
                    <div className="notice error dm-inline-issues" role="alert">
                      <strong>当前条目有 {selectedItemIssues.length} 项发布前需完善（可先保存草稿或下架隐藏）：</strong>
                      <ul className="dm-error-list">
                        {selectedItemIssues.slice(0, 6).map((issue, idx) => (
                          <li key={`${issue.path}-${idx}`}>{issue.message}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {/* Block 1: Basic Metadata */}
                  <div className="dm-form-card">
                    <h4>基础信息</h4>
                    <div className="form-grid">
                      <label>
                        条目稳定 ID（全局唯一，小写英数连字符）
                        <input
                          type="text"
                          className="mono"
                          maxLength={64}
                          disabled={isLocked}
                          value={selectedItem.id}
                          onChange={e => {
                            const nextId = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                            const oldId = selectedItem.id;
                            updateItem(selectedSection.id, oldId, prev => ({ ...prev, id: nextId }));
                            setSelectedItemId(nextId);
                          }}
                        />
                        {!DISCOVERY_ID_RE.test(selectedItem.id) ? (
                          <span className="field-error">需以小写字母或数字开头，仅含小写字母/数字/连字符（最长 64 字符）</span>
                        ) : null}
                      </label>

                      <label>
                        {selectedSection.kind === 'read' ? '中文标题（必填）' : '标题（必填）'}
                        <input
                          type="text"
                          maxLength={300}
                          disabled={isLocked}
                          value={selectedItem.title}
                          onChange={e => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, title: e.target.value }))}
                        />
                      </label>

                      <label>
                        {selectedSection.kind === 'read'
                          ? '英文原标题（subtitle）'
                          : selectedSection.kind === 'listen'
                            ? '地点与航班号（subtitle，如 康科德 · N117TS）'
                            : selectedSection.kind === 'video'
                              ? '编号与场景分类（subtitle，如 第 102 句 · 通信与监视）'
                              : '副标题 / 简短文案（选填）'}
                        <input
                          type="text"
                          maxLength={1000}
                          disabled={isLocked}
                          value={selectedItem.subtitle ?? ''}
                          onChange={e => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, subtitle: e.target.value }))}
                        />
                      </label>

                      {selectedSection.kind !== 'listen' ? (
                        <label>
                          {selectedSection.kind === 'read' ? '作者 / 出处 / 日期（source）' : '出处 / 角标（source，选填）'}
                          <input
                            type="text"
                            maxLength={500}
                            disabled={isLocked}
                            value={selectedItem.source ?? ''}
                            onChange={e => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, source: e.target.value }))}
                          />
                        </label>
                      ) : (
                        <div className="dm-field-note">
                          <strong>出处字段说明</strong>
                          <span className="muted">按内容契约，对话精听仅展示中文标题与「地点与航班号」，不保存 source 字段。</span>
                        </div>
                      )}
                    </div>

                    <label className="dm-field-full">
                      {selectedSection.kind === 'video'
                        ? '英文原句或简介（intro，选填）'
                        : '简介 / 卡片摘要（intro，选填）'}
                      <textarea
                        rows={3}
                        maxLength={2000}
                        disabled={isLocked}
                        value={selectedItem.intro ?? ''}
                        onChange={e => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, intro: e.target.value }))}
                      />
                    </label>
                  </div>

                  {/* Block 2: Cover & Media Assets */}
                  <div className="dm-form-card">
                    <h4>{isLearningKind(selectedSection.kind) ? '封面与音视频素材（分片上传）' : '封面图（选填）'}</h4>
                    <div className="dm-media-grid">
                      <div>
                        <ChunkedUploadSlot
                          label={`16:9 封面图${isLearningKind(selectedSection.kind) ? '（发布必填）' : '（选填）'}`}
                          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                          allowedExts={['jpg', 'png', 'webp']}
                          currentValue={selectedItem.cover}
                          allowHttpsUrl
                          disabled={busy || loading}
                          hint="支持 JPG / PNG / WebP（≤ 12 MB），支持分片上传或粘贴外部 https:// 图片地址；独立替换不影响音视频。"
                          onUploaded={assetRef => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, cover: assetRef }))}
                          onValueChange={val => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, cover: val }))}
                          onBusyChange={trackUploadBusy}
                        />
                        {selectedItem.cover ? (
                          <div className="dm-slot-preview-img">
                            <DiscoveryAssetPreview value={selectedItem.cover} kind="image" alt={selectedItem.title} />
                          </div>
                        ) : null}
                      </div>

                      {isLearningKind(selectedSection.kind) ? (
                        <div>
                          <ChunkedUploadSlot
                            label={selectedSection.kind === 'video' ? '成品视频 MP4（发布必填）' : '完整音频 M4A / MP3（发布必填）'}
                            accept={selectedSection.kind === 'video' ? '.mp4,video/mp4' : '.m4a,.mp3,audio/mp4,audio/mpeg'}
                            allowedExts={selectedSection.kind === 'video' ? ['mp4'] : ['m4a', 'mp3']}
                            currentValue={selectedItem.media}
                            disabled={busy || loading}
                            hint={selectedSection.kind === 'video'
                              ? '仅支持 MP4 成片（≤ 512 MB），字幕与音轨请内置于成片中；上传时自动探测时长。'
                              : '支持 M4A / MP3（≤ 128 MB），大文件自动分片上传（384 KB/片），支持取消与失败重试。'}
                            onUploaded={assetRef => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, media: assetRef }))}
                            onValueChange={val => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, media: val || undefined }))}
                            onDurationDetected={secs => updateItem(selectedSection.id, selectedItem.id, prev => ({
                              ...prev,
                              duration: prev.duration ?? secs,
                            }))}
                            onBusyChange={trackUploadBusy}
                          />

                          <label className="dm-duration-field">
                            时长（秒，tabular-nums）
                            <input
                              type="number"
                              min={0}
                              max={86400}
                              step="0.01"
                              disabled={isLocked}
                              value={selectedItem.duration ?? ''}
                              placeholder="上传音视频后自动探测，也可手动修正"
                              onChange={e => {
                                const raw = e.target.value;
                                updateItem(selectedSection.id, selectedItem.id, prev => ({
                                  ...prev,
                                  duration: raw === '' ? undefined : Number(raw),
                                }));
                              }}
                            />
                            {selectedItem.duration !== undefined ? (
                              <small className="muted dm-nums">格式化显示：{formatDuration(selectedItem.duration)}</small>
                            ) : null}
                          </label>

                          {selectedItem.media ? (
                            <div className="dm-slot-preview-media">
                              <DiscoveryAssetPreview
                                value={selectedItem.media}
                                kind={selectedSection.kind === 'video' ? 'video' : 'audio'}
                              />
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Block 3: Kind-Specific Content */}
                  {selectedSection.kind === 'promo' ? (
                    <div className="dm-form-card">
                      <h4>活动跳转目标</h4>
                      <p className="muted">填写网页地址，或上传一个包含 index.html 和全部资源的 ZIP 文件。包内支持本地图片、样式和脚本，需联网或登录的活动请用独立 HTTPS 地址。</p>
                      <label>打开网页
                        <input type="text" maxLength={2048} disabled={isLocked||!!selectedItem.package}
                          placeholder="https:// 或 /content/courses" value={selectedItem.href??''}
                          onChange={e=>updateItem(selectedSection.id,selectedItem.id,prev=>({...prev,href:e.target.value}))}/>
                      </label>
                      <label>完整网页包 · ZIP，最大 12 MB
                        <input type="file" accept=".zip,application/zip" disabled={isLocked} onChange={async e=>{
                          const file=e.target.files?.[0];e.target.value='';
                          if(!file)return;
                          setError(''); trackUploadBusy(true);
                          try{
                            if(file.size>12*MIB)throw new Error('网页包不能超过 12 MB');
                            const {unpack}=await import('./activity-package');
                            unpack(new Uint8Array(await file.arrayBuffer()));
                            const asset=await uploadDiscoveryAssetChunked({file,ext:'zip'});
                            updateItem(selectedSection.id,selectedItem.id,prev=>({...prev,href:undefined,package:asset}));
                            setNotice('网页包已上传，请保存草稿并预览。');
                          }catch(err){setError(err instanceof Error?err.message:'上传失败');}
                          finally{trackUploadBusy(false);}
                        }}/>
                      </label>
                      {selectedItem.package&&<div><span>已上传网页包 · {selectedItem.package.slice(6,18)}</span>
                        <button type="button" disabled={isLocked} onClick={()=>updateItem(selectedSection.id,selectedItem.id,prev=>({...prev,package:undefined}))}>移除并改用链接</button></div>}
                    </div>
                  ) : null}

                  {selectedSection.kind === 'opi' ? (
                    <div className="dm-form-card">
                      <h4>OPI 热点跳转链接</h4>
                      <p className="muted">OPI 热点支持在栏目设置中绑定 <code>hotspots</code> 沿用原接口；单独条目需配置有效 HTTPS 链接或 <code>/content/courses</code>。</p>
                      <label>
                        目标链接（href）
                        <input
                          type="text"
                          maxLength={2048}
                          disabled={isLocked}
                          placeholder="https://... 或 /content/courses"
                          value={selectedItem.href ?? ''}
                          onChange={e => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, href: e.target.value }))}
                        />
                        {selectedItem.href && selectedItem.href.trim() !== '/content/courses' && !validateHttpsUrl(selectedItem.href).valid ? (
                          <span className="field-error">{validateHttpsUrl(selectedItem.href).error}</span>
                        ) : null}
                      </label>
                    </div>
                  ) : null}

                  {selectedSection.kind === 'article' ? (
                    <div className="dm-form-card">
                      <h4>普通文章正文与外链</h4>
                      <p className="muted">普通文章不加载音频与台词；至少填写「文章正文」或「外部链接」其中一项。</p>
                      <label>
                        外部链接（选填，HTTPS 或 /content/courses）
                        <input
                          type="text"
                          maxLength={2048}
                          disabled={isLocked}
                          placeholder="https://..."
                          value={selectedItem.href ?? ''}
                          onChange={e => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, href: e.target.value }))}
                        />
                        {selectedItem.href && selectedItem.href.trim() !== '/content/courses' && !validateHttpsUrl(selectedItem.href).valid ? (
                          <span className="field-error">{validateHttpsUrl(selectedItem.href).error}</span>
                        ) : null}
                      </label>
                      <label className="dm-field-full">
                        纯文本分段正文（空行分段）
                        <textarea
                          rows={12}
                          maxLength={500_000}
                          disabled={isLocked}
                          value={selectedItem.body ?? ''}
                          placeholder="直接输入或粘贴纯文本文章，使用空行分隔自然段…"
                          onChange={e => updateItem(selectedSection.id, selectedItem.id, prev => ({ ...prev, body: e.target.value }))}
                        />
                        <small className="muted dm-nums">
                          约 {(selectedItem.body ?? '').trim().length} 字 · {(selectedItem.body ?? '').trim() ? (selectedItem.body ?? '').trim().split(/\n{2,}/).length : 0} 段
                        </small>
                      </label>
                    </div>
                  ) : null}

                  {(selectedSection.kind === 'listen' || selectedSection.kind === 'read') ? (
                    <div className="dm-form-card">
                      <div className="dm-lines-header">
                        <div>
                          <h4>
                            {selectedSection.kind === 'listen' ? '双语对话台词（lines）' : '双语精读段落（lines）'}
                            <span className="dm-count-chip dm-nums">{selectedItem.lines?.length ?? 0} 条</span>
                          </h4>
                          <p className="muted">
                            时间单位为秒；要求每条结束时间大于开始时间、按开始时间非递减排列。
                          </p>
                        </div>
                        <div className="dm-inline-actions">
                          <button
                            type="button"
                            className="dm-mini-btn primary-soft"
                            disabled={isLocked}
                            onClick={() => setShowJsonImport(v => !v)}
                          >
                            {showJsonImport ? '收起 JSON 导入' : '导入 lines JSON'}
                          </button>
                          <button
                            type="button"
                            className="dm-mini-btn"
                            disabled={isLocked}
                            onClick={() => updateItem(selectedSection.id, selectedItem.id, prev => {
                              const current = prev.lines ?? [];
                              const lastEnd = current[current.length - 1]?.end ?? 0;
                              const nextLine: DiscoveryLine = {
                                en: '',
                                zh: '',
                                start: Math.round(lastEnd * 100) / 100,
                                end: Math.round((lastEnd + 5) * 100) / 100,
                                ...(selectedSection.kind === 'listen' ? { role: 'crew' as const, who: '机组' } : { group: current.length + 1 }),
                              };
                              return { ...prev, lines: [...current, nextLine] };
                            })}
                          >
                            ＋ 新增一条
                          </button>
                        </div>
                      </div>

                      {showJsonImport ? (
                        <LinesJsonImporter
                          kind={selectedSection.kind}
                          itemDuration={selectedItem.duration}
                          existingLines={selectedItem.lines ?? []}
                          disabled={isLocked}
                          onApplyLines={(nextLines, meta) => {
                            updateItem(selectedSection.id, selectedItem.id, prev => ({
                              ...prev,
                              lines: nextLines,
                              ...(meta?.title && (!prev.title || prev.title.startsWith('新建')) ? { title: meta.title } : {}),
                              ...(meta?.subtitle && !prev.subtitle ? { subtitle: meta.subtitle } : {}),
                              ...(meta?.intro && !prev.intro ? { intro: meta.intro } : {}),
                              ...(meta?.source && selectedSection.kind === 'read' && !prev.source ? { source: meta.source } : {}),
                              ...(meta?.duration !== undefined && prev.duration === undefined ? { duration: meta.duration } : {}),
                            }));
                            setShowJsonImport(false);
                            setNotice(`已导入 ${nextLines.length} 条校验通过的 ${selectedSection.kind === 'listen' ? '对话台词' : '精读段落'}。`);
                          }}
                          onApplyMetadata={meta => {
                            updateItem(selectedSection.id, selectedItem.id, prev => ({
                              ...prev,
                              ...(meta.title ? { title: meta.title } : {}),
                              ...(meta.subtitle ? { subtitle: meta.subtitle } : {}),
                              ...(meta.intro ? { intro: meta.intro } : {}),
                              ...(meta.source && selectedSection.kind === 'read' ? { source: meta.source } : {}),
                            }));
                            setNotice('已将精读 JSON 中的标题、简介与出处同步到当前条目。');
                          }}
                          onMergeReadingsZh={(zhBlocks, meta) => {
                            updateItem(selectedSection.id, selectedItem.id, prev => {
                              const current = prev.lines ?? [];
                              const merged = current.map((line, i) => (
                                i < zhBlocks.length && zhBlocks[i] ? { ...line, zh: zhBlocks[i] } : line
                              ));
                              return {
                                ...prev,
                                lines: merged,
                                ...(meta?.title ? { title: meta.title } : {}),
                                ...(meta?.intro ? { intro: meta.intro } : {}),
                                ...(meta?.source && selectedSection.kind === 'read' ? { source: meta.source } : {}),
                              };
                            });
                            setShowJsonImport(false);
                            setNotice(`已按顺序合并中文译文到已有段落，请逐句核对对齐情况。`);
                          }}
                        />
                      ) : null}

                      {(selectedItem.lines ?? []).length === 0 ? (
                        <div className="empty-state dm-lines-empty">
                          <p>尚无台词/段落。可点击上方「导入 lines JSON」批量导入，或点击「＋ 新增一条」逐条录入。</p>
                        </div>
                      ) : (
                        <div className="dm-lines-editor-list">
                          {(selectedItem.lines ?? []).map((line, lineIdx) => {
                            const prevStart = lineIdx > 0 ? (selectedItem.lines?.[lineIdx - 1]?.start ?? -1) : -1;
                            const lineCheck = validateSingleLine(sanitizeLineForApi(line), lineIdx, prevStart, selectedItem.duration);
                            const updateLine = (patch: Partial<DiscoveryLine>) => {
                              updateItem(selectedSection.id, selectedItem.id, prev => ({
                                ...prev,
                                lines: (prev.lines ?? []).map((row, idx) => (idx === lineIdx ? { ...row, ...patch } : row)),
                              }));
                            };
                            return (
                              <div
                                key={lineIdx}
                                className={`dm-line-editor-card${lineCheck.errors.length > 0 ? ' has-error' : ''}`}
                              >
                                <div className="dm-line-editor-top">
                                  <span className="dm-line-index dm-nums">#{lineIdx + 1}</span>
                                  <div className="dm-line-time-inputs">
                                    <label>
                                      开始 (s)
                                      <input
                                        type="number"
                                        min={0}
                                        max={86400}
                                        step="0.01"
                                        disabled={isLocked}
                                        value={line.start}
                                        onChange={e => updateLine({ start: Number(e.target.value) })}
                                      />
                                    </label>
                                    <label>
                                      结束 (s)
                                      <input
                                        type="number"
                                        min={0}
                                        max={86400}
                                        step="0.01"
                                        disabled={isLocked}
                                        value={line.end}
                                        onChange={e => updateLine({ end: Number(e.target.value) })}
                                      />
                                    </label>
                                    {selectedSection.kind === 'listen' ? (
                                      <>
                                        <label>
                                          角色
                                          <select
                                            disabled={isLocked}
                                            value={line.role ?? ''}
                                            onChange={e => updateLine({ role: (e.target.value || undefined) as DiscoveryLineRole | undefined })}
                                          >
                                            <option value="">未指定</option>
                                            <option value="atc">管制员 (atc)</option>
                                            <option value="crew">机组 (crew)</option>
                                            <option value="other">其他 (other)</option>
                                          </select>
                                        </label>
                                        <label>
                                          发言人 (who)
                                          <input
                                            type="text"
                                            maxLength={128}
                                            disabled={isLocked}
                                            value={line.who ?? ''}
                                            onChange={e => updateLine({ who: e.target.value })}
                                          />
                                        </label>
                                      </>
                                    ) : (
                                      <>
                                        <label>
                                          段落组 (group)
                                          <input
                                            type="text"
                                            maxLength={128}
                                            disabled={isLocked}
                                            value={line.group ?? ''}
                                            onChange={e => updateLine({ group: e.target.value || undefined })}
                                          />
                                        </label>
                                        <label>
                                          小标题 (heading)
                                          <input
                                            type="text"
                                            maxLength={1000}
                                            disabled={isLocked}
                                            value={line.heading ?? ''}
                                            onChange={e => updateLine({ heading: e.target.value })}
                                          />
                                        </label>
                                      </>
                                    )}
                                  </div>
                                  <div className="dm-line-row-actions">
                                    <button
                                      type="button"
                                      className="dm-icon-btn"
                                      title="上移"
                                      disabled={isLocked || lineIdx === 0}
                                      onClick={() => updateItem(selectedSection.id, selectedItem.id, prev => ({
                                        ...prev,
                                        lines: moveItem(prev.lines ?? [], lineIdx, lineIdx - 1),
                                      }))}
                                    >
                                      ↑
                                    </button>
                                    <button
                                      type="button"
                                      className="dm-icon-btn"
                                      title="下移"
                                      disabled={isLocked || lineIdx >= (selectedItem.lines?.length ?? 0) - 1}
                                      onClick={() => updateItem(selectedSection.id, selectedItem.id, prev => ({
                                        ...prev,
                                        lines: moveItem(prev.lines ?? [], lineIdx, lineIdx + 1),
                                      }))}
                                    >
                                      ↓
                                    </button>
                                    <button
                                      type="button"
                                      className="dm-icon-btn danger-soft"
                                      title="删除本条"
                                      disabled={isLocked}
                                      onClick={() => updateItem(selectedSection.id, selectedItem.id, prev => ({
                                        ...prev,
                                        lines: (prev.lines ?? []).filter((_, idx) => idx !== lineIdx),
                                      }))}
                                    >
                                      ×
                                    </button>
                                  </div>
                                </div>

                                <div className="dm-line-texts">
                                  <label>
                                    英文原文 (en)
                                    <textarea
                                      rows={2}
                                      maxLength={5000}
                                      disabled={isLocked}
                                      value={line.en}
                                      onChange={e => updateLine({ en: e.target.value })}
                                    />
                                  </label>
                                  <label>
                                    中文译文 (zh，选填)
                                    <textarea
                                      rows={2}
                                      maxLength={5000}
                                      disabled={isLocked}
                                      value={line.zh ?? ''}
                                      onChange={e => updateLine({ zh: e.target.value })}
                                    />
                                  </label>
                                </div>

                                {selectedSection.kind === 'read' ? (
                                  <details className="dm-line-figure-details" open={Boolean(line.image || line.caption)}>
                                    <summary>{line.image ? '已附插图 · 展开编辑插图与图注' : '附插图与图注（选填）'}</summary>
                                    <div className="dm-line-figure-body">
                                      <ChunkedUploadSlot
                                        label="插图素材"
                                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                                        allowedExts={['jpg', 'png', 'webp']}
                                        currentValue={line.image}
                                        allowHttpsUrl
                                        disabled={busy || loading}
                                        onUploaded={assetRef => updateLine({ image: assetRef })}
                                        onValueChange={val => updateLine({ image: val || undefined })}
                                        onAspectDetected={ratio => updateLine({ imageAspectRatio: ratio })}
                                        onBusyChange={trackUploadBusy}
                                      />
                                      <div className="form-grid">
                                        <label>
                                          图注 (caption)
                                          <input
                                            type="text"
                                            maxLength={1000}
                                            disabled={isLocked}
                                            value={line.caption ?? ''}
                                            onChange={e => updateLine({ caption: e.target.value })}
                                          />
                                        </label>
                                        <label>
                                          宽高比 (imageAspectRatio)
                                          <input
                                            type="number"
                                            min={0.01}
                                            max={100}
                                            step="0.0001"
                                            disabled={isLocked}
                                            value={line.imageAspectRatio ?? ''}
                                            onChange={e => updateLine({
                                              imageAspectRatio: e.target.value === '' ? undefined : Number(e.target.value),
                                            })}
                                          />
                                        </label>
                                      </div>
                                    </div>
                                  </details>
                                ) : null}

                                {lineCheck.errors.length > 0 ? (
                                  <div className="dm-line-error-bar" role="alert">
                                    {lineCheck.errors.map((e, i) => <div key={i}>{e.message}</div>)}
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {/* Right Column: Live Item Preview (Desktop >= 1380px) */}
            {showRightPreview ? (
              <aside className="dm-panel dm-item-preview-pane" aria-label="条目实时预览">
                <div className="dm-panel-head">
                  <h2>实时预览</h2>
                  <div className="dm-segmented">
                    <button type="button" aria-pressed={itemPreviewMode === 'detail'} onClick={() => setItemPreviewMode('detail')}>详情</button>
                    <button type="button" aria-pressed={itemPreviewMode === 'card'} onClick={() => setItemPreviewMode('card')}>卡片</button>
                  </div>
                </div>
                {selectedItem ? (
                  <DiscoveryItemPreview
                    section={selectedSection}
                    item={selectedItem}
                    viewport="mobile"
                    mode={itemPreviewMode}
                  />
                ) : (
                  <p className="muted">选择条目后实时预览效果。</p>
                )}
              </aside>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ====================================================================
       * Sticky Bottom Action Bar
       * ================================================================== */}
      <footer className="dm-sticky-footer">
        <div className="dm-footer-status">
          <strong className="dm-nums">
            {isDirty ? '本地草稿有未保存修改' : '草稿已与服务端同步'}
            {' · '}
            {diffSummary.totalChanges > 0
              ? `相对线上待发布变更 ${diffSummary.totalChanges} 处`
              : '与线上发布版一致'}
          </strong>
          <span className="muted">编辑与保存草稿期间，线上已发布内容继续正常服务。</span>
        </div>
        <div className="dm-inline-actions">
          <button type="button" disabled={isLocked} onClick={() => void handleServerPreview()}>
            管理员预览校验
          </button>
          <button type="button" disabled={isLocked || !isDirty} onClick={() => void handleSaveDraft()}>
            {busy ? '处理中…' : '保存草稿'}
          </button>
          <button type="button" className="primary" disabled={isLocked} onClick={() => void openPublishModal()}>
            正式发布
          </button>
        </div>
      </footer>

      {/* ====================================================================
       * Dialogs & Drawers (Native <dialog>, zero window.confirm)
       * ================================================================== */}

      {/* 1. Create / Edit Section Dialog */}
      {sectionDialog ? (
        <ModalDialog
          title={sectionDialog.mode === 'create' ? '新增发现页栏目' : '栏目设置'}
          busy={busy}
          onClose={() => setSectionDialog(null)}
        >
          <form className="form-stack" onSubmit={submitSectionDialog}>
            <label>
              栏目名称（二级板块标题，1–100 字）
              <input
                type="text"
                required
                maxLength={100}
                value={sectionDialog.title}
                placeholder="例如：900 句场景演绎 / 航空英语精读"
                onChange={e => setSectionDialog(prev => (prev ? { ...prev, title: e.target.value } : prev))}
              />
            </label>

            <label>
              栏目稳定 ID（留空则自动生成，全局唯一，小写字母/数字/连字符）
              <input
                type="text"
                className="mono"
                maxLength={64}
                value={sectionDialog.id}
                placeholder="例如：scene-900 / aviation-reading"
                onChange={e => setSectionDialog(prev => (
                  prev ? { ...prev, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') } : prev
                ))}
              />
            </label>

            <div className="dm-kind-picker-wrap">
              <span className="dm-field-label">
                内容模板类型
                {sectionDialog.mode === 'edit' && (sections.find(s => s.id === sectionDialog.editingId)?.items.length ?? 0) > 0
                  ? '（栏内已有条目，类型已锁定避免数据错位）'
                  : '（6 选 1）'}
              </span>
              <div className="dm-kind-grid">
                {DISCOVERY_KINDS.map(kind => {
                  const locked = sectionDialog.mode === 'edit'
                    && (sections.find(s => s.id === sectionDialog.editingId)?.items.length ?? 0) > 0;
                  const meta = KIND_META[kind];
                  const selected = sectionDialog.kind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      disabled={locked && !selected}
                      className={`dm-kind-option${selected ? ' selected' : ''}`}
                      onClick={() => setSectionDialog(prev => (
                        prev ? { ...prev, kind, source: '' } : prev
                      ))}
                    >
                      <div className="dm-kind-option-head">
                        <strong>{meta.label}</strong>
                        <span className={`dm-compat-badge ${meta.compatibility === 'legacy-compatible' ? 'compat' : 'new'}`}>
                          {meta.compatibilityLabel}
                        </span>
                      </div>
                      <small>{meta.description}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            {sectionDialog.kind === 'opi' || sectionDialog.kind === 'article' ? (
              <label>
                旧版兼容数据源（source，选填）
                <select
                  value={sectionDialog.source}
                  onChange={e => setSectionDialog(prev => (
                    prev ? { ...prev, source: e.target.value as '' | DiscoverySectionSource } : prev
                  ))}
                >
                  <option value="">不绑定（仅使用本栏目手工维护条目）</option>
                  {sectionDialog.kind === 'opi' ? (
                    <option value="hotspots">hotspots（兼容既有 OPI 热点接口）</option>
                  ) : null}
                  {sectionDialog.kind === 'article' ? (
                    <option value="resources">resources（兼容既有备考资源文章接口）</option>
                  ) : null}
                </select>
              </label>
            ) : null}

            <label className="dm-checkbox-inline">
              <input
                type="checkbox"
                checked={sectionDialog.hidden}
                onChange={e => setSectionDialog(prev => (prev ? { ...prev, hidden: e.target.checked } : prev))}
              />
              暂时隐藏此栏目（仅后台草稿保留，不对外展示）
            </label>

            <div className="rules-actions">
              <button type="submit" className="primary">
                {sectionDialog.mode === 'create' ? '创建栏目' : '保存栏目设置'}
              </button>
              <button type="button" onClick={() => setSectionDialog(null)}>取消</button>
            </div>
          </form>
        </ModalDialog>
      ) : null}

      {/* 2. Publish Confirmation Dialog (with Real Server Preview Verification) */}
      {publishDialog ? (
        <ModalDialog
          title="正式发布前确认"
          busy={busy}
          onClose={() => setPublishDialog(null)}
        >
          <div className="dm-publish-summary">
            <div className="dm-impact-matrix">
              <div className="dm-impact-row">
                <strong>新版 Web / TestFlight</strong>
                <span>发布后下次进入发现页或刷新即可见最新栏目、活动与学习资源。</span>
              </div>
              <div className="dm-impact-row">
                <strong>旧版 iOS / Android</strong>
                <span>不受新接口影响，继续读取既有配置与原 OPI / 文章接口。</span>
              </div>
            </div>

            {isDirty ? (
              <p className="notice dm-notice-info">
                检测到尚未保存的本地修改：确认发布时将自动先保存草稿，再执行正式发布。
              </p>
            ) : null}

            <div className="dm-diff-box">
              <h4>相对线上版本变更摘要</h4>
              {diffSummary.totalChanges === 0 && serverState.publishedVersion ? (
                <p className="muted">可见栏目与条目内容与当前线上版一致（将生成新的发布版本号）。</p>
              ) : (
                <ul className="dm-diff-list dm-nums">
                  {diffSummary.addedSections.length > 0 ? <li>新增可见栏目（{diffSummary.addedSections.length}）：{diffSummary.addedSections.join('、')}</li> : null}
                  {diffSummary.updatedSections.length > 0 ? <li>栏目更新（{diffSummary.updatedSections.length}）：{diffSummary.updatedSections.join('、')}</li> : null}
                  {diffSummary.hiddenOrRemovedSections.length > 0 ? <li>隐藏或移除栏目（{diffSummary.hiddenOrRemovedSections.length}）：{diffSummary.hiddenOrRemovedSections.join('、')}</li> : null}
                  {diffSummary.addedItems.length > 0 ? <li>新增可见条目（{diffSummary.addedItems.length}）：{diffSummary.addedItems.slice(0, 6).map(i => i.title).join('、')}{diffSummary.addedItems.length > 6 ? ' 等' : ''}</li> : null}
                  {diffSummary.updatedItems.length > 0 ? <li>更新条目（{diffSummary.updatedItems.length}）：{diffSummary.updatedItems.slice(0, 6).map(i => i.title).join('、')}{diffSummary.updatedItems.length > 6 ? ' 等' : ''}</li> : null}
                  {diffSummary.hiddenOrRemovedItems.length > 0 ? <li>下架或移除条目（{diffSummary.hiddenOrRemovedItems.length}）：{diffSummary.hiddenOrRemovedItems.slice(0, 6).map(i => i.title).join('、')}{diffSummary.hiddenOrRemovedItems.length > 6 ? ' 等' : ''}</li> : null}
                </ul>
              )}
            </div>

            {publishDialog.checking ? (
              <p className="notice dm-notice-info">正在向服务端校验可见内容与全部素材文件完整性…</p>
            ) : publishDialog.verifyError ? (
              <p role="alert" className="notice error">
                发布前校验未通过：{publishDialog.verifyError}
              </p>
            ) : publishDialog.verifiedSections ? (
              <p className="notice success dm-nums">
                服务端完整性校验通过：共 {publishDialog.verifiedSections.length} 个可见栏目、
                {publishDialog.verifiedSections.reduce((n, s) => n + s.items.length, 0)} 条可见内容，全部引用素材有效。
              </p>
            ) : null}

            <div className="rules-actions">
              <button
                type="button"
                className="primary"
                disabled={busy || publishDialog.checking || Boolean(publishDialog.verifyError) || !publishDialog.verifiedSections}
                onClick={() => void handleConfirmPublish()}
              >
                {busy ? '正在发布…' : '确认正式发布'}
              </button>
              <button type="button" disabled={busy} onClick={() => setPublishDialog(null)}>
                返回修改
              </button>
            </div>
          </div>
        </ModalDialog>
      ) : null}

      {/* 3. History & Restore Drawer */}
      {historyOpen ? (
        <DrawerDialog
          title="发布版本历史与恢复"
          subtitle="恢复历史版本会将其载入为当前草稿，不会立即覆盖线上版本；核对预览后点击「正式发布」即可回滚上线。"
          busy={busy}
          onClose={() => setHistoryOpen(false)}
        >
          {serverState.history.length === 0 ? (
            <div className="empty-state">
              <p>尚无已发布的历史版本记录。</p>
            </div>
          ) : (
            <div className="dm-history-list">
              {serverState.history.map((entry, idx) => {
                const isLive = entry.version === serverState.publishedVersion;
                return (
                  <article key={entry.version} className={`dm-history-card${isLive ? ' is-live' : ''}`}>
                    <div>
                      <div className="dm-title-row">
                        <strong className="dm-nums">#{serverState.history.length - idx} · {formatBeijingTime(entry.publishedAt)}</strong>
                        {isLive ? <span className="state-pill ok">当前线上版本</span> : null}
                      </div>
                      <code className="mono muted">{entry.version}</code>
                    </div>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => setConfirmAction({
                        kind: 'restore-version',
                        version: entry.version,
                        publishedAt: entry.publishedAt,
                      })}
                    >
                      恢复到草稿
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </DrawerDialog>
      ) : null}

      {/* 4. Overview Preview Item Inspect Dialog */}
      {previewInspectItem ? (
        <ModalDialog
          title={`条目预览 · ${previewInspectItem.item.title}`}
          onClose={() => setPreviewInspectItem(null)}
        >
          <DiscoveryItemPreview
            section={previewInspectItem.section}
            item={previewInspectItem.item}
            viewport={previewViewport}
            mode="detail"
          />
          <div className="rules-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                const { section, item } = previewInspectItem;
                setPreviewInspectItem(null);
                setSelectedSectionId(section.id);
                setSelectedItemId(item.id);
                setView('section');
                setSectionTab('edit');
              }}
            >
              编辑此条目
            </button>
            <button type="button" onClick={() => setPreviewInspectItem(null)}>关闭</button>
          </div>
        </ModalDialog>
      ) : null}

      {/* 5. High-Risk Confirmation Dialog (Zero window.confirm) */}
      {confirmAction ? (
        <ModalDialog
          title={
            confirmAction.kind === 'delete-section'
              ? `确认删除栏目「${confirmAction.title}」？`
              : confirmAction.kind === 'delete-item'
                ? `确认删除条目「${confirmAction.title}」？`
                : confirmAction.kind === 'restore-version'
                  ? `确认恢复历史版本 ${shortVersion(confirmAction.version)} 到草稿？`
                  : '放弃未保存的草稿修改并刷新？'
          }
          danger={confirmAction.kind === 'delete-section' || confirmAction.kind === 'delete-item'}
          busy={busy}
          onClose={() => setConfirmAction(null)}
        >
          {confirmAction.kind === 'delete-section' ? (
            <div className="dm-confirm-copy">
              <p>该操作将从当前草稿中移除此栏目及其下 {confirmAction.itemCount} 条内容。</p>
              <p className="muted">在点击「正式发布」前，线上已发布内容及旧版 App 均不受影响；如只需临时停止展示，建议使用「下架隐藏」。</p>
            </div>
          ) : confirmAction.kind === 'delete-item' ? (
            <div className="dm-confirm-copy">
              <p>该操作将从当前草稿中移除此条目。</p>
              <p className="muted">在点击「正式发布」前不影响线上；已上传的素材文件仍保留在服务端对象存储中。</p>
            </div>
          ) : confirmAction.kind === 'restore-version' ? (
            <div className="dm-confirm-copy">
              <p>将恢复发布于 <strong>{formatBeijingTime(confirmAction.publishedAt)}</strong> 的历史版本到当前草稿。</p>
              <p className="muted">
                {isDirty ? '注意：您当前尚未保存的本地草稿修改将被替换为该历史版本。' : ''}
                此操作仅更新草稿，不会立即替换线上版本；核对预览后点击「正式发布」才会生效。
              </p>
            </div>
          ) : (
            <div className="dm-confirm-copy">
              <p>重新拉取服务端最新草稿将丢失当前尚未保存的本地修改。</p>
              <p className="muted">如需留存，可先取消并点击「保存草稿」。</p>
            </div>
          )}

          <div className="rules-actions">
            <button
              type="button"
              className={confirmAction.kind === 'delete-section' || confirmAction.kind === 'delete-item' ? 'danger' : 'primary'}
              disabled={busy}
              onClick={executeConfirmedAction}
            >
              {confirmAction.kind === 'delete-section'
                ? '确认删除栏目'
                : confirmAction.kind === 'delete-item'
                  ? '确认删除条目'
                  : confirmAction.kind === 'restore-version'
                    ? '确认恢复到草稿'
                    : '放弃修改并刷新'}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirmAction(null)}>取消</button>
          </div>
        </ModalDialog>
      ) : null}
    </section>
  );
}
