import type { Href } from 'expo-router';
import { FileDown, Headphones, Sparkles, Timer, type LucideIcon } from '@/components/ui/icons';
import type { QuestionBankId } from '../types';

export type BankTool = 'radio' | 'mock-exam' | 'pdf' | 'voice-study';
type ToolRow = {
  id: BankTool;
  label: string;
  Icon: LucideIcon;
  color: string;
  accessibilityLabel?: string;
  bank?: QuestionBankId;
};

const tools: readonly ToolRow[] = [
  { id: 'radio', label: '打开随身听', Icon: Headphones, color: '#009CBD' },
  { id: 'mock-exam', label: '模拟练习', Icon: Timer, color: '#21A457' },
  { id: 'pdf', label: '导出 / 打印 PDF', accessibilityLabel: '导出900句 PDF', Icon: FileDown, color: '#007AFF', bank: 'sentences900' },
  { id: 'voice-study', label: 'AI 口语对练', Icon: Sparkles, color: '#5856D6', bank: 'opi' },
];

export function bankTools(bankId: QuestionBankId) {
  return tools.filter(tool => !tool.bank || tool.bank === bankId);
}

export function openBankTool(bankId: QuestionBankId, tool: BankTool, push: (href: Href) => void, exportPdf: () => void) {
  if (!bankTools(bankId).some(entry => entry.id === tool)) return;
  if (tool === 'pdf') exportPdf();
  else if (tool === 'voice-study') push('/content/voice-study');
  else push({ pathname: '/content/[slug]', params: { slug: tool, bankId } });
}
