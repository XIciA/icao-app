import { isTeachingCourse, teachingCourseNames, type TeachingCourseName, type TeachingDossier, type TeachingItem } from '@icao/contracts/learning-collaboration';

const basic = { price: 4500, lessons: 15, tests: 2 };
const intensive = { price: 3600, lessons: 12, tests: 1 };
const unlimited = { price: 6999, lessons: null };
const assessment = { price: 400, lessons: 2 };
type Terms = { price: number; lessons: number | null; tests?: number };
const terms: Record<TeachingCourseName, Terms> = {
  'ICAO 4 初考基础班': basic, 'ICAO 4 初考包过班': unlimited, 'ICAO 4 初考冲刺班': intensive,
  'ICAO 4 复考基础班': basic, 'ICAO 4 复考包过班': unlimited, 'ICAO 4 复考冲刺班': intensive,
  'ICAO 4 预习课程': { price: 3000, lessons: 12 }, 'OPI 专项深测': assessment, '全板块深测': assessment,
};
function description(name: TeachingCourseName) {
  const { lessons, price, tests } = terms[name];
  return [lessons === null ? '无限课时' : lessons + (name.endsWith('深测') ? ' 课时' : ' 节课'),
    tests && tests + ' 次模拟测试', '¥' + price].filter(Boolean).join(' · ');
}
export function TeachingCoursePicker({ value, onChange, legacy }: {
  value: string; onChange: (course: string) => void; legacy?: string;
}) {
  return <label>课程等级／班型（必填）
    <select required value={value} onChange={e => onChange(e.target.value)}>
      <option value="" disabled>请选择班型</option>
      {legacy && !isTeachingCourse(legacy) ? <option value={legacy}>{legacy}（原档案）</option> : null}
      {['初考','复考','预习','深测'].map(group => <optgroup label={group} key={group}>
        {teachingCourseNames.filter(n => n.includes(group)).map(name =>
          <option key={name} value={name}>{name} · {description(name)}</option>)}
      </optgroup>)}
    </select>
    {isTeachingCourse(value) && <small>仅管理员可见 · {description(value)}</small>}
  </label>;
}
function balance(label: string, allowance: number, used: number) {
  const n = allowance - used;
  return <span className={n < 0 ? 'quota-warning' : undefined}>{label} {used} / {allowance} · {n < 0 ? '已超出 ' + -n : '剩余 ' + n}</span>;
}
export function CourseBalance({dossier: d, records}: {dossier: TeachingDossier; records: TeachingItem[]}) {
  const count = (type: string) => records.filter(i => i.studentId === d.studentId && i.kind === 'lesson'
    && i.status === 'completed' && i.data.lessonType === type).length;
  const tests = count('test');
  const course = isTeachingCourse(d.course) ? terms[d.course] : undefined;
  const used = d.completedLessons + d.historicalLessons;
  return <aside className="teaching-balance" aria-label="管理员课时核对">
    <strong>课时核对 · 仅管理员可见</strong>
    {isTeachingCourse(d.course) && <span>{description(d.course)}</span>}
    {d.historicalLessonsPending ? <span>常规课已记录 {d.completedLessons} 节，历史课时待补</span>
      : course?.lessons != null ? balance('常规课', course.lessons, used)
      : <span>常规课 {used} 节{course ? ' · 不限课时' : ' · 原档案未匹配套餐'}</span>}
    {course?.tests ? balance('模拟测试', course.tests, tests) : <span>测试课 {tests} 次</span>}
    <span>旁听课 {count('observation')} 次</span>
    <small>仅供核对。超出套餐仍可录课，旁听和测试不计入常规课时。</small>
  </aside>;
}
