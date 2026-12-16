import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop, SvgXml } from 'react-native-svg';
import { ClipboardList, FileText, MessageSquareText, RefreshCw, Route, Crown, Download, GraduationCap, MessageCircle, Settings, Sparkles, Zap, type LucideIcon } from '@/components/ui/icons';
import icons from './service-icons.json';

const symbols = new Map<LucideIcon, keyof typeof icons>([
  [GraduationCap, 'teaching'], [Crown, 'membership'], [Sparkles, 'ai'],
  [Download, 'downloads'], [MessageCircle, 'feedback'], [Settings, 'settings'],
  [FileText, 'lessonForm'], [ClipboardList, 'homework'], [MessageSquareText, 'qa'],
  [RefreshCw, 'space'], [Route, 'training'], [Zap, 'vocabTest'],
]);

export function ServiceIcon({ icon: Icon, color, size = 28 }: { icon: LucideIcon; color: string; size?: number }) {
  const key = 'service' + useId().replace(/[^a-z0-9]/gi, '');
  const name = Icon === Download && color === '#1b8bff' ? 'downloadApp' : symbols.get(Icon);
  const symbol = name && icons[name];
  const glyph = Math.round(size * 16 / 28);
  return <View pointerEvents="none" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <Svg style={{ position: 'absolute' }} width={size} height={size} viewBox="0 0 28 28">
      <Defs><LinearGradient id={key} x1="0" x2="0" y1="0" y2="100%">
        <Stop offset="0" stopColor={symbol?.colors[0] ?? color} /><Stop offset="1" stopColor={symbol?.colors[1] ?? color} />
      </LinearGradient></Defs>
      <Rect width={28} height={28} rx={8} fill={'url(#' + key + ')'} stroke="rgba(15, 23, 42, 0.08)" strokeWidth={0.5} />
    </Svg>
    <View>{symbol ? <SvgXml width={glyph} height={glyph} xml={symbol.svg} /> : <Icon size={glyph} color="white" strokeWidth={2.2} />}</View>
  </View>;
}

export function RecordIcon({ icon: Icon, color, size = 30 }: { icon: LucideIcon; color: string; size?: number }) {
  return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <View style={{ position: 'absolute', width: size, height: size, borderRadius: size * (8.5 / 30), backgroundColor: color, opacity: 0.11 }} />
    <View><Icon size={Math.round(size * (16 / 30))} color={color} strokeWidth={1.8} /></View>
  </View>;
}
