import { isWideLayout } from '@/components/platform/adaptive-layout';
import { teachingSummary } from './teaching-summary';
import { teachingExam, type TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { AppModal } from '@/components/platform/AppModal';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, BottomSheet, Screen } from '@/components/ui';
import { ChevronRight, ClipboardList, FileText, GraduationCap, MessageSquareText, NotebookPen, Plus, RefreshCw, Route, Search, Users, type LucideIcon } from '@/components/ui/icons';
import { ServiceIcon } from '@/components/visual/ServiceIcon';
import { colors, shadows } from '@/theme';
import { TeachingCalendar } from './TeachingCalendar';
import { studentColor } from './TeachingCalendarMarker';
import { TeachingEmptyState } from './TeachingEmptyState';
import { getLessonImageIds, studentNotedLessons } from './TeachingLessonRating';
import { TeachingUnreadDot } from './TeachingUnread';

type Open = (view: 'students' | 'dossier' | 'schedule' | 'lesson' | 'notes' | 'homework' | 'questions' | 'account' | 'space', studentId?: string, extra?: { section?: string; itemId?: string }) => void;
type Props = {
  dashboard: TeachingDashboard;
  loading: boolean;
  open: Open;
  onBack: () => void;
  onRefresh: () => void;
  onTraining: () => void;
};

function roster(dashboard: TeachingDashboard) {
  const dossiers = new Map(dashboard.dossiers?.map(d => [d.studentId, d]));
  return dashboard.relations.map(relation => ({ ...relation, dossier: dossiers.get(relation.studentId) }))
    .sort((a, b) => a.studentId.localeCompare(b.studentId));
}

function Avatar({ name, color = '#007aff', size = 46 }: { name: string; color?: string; size?: number }) {
  return <View style={[s.avatar, { width: size, height: size, backgroundColor: color + '24' }]}>
    <AppText style={{ fontWeight: '700', fontSize: Math.round(size * 0.4), color }}>{Array.from(name)[0]}</AppText>
  </View>;
}

function Summary({ dashboard, open }: Pick<Props, 'dashboard' | 'open'>) {
  const [showMentor, setShowMentor] = useState(false);
  const profile = dashboard.profile!;
  const teacher = profile.role === 'teacher';
  const dossier = dashboard.dossiers?.find(d => d.studentId === profile.userId);
  const exam = teachingExam(dossier);
  const mentor = dossier?.teacherName || dashboard.relations[0]?.name || '待分配教师';
  const identity = teacher ? '我的学生' : '我的档案';
  const { activeCount, passed, taught } = teachingSummary(dashboard);
  const statistics = [
    { label: '在读学生', count: activeCount, action: () => open('students') },
    { label: '已通过学生', count: passed, action: () => open('students', '', { section: 'passed' }) },
    { label: '累计课时', count: taught, action: () => open('schedule') },
  ];
  return <View style={s.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={identity} style={s.head} onPress={() => open(teacher ? 'students' : 'dossier')}>
      <Avatar name={profile.name} color={teacher ? undefined : studentColor(profile.userId)} />
      <View style={s.copy}>
        <AppText style={s.name}>{profile.name}</AppText>
        <AppText style={s.description}>{teacher ? '飞猪认证教师' : ['飞猪学员', dossier?.course].filter(Boolean).join(' · ')}</AppText>
      </View>
      <View style={s.link}><AppText style={s.linkText}>{identity}</AppText><ChevronRight size={15} color="#c7c7cc" /></View>
    </Pressable>
    <View style={s.divider} />
    {teacher ? <View style={s.stats}>
      {statistics.map(({ label, count, action }, i) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label}，${count}`} onPress={action} style={s.stat}>
        {i > 0 && <View style={s.separator} />}
        <AppText style={s.number}>{count}</AppText><AppText style={s.caption}>{label}</AppText>
      </Pressable>)}
    </View> : <>
      <View style={s.stats}>
        <Pressable style={s.mentor} accessibilityRole="button" onPress={() => setShowMentor(true)}>
          <Avatar name={mentor} size={32}/>
          <View style={s.copy}><AppText style={s.caption}>授课教师</AppText><AppText style={s.tileTitle}>{mentor}</AppText></View>
        </Pressable>
        <Pressable style={s.exam} accessibilityRole="button" onPress={() => open('dossier')}>
          <View style={s.separator} />
          <AppText style={s.caption}>考试安排</AppText><AppText style={s.tileTitle}>{exam.label}</AppText>
          {exam.detail ? <AppText style={s.caption}>{exam.detail}</AppText> : null}
        </Pressable>
      </View>
      <BottomSheet visible={showMentor} accessibilityLabel="带教老师与身份" onClose={() => setShowMentor(false)}>
        <View style={s.head}><Avatar name={mentor}/><View style={s.copy}><AppText style={s.name}>{mentor}</AppText>
          <AppText style={s.description}>{dashboard.relations.length ? '飞猪认证教师' : '尚未分配教师'}</AppText></View></View>
        <View style={s.head}><Avatar name={profile.name} color={studentColor(profile.userId)}/><View style={s.copy}>
          <AppText style={s.name}>{profile.name}</AppText><AppText style={s.description}>{['飞猪学员', dossier?.studentNumber, dossier?.course].filter(Boolean).join(' · ')}</AppText>
        </View></View>
      </BottomSheet>
    </>}
  </View>;
}

function Tile({ icon, label, caption, color, onPress, accessibilityLabel = label, disabled, count = 0, unread, plus }: {
  icon: LucideIcon; label: string; caption: string; color: string; onPress: () => void;
  accessibilityLabel?: string; disabled?: boolean; count?: number; unread?: boolean; plus?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${accessibilityLabel}${unread ? '，有新内容' : ''}`}
    accessibilityState={{ disabled }} disabled={disabled} style={({ pressed }) => [s.tile, pressed && s.pressed]} onPress={onPress}>
    <View style={s.row}>
      <ServiceIcon icon={icon} color={color} />
      <View style={s.trailing}>
        {plus && <Plus size={17} color="#8e8e93"/>}
        {count > 0 && <AppText style={s.number}>{count}</AppText>}
        <TeachingUnreadDot unread={unread}/>
      </View>
    </View>
    <View style={s.tileBody}><AppText style={s.tileTitle}>{label}</AppText><AppText style={s.caption}>{caption}</AppText></View>
  </Pressable>;
}

function LearningSyncTile({ dashboard, open }: Pick<Props, 'dashboard' | 'open'>) {
  const relation = dashboard.relations.find(item => item.studentId === dashboard.profile?.userId);
  const last = relation?.sharedAt ? new Date(relation.sharedAt) : null;
  const caption = last && Number.isFinite(last.valueOf()) ? `上次同步 ${last.getMonth() + 1} 月 ${last.getDate()} 日` : '开启后同步给老师';
  return <Tile icon={RefreshCw} label="共享学习空间" caption={relation ? caption : '尚未分配教师'}
    color="#5856d6" onPress={() => open('space')}/>;
}

function Menu({ onRefresh, loading, open }: Pick<Props, 'onRefresh' | 'loading' | 'open'>) {
  const { width, height } = useLayoutDimensions();
  const anchor = useRef<View>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const close = () => setPosition(undefined);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="更多操作" accessibilityState={{ expanded: !!position }} ref={anchor}
      onPress={() => anchor.current?.measureInWindow((x, y, width, height) => setPosition({ left: Math.max(8, x + width - 176), top: y + height + 6 }))}
      style={s.more}>{loading ? <ActivityIndicator size="small" color={colors.primary}/> : <AppText style={s.menuSymbol}>•••</AppText>}</Pressable>
    {position && <AppModal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable accessibilityLabel="关闭菜单" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={close}/>
      <View style={[s.menu, {
        left: Math.max(8, Math.min(position.left, width - 184)),
        top: Math.max(8, Math.min(position.top, height - 120)),
      }]}>
        <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => { close(); open('account'); }}><GraduationCap size={18} color={colors.foreground}/><AppText>我的身份</AppText></Pressable>
        <View style={s.divider}/>
        <Pressable accessibilityRole="button" style={s.menuItem} disabled={loading} onPress={() => { close(); onRefresh(); }}><RefreshCw size={17} color={colors.foreground}/><AppText>刷新课程</AppText></Pressable>
      </View>
    </AppModal>}
  </>;
}

export function TeachingLanding({ dashboard, loading, open, onBack, onRefresh, onTraining }: Props) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const teacher = dashboard.profile?.role === 'teacher';
  const { homeworkUnread, questionUnread, homeworkCount, questionCount } = teachingSummary(dashboard);
  const notedLessons = teacher ? [] : studentNotedLessons(dashboard);
  const notedImageCount = notedLessons.reduce((sum, item) => sum + getLessonImageIds(item).length, 0);
  const summary = <Summary dashboard={dashboard} open={open}/>;
  const calendar = <View style={[s.section, wide && s.right]}>
    <TeachingCalendar dashboard={dashboard} compact onOpen={() => open('schedule')} onLesson={item => open('schedule', '', { itemId: item.id })}/>
  </View>;
  const actions = <View style={s.section}>
    <AppText style={s.heading}>{teacher ? '教学功能' : '学习功能'}</AppText>
    {!teacher ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="课堂笔记"
        onPress={() => open('notes')}
        style={({ pressed }) => [s.notesBanner, pressed && s.pressed]}
      >
        <ServiceIcon icon={NotebookPen} color="#30b0c7" size={32} />
        <View style={s.copy}>
          <AppText style={s.tileTitle}>课堂笔记</AppText>
          <AppText style={s.caption}>
            {notedLessons.length > 0
              ? `${notedLessons.length} 节课程 · 共 ${notedImageCount} 张笔记`
              : '按课时集中复习课堂笔记'}
          </AppText>
        </View>
        <View style={s.trailing}>
          {notedLessons.length > 0 ? <AppText style={s.notesCount}>{notedLessons.length}</AppText> : null}
          <ChevronRight size={16} color="#c7c7cc" />
        </View>
      </Pressable>
    ) : null}
    <View style={s.tiles}>
      {teacher ? <Tile icon={FileText} label="填写课程单" caption="记录已结束课程" color="#007aff" plus onPress={() => open('lesson')}/>
        : <Tile icon={MessageSquareText} label="我的提问" caption={questionUnread ? '老师有新回复' : '直接提问或追问'} color="#007aff" unread={questionUnread} onPress={() => open('questions')}/>}
      <Tile icon={ClipboardList} label={teacher ? '作业管理' : '提交作业'} color="#ff9500"
        caption={teacher ? (homeworkCount ? '待批阅' : '暂无待批阅') : (homeworkCount ? '待提交' : '暂无待提交')}
        count={homeworkCount} unread={homeworkUnread} onPress={() => open('homework')}/>
      {teacher ? <Tile icon={MessageSquareText} label="答疑待办" caption={questionCount ? '待回答' : '暂无待回答'} color="#5856d6"
        count={questionCount} unread={questionUnread} onPress={() => open('questions')}/>
        : <LearningSyncTile dashboard={dashboard} open={open}/>}
      <Tile icon={Route} label="专项训练" caption="听辨与词组 · 5 项" color="#34c759" onPress={onTraining}/>
    </View>
  </View>;
  return <Screen scroll header={<TopBar title="飞猪 ICAO" onBack={onBack} right={<Menu loading={loading} onRefresh={onRefresh} open={open}/>} />} contentStyle={s.page}>
    {wide ? <View style={s.grid}><View style={s.left}>{summary}{actions}</View>{calendar}</View> : <>{summary}{calendar}{actions}</>}
  </Screen>;
}

export function TeachingRoster({ dashboard, open, onBack, showPassed, onFilter }: Pick<Props, 'dashboard' | 'open' | 'onBack'> & {
  showPassed: boolean; onFilter: (passed: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState(false);
  const students = roster(dashboard);
  const graduated = students.filter(s => s.dossier?.graduated).length;
  const showClosed = closed && !showPassed;
  const ids = students.map(student => student.studentId);
  const passed = students.filter(student => student.dossier?.examPassed).length;
  const keyword = query.trim().toLowerCase();
  const shown = students.filter(({ name, dossier }) => (showPassed ? dossier?.examPassed : !!dossier?.graduated === showClosed) &&
    [name, dossier?.course, dossier?.studentNumber, dossier?.examTime, dossier?.examDate].join(' ').toLowerCase().includes(keyword));
  return <Screen scroll keyboard header={<TopBar title="我的学生" onBack={onBack}/>} contentStyle={s.rosterPage}>
    <View style={s.segments}>{[`在读学生 (${students.length - graduated})`, `已通过 (${passed})`, `已结课 (${graduated})`].map((label, index) => {
      const selected = index === (showPassed ? 1 : showClosed ? 2 : 0);
      return <Pressable key={index} accessibilityRole="tab" accessibilityState={{ selected }} style={[s.segment, selected && s.selected]} onPress={() => { setClosed(index === 2); if (showPassed !== (index === 1)) onFilter(index === 1); }}>
        <AppText style={s.tileTitle}>{label}</AppText>
      </Pressable>;
    })}</View>
    <View style={s.search}><Search size={16} color="#8e8e93"/><TextInput accessibilityLabel="搜索学生" value={query} onChangeText={setQuery} style={s.input}
      placeholderTextColor="#8e8e93" placeholder="搜索学生姓名、学号或课程等级…" clearButtonMode="while-editing" returnKeyType="search"/></View>
    <View style={s.row}>
      <AppText style={s.description}>{showPassed ? '已通过考试学生' : showClosed ? '已结课学生' : '在读学生'}</AppText>
      <AppText style={s.caption}>{shown.length}{keyword ? ' 人匹配' : showPassed ? ' 位已通过' : showClosed ? ' 位已结课' : ' 位在读'}</AppText>
    </View>
    <View style={s.card}>
      {shown.length ? shown.map(({studentId, name, dossier}, index) => {
        const lessons = dossier ? `已上 ${dossier.historicalLessons + dossier.completedLessons} 课时${dossier.historicalLessonsPending ? '（历史待补）' : ''}` : '';
        return <Pressable key={studentId} accessibilityRole="button" accessibilityLabel={`${name}的档案`} onPress={() => open('dossier', studentId)} style={s.student}>
          <Avatar name={name} color={studentColor(studentId, ids)} size={38}/>
          <View style={[s.studentContent, index > 0 && s.border]}>
            <View style={s.copy}>
              <View style={s.link}><AppText style={s.tileTitle}>{name}</AppText><AppText style={s.caption}>{dossier?.studentNumber}</AppText></View>
              <AppText style={s.caption}>{[dossier?.course, showPassed ? lessons : '', showPassed ? teachingExam(dossier).detail : teachingExam(dossier).summary].filter(Boolean).join(' · ')}</AppText>
            </View>
            <AppText style={showPassed ? s.passed : s.caption}>{showPassed ? '已通过' : lessons}</AppText>
            <ChevronRight size={16} color="#c7c7cc"/>
          </View>
        </Pressable>;
      }) : <TeachingEmptyState embedded title={keyword ? '未找到匹配学生' : '暂无学生'} icon={Users}/>}
    </View>
  </Screen>;
}

const s = StyleSheet.create({
  page: { width: '100%', maxWidth: 976, alignSelf: 'center', paddingTop: 8, paddingBottom: 40, gap: 26 },
  grid: { flexDirection: 'row', gap: 22 },
  left: { flex: 0.96, minWidth: 0, gap: 26 },
  right: { flex: 1.04, minWidth: 0 },
  card: { borderRadius: 20, backgroundColor: '#f5f5f7', overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 16, paddingTop: 15, paddingBottom: 13 },
  avatar: { borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 18, lineHeight: 22, fontWeight: '600', letterSpacing: -0.36 },
  description: { fontSize: 13, lineHeight: 17, color: '#6e6e73' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 2, flexWrap: 'wrap' },
  linkText: { fontSize: 13.5, color: '#8e8e93' },
  divider: { marginHorizontal: 16, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60,60,67,0.12)' },
  stats: { flexDirection: 'row', paddingTop: 10, paddingHorizontal: 8, paddingBottom: 12 },
  stat: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 4, gap: 3 },
  separator: { position: 'absolute', top: '20%', bottom: '20%', left: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60,60,67,0.12)' },
  number: { fontSize: 23, lineHeight: 26.5, fontWeight: '700', letterSpacing: -0.69, fontVariant: ['tabular-nums'] },
  caption: { fontSize: 12, lineHeight: 15.5, color: '#8e8e93' },
  mentor: { flex: 0.9, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6, paddingHorizontal: 8 },
  exam: { flex: 1.1, gap: 2, paddingVertical: 6, paddingHorizontal: 8, alignItems: 'flex-end' },
  section: { gap: 12 },
  heading: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.42 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  notesBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, backgroundColor: '#f5f5f7', paddingHorizontal: 15, paddingVertical: 14 },
  notesCount: { fontSize: 18, lineHeight: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.foreground, fontVariant: ['tabular-nums'] },
  tile: { flexBasis: '46%', flexGrow: 1, borderRadius: 20, backgroundColor: '#f5f5f7', paddingTop: 14, paddingHorizontal: 15, paddingBottom: 13, minHeight: 98, gap: 12 },
  pressed: { backgroundColor: '#ececef' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  tileBody: { gap: 2 },
  tileTitle: { fontSize: 15, lineHeight: 19, fontWeight: '600', letterSpacing: -0.15 },
  more: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', ...shadows.card },
  menuSymbol: { fontSize: 16, fontWeight: '700', letterSpacing: 1 },
  menu: { position: 'absolute', width: 176, borderRadius: 18, backgroundColor: '#fff', ...shadows.floating },
  menuItem: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rosterPage: { width: '100%', maxWidth: 756, alignSelf: 'center', gap: 14, paddingTop: 8, paddingBottom: 40 },
  segments: { flexDirection: 'row', padding: 3, borderRadius: 11, backgroundColor: 'rgba(118,118,128,0.12)' },
  segment: { flex: 1, minHeight: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  selected: { backgroundColor: '#fff', ...shadows.card },
  search: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 7, backgroundColor: '#f5f5f7', borderRadius: 99 },
  input: { flex: 1, minHeight: 40, color: colors.foreground, fontSize: 15 },
  student: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, gap: 11 },
  studentContent: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 13, paddingRight: 12 },
  border: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(60,60,67,0.12)' },
  passed: { fontSize: 12, lineHeight: 18, paddingHorizontal: 7, backgroundColor: '#dff7e6', color: '#248a3d', borderRadius: 9, overflow: 'hidden' },
});
