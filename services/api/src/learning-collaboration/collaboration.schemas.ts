import { lessonRatings } from '@icao/contracts/learning-collaboration';
import { z } from 'zod';
export const bankSchema = z.enum(['listening','sentences900','radiotelephony','storytelling','opi']);
export const teachingDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;},'日期无效');
export const optionalTeachingDate = z.union([z.literal(''),teachingDate]);
const id = z.string().min(1).max(240);
export const questionSchema = z.object({
  // Accepted on round trips, then replaced with server-owned release metadata.
  sourceCard:z.record(z.string(),z.unknown()).optional(),
  sourceLocation:z.object({categoryName:z.string(),categoryNameEn:z.string().optional(),topicName:z.string(),topicNameEn:z.string().optional(),categoryIndex:z.number().int().nonnegative(),topicIndex:z.number().int().nonnegative(),cardIndex:z.number().int().nonnegative()}).optional(),
  bankId: bankSchema, categoryId: id, topicId: id, cardId: id.refine(value => value !== "__bank__"),
  title: z.string().max(1000), audioText: z.string().max(60000), referenceText: z.string().max(60000).optional(),
  image:z.string().max(2000).optional(),imageAlt:z.string().max(10000).optional(),materials:z.array(z.object({image:z.string().max(2000),imageAlt:z.string().max(10000)})).max(30).optional(),
  choices: z.array(z.string().max(10000)).max(20).optional(), audio: z.string().max(2000).optional(),
  audioTextZh: z.string().max(60000).optional(), referenceTextZh: z.string().max(60000).optional(),
  resourceChecksums:z.record(z.string().max(2000),z.string().regex(/^[a-f0-9]{64}$/)).optional(),
  learningState:z.object({visited:z.boolean(),completed:z.boolean(),recorded:z.boolean()}).optional(),
  answerText: z.string().max(60000).optional(), selectedChoiceIndex: z.number().int().min(0).max(19).optional(),
  correctChoiceIndex: z.number().int().min(0).max(19).optional(), note: z.string().max(60000),
  tags: z.array(z.object({label:z.string().max(200),color:z.string().max(30)})).max(100),
  highlights: z.array(z.object({blockId:z.string().max(40),wordIndex:z.number().int().nonnegative(),
    color:z.string().max(30),label:z.string().max(200).optional(),quote:z.string().max(1000),contentFingerprint:z.string().max(100).optional()})).max(15000),
  recordingIds: z.array(z.string().uuid()).max(100), updatedAt:z.string().datetime(),
}).strict();
export const messageSchema = z.object({ id:z.string().uuid(),text:z.string().trim().max(20000).default(''),
  mediaIds:z.array(z.string().uuid()).max(10).default([]),question:questionSchema.optional(),
}).strict().refine(v=>v.text.length>0||v.mediaIds.length>0,'请填写文字或添加语音');
export const lessonSchema = z.object({ id:z.string().uuid(),studentId:z.string().uuid(),
  date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),start:z.string().regex(/^\d{2}:\d{2}$/),end:z.string().regex(/^\d{2}:\d{2}$/),
  lessonType:z.enum(['regular','observation','test']).default('regular'),number:z.number().int().positive(),score:z.number().min(0).max(5).nullish(),
  attitude:z.enum(lessonRatings).nullish(),effect:z.enum(lessonRatings).nullish(),
  lessonImageIds:z.array(z.string().uuid()).max(9).refine(ids=>new Set(ids).size===ids.length).optional(),
  comment:z.string().max(20000).default(''),note:z.string().max(20000).default(''),
}).strict();
export function lessonEnd(v: z.infer<typeof lessonSchema>, now=new Date()) {
  const day = new Date(`${v.date}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== v.date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.end)) throw new Error('课程日期或时间无效');
  if(v.start===v.end) throw new Error('开始与结束时间不能相同');
  const end=new Date(`${v.date}T${v.end}:00+08:00`);
  if(v.end<v.start)end.setTime(end.getTime()+86400000);
  if(!Number.isFinite(end.getTime())||end>now)throw new Error('课程单只记录已结束的课程');
  return end;
}

// Some imported profiles carry a suspension flag alongside the previous status.
// Both the review decision and the explicit access flag must allow teaching.
export function teachingAccessEnabled<T extends { status: string; dossier: unknown }>(profile: T | undefined): profile is T & { status: 'approved' } {
  return Boolean(profile && profile.status === 'approved' && !(profile.dossier as { accessSuspended?: boolean } | null)?.accessSuspended);
}
