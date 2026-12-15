import { useReducedMotion } from 'react-native-reanimated';
import type { SwitchProps } from './Switch';

/** A real checkbox keeps keyboard focus, Space activation, disabled state and screen-reader semantics. */
export function Switch({ accessibilityLabel, value, disabled = false, onValueChange }: SwitchProps) {
  const reduceMotion = useReducedMotion();
  return <label style={{
    position: 'relative', display: 'flex', flex: 'none', alignItems: 'center',
    width: 48, height: 44, marginBlock: -7.5, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? .5 : 1,
  }}>
    <input type="checkbox" role="switch" aria-label={accessibilityLabel} checked={value} disabled={disabled}
      onChange={event => onValueChange(event.currentTarget.checked)}
      style={{
        appearance: 'none', margin: 0, border: 0, borderRadius: 29, width: 48, height: 29, cursor: 'inherit',
        backgroundColor: value ? '#34c759' : '#d1d1d6', outlineOffset: 3,
        transition: reduceMotion ? 'none' : 'background-color .18s',
      }}
    />
    <span aria-hidden="true" style={{
      pointerEvents: 'none', position: 'absolute', left: 2, width: 25, height: 25, borderRadius: '50%',
      backgroundColor: '#fff', boxShadow: '0 2px 5px rgba(0,0,0,.18)', transform: value ? 'translateX(19px)' : 'none',
      transition: reduceMotion ? 'none' : 'transform .18s',
    }} />
  </label>;
}
