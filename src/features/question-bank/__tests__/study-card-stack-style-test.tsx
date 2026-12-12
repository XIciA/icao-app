import { render } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';

import { StudyCardStack } from '../components/StudyCardStack';

describe('study card stack material', () => {
  it('uses the same white, bordered card material for audio, transcript, and workbench', async () => {
    const screen = await render(
      <StudyCardStack
        onCollapse={jest.fn()}
        onReveal={jest.fn()}
        primary={<View />}
        community={<View testID="community-content"/>}
        revealed
        transcript={<View />}
        workbench={<View />}
      />,
    );

    for (const testID of ['study-card-primary', 'study-card-transcript', 'study-card-workbench','study-card-community']) {
      expect(StyleSheet.flatten(screen.getByTestId(testID).props.style)).toMatchObject({
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.xxl,
        borderWidth: 1,
      });
    }
  });
});

it('collapses community with the other three cards instead of rendering it below the stack',async()=>{
 const screen=await render(<StudyCardStack onCollapse={jest.fn()} onReveal={jest.fn()} primary={<View/>} transcript={<View/>} workbench={<View/>} community={<View testID="community-content"/>} revealed={false}/>);
 expect(screen.getByTestId('study-card-community-collapsed')).toBeTruthy();expect(screen.queryByTestId('community-content')).toBeNull();expect(screen.queryByTestId('study-card-community')).toBeNull();
});
