import { EmptyState, type StateTone } from '@/components/states/EmptyState';
import { FileText, type LucideIcon } from '@/components/ui/icons';

type Props = {
  title: string;
  description?: string;
  icon?: LucideIcon;
  tone?: StateTone;
  actionLabel?: string;
  onAction?: () => void;
  embedded?: boolean;
};

/** A borderless, optically centered empty state for teaching lists and sections. */
export function TeachingEmptyState({ title, description, icon = FileText, tone = 'neutral', actionLabel, onAction, embedded = false }: Props) {
  return (
    <EmptyState
      actionLabel={actionLabel}
      compact={embedded}
      description={description}
      icon={icon}
      onAction={onAction}
      title={title}
      tone={tone}
    />
  );
}
