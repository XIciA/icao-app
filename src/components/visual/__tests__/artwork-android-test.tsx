import { render } from '@testing-library/react-native';
import { Artwork } from '../Artwork.android';

const mockDraw = jest.fn();
jest.mock('expo-image', () => ({
  Image: (props: unknown) => { mockDraw(props); return null; },
}));
jest.mock('../artwork-sources', () => ({
  artworkSources: { 'vocab-preview': 31, 'vocab-level4': 32, 'vocab-level5': 33 },
}));

describe('Android bundled cover images', () => {
  it('loads the matching local drawable at mount and when a card is reused', async () => {
    const style = { width: 118, height: 157 };
    const page = await render(<Artwork id="vocab-preview" style={style} />);
    for (const [id, source] of [['vocab-preview', 31], ['vocab-level4', 32], ['vocab-level5', 33]] as const) {
      if (source !== 31) await page.rerender(<Artwork id={id} style={style} />);
      expect(mockDraw).toHaveBeenLastCalledWith(expect.objectContaining({
        source, style, contentFit: 'cover', accessible: false, recyclingKey: id, transition: 0,
      }));
    }
    mockDraw.mockClear();
    await page.rerender(<Artwork id="unknown" style={style} />);
    expect(mockDraw).not.toHaveBeenCalled();
  });
});
