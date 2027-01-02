import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import {
  teachingHomeworkStatus,
  teachingTimeLabel,
  type TeachingDashboard,
  type TeachingItem,
  type TeachingMessage,
  type TeachingTask,
} from '@icao/contracts/learning-collaboration';
import { TeachingGroup, TeachingRow, TeachingSegments, teachingStyles } from './TeachingControls';
import { TeachingStatus, homeworkStatusLabels } from './TeachingStatus';
import { randomUUID } from 'expo-crypto';
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Button, Screen, TextField } from '@/components/ui';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  History,
  Layers,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Users,
} from '@/components/ui/icons';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { colors, radii, spacing } from '@/theme';
import { AudioMessageComposer } from './AudioMessageComposer';
import { TeachingMessageEntry as Message } from './TeachingMessageEntry';
import { useTeachingRead } from './TeachingUnread';
import { StudentPicker, localDate } from './TeachingLessons';
import { studentColor } from './TeachingCalendarMarker';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingHomeworkTemplates } from './TeachingHomeworkTemplates';

export type HomeworkDraft = { id: string; studentIds: string[]; title: string; tasks: string[] };
export type HomeworkMessageDraft = { id: string; text: string; mediaIds: string[] };
export function homeworkCompleted(item: TeachingItem) { return Boolean(item.data.tasks?.length && item.data.tasks.every(task => task.submissions.length > 0)); }
const dateLabel = teachingTimeLabel;
type EditMessage = (text: string) => Promise<void>;

export function TeachingHomework({ dashboard, onBack, onCreate, onEdit, onSubmitTask, onFeedback, onStudentSpace, onSync, initialMode = 'list', initialItemId }: {
  dashboard: TeachingDashboard; onBack: () => void; onCreate: (value: HomeworkDraft) => Promise<void>;
  onSubmitTask: (itemId: string, taskId: string, value: HomeworkMessageDraft) => Promise<void>;
  onFeedback: (itemId: string, value: HomeworkMessageDraft) => Promise<void>;
  onStudentSpace: (studentId: string, homeworkId: string) => void; onSync: (teacherId: string) => Promise<void>;
  onEdit?: (id: string, body: unknown) => Promise<void>; initialMode?: 'list' | 'create'; initialItemId?: string;
}) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState(initialMode === 'create' ? 'create' : initialItemId ?? 'list');
  const [statusFilter, setStatusFilter] = useState('');
  const [filter, setFilter] = useState('');
  const [syncing, setSyncing] = useState(false);
  const teacher = dashboard.profile?.role === 'teacher';
  const relationIds = dashboard.relations.map(r => r.studentId);
  const pool = dashboard.items.filter(item => item.kind === 'homework' && item.status !== 'void' && (!filter || item.studentId === filter));
  const assignments = pool.filter(item => !statusFilter || teachingHomeworkStatus(item) === statusFilter);
  const filters = ['', 'pending', 'submitted', 'completed'].map((value, index) => ({
    value, label: ['全部', '待提交', '待批阅', '已完成'][index],
    count: value ? pool.filter(item => teachingHomeworkStatus(item) === value).length : pool.length,
  }));
  const item = dashboard.items.find(record => record.kind === 'homework' && record.id === view);
  useTeachingRead(!editing ? item : undefined);
  const personName = (id: string) => dashboard.profile?.userId === id ? dashboard.profile.name : dashboard.relations.find(r => teacher ? r.studentId === id : r.teacherId === id)?.name;
  const syncLock = useRef(false);
  const pendingIds = useRef(new Map<string, { fingerprint: string; id: string }>());
  const message = (key: string, text: string, mediaIds: string[]) => {
    const fingerprint = JSON.stringify([text, mediaIds]);
    const previous = pendingIds.current.get(key);
    const value = previous?.fingerprint === fingerprint ? previous : { fingerprint, id: randomUUID() };
    pendingIds.current.set(key, value);
    return { id: value.id, text, mediaIds };
  };
  const back = useLocalBack(!editing && view !== 'list' && view !== 'create', () => {
    if (view === 'list') onBack();
    else setView('list');
  }, view);

  if (editing && item && onEdit) {
    return (
      <HomeworkForm
        dashboard={dashboard}
        initial={item}
        onBack={() => setEditing(false)}
        onSubmit={async draft => {
          await onEdit(item.id, {
            kind: 'requirements',
            title: draft.title,
            tasks: draft.tasks.map((text, i) => ({ id: item.data.tasks?.[i]?.id ?? randomUUID(), text })),
          });
          setEditing(false);
        }}
      />
    );
  }
  if (view === 'create') {
    return (
      <HomeworkForm
        dashboard={dashboard}
        onBack={() => setView('list')}
        onSubmit={async draft => {
          await onCreate(draft);
          setView('list');
        }}
      />
    );
  }

  const active = item?.status !== 'void';
  const taskList = item?.data.tasks ?? [];
  const submittedCount = taskList.filter(t => t.submissions.length > 0).length;
  const counterpartyName = item
    ? (teacher
      ? dashboard.relations.find(relation => relation.studentId === item.studentId)?.name
      : dashboard.relations.find(relation => relation.teacherId === item.teacherId)?.name)
    : undefined;
  const hasTeacherRelation = item ? dashboard.relations.some(relation => relation.teacherId === item.teacherId) : false;

  const triggerSync = () => {
    if (!item) return;
    const relation = dashboard.relations.find(value => value.teacherId === item.teacherId);
    if (!relation) return;
    const run = async () => {
      if (syncLock.current) return;
      syncLock.current = true; setSyncing(true);
      try { await onSync(item.teacherId); }
      catch (error) { Alert.alert('未能同步', error instanceof Error ? error.message : '请稍后重试'); }
      finally { syncLock.current = false; setSyncing(false); }
    };
    if (!relation.sharedAt) {
      Alert.alert('共享学习记录？', `将学习记录和已保存的录音分享给${relation.name}。同步不会代替提交作业。`, [
        { text: '取消', style: 'cancel' },
        { text: '共享并同步', onPress: () => void run() },
      ]);
    } else {
      void run();
    }
  };

  const heroCard = item ? (
    <View style={styles.heroCard}>
      <View style={styles.heroTop}>
        <View style={styles.heroCopy}>
          {counterpartyName ? (
            <View style={styles.eyebrowRow}>
              {teacher ? <View style={[styles.studentDot, { backgroundColor: studentColor(item.studentId, relationIds) }]} /> : null}
              <AppText style={styles.eyebrow}>{counterpartyName}</AppText>
            </View>
          ) : null}
          <AppText style={styles.heroTitle}>{item.title}</AppText>
          <AppText style={styles.heroMeta}>
            已提交 {submittedCount} / {taskList.length} 项任务
          </AppText>
        </View>
        <HomeworkStatus item={item} />
      </View>

      {item.data.requirementsUpdatedAt ? (
        <View style={styles.updateNotice}>
          <AppText style={styles.updateNoticeText}>
            要求已更新 · {dateLabel(item.data.requirementsUpdatedAt)}，此前提交已保留
          </AppText>
        </View>
      ) : null}

      {(teacher || hasTeacherRelation) ? (
        <>
          <View style={styles.hairline} />
          <View style={styles.actions}>
            {teacher ? (
              <Button
                size="sm"
                variant="tinted"
                leading={<BookOpen size={14} color={colors.primary} />}
                onPress={() => onStudentSpace(item.studentId, item.id)}
              >
                学习空间
              </Button>
            ) : hasTeacherRelation ? (
              <Button
                size="sm"
                variant="tinted"
                disabled={syncing}
                loading={syncing}
                leading={<RefreshCw size={14} color={colors.primary} />}
                onPress={triggerSync}
              >
                {syncing ? '正在同步' : '同步学习'}
              </Button>
            ) : null}
            {teacher && onEdit && active ? (
              <Button
                size="sm"
                variant="secondary"
                surface="grouped"
                leading={<Pencil size={14} color="#3A3A3C" />}
                onPress={() => setEditing(true)}
              >
                修改要求
              </Button>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  ) : null;

  const taskCards = item ? (
    <View style={styles.stack}>
      {taskList.length > 0 ? (
        <View style={styles.sectionHead}>
          <AppText style={styles.sectionLabel}>任务清单</AppText>
          <AppText style={styles.sectionSummary}>{taskList.length} 项</AppText>
        </View>
      ) : null}
      {taskList.map((task, index) => (
        <TaskBlock
          key={`${item.id}:${task.id}`}
          task={task}
          author={personName(item.studentId)}
          status={teachingHomeworkStatus({ ...item, data: { ...item.data, tasks: [task] } })}
          number={index + 1}
          canSubmit={!teacher && active}
          onEdit={!teacher && onEdit && active
            ? submission => text => onEdit(item.id, { kind: 'submission', taskId: task.id, message: { id: submission.id, text, mediaIds: submission.mediaIds } })
            : undefined}
          onSubmit={async (text, ids) => {
            await onSubmitTask(item.id, task.id, message(task.id, text, ids));
            pendingIds.current.delete(task.id);
          }}
        />
      ))}
    </View>
  ) : null;

  const feedbackAndHistory = item ? (
    <View style={styles.stack}>
      <FeedbackBlock
        key={`feedback:${item.id}`}
        messages={item.data.messages ?? []}
        author={personName(item.teacherId)}
        canWrite={teacher && active}
        onEdit={teacher && onEdit && active
          ? entry => text => onEdit(item.id, { kind: 'feedback', message: { id: entry.id, text, mediaIds: entry.mediaIds } })
          : undefined}
        onSubmit={async (text, ids) => {
          await onFeedback(item.id, message(item.id, text, ids));
          pendingIds.current.delete(item.id);
        }}
      />
      {item.data.history?.length ? (
        <View style={styles.historyCard}>
          <Disclosure label={`修改记录（${item.data.history.length}）`} icon>
            <View style={styles.disclosureStack}>
              {[...item.data.history].reverse().map((h, n) => (
                <Revision key={`${h.at}:${n}`} number={item.data.history!.length - n} at={h.at} data={h.data} />
              ))}
            </View>
          </Disclosure>
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <Screen
      scroll
      keyboard
      header={
        <TopBar
          title={item ? '作业详情' : teacher ? '作业管理' : '我的作业'}
          onBack={back}
          actionWidth={!item && teacher ? 114 : undefined}
          right={!item && teacher ? (
            <Button
              size="sm"
              variant="tinted"
              leading={<Plus size={15} color={colors.primary} />}
              onPress={() => setView('create')}
            >
              布置作业
            </Button>
          ) : undefined}
        />
      }
      contentStyle={item && wide ? styles.wideDetailPage : styles.page}
    >
      {item ? (
        wide ? (
          <View style={styles.split}>
            <View style={styles.splitMain}>
              {heroCard}
              {taskCards}
            </View>
            <View style={styles.splitSide}>
              {feedbackAndHistory}
            </View>
          </View>
        ) : (
          <View style={styles.stack}>
            {heroCard}
            {taskCards}
            {feedbackAndHistory}
          </View>
        )
      ) : (
        <>
          {teacher ? (
            <View style={styles.section}>
              <StudentPicker relations={dashboard.relations} value={filter} onChange={setFilter} allowAll />
            </View>
          ) : null}
          <View style={styles.segmentsWrap}>
            <TeachingSegments choices={filters} selected={statusFilter} onSelect={setStatusFilter} />
          </View>
          <TeachingGroup heading={statusFilter ? filters.find(f => f.value === statusFilter)!.label + '作业' : '全部作业'} summary={`${assignments.length} 份`}>
            {assignments.length ? assignments.map((value, index) => (
              <TeachingRow
                key={value.id}
                first={!index}
                title={value.title}
                unread={value.unread}
                lead={teacher ? (
                  <View style={[styles.listStudentDot, { backgroundColor: studentColor(value.studentId, relationIds) }]} />
                ) : undefined}
                detail={`${teacher ? `${personName(value.studentId) || '学生'} · ` : ''}${value.data.tasks?.filter(task => task.submissions.length).length ?? 0} / ${value.data.tasks?.length ?? 0} 项已提交`}
                onPress={() => setView(value.id)}
                status={<HomeworkStatus item={value} />}
              />
            )) : <TeachingEmptyState embedded title="暂无作业" icon={ClipboardList} />}
          </TeachingGroup>
        </>
      )}
    </Screen>
  );
}

function HomeworkStatus({ item }: { item: TeachingItem }) {
  const status = teachingHomeworkStatus(item);
  return <TeachingStatus label={homeworkStatusLabels[status]} tone={status === 'completed' ? 'completed' : status === 'submitted' ? 'pending' : 'neutral'} />;
}

function Disclosure({ label, children, icon = false }: { label: string; children: ReactNode; icon?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.disclosureGroup}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(value => !value)}
        style={({ pressed }) => [styles.disclosure, pressed && styles.disclosurePressed]}
      >
        {icon ? <History size={16} color={colors.mutedForeground} /> : null}
        <AppText style={styles.disclosureLabel}>{label}</AppText>
        {open ? <ChevronDown size={16} color="#8E8E93" /> : <ChevronRight size={16} color="#8E8E93" />}
      </Pressable>
      {open ? children : null}
    </View>
  );
}

function TaskBlock({ task, author, status, number, canSubmit, onEdit, onSubmit }: {
  task: TeachingTask;
  author?: string;
  status: ReturnType<typeof teachingHomeworkStatus>;
  number: number;
  canSubmit: boolean;
  onEdit?: (message: TeachingMessage) => EditMessage;
  onSubmit: (text: string, ids: string[]) => Promise<void>;
}) {
  const [composing, setComposing] = useState(false);
  const latest = task.submissions.at(-1);
  const earlier = task.submissions.slice(0, -1);

  return (
    <View style={styles.taskCard}>
      <View style={styles.row}>
        <AppText style={styles.taskTitle}>任务 {number}</AppText>
        <TeachingStatus
          label={homeworkStatusLabels[status]}
          tone={status === 'completed' ? 'completed' : status === 'submitted' ? 'pending' : 'neutral'}
        />
      </View>

      <AppText selectable style={styles.requirement}>{task.text}</AppText>

      {latest ? (
        <View style={styles.submissionBox}>
          <AppText style={styles.insetLabel}>最新提交</AppText>
          <Message value={latest} author={author} onEdit={onEdit?.(latest)} tone="card" />
        </View>
      ) : (
        <AppText style={styles.emptySubmission}>尚未提交本项任务</AppText>
      )}

      {earlier.length ? (
        <Disclosure label={`此前提交（${earlier.length}）`}>
          <View style={styles.disclosureStack}>
            {[...earlier].reverse().map(entry => (
              <View key={entry.id} style={styles.earlierCard}>
                <Message value={entry} author={author} onEdit={onEdit?.(entry)} tone="card" />
              </View>
            ))}
          </View>
        </Disclosure>
      ) : null}

      {canSubmit ? (
        composing ? (
          <View style={styles.editorBox}>
            <View style={styles.row}>
              <AppText style={styles.editorTitle}>{latest ? '补交作业' : '提交作业'}</AppText>
              <Button size="sm" variant="ghost" textColor={colors.mutedForeground} onPress={() => setComposing(false)}>
                收起
              </Button>
            </View>
            <AudioMessageComposer
              surface="inset"
              allowFiles
              placeholder="填写作业内容…"
              label="提交"
              onSubmit={async (text, ids) => {
                await onSubmit(text, ids);
                setComposing(false);
              }}
            />
          </View>
        ) : (
          <View style={styles.taskActions}>
            <Button
              size={latest ? 'sm' : 'md'}
              style={latest ? styles.actionSm : styles.action}
              variant={latest ? 'tinted' : 'primary'}
              onPress={() => setComposing(true)}
            >
              {latest ? '补交作业' : '提交作业'}
            </Button>
          </View>
        )
      ) : null}
    </View>
  );
}

function FeedbackBlock({ messages, author, canWrite, onEdit, onSubmit }: {
  messages: TeachingMessage[];
  author?: string;
  canWrite: boolean;
  onEdit?: (message: TeachingMessage) => EditMessage;
  onSubmit: (text: string, ids: string[]) => Promise<void>;
}) {
  const [composing, setComposing] = useState(false);
  const latest = messages.at(-1);
  const earlier = messages.slice(0, -1);

  return (
    <View style={styles.taskCard}>
      <View style={styles.row}>
        <AppText style={styles.taskTitle}>老师评语</AppText>
        {canWrite ? (
          <Button
            size="sm"
            variant={composing ? 'ghost' : 'tinted'}
            textColor={composing ? colors.mutedForeground : undefined}
            leading={composing ? undefined : <Plus size={14} color={colors.primary} />}
            onPress={() => setComposing(value => !value)}
          >
            {composing ? '收起' : '写评语'}
          </Button>
        ) : null}
      </View>

      {latest ? (
        <View style={styles.feedbackBox}>
          <Message value={latest} author={author} onEdit={onEdit?.(latest)} tone="card-tinted" />
        </View>
      ) : !composing ? (
        <TeachingEmptyState embedded title="暂无评语" icon={MessageCircle} />
      ) : null}

      {earlier.length ? (
        <Disclosure label={`此前评语（${earlier.length}）`}>
          <View style={styles.disclosureStack}>
            {[...earlier].reverse().map(entry => (
              <View key={entry.id} style={styles.earlierCard}>
                <Message value={entry} author={author} onEdit={onEdit?.(entry)} tone="card" />
              </View>
            ))}
          </View>
        </Disclosure>
      ) : null}

      {canWrite && composing ? (
        <View style={styles.editorBox}>
          <AudioMessageComposer
            surface="inset"
            allowFiles
            placeholder="写下评语…"
            label="发布评语"
            onSubmit={async (text, ids) => {
              await onSubmit(text, ids);
              setComposing(false);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

function Revision({ number, at, data }: { number: number; at: string; data: Record<string, unknown> }) {
  const old = data as TeachingItem['data'] & { title?: string };
  return (
    <View style={styles.earlierCard}>
      <Disclosure label={`修订 ${number} · ${dateLabel(at)}`}>
        <View style={styles.disclosureStack}>
          {old.title ? <AppText style={styles.taskTitle}>{old.title}</AppText> : null}
          {old.tasks?.map((task, i) => (
            <View key={task.id} style={styles.revisionTask}>
              <AppText style={styles.insetLabel}>任务 {i + 1}</AppText>
              <AppText style={styles.revisionText}>{task.text}</AppText>
              {task.submissions.map(entry => <Message key={entry.id} value={entry} tone="card" />)}
            </View>
          ))}
          {old.messages?.length ? (
            <View style={styles.revisionTask}>
              <AppText style={styles.insetLabel}>老师评语</AppText>
              {old.messages.map(entry => <Message key={entry.id} value={entry} tone="card" />)}
            </View>
          ) : null}
        </View>
      </Disclosure>
    </View>
  );
}

function HomeworkForm({ dashboard, onBack, onSubmit, initial }: {
  initial?: TeachingItem;
  dashboard: TeachingDashboard;
  onBack: () => void;
  onSubmit: (draft: HomeworkDraft) => Promise<void>;
}) {
  const [id] = useState(() => initial?.id ?? randomUUID());
  const [studentIds, setStudentIds] = useState<string[]>(initial ? [initial.studentId] : dashboard.relations[0] ? [dashboard.relations[0].studentId] : []);
  const [selectingTemplate, setSelectingTemplate] = useState(false);
  const [title, setTitle] = useState(initial?.title ?? `${localDate().slice(5).replace('-', ' 月 ')} 日作业`);
  const [tasks, setTasks] = useState(initial?.data.tasks?.map(t => t.text) ?? ['']);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const relationIds = dashboard.relations.map(r => r.studentId);

  const submit = async () => {
    const requirements = tasks.map(text => text.trim());
    if (lock.current) return;
    if (!studentIds.length || !title.trim() || requirements.some(task => !task.trim())) {
      Alert.alert('请补全作业', '请选择学生，填写作业标题及每条任务。');
      return;
    }
    lock.current = true; setBusy(true);
    try {
      await onSubmit({ id, studentIds, title: title.trim(), tasks: requirements });
    } catch (error) {
      Alert.alert('作业未发布', error instanceof Error ? error.message : '请稍后重试，已填写内容会保留。');
    } finally {
      lock.current = false; setBusy(false);
    }
  };

  const back = useLocalBack(!selectingTemplate, () => { if (!lock.current) onBack(); });

  if (selectingTemplate) {
    return (
      <TeachingHomeworkTemplates
        onBack={() => setSelectingTemplate(false)}
        onSelect={template => {
          setTitle(template.title);
          setTasks([...template.tasks]);
          setSelectingTemplate(false);
        }}
      />
    );
  }

  const allSelected = studentIds.length === dashboard.relations.length && dashboard.relations.length > 0;
  const visibleRelations = dashboard.relations.filter(relation => !initial || relation.studentId === initial.studentId);

  return (
    <Screen scroll keyboard header={<TopBar title={initial ? '修改作业要求' : '布置作业'} onBack={back} />} contentStyle={styles.page}>
      {!dashboard.relations.length ? (
        <TeachingEmptyState title="暂无学生" icon={Users} />
      ) : (
        <>
          <View style={styles.formCard}>
            <View style={styles.row}>
              <AppText style={styles.taskTitle}>学生{initial ? '' : ` · 已选 ${studentIds.length} 人`}</AppText>
              {!initial ? (
                <Button
                  size="sm"
                  variant="ghost"
                  textColor={colors.primary}
                  disabled={busy}
                  onPress={() => setStudentIds(allSelected ? [] : dashboard.relations.map(relation => relation.studentId))}
                >
                  {allSelected ? '取消全选' : '全选'}
                </Button>
              ) : null}
            </View>
            <View style={styles.chipBar}>
              {visibleRelations.map(relation => {
                const selected = studentIds.includes(relation.studentId);
                const chipDisabled = busy || Boolean(initial);
                return (
                  <Pressable
                    key={relation.studentId}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: chipDisabled }}
                    disabled={chipDisabled}
                    onPress={() => setStudentIds(values => values.includes(relation.studentId) ? values.filter(v => v !== relation.studentId) : [...values, relation.studentId])}
                    style={({ pressed }) => [
                      styles.studentChip,
                      selected && styles.studentChipSelected,
                      chipDisabled && styles.chipDisabled,
                      pressed && !chipDisabled && styles.chipPressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.chipDot,
                        { backgroundColor: studentColor(relation.studentId, relationIds) },
                        selected && styles.chipDotSelected,
                      ]}
                    />
                    <AppText style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {relation.name}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {!initial ? (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => setSelectingTemplate(true)}
              style={({ pressed }) => [styles.templateRow, pressed && styles.disclosurePressed]}
            >
              <RecordIcon icon={Layers} color={colors.primary} size={32} />
              <View style={styles.templateCopy}>
                <AppText style={styles.templateTitle}>我的模板</AppText>
                <AppText style={styles.templateSub}>套用常用作业内容，可自由编辑</AppText>
              </View>
              <AppText style={styles.templateAction}>选择</AppText>
              <ChevronRight size={16} color="#C7C7CC" />
            </Pressable>
          ) : null}

          <View style={styles.formCard}>
            <TextField
              label="作业标题"
              accessibilityLabel="作业标题"
              value={title}
              onChangeText={setTitle}
              maxLength={200}
              editable={!busy}
            />
          </View>

          <View style={styles.sectionHead}>
            <AppText style={styles.sectionLabel}>作业任务</AppText>
            <AppText style={styles.sectionSummary}>{tasks.length} 项</AppText>
          </View>

          {tasks.map((task, index) => (
            <View key={index} style={styles.formCard}>
              <TextField
                label={`任务 ${index + 1}`}
                accessibilityLabel={`任务 ${index + 1}`}
                value={task}
                multiline
                maxLength={20000}
                editable={!busy}
                placeholder="填写练习内容与提交要求"
                onChangeText={text => setTasks(values => values.map((value, position) => position === index ? text : value))}
              />
              {tasks.length > (initial?.data.tasks?.length ?? 0) && index >= (initial?.data.tasks?.length ?? 0) && tasks.length > 1 ? (
                <Button
                  size="sm"
                  style={styles.actionSm}
                  variant="softDestructive"
                  disabled={busy}
                  onPress={() => setTasks(values => values.filter((_, position) => position !== index))}
                >
                  移除任务 {index + 1}
                </Button>
              ) : null}
            </View>
          ))}

          <View style={styles.formFooter}>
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
            <Button
              style={styles.footerPrimary}
              disabled={busy}
              loading={busy}
              onPress={() => void submit()}
            >
              {busy ? '正在发布' : initial ? '保存修改' : '发布作业'}
            </Button>
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: teachingStyles.page,
  wideDetailPage: teachingStyles.widePage,
  split: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  splitMain: { flex: 1.08, minWidth: 0, gap: 16 },
  splitSide: { flex: 0.92, minWidth: 0, gap: 16 },
  stack: { gap: 14 },
  section: { gap: 12 },
  segmentsWrap: { alignSelf: 'center', maxWidth: 440, width: '100%' },
  listStudentDot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },

  heroCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    padding: 18,
    gap: 14,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroCopy: { flex: 1, minWidth: 0, gap: 4 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  studentDot: { width: 7, height: 7, borderRadius: 4 },
  eyebrow: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6E6E73' },
  heroTitle: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -0.44,
    color: colors.foreground,
  },
  heroMeta: {
    fontSize: 13,
    lineHeight: 18,
    color: '#8E8E93',
    fontVariant: ['tabular-nums'],
  },
  updateNotice: {
    backgroundColor: 'rgba(0, 122, 255, 0.08)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  updateNoticeText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#0066D6',
    fontVariant: ['tabular-nums'],
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(60, 60, 67, 0.12)',
  },

  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: -4,
  },
  sectionLabel: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6E6E73' },
  sectionSummary: { fontSize: 12.5, lineHeight: 17, color: '#8E8E93', fontVariant: ['tabular-nums'] },

  taskCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },
  historyCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    padding: 14,
  },
  formCard: {
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  taskTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: colors.foreground,
    fontVariant: ['tabular-nums'],
  },
  requirement: {
    fontSize: 15.5,
    lineHeight: 24,
    color: colors.foreground,
  },
  submissionBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  feedbackBox: {
    backgroundColor: 'rgba(0, 122, 255, 0.065)',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  insetLabel: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: '#6E6E73',
  },
  emptySubmission: {
    fontSize: 13.5,
    lineHeight: 19,
    color: '#8E8E93',
  },
  editorBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  editorTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: colors.foreground,
  },
  taskActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  action: { alignSelf: 'flex-start', minWidth: 112 },
  actionSm: { alignSelf: 'flex-start' },

  disclosureGroup: { gap: 8 },
  disclosure: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(60, 60, 67, 0.05)',
    gap: spacing[2],
  },
  disclosurePressed: { backgroundColor: 'rgba(60, 60, 67, 0.09)' },
  disclosureLabel: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: '#3A3A3C',
    fontVariant: ['tabular-nums'],
  },
  disclosureStack: { gap: 8 },
  earlierCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  revisionTask: {
    gap: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.10)',
  },
  revisionText: { fontSize: 14.5, lineHeight: 21, color: colors.foreground },

  chipBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  studentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: radii.full,
    backgroundColor: '#FFFFFF',
  },
  studentChipSelected: { backgroundColor: colors.primary },
  chipDisabled: { opacity: 0.65 },
  chipPressed: { opacity: 0.8 },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  chipDotSelected: { borderWidth: 1.5, borderColor: 'rgba(255, 255, 255, 0.9)' },
  chipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '500', color: '#3A3A3C' },
  chipTextSelected: { color: '#FFFFFF', fontWeight: '600' },

  templateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: '#F5F5F7',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 13,
    minHeight: 56,
  },
  templateCopy: { flex: 1, minWidth: 0, gap: 2 },
  templateTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.foreground },
  templateSub: { fontSize: 12.5, lineHeight: 17, color: '#8E8E93' },
  templateAction: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: colors.primary },

  formFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 4,
  },
  footerBtn: { flexGrow: 1, minWidth: 124 },
  footerPrimary: { flexGrow: 1.4, minWidth: 150 },
});
