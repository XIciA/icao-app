import { TopBar } from '@/components/navigation/TopBar';
import { EmptyState } from '@/components/states/EmptyState';
import { Screen } from '@/components/ui';
import { Download } from '@/components/ui/icons';
import { colors } from '@/theme';

export function DownloadManagementScreen() {
  return (
    <Screen canvas={colors.grouped} header={<TopBar title="下载管理" />}>
      <EmptyState
        description="网页端直接在线练习与同步；如需驻外无网离线使用，请下载 iOS 或 Android 客户端。"
        icon={Download}
        title="网页端无需下载离线包"
        tone="blue"
      />
    </Screen>
  );
}
