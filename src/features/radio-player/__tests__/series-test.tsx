import { act, fireEvent, render } from '@testing-library/react-native';
import { FlatList } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RadioQueueSheet } from '../RadioQueueSheet';
import { RadioSubtitles } from '../RadioSubtitles';
import { resolveSeriesDetail, seriesCatalogs } from '../series';
import type { RadioPlayerContextValue } from '../types';

jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: { accountId: 'test' } }) }));
jest.mock('@/features/question-bank/annotations/use-question-annotations', () => ({ useQuestionAnnotations: () => ({}) }));
const mockLookup = jest.fn();
jest.mock('../../discovery-next/WordLookup', () => ({ WordLookup: (props: unknown) => { mockLookup(props); return null; } }));
const lines = [
  { en: 'First', zh: '第一', start: 0, end: 2, group: 1 },
  { en: 'Fuel, fuel check.', zh: '燃油检查', start: 2, end: 4, group: 1 },
  { en: 'Last', zh: '最后', start: 4, end: 7, group: 2 },
];
const summaries = (['read', 'listen'] as const).map(kind => ({ id: kind, kind, title: kind, items: [
  { id: 'item-' + kind, kind, title: kind + ' title', duration: 7 },
] }));
const catalog = { version: 'v', sections: summaries };
const catalogs = seriesCatalogs(catalog).map(source => ({ ...source, tracks: source.tracks.map(track =>
  resolveSeriesDetail(track, { ...summaries.find(s => s.kind === source.seriesKind)!.items[0], media: 'file:///test', lines })) }));

it('only lists complete local items, falls back to downloaded summaries if offline, and rejects mismatched bodies', () => {
  const saved = [{ id: 'item-read', kind: 'read', title: 'Saved' }, { id: 'expired', kind: 'listen', title: 'Offline' }];
  expect(seriesCatalogs(catalog, saved).map(s => s.seriesKind)).toEqual(['read']);
  expect(seriesCatalogs(catalog, saved, true)[1].tracks[0].series?.id).toBe('expired');
  expect(() => resolveSeriesDetail(catalogs[0].tracks[0], { ...summaries[1].items[0], media: 'file:///test', lines })).toThrow('resource_unavailable');
});

it.each(catalogs)('keeps one track per $seriesKind item and plays a selected paragraph or utterance at the correct time', async source => {
  const selectTrack = jest.fn();
  const close = jest.fn();
  const current = source.tracks[0];
  const radio = { currentCatalog: source, currentTrack: current, position: 0, mode: 'order', selectTrack } as unknown as RadioPlayerContextValue;
  const tree = await render(<SafeAreaProvider initialMetrics={{ frame: { width: 390, height: 844, x: 0, y: 0 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
    <RadioQueueSheet visible onClose={close} radio={radio}/>
  </SafeAreaProvider>);
  expect(tree.queryByLabelText('筛选播放队列')).toBeNull();
  await fireEvent.press(tree.getByLabelText('展开' + current.title));
  const read = source.seriesKind === 'read';
  await fireEvent.press(tree.getByLabelText(read ? /播放 第 2 段 · Last/ : /播放 第 2 句 · Fuel/));
  expect(selectTrack).toHaveBeenCalledWith(current.id, true, read ? 4 : 2);
  expect(close).toHaveBeenCalledTimes(1);
  await tree.unmount();
});

it('passes the exact occurrence, source and translation when looking up a repeated word', async () => {
  const pause = jest.fn();
  const tree = await render(<RadioSubtitles lineIndex={1} track={catalogs[1].tracks[0]} mode="bilingual" onLookup={pause}/>);
  expect(tree.getByText('燃油检查')).toBeTruthy();
  await fireEvent.press(tree.getByLabelText('查词 fuel'));
  expect(pause).toHaveBeenCalledTimes(1);
  expect(mockLookup).toHaveBeenCalledWith(expect.objectContaining({word: 'fuel', offset: 6, source: 'listen', sentence: lines[1].en, translation: lines[1].zh}));
  await tree.unmount();
});

it('focuses the playing track once and the current paragraph on expansion, without following subsequent progress ticks', async () => {
  jest.useFakeTimers();
  const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => undefined);
  const source = catalogs[0];
  const transcript = Array.from({ length: 360 }, (_, i) => ({
    en: 'Sentence ' + i, zh: '译文 ' + i, start: i * 4, end: (i + 1) * 4, group: Math.floor(i / 3),
  }));
  const tracks = Array.from({ length: 93 }, (_, i) => ({
    ...source.tracks[0], title: 'Article ' + i, id: 'article-' + i,
    series: { ...source.tracks[0].series!, lines: i === 6 ? transcript : undefined },
  }));
  const radio = { currentCatalog: { ...source, tracks }, currentTrack: tracks[6], mode: 'order' };
  const ui = (position: number) => <SafeAreaProvider initialMetrics={{ frame: { width: 390, height: 844, x: 0, y: 0 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
    <RadioQueueSheet visible onClose={jest.fn()} radio={{ ...radio, position } as unknown as RadioPlayerContextValue}/>
  </SafeAreaProvider>;
  try {
    const view = await render(ui(1201));
    await act(() => { jest.advanceTimersByTime(50); });
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ index: 6 }));
    await fireEvent.press(view.getByLabelText('展开Article 6'));
    await act(() => { jest.advanceTimersByTime(50); });
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ index: 107 }));
    const before = scroll.mock.calls.length;
    await view.rerender(ui(1201.25));
    await view.rerender(ui(1225));
    await act(() => { jest.advanceTimersByTime(200); });
    expect(scroll).toHaveBeenCalledTimes(before);
    await view.unmount();
  } finally {
    scroll.mockRestore();
    jest.useRealTimers();
  }
});
