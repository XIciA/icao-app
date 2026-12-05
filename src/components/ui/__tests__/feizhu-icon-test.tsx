import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { colors } from '@/theme';
import { FeizhuIcon } from '../FeizhuIcon';

type JsonNode = { type: string; props: Record<string, unknown>; children: (JsonNode | string)[] | null };

function collectByType(node: JsonNode | JsonNode[] | null, match: (type: string) => boolean, out: JsonNode[] = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const item of node) collectByType(item, match, out);
    return out;
  }
  if (match(node.type)) out.push(node);
  if (node.children) {
    for (const child of node.children) {
      if (typeof child !== 'string') collectByType(child, match, out);
    }
  }
  return out;
}

const originalPlatform = Platform.OS;

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
});

describe('<FeizhuIcon />', () => {
  it('renders pure-path brand mark geometry without platform-sensitive transforms', async () => {
    const screen = await render(<FeizhuIcon size={18} />);
    const tree = screen.toJSON() as JsonNode;
    const paths = collectByType(tree, (type) => /path/i.test(type));

    expect(tree.props.width).toBe(18);
    expect(tree.props.height).toBe(18);
    expect(tree.props.viewBox ?? tree.props.vbWidth).toBeDefined();
    expect(paths).toHaveLength(4);
    for (const node of paths) {
      expect(node.props.transform).toBeUndefined();
      expect(node.props.d).toBeTruthy();
    }
  });

  it('uses aria-hidden on web and accessibilityElementsHidden on native', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const web = await render(<FeizhuIcon />);
    const webTree = web.toJSON() as JsonNode;
    expect(webTree.props['aria-hidden']).toBe(true);
    expect(webTree.props.accessibilityElementsHidden).toBeUndefined();

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    const native = await render(<FeizhuIcon color={colors.primaryForeground} size={40} />);
    const nativeTree = native.toJSON() as JsonNode;
    expect(nativeTree.props.accessibilityElementsHidden).toBe(true);
    expect(nativeTree.props.width).toBe(40);
    expect(nativeTree.props.height).toBe(40);
  });
});
