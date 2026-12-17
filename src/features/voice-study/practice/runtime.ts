import { randomUUID } from 'expo-crypto';
import { PRACTICE_QUESTION_LIMIT } from '@icao/contracts/voice-practice';
import type {
  PracticeReport,
  PracticeQuestion,
  PracticeMode,
  PracticeLevel,
} from '@icao/contracts/voice-practice';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { bindVoiceStudyBridge, type StudyVoiceAction } from '../study-bridge';
import { captureCollaborationOwner } from '@/features/learning-collaboration/client';
import { assertLearningWriteContext, captureLearningWriteContext } from '@/features/sync/learning-sync.native';
import * as api from './client';
import { enqueuePracticeReview, mergePracticeReview, watchPracticeReviews } from './review-queue';
import { practiceSelection } from './catalog';
import { pendingQuestions, practiceExclusions, selectedTopics } from './topic-queue';

const REFILL_AT = 3;
export type PracticeState = {
  report?: PracticeReport;
  error: string;
  analyzing: string[];
  summarizing: boolean;
};
/** One serialized owner for report mutations; background analysis never replaces a newer report. */
export class PracticeRuntime {
  private state: PracticeState = { error: '', analyzing: [], summarizing:false };
  private listeners = new Set<() => void>();
  private chain: Promise<unknown> = Promise.resolve();
  private stopWatching?: () => void;
  private liveReviews?: { reportId: string; attempts: Set<string>; check: () => void };
  private unbind?: () => void;
  private disposed = false;
  private discussionId?: string;
  private replayId?: string;
  private refill?: Promise<void>;
  private exhausted = false;
  private assertOwner = captureCollaborationOwner();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.state;
  private emit(patch: Partial<PracticeState>) {
    if (this.disposed) return;
    try {
      this.assertOwner();
    } catch {
      return;
    }
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain
      .catch(() => undefined)
      .then(() => {
        this.assertOwner();
        if (this.disposed) throw new Error('练习已关闭');
        return fn();
      });
    this.chain = next;
    return next;
  }
  /** Keep directory/topic I/O outside the mutation queue. Only append against the
   * latest revision, since the user can finish, remove or add while drawing. */
  private replenish(report: PracticeReport) {
    const ids = report.topicCategoryIds;
    if (this.refill || this.exhausted || report.endedAt || report.mode !== 'list' ||
        !ids?.length || report.questions.length >= PRACTICE_QUESTION_LIMIT ||
        pendingQuestions(report).length > REFILL_AT) return;
    const draw = practiceSelection(ids, Math.random, report.questions)
      .then(async questions => {
        if (this.refill !== draw) return;
        if (!questions.length) {
          this.exhausted = true;
          return;
        }
        await this.serial(async () => {
          const latest = this.state.report;
          if (this.refill !== draw || latest?.id !== report.id || latest.endedAt ||
              latest.mode !== 'list' || pendingQuestions(latest).length > REFILL_AT) return;
          const used = practiceExclusions(latest.questions);
          const added = questions.filter(q => !used.has(q))
            .slice(0, PRACTICE_QUESTION_LIMIT - latest.questions.length);
          if (!added.length) return;
          const saved = await api.savePracticeReport({ ...latest, questions: [...latest.questions, ...added] });
          if (this.refill === draw) this.accept(saved);
        });
      })
      .catch(() => {
        // Keep the existing queue playable. Retry on progress or reconnect.
        if (this.refill === draw && !pendingQuestions(this.current()).length)
          this.emit({ error: '补题暂未成功，重新连接后会再试。' });
      })
      .finally(() => { if (this.refill === draw) this.refill = undefined; });
    this.refill = draw;
  }
  private accept(report: PracticeReport) {
    if (this.disposed) return;
    this.assertOwner();
    const previous = this.state.report;
    // Saving a question and reviewing a previous answer can finish in either
    // order. Reviews do not bump the answer revision, so a delayed save may
    // lack feedback we already received for the same immutable attempt.
    if (previous?.id === report.id && previous.attempts.some(a => a.analysis) &&
        report.attempts.some(a => !a.analysis)) {
      const received = new Map(previous.attempts.map(a => [a.id, a.analysis]));
      report = { ...report, attempts: report.attempts.map(attempt => {
        const analysis = received.get(attempt.id);
        return !attempt.analysis && analysis ? { ...attempt, analysis } : attempt;
      }) };
    }
    if (previous?.id !== report.id || this.replayId !== report.currentId) this.replayId = undefined;
    if (previous?.id !== report.id || report.endedAt || report.mode !== 'list') {
      this.refill = undefined;
      this.exhausted = false;
    }
    this.emit({ report, error: '', ...(this.state.report?.id !== report.id ? {analyzing:[],summarizing:false} : {}) });
    if (previous?.id !== report.id) {
      this.liveReviews = undefined;
      this.stopWatching?.();
      this.stopWatching = watchPracticeReviews(report.id, progress => {
        const current = this.state.report;
        if (!current || current.id !== report.id) return;
        this.emit({
          analyzing: progress.analyzing,
          summarizing: progress.summarizing,
          ...(progress.error && { error: progress.error }),
          report: mergePracticeReview(current, progress.result),
        });
      });
    }
    this.unbind?.();
    if (report.endedAt) return;
    const q = report.questions.find(
      (q) => q.id === report.currentId && !q.removed,
    );
    const active = report.questions.filter(v => v.kind === 'practice' && !v.removed);
    this.unbind = bindVoiceStudyBridge({
      key: `${report.id}:${q?.id ?? 'free'}`,
      sessionId: report.id,
      advancesOnSave: report.mode === 'exam',
      awaitingQuestion: report.mode !== 'exam' && !q,
      context: JSON.stringify({
        flow: 'continuous',
        mode: report.mode === 'exam' ? 'exam' : q ? 'list' : 'free',
        current:
          report.mode === 'exam'
            ? report.attempts.length + 1
            : active.findIndex((v) => v.id === q?.id) + 1,
        total: active.length,
        topicCategories: selectedTopics(report),
        question: q?.text ?? '',
        title: q?.topic ?? q?.category,
        kind: q?.kind,
        deadline: report.deadline,
        answered: q
          ? report.attempts.some((a) => a.questionId === q.id)
          : false,
      }),
      saveAnswer: async (asset, transcript, capturedAt) => {
        if (!q || q.kind === 'discussion') return;
        await this.answer(
          q.id,
          { ...asset, createdAt: capturedAt ?? asset.createdAt },
          transcript,
          report.id,
        );
      },
      onTeacherReply: async (text) => {
        const id = this.discussionId;
        if (!id) return;
        await this.change((r) => ({
          ...r,
          questions: r.questions.map((q) =>
            q.id === id ? { ...q, explanation: text.slice(0, 12000) } : q,
          ),
        }));
        if (this.discussionId === id) this.discussionId = undefined;
      },
      execute: (action) => this.action(action),
    });
    if (report.topicCategoryIds && (previous?.id !== report.id || previous.mode !== report.mode ||
        pendingQuestions(report).length < pendingQuestions(previous).length)) this.replenish(report);
  }
  async create(
    level: PracticeLevel,
    mode: PracticeMode,
    questions: PracticeQuestion[],
    topicCategoryIds?: string[],
  ) {
    return this.serial(async () => {
      const r = await api.createPracticeReport(level, mode, questions, topicCategoryIds);
      this.accept(r);
      return r;
    });
  }
  async open(id: string) {
    return this.serial(async()=>{
      try{const r=await api.retryPracticeAnswers(id);this.accept(r);return r;}
      catch(error){if((error as {status?:number}).status===404&&this.state.report?.id===id)this.reset();throw error;}
    });
  }
  reset(){this.liveReviews=undefined;this.stopWatching?.();this.refill=undefined;this.unbind?.();this.discussionId=undefined;this.emit({report:undefined,error:'',analyzing:[],summarizing:false});}
  async refresh() {
    return this.serial(async () => {
      if (this.state.report)
        this.accept(await api.getPracticeReport(this.state.report.id));
    });
  }
  private current() {
    const r = this.state.report;
    if (!r) throw new Error('请先开始练习');
    return r;
  }
  async change(fn: (r: PracticeReport) => PracticeReport) {
    return this.serial(async () => {
      const r = this.current();
      if (r.endedAt) throw new Error('本轮已结束');
      const next = fn(r);
      if (next !== r) this.accept(await api.savePracticeReport(next));
    });
  }
  async add(questions: PracticeQuestion[]) {
    await this.change((r) => {
      if (r.mode === 'exam') throw new Error('模考不能添加题目');
      const next = [...r.questions];
      // Explicit picks go ahead of the random backlog without interrupting the current answer.
      const pending = r.topicCategoryIds && pendingQuestions(r).find(q => q.id !== r.currentId);
      let position = pending ? next.indexOf(pending) : next.length;
      for (const q of questions) {
        const i = next.findIndex((v) => v.id === q.id);
        if (i < 0) next.splice(position++, 0, q);
        else if (next[i].removed) next[i] = { ...next[i], removed: false };
      }
      if (next.length > PRACTICE_QUESTION_LIMIT) throw new Error('本轮题目过多，请减少选题或开始新一轮。');
      return {
        ...r,
        questions: next,
        currentId: r.currentId ?? (r.mode === 'free' && r.topicCategoryIds
          ? questions[0]?.id : pendingQuestions({ ...r, questions: next })[0]?.id),
      };
    });
  }
  async choose(id: string) {
    await this.change((r) => {
      if (r.mode === 'exam') throw new Error('模考不能跳题');
      if (!r.questions.some(q => q.id === id && q.kind === 'practice' && !q.removed)) {
        throw new Error('这道题已不在当前题单中');
      }
      return { ...r, currentId: id };
    });
    if (this.state.report?.attempts.some(a => a.questionId === id)) this.replayId = id;
  }
  async prepareConversation() {
    const r = this.current();
    if (r.mode === 'exam') {
      // Older clients could persist an answer without advancing currentId.
      // Repair the position before opening the microphone, preserving answers.
      if (!r.endedAt) {
        const pending = r.questions.find(q => !q.removed && q.kind === 'practice' &&
          !r.attempts.some(a => a.questionId === q.id));
        if (pending && pending.id !== r.currentId) await this.action({ action: 'next' });
      }
      return;
    }
    this.replenish(r);
    // Reconnecting between the durable answer and the next tool call should
    // resume at the next pending question. An explicit replay takes precedence.
    if (r.currentId && (!selectedTopics(r) || this.replayId === r.currentId ||
        !r.attempts.some(a => a.questionId === r.currentId))) return;
    if (!pendingQuestions(r).length) await this.refill;
    const latest = this.state.report;
    if (latest?.id !== r.id || latest.endedAt || latest.currentId !== r.currentId) return;
    const pending = latest.mode === 'free' && latest.topicCategoryIds ? undefined : pendingQuestions(latest)[0];
    if (pending) await this.choose(pending.id);
    else if (latest.questions.length >= PRACTICE_QUESTION_LIMIT)
      throw new Error('本轮题目已满，请开始新一轮。');
    else if (selectedTopics(r)) throw new Error(this.exhausted
      ? '已练完所选话题的题库题目，可以添加题目或开始新一轮。' : '暂时无法补题，请稍后重试。');
    else await this.add([{
      id: randomUUID(),
      text: r.attempts.length
        ? 'What aviation topic would you like to practise next?'
        : 'What do you enjoy most about flying?',
      category: '口语对练',
      kind: 'practice',
    }]);
  }
  async remove(id: string, removed = true) {
    await this.change((r) => {
      if (r.mode === 'exam') throw new Error('模考不能移除题目');
      const questions = r.questions.map((q) =>
        q.id === id ? { ...q, removed } : q,
      );
      return {
        ...r,
        questions,
        currentId:
          r.currentId === id && removed
            ? questions.find(
                (q) =>
                  !q.removed &&
                  q.kind === 'practice' &&
                  !r.attempts.some((a) => a.questionId === q.id),
              )?.id
            : !removed && !r.currentId ? id : r.currentId,
      };
    });
  }
  async mode(mode: 'list' | 'free') {
    await this.change((r) => {
      if (r.mode === 'exam') throw new Error('模考进行中');
      if (r.mode === mode) return r;
      const pending = pendingQuestions(r);
      return {
        ...r,
        mode,
        queueId: mode === 'free' ? r.currentId : undefined,
        currentId: mode === 'list' ? (pending.find(q => q.id === r.queueId) ?? pending[0])?.id : undefined,
      };
    });
  }
  // Restoring an exam, opening history and saving a manual recording grant no
  // review permission. Only the actual voice start flow calls this method.
  authorizeConversation() {
    this.assertOwner();
    const report = this.current();
    if (report.endedAt || (report.deadline && Date.parse(report.deadline) <= Date.now()))
      throw new Error('本轮已结束，请查看报告。');
    if (this.authorizedAttempts(report)) return;
    const context = captureLearningWriteContext();
    this.liveReviews = {
      reportId: report.id, attempts: new Set(),
      check: () => assertLearningWriteContext(context, true),
    };
  }
  private authorizedAttempts(report: PracticeReport) {
    const grant = this.liveReviews;
    if (this.disposed || !grant || grant.reportId !== report.id) return;
    try {
      this.assertOwner();
      grant.check();
      return grant.attempts;
    } catch { return; }
  }
  private finishReviews(report: PracticeReport) {
    const allowed = this.authorizedAttempts(report);
    if (!allowed?.size || !report.endedAt) return;
    const missing = report.attempts.filter(a => !a.analysis);
    // A resumed report can contain other-device answers or separately
    // recorded answers. Leave those and their aggregate for explicit consent.
    if (missing.some(a => !allowed.has(a.id))) {
      for (const attempt of missing) if (allowed.has(attempt.id)) void this.analyze(attempt.id);
    } else void this.summarize();
  }
  async answer(id: string, asset: RecordingAsset, transcript: string, voiceReportId?: string) {
    await this.serial(async () => {
      const r = this.current();
      if (voiceReportId && voiceReportId !== r.id) throw new Error('练习已切换');
      const { report: next, attemptId } = await api.savePracticeAnswer(r, id, asset, transcript);
      if (this.replayId === id) this.replayId = undefined;
      this.accept(next);
      const allowed = voiceReportId && this.authorizedAttempts(next);
      if (!allowed || !next.attempts.some(a => a.id === attemptId && a.questionId === id)) return;
      allowed.add(attemptId);
      if (next.endedAt) this.finishReviews(this.current());
      else if (next.mode !== 'exam') void this.analyze(attemptId);
    });
  }
  async analyze(id: string) {
    if (this.disposed) return;
    try { this.assertOwner(); } catch { return; }
    this.emit({ error: '' });
    await enqueuePracticeReview(this.current(), id);
  }
  async summarize() {
    if (this.disposed) return;
    try { this.assertOwner(); } catch { return; }
    this.emit({ error: '' });
    await enqueuePracticeReview(this.current());
  }
  async finish() {
    await this.serial(async () => {
      const r = this.current();
      if (!r.endedAt) {
        this.accept(
          await api.savePracticeReport({
            ...r,
            endedAt: new Date().toISOString(),
          }),
        );
        if (!this.disposed) this.finishReviews(this.current());
      }
    });
  }
  private async action(action: StudyVoiceAction) {
    const r = this.current();
    if (r.endedAt) return '本轮已结束。';
    if (action.action === 'review')
      return r.mode === 'exam'
        ? '模考结束后才能查看讲解与建议。'
        : '书面建议保存在报告中。只有学生明确要求时才口头解释；不宣读评分。';
    if (action.action === 'free' || action.action === 'resume') {
      await this.mode(action.action === 'free' ? 'free' : 'list');
      return '已切换模式，请按新的当前题继续。';
    }
    if (action.action === 'add_question') {
      if (!action.question?.trim() || action.question.length > 2000)
        throw new Error('问题不完整');
      const q: PracticeQuestion = {
        id: randomUUID(),
        text: action.question.trim(),
        category: action.category?.slice(0, 80) || '口语对练',
        kind: action.kind === 'discussion' ? 'discussion' : 'practice',
      };
      let queued = false;
      let retry = false;
      // Check inside the mutation queue: the user may select questions while
      // the provider is preparing its next tool call.
      await this.change((latest) => {
        if (q.kind === 'practice') {
          const scope = selectedTopics(latest);
          const pending = pendingQuestions(latest);
          queued = pending.some(v => v.id === latest.currentId);
          if (scope && !queued) {
            if (pending.length) {
              queued = true;
              return { ...latest, currentId: pending[0].id };
            }
            if (!scope.includes(q.category) || practiceExclusions(latest.questions).has(q)) {
              retry = true;
              return latest;
            }
          }
        }
        return queued ? latest : {
          ...latest,
          questions: [...latest.questions, q],
          currentId: q.kind === 'practice' ? q.id : latest.currentId,
        };
      });
      if (retry) return '请从 topicCategories 选择一个分类，用原分类名登记未问过的相关问题。';
      if (queued) return '已有待练的当前题，请按当前题原文提问，不另加问题。';
      if (q.kind === 'discussion') this.discussionId = q.id;
      return q.kind === 'discussion'
        ? '答疑问题已登记，请解答后回到原题。'
        : '题目已加入，请提问。';
    }
    if (action.action === 'next') {
      if (r.currentId && !r.attempts.some((a) => a.questionId === r.currentId))
        return '当前回答尚未保存，请先完成当前题。';
      // The normal case never waits for the background draw. Only join it if
      // the last pending question was consumed while loading.
      if (this.refill && !pendingQuestions(r).length) await this.refill;
      if (this.state.report?.id !== r.id || this.state.report.endedAt) return '本轮已结束。';
      let nextId: string | undefined;
      await this.change((latest) => {
        if (latest.currentId !== r.currentId) {
          nextId = latest.currentId;
          return latest;
        }
        if (latest.mode === 'free' && latest.topicCategoryIds) return { ...latest, currentId: undefined };
        nextId = pendingQuestions(latest)[0]?.id;
        return { ...latest, currentId: nextId, queueId: undefined };
      });
      if (!nextId) {
        if (r.mode === 'exam') {
          await this.finish();
          return '模拟考试已结束，请告知学生查看报告。';
        }
        if (r.questions.length >= PRACTICE_QUESTION_LIMIT)
          return '本轮题目已满，请提示学生结束本轮后再开始练习，不再出题。';
        if (selectedTopics(r)) return '本轮对练继续。只在 topicCategories 所选范围内登记下一道新题再提问。';
        return '待练题目已完成，本轮对练继续。简短衔接后，按当前话题或学生意愿登记下一道问题再提问，无需切换模式或询问是否继续。';
      }
      return '已切换到当前题，请按原文自然提问。';
    }
    return '回答已保存。';
  }
  dispose() {
    this.disposed = true;
    this.stopWatching?.();
    this.refill = undefined;
    this.unbind?.();
    this.listeners.clear();
  }
}
