import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { examChoices, examError, type TeachingExamDraft, type TeachingExamFields } from '@icao/contracts/learning-collaboration';
import { optionalTeachingDate } from './collaboration.schemas';

export const examStatusSchema = z.object({
  kind: z.literal('exam-status'), choice: z.enum(Object.keys(examChoices) as (keyof typeof examChoices)[]), date: optionalTeachingDate,
  passDate: optionalTeachingDate, revision: z.union([z.literal(''), z.string().uuid()]),
}).strict();

export function applyExam(d: TeachingExamFields, input: TeachingExamDraft) {
  const error = examError(input);
  if (error) throw new BadRequestException(error);
  if ((d.examRevision ?? '') !== input.revision) throw new ConflictException('考试信息已更新，请刷新后重试');
  if (d.examTime && d.examTime !== d.examDate && !d.legacyExamTime) d.legacyExamTime = d.examTime;
  const passed = input.choice === 'passed';
  if (passed || input.choice === 'failed') {
    const result = { date: input.date, result: passed ? '已通过' as const : '未通过' as const,
      ...(passed ? { passDate: input.passDate } : {}) };
    const previous = d.examResults?.at(-1);
    if (!previous || previous.date !== result.date || previous.result !== result.result || previous.passDate !== result.passDate) {
      d.examResults = [...d.examResults ?? [], result];
    }
  }
  d.examPassed = passed;
  d.examDate = input.choice === 'failed' ? '' : input.date;
  d.examTime = d.examDate;
  d.passDate = input.passDate;
  d.examRevision = randomUUID();
}
