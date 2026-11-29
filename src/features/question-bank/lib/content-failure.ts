/** Shared meaning for content failures; callers only choose navigation. */
export function contentFailure(error: unknown): { title: string; description: string; action: 'none' | 'download' | 'retry' | 'login' | 'membership'; kind: 'download' | 'verification' | 'failure' | 'login' | 'network' | 'service' | 'permission' | 'membership' } | undefined {
  const code = (error as { code?: string })?.code;
  const status = (error as { status?: number })?.status;
  if (status === 401) return { title: '请重新登录后继续', description: '重新登录后可返回当前学习位置。', action: 'login', kind: 'login' };
  if (code === 'membership_required') return { title: '这部分内容需要会员', description: '请查看会员权益后继续。', action: 'membership', kind: 'membership' };
  if (status === 403) return { title: '当前账号无法访问这部分内容', description: '请确认账号权限，或返回其他内容。', action: 'none', kind: 'permission' };
  if (status === 429 || status && status >= 500) return { title: '服务暂时繁忙', description: '请稍后重试。', action: 'retry', kind: 'service' };
  if (code === 'network_error' || code === 'request_timeout' || error instanceof TypeError && /network|fetch/i.test(error.message)) return { title: '暂时无法连接网络', description: '请检查网络后重试。', action: 'retry', kind: 'network' };
  switch (code) {
    case 'offline_content_incomplete': return { title: '这部分内容未下载', description: '联网后可继续学习。', action: 'download' as const, kind: 'download' as const };
    case 'offline_content_missing': return { title: '内容未下载', description: '联网后可学习。', action: 'download' as const, kind: 'download' as const };
    case 'offline_content_outdated':
    case 'offline_resource_outdated': return { title: '内容需要更新', description: '联网更新对应题库后可继续学习。', action: 'download' as const, kind: 'download' as const };
    case 'offline_authorization_required': return { title: '需要联网验证', description: '联网验证后可继续使用本机内容。', action: 'retry' as const, kind: 'verification' as const };
    case 'offline_resource_unavailable': return { title: '本机内容不可用', description: '联网修复下载后可继续学习。', action: 'download' as const, kind: 'download' as const };
    default: return undefined;
  }
}
