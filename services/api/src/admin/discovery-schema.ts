import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { assetName, discoveryId, isLearning, kinds } from '../discovery/discovery-files';

const text = (length: number) => z.string().trim().min(1).max(length);
const id = z.string().regex(discoveryId);
const kind = z.enum(kinds);
const https = text(2048).refine(value => {
  if (!/^https:\/\/[^/]/i.test(value) || /[\s\\\p{Cc}]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !!url.hostname;
  } catch {
    return false;
  }
});
const asset = z.string().refine(value => value.startsWith('asset:') && assetName.test(value.slice(6)));
const image = https.or(asset.refine(value => /\.(jpg|png|webp)$/.test(value)));
const seconds = z.number().nonnegative().max(24 * 60 * 60);
const line = z.strictObject({
  en: text(5000), zh: text(5000).optional(), start: seconds, end: seconds,
  who: text(128).optional(), role: z.enum(['atc', 'crew', 'other']).optional(),
  group: text(128).or(z.number().int()).optional(), heading: text(1000).optional(),
  image: image.optional(), caption: text(1000).optional(), imageAspectRatio: z.number().positive().max(100).optional(),
});
const item = z.strictObject({
  id, kind, title: text(300), subtitle: text(1000).optional(), intro: text(2000).optional(),
  source: text(500).optional(), cover: image.optional(), duration: seconds.optional(),
  href: https.or(z.literal('/content/courses')).optional(),
  package: asset.refine(value => value.endsWith('.zip')).optional(),
  media: asset.refine(value => /\.(mp4|m4a|mp3)$/.test(value)).optional(),
  lines: z.array(line).max(5000).optional(), body: text(500_000).optional(), hidden: z.boolean().optional(),
});

export const sectionsSchema = z.array(z.strictObject({
  id, kind, title: text(100), source: z.enum(['hotspots', 'resources']).optional(),
  items: z.array(item).max(1000), hidden: z.boolean().optional(),
})).max(100);
export type Sections = z.infer<typeof sectionsSchema>;

export function parseRequest<T>(schema: z.ZodType<T>, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException('invalid_discovery_request');
  return result.data;
}

export function checkDraft(sections: Sections) {
  if (Buffer.byteLength(JSON.stringify(sections)) > 11_900_000) {
    throw new BadRequestException('discovery_catalog_too_large');
  }
  const used = new Set<string>();
  function register(key: string) {
    if (used.has(key)) throw new BadRequestException('discovery_duplicate_id');
    used.add(key);
  }
  for (const section of sections) {
    register(section.id);
    if ((section.source === 'resources' && section.kind !== 'article') ||
        (section.source === 'hotspots' && section.kind !== 'opi')) {
      throw new BadRequestException('discovery_source_mismatch');
    }
    for (const entry of section.items) {
      register(entry.id);
      if (entry.package && (entry.kind !== 'promo' || entry.href)) {
        throw new BadRequestException('discovery_invalid_package_target');
      }
      if (entry.kind !== section.kind) throw new BadRequestException('discovery_kind_mismatch');
    }
  }
}

/** Drafts may be incomplete. Preview and release must have the same visible content
 * and use exactly the same validation, including for offline bundle imports. */
export function visibleSections(draft: Sections): Sections {
  checkDraft(draft);
  const sections: Sections = [];
  for (const section of draft) {
    if (section.hidden) continue;
    const visible = { ...section, items: [] as Sections[number]['items'] };
    delete visible.hidden;
    for (const entry of section.items) {
      if (entry.hidden) continue;
      const value = { ...entry };
      delete value.hidden;
      if (value.kind === 'listen') delete value.source;
      if (isLearning(value.kind)) {
        const video = value.kind === 'video';
        if (!value.cover || !value.media || video !== value.media.endsWith('.mp4') || value.href || value.body ||
            (!video && !value.lines?.length)) {
          throw new BadRequestException('discovery_incomplete_lesson');
        }
        let last = -1;
        for (const row of value.lines ?? []) {
          if (row.end <= row.start || row.start < last ||
              (value.duration !== undefined && row.end > value.duration + 0.5)) {
            throw new BadRequestException('discovery_invalid_timeline');
          }
          last = row.start;
        }
      } else if (value.kind === 'promo') {
        if (!(value.href || value.package) || value.media || value.lines || value.body) {
          throw new BadRequestException('discovery_invalid_promo');
        }
      } else if (value.media || value.lines ||
                 (value.kind === 'article' ? !value.body && !value.href : !value.href || value.body)) {
        throw new BadRequestException('discovery_invalid_content');
      }
      visible.items.push(value);
    }
    sections.push(visible);
  }
  return sections;
}

export function fileReferences(sections: Sections) {
  const files = new Set<string>();
  const include = (value?: string) => {
    if (value?.startsWith('asset:')) files.add(value.slice(6));
  };
  for (const section of sections) {
    for (const value of section.items) {
      include(value.cover);
      include(value.package);
      include(value.media);
      for (const row of value.lines ?? []) include(row.image);
    }
  }
  return files;
}

export function releaseIndex(sections: Sections) {
  const summaries = sections.map(section => ({
    ...section,
    items: section.items.map(value => {
      const summary = { ...value };
      delete summary.lines;
      delete summary.media;
      delete summary.body;
      return summary;
    }),
  }));
  const protectedFiles = fileReferences(sections);
  for (const file of fileReferences(summaries)) protectedFiles.delete(file);
  return { sections: summaries, protectedFiles: [...protectedFiles] };
}
