import { InlineLoadingState } from '@/components/states/EmptyState';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import type { TeachingHomeworkTemplate } from '@icao/contracts/learning-collaboration';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen, TextField } from '@/components/ui';
import { ClipboardList, Plus } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';
import { collaborationRequest } from './client';
import { teachingStyles } from './TeachingControls';
import { TeachingEmptyState } from './TeachingEmptyState';

function TemplateLoginButton() {
  const login = useLoginEntry();
  return <Button style={styles.action} size="sm" variant="tinted" onPress={() => login('/teaching?view=homework')}>重新登录</Button>;
}

export function TeachingHomeworkTemplates({ onBack, onSelect }: { onBack: () => void; onSelect?: (template: TeachingHomeworkTemplate) => void }) {
  const [templates, setTemplates] = useState<TeachingHomeworkTemplate[]>([]);
  const [editing, setEditing] = useState<TeachingHomeworkTemplate | 'new'>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(undefined);
  const [removing, setRemoving] = useState('');
  const mounted = useRef(true);

  async function load() {
    setLoading(true);
    setError(undefined);
    try {
      const result = await collaborationRequest<{ templates: TeachingHomeworkTemplate[] }>('/homework-templates');
      if (mounted.current) setTemplates(result.templates);
    } catch (cause) {
      if (mounted.current) setError(cause ?? new Error('templates_load_failed'));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; };
  }, []);

  const back = useLocalBack(Boolean(editing || onSelect), () => editing ? setEditing(undefined) : onBack(), editing ? 'editor' : 'templates');

  if (editing) {
    return (
      <TemplateEditor
        initial={editing === 'new' ? undefined : editing}
        onBack={back}
        onSave={template => {
          setTemplates(current => [template, ...current.filter(value => value.id !== template.id)]);
          setEditing(undefined);
        }}
      />
    );
  }

  const classifiedError = error !== undefined ? classifyRequestError(error) : undefined;

  return (
    <Screen
      scroll
      header={
        <TopBar
          title={onSelect ? '套用模板' : '我的作业模板'}
          onBack={back}
          actionWidth={114}
          right={
            <Button
              size="sm"
              variant="tinted"
              leading={<Plus size={15} color={colors.primary} />}
              onPress={() => setEditing('new')}
            >
              新建模板
            </Button>
          }
        />
      }
      contentStyle={styles.page}
    >
      {loading ? (
        <InlineLoadingState label="正在加载模板" />
      ) : error !== undefined ? (
        <View style={styles.card}>
          <AppText>{formatInlineRequestError(error, '模板加载失败') || '模板加载失败'}</AppText>
          {classifiedError?.action === 'login' ? (
            <TemplateLoginButton />
          ) : classifiedError?.action === 'none' ? null : (
            <Button style={styles.action} size="sm" variant="tinted" onPress={() => void load()}>
              重新加载
            </Button>
          )}
        </View>
      ) : templates.length ? (
        <>
          <View style={styles.sectionHead}>
            <AppText style={styles.sectionLabel}>作业模板</AppText>
            <AppText style={styles.sectionSummary}>{templates.length} 套</AppText>
          </View>
          {templates.map(template => (
            <View key={template.id} style={styles.card}>
              <View style={styles.cardHead}>
                <AppText style={styles.cardTitle} numberOfLines={2}>{template.title}</AppText>
                <AppText style={styles.taskCount}>{template.tasks.length} 项任务</AppText>
              </View>
              <View style={styles.previewList}>
                {template.tasks.slice(0, 2).map((task, index) => (
                  <AppText key={index} style={styles.previewLine} numberOfLines={2}>
                    {index + 1}. {task}
                  </AppText>
                ))}
                {template.tasks.length > 2 ? (
                  <AppText style={styles.moreCount}>等共 {template.tasks.length} 项任务</AppText>
                ) : null}
              </View>
              <View style={styles.actions}>
                {onSelect ? (
                  <Button size="sm" onPress={() => onSelect(template)}>使用模板</Button>
                ) : null}
                <Button size="sm" variant="secondary" surface="grouped" onPress={() => setEditing(template)}>
                  编辑
                </Button>
                <Button
                  size="sm"
                  variant="softDestructive"
                  disabled={Boolean(removing)}
                  onPress={() => Alert.alert(
                    '删除模板？',
                    `“${template.title}”将从你的模板中移除，已布置的作业会保留。`,
                    [
                      { text: '取消', style: 'cancel' },
                      {
                        text: '删除',
                        style: 'destructive',
                        onPress: () => {
                          setRemoving(template.id);
                          void collaborationRequest(`/homework-templates/${template.id}`, { method: 'DELETE' })
                            .then(() => {
                              if (mounted.current) setTemplates(values => values.filter(value => value.id !== template.id));
                            })
                            .catch(cause => Alert.alert('删除失败', formatInlineRequestError(cause, '请重试') || '请重试'))
                            .finally(() => { if (mounted.current) setRemoving(''); });
                        },
                      },
                    ],
                  )}
                >
                  {removing === template.id ? '正在删除' : '删除'}
                </Button>
              </View>
            </View>
          ))}
        </>
      ) : (
        <TeachingEmptyState title="暂无模板" icon={ClipboardList} />
      )}
    </Screen>
  );
}

function TemplateEditor({ initial, onBack, onSave }: {
  initial?: TeachingHomeworkTemplate;
  onBack: () => void;
  onSave: (template: TeachingHomeworkTemplate) => void;
}) {
  const [id] = useState(() => initial?.id ?? randomUUID());
  const [title, setTitle] = useState(initial?.title ?? '');
  const [tasks, setTasks] = useState(initial?.tasks ?? ['']);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  async function save() {
    if (lock.current) return;
    if (!title.trim() || tasks.some(task => !task.trim())) {
      Alert.alert('请补全模板', '填写标题及每条任务。');
      return;
    }
    lock.current = true; setBusy(true);
    try {
      const template = await collaborationRequest<TeachingHomeworkTemplate>(
        initial ? `/homework-templates/${id}` : '/homework-templates',
        {
          method: initial ? 'PATCH' : 'POST',
          body: { ...(initial ? {} : { id }), title: title.trim(), tasks: tasks.map(task => task.trim()) },
        },
      );
      onSave(template);
    } catch (cause) {
      Alert.alert('保存失败', formatInlineRequestError(cause, '请重试，已填写的内容会保留。') || '请重试，已填写的内容会保留。');
    } finally {
      lock.current = false; setBusy(false);
    }
  }

  return (
    <Screen scroll keyboard header={<TopBar title={initial ? '编辑模板' : '新建模板'} onBack={onBack} />} contentStyle={styles.page}>
      <View style={styles.card}>
        <TextField
          label="模板标题"
          accessibilityLabel="模板标题"
          placeholder="例如：五级故事复诵巩固"
          value={title}
          onChangeText={setTitle}
          maxLength={200}
          editable={!busy}
        />
      </View>

      <View style={styles.sectionHead}>
        <AppText style={styles.sectionLabel}>模板任务</AppText>
        <AppText style={styles.sectionSummary}>{tasks.length} 项</AppText>
      </View>

      {tasks.map((task, index) => (
        <View key={index} style={styles.card}>
          <TextField
            label={`任务 ${index + 1}`}
            accessibilityLabel={`任务 ${index + 1}`}
            placeholder="填写任务内容与提交要求"
            value={task}
            onChangeText={text => setTasks(values => values.map((value, position) => index === position ? text : value))}
            maxLength={20000}
            multiline
            editable={!busy}
          />
          {tasks.length > 1 ? (
            <Button
              style={styles.action}
              size="sm"
              variant="softDestructive"
              disabled={busy}
              onPress={() => setTasks(values => values.filter((_, position) => position !== index))}
            >
              移除任务 {index + 1}
            </Button>
          ) : null}
        </View>
      ))}

      <View style={styles.footer}>
        {tasks.length < 30 ? (
          <Button
            style={styles.footerBtn}
            variant="secondary"
            disabled={busy}
            leading={<Plus size={16} color={colors.foreground} />}
            onPress={() => setTasks(values => [...values, ''])}
          >
            添加任务
          </Button>
        ) : null}
        <Button style={styles.footerPrimary} disabled={busy} loading={busy} onPress={() => void save()}>
          {busy ? '正在保存' : '保存模板'}
        </Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: teachingStyles.page,
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: -4,
  },
  sectionLabel: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6E6E73' },
  sectionSummary: { fontSize: 12.5, lineHeight: 17, color: '#8E8E93', fontVariant: ['tabular-nums'] },
  card: {
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: colors.foreground,
  },
  taskCount: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: '#8E8E93',
    fontVariant: ['tabular-nums'],
  },
  previewList: { gap: 4 },
  previewLine: { fontSize: 13.5, lineHeight: 20, color: '#6E6E73' },
  moreCount: { fontSize: 12, lineHeight: 16, color: '#8E8E93', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2], paddingTop: 2 },
  action: { alignSelf: 'flex-start' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 4 },
  footerBtn: { flexGrow: 1, minWidth: 124 },
  footerPrimary: { flexGrow: 1.4, minWidth: 150 },
});
