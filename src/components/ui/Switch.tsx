import { Platform, Switch as NativeSwitch } from 'react-native';

export type SwitchProps = {
  accessibilityLabel: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
};

/** Keep native drag, accessibility, and change events for app controls. */
export function Switch({ accessibilityLabel, value, disabled = false, onValueChange }: SwitchProps) {
  return <NativeSwitch
    accessibilityLabel={accessibilityLabel}
    accessibilityRole="switch"
    accessibilityState={{ checked: value, disabled }}
    disabled={disabled}
    value={value}
    onValueChange={onValueChange}
    trackColor={{ false: '#d1d1d6', true: '#34c759' }}
    ios_backgroundColor="#d1d1d6"
    thumbColor={Platform.OS === 'android' ? '#fff' : undefined}
    hitSlop={8}
  />;
}
