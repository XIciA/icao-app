import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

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
        borderColor: 'rgba(60,60,67,0.06)',
        borderRadius: 24,
        borderWidth: 0.5,
      });
    }
  });
});

it('collapses community with the other three cards instead of rendering it below the stack',async()=>{
 const screen=await render(<StudyCardStack onCollapse={jest.fn()} onReveal={jest.fn()} primary={<View/>} transcript={<View/>} workbench={<View/>} community={<View testID="community-content"/>} revealed={false}/>);
 expect(screen.getByTestId('study-card-community-collapsed')).toBeTruthy();expect(screen.queryByTestId('community-content')).toBeNull();expect(screen.queryByTestId('study-card-community')).toBeNull();
});

it('expands by tapping the stack peek and hides the action for a locked exam', async () => {
  const reveal = jest.fn();
  const deck = (allowPeek: boolean) => <StudyCardStack allowPeek={allowPeek} onCollapse={jest.fn()} onReveal={reveal} primary={<View />} transcript={<View />} workbench={<View />} revealed={false} />;
  const screen = await render(deck(true));
  await fireEvent.press(screen.getByLabelText('展开答案与解析'));
  expect(reveal).toHaveBeenCalledTimes(1);
  await screen.rerender(deck(false));
  expect(screen.queryByLabelText('展开答案与解析')).toBeNull();
});
