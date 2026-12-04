import { View } from 'react-native';
import { AppText } from '@/components/ui';
import { colors, fonts, radii, spacing } from '@/theme';
export function TeachingSelectField<T extends string>({ label, options, value, onChange, disabled }: { label:string; options:Record<T,string>; value:T; onChange:(value:T)=>void; disabled?:boolean }) {
  return <View style={{ gap: spacing[2] }}><AppText variant="button">{label}</AppText><select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value as T)} style={{ boxSizing: 'border-box', width: '100%', minHeight: 48, padding: `0 ${spacing[3.5]}px`, border: `1px solid ${colors.input}`, borderRadius: radii.md, backgroundColor: colors.card, color: colors.foreground, fontFamily: fonts.sansRegular, fontSize: 14 }}>{(Object.keys(options) as T[]).map(key=><option key={key} value={key}>{options[key]}</option>)}</select></View>;
}
