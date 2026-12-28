import type { Catalog, Detail, Resource } from '../discovery-next/catalog';
import type { RadioDownload } from './radio-downloads';
import type { RadioCatalog, RadioTrack } from './types';

export function seriesCatalogs(catalog: Catalog, downloads?: RadioDownload[], allowUnlisted = false): RadioCatalog[] {
  const offline = downloads && new Map(downloads.map(item => [item.id, item]));
  const sections = catalog.sections.filter(section => section.kind === 'read' || section.kind === 'listen');
  const listed = new Set(sections.flatMap(section => section.items.map(item => item.id)));
  return sections.flatMap(section => {
    const kind = section.kind;
    if (kind !== 'read' && kind !== 'listen') return [];
    const items: Resource[] = section.items.filter(item => item.kind === kind && !item.href && (!offline || offline.get(item.id)?.kind === kind));
    if (downloads && allowUnlisted && sections.find(s => s.kind === kind) === section) {
      // The phone may be offline before its public directory has been restored.
      for (const item of downloads) if (item.kind === kind && !listed.has(item.id)) items.push({ id: item.id, kind, title: item.title });
    }
    if (!items.length) return [];
    const bankId = `series-${section.id}` as const;
    const tracks = items.map((item, stableIndex): RadioTrack => ({
      id: 'discovery:' + item.id, title: item.title, bankId, bankTitle: section.title,
      categoryId: section.id, categoryTitle: section.title, topicId: item.id, topicTitle: item.title,
      stableIndex, contentLoaded: false, audioPath: '', audioText: '', durationSeconds: item.duration ?? 0,
      series: { id: item.id, kind, cover: item.cover },
    }));
    return [{ bankId, title: section.title, nameEn: kind === 'read' ? 'Reading' : 'Listening', seriesKind: kind, tracks }];
  });
}

export function resolveSeriesDetail(track: RadioTrack, detail?: Detail): RadioTrack {
  const { series } = track;
  if (!detail || !series || detail.id !== series.id || detail.kind !== series.kind || !detail.media || detail.href ||
    !Array.isArray(detail.lines) || !detail.lines.length || detail.lines.some((line, i, lines) =>
      !Number.isFinite(line.start) || !Number.isFinite(line.end) || line.start < 0 || line.end <= line.start ||
      (i > 0 && line.start < lines[i - 1].start) || typeof line.en !== 'string')) throw new Error('resource_unavailable');
  return { ...track, contentLoaded: true, audioPath: detail.media,
    durationSeconds: detail.duration || detail.lines[detail.lines.length - 1].end,
    series: { ...series, cover: detail.cover || series.cover, lines: detail.lines } };
}
