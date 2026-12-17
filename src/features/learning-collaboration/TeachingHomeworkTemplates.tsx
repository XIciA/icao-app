import { InlineLoadingState } from '@/components/states/EmptyState';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import type { TeachingHomeworkTemplate } from '@icao/contracts/learning-collaboration';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, TextField } from '@/components/ui';
import { ClipboardList, Plus } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';
import { collaborationRequest } from './client';
import { TeachingEmptyState } from './TeachingEmptyState';

function TemplateLoginButton() {
  const login = useLoginEntry();
  return <Button style={styles.action} variant="outline" onPress={() => login('/teaching?view=homework')}>重新登录</Button>;
}

export function TeachingHomeworkTemplates({ onBack, onSelect }: { onBack: () => void; onSelect?: (template: TeachingHomeworkTemplate) => void }) {
  const [templates, setTemplates] = useState<TeachingHomeworkTemplate[]>([]);
  const [editing, setEditing] = useState<TeachingHomeworkTemplate | 'new'>();
  const [loading, setLoading] = useState(true); const [error, setError] = useState<unknown>(undefined); const [removing, setRemoving] = useState('');
  const mounted = useRef(true);
  async function load() { setLoading(true); setError(undefined); try { const result = await collaborationRequest<{ templates: TeachingHomeworkTemplate[] }>('/homework-templates'); if (mounted.current) setTemplates(result.templates); } catch (cause) { if (mounted.current) setError(cause ?? new Error('templates_load_failed')); } finally { if (mounted.current) setLoading(false); } }
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, []);
  const back = useLocalBack(Boolean(editing || onSelect), () => editing ? setEditing(undefined) : onBack(), editing ? 'editor' : 'templates');
  if (editing) return <TemplateEditor initial={editing === 'new' ? undefined : editing} onBack={back} onSave={template => { setTemplates(current => [template, ...current.filter(value => value.id !== template.id)]); setEditing(undefined); }} />;
  const classifiedError = error !== undefined ? classifyRequestError(error) : undefined;
  return <Screen scroll header={<TopBar title={onSelect ? '套用模板' : '我的作业模板'} onBack={back} />} contentStyle={styles.page}>
    <Button style={styles.action} leading={<Plus size={18} color={colors.primaryForeground} />} onPress={() => setEditing('new')}>新建模板</Button>
    {loading ? <InlineLoadingState label="正在加载模板" /> : error !== undefined ? <Card style={styles.section}><AppText>{formatInlineRequestError(error, '模板加载失败') || '模板加载失败'}</AppText>{classifiedError?.action === 'login' ? <TemplateLoginButton /> : classifiedError?.action === 'none' ? null : <Button style={styles.action} variant="outline" onPress={() => void load()}>重新加载</Button>}</Card> : templates.length ? templates.map(template => <Card key={template.id} style={styles.section}><AppText variant="cardTitle">{template.title}</AppText><AppText variant="caption">{template.tasks.length} 项任务</AppText>{template.tasks.slice(0, 2).map((task, index) => <AppText key={index} numberOfLines={2}>{index + 1}. {task}</AppText>)}<View style={styles.actions}>{onSelect ? <Button onPress={() => onSelect(template)}>使用模板</Button> : null}<Button variant="outline" onPress={() => setEditing(template)}>编辑</Button><Button variant="outline" disabled={Boolean(removing)} onPress={() => Alert.alert('删除模板？', `“${template.title}”将从你的模板中移除，已布置的作业会保留。`, [{ text: '取消', style: 'cancel' }, { text: '删除', style: 'destructive', onPress: () => { setRemoving(template.id); void collaborationRequest(`/homework-templates/${template.id}`, { method: 'DELETE' }).then(() => { if (mounted.current) setTemplates(values => values.filter(value => value.id !== template.id)); }).catch(cause => Alert.alert('删除失败', formatInlineRequestError(cause, '请重试') || '请重试')).finally(() => { if (mounted.current) setRemoving(''); }); } }])}>{removing === template.id ? '正在删除' : '删除'}</Button></View></Card>) : <TeachingEmptyState title="暂无模板" icon={ClipboardList} />}
  </Screen>;
}
function TemplateEditor({ initial, onBack, onSave }: { initial?: TeachingHomeworkTemplate; onBack: () => void; onSave: (template: TeachingHomeworkTemplate) => void }) {
  const [id] = useState(() => initial?.id ?? randomUUID()); const [title, setTitle] = useState(initial?.title ?? ''); const [tasks, setTasks] = useState(initial?.tasks ?? ['']); const [busy, setBusy] = useState(false); const lock = useRef(false);
  async function save() {
    if (lock.current) return;
    if (!title.trim() || tasks.some(task => !task.trim())) { Alert.alert('请补全模板', '填写标题及每条任务。'); return; }
    lock.current = true; setBusy(true);
    try { const template = await collaborationRequest<TeachingHomeworkTemplate>(initial ? `/homework-templates/${id}` : '/homework-templates', { method: initial ? 'PATCH' : 'POST', body: { ...(initial ? {} : { id }), title: title.trim(), tasks: tasks.map(task => task.trim()) } }); onSave(template); }
    catch (cause) { Alert.alert('保存失败', formatInlineRequestError(cause, '请重试，已填写的内容会保留。') || '请重试，已填写的内容会保留。'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Screen scroll keyboard header={<TopBar title={initial ? '编辑模板' : '新建模板'} onBack={onBack} />} contentStyle={styles.page}><TextField label="模板标题" accessibilityLabel="模板标题" value={title} onChangeText={setTitle} maxLength={200} editable={!busy} />{tasks.map((task, index) => <Card key={index} style={styles.section}><TextField label={`任务 ${index + 1}`} accessibilityLabel={`任务 ${index + 1}`} value={task} onChangeText={text => setTasks(values => values.map((value, position) => index === position ? text : value))} maxLength={20000} multiline editable={!busy} />{tasks.length > 1 ? <Button style={styles.action} variant="outline" disabled={busy} onPress={() => setTasks(values => values.filter((_, position) => position !== index))}>移除任务 {index + 1}</Button> : null}</Card>)}<View style={styles.actions}>{tasks.length < 30 ? <Button variant="outline" disabled={busy} leading={<Plus size={16} color={colors.foreground} />} onPress={() => setTasks(values => [...values, ''])}>添加任务</Button> : null}<Button disabled={busy} onPress={() => void save()}>{busy ? '正在保存' : '保存模板'}</Button></View></Screen>;
}
const styles = StyleSheet.create({ page: { gap: spacing[5], paddingTop: spacing[5], paddingBottom: 52, alignSelf: 'center', width: '100%', maxWidth: 776 }, section: { gap: spacing[3] }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }, action: { alignSelf: 'flex-start' } });
