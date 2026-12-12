import { randomUUID } from 'expo-crypto';
import type {
  PracticeReport,
  PracticeQuestion,
  PracticeMode,
  PracticeLevel,
} from '@icao/contracts/voice-practice';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { bindVoiceStudyBridge, type StudyVoiceAction } from '../study-bridge';
import { captureCollaborationOwner } from '@/features/learning-collaboration/client';
import * as api from './client';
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
  private analysisChain: Promise<unknown> = Promise.resolve();
  private unbind?: () => void;
  private disposed = false;
  private discussionId?: string;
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
  private accept(report: PracticeReport) {
    if (this.disposed) return;
    this.assertOwner();
    this.emit({ report, error: '', ...(this.state.report?.id !== report.id ? {analyzing:[],summarizing:false} : {}) });
    this.unbind?.();
    if (report.endedAt) return;
    const q = report.questions.find(
      (q) => q.id === report.currentId && !q.removed,
    );
    this.unbind = bindVoiceStudyBridge({
      key: `${report.id}:${q?.id ?? 'free'}`,
      sessionId: report.id,
      advancesOnSave: report.mode === 'exam',
      context: JSON.stringify({
        flow: 'continuous',
        mode: report.mode === 'exam' ? 'exam' : q ? 'list' : 'free',
        current:
          report.mode === 'exam'
            ? report.attempts.length + 1
            : report.questions.findIndex((v) => v.id === q?.id) + 1,
        total: report.questions.filter(
          (q) => !q.removed && q.kind === 'practice',
        ).length,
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
  }
  async create(
    level: PracticeLevel,
    mode: PracticeMode,
    questions: PracticeQuestion[],
  ) {
    return this.serial(async () => {
      const r = await api.createPracticeReport(level, mode, questions);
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
  reset(){this.unbind?.();this.discussionId=undefined;this.emit({report:undefined,error:'',analyzing:[],summarizing:false});}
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
      this.accept(await api.savePracticeReport(fn(r)));
    });
  }
  async add(questions: PracticeQuestion[]) {
    await this.change((r) => {
      if (r.mode === 'exam') throw new Error('模考不能添加题目');
      const next = [...r.questions];
      for (const q of questions) {
        const i = next.findIndex((v) => v.id === q.id);
        if (i < 0) next.push(q);
        else if (next[i].removed) next[i] = { ...next[i], removed: false };
      }
      return {
        ...r,
        questions: next,
        currentId: r.currentId ?? next.find((q) =>
          !q.removed && q.kind === 'practice' && !r.attempts.some((a) => a.questionId === q.id),
        )?.id,
      };
    });
  }
  async choose(id: string) {
    await this.change((r) => {
      if (r.mode === 'exam') throw new Error('模考不能跳题');
      return { ...r, currentId: id };
    });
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
    if (r.currentId) return;
    const pending = r.questions.find((q) => !q.removed && q.kind === 'practice' &&
      !r.attempts.some((a) => a.questionId === q.id));
    if (pending) await this.choose(pending.id);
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
      return {
        ...r,
        mode,
        queueId: mode === 'free' ? r.currentId : r.queueId,
        currentId:
          mode === 'list'
            ? (r.queueId ??
              r.questions.find(
                (q) =>
                  !q.removed &&
                  q.kind === 'practice' &&
                  !r.attempts.some((a) => a.questionId === q.id),
              )?.id)
            : undefined,
      };
    });
  }
  async answer(id: string, asset: RecordingAsset, transcript: string) {
    await this.serial(async () => {
      const r = this.current();
      const next = await api.savePracticeAnswer(r, id, asset, transcript);
      this.accept(next);
      if(next.mode==='exam'&&next.endedAt){for(const attempt of next.attempts.filter(a=>!a.analysis))void this.analyze(attempt.id);}
      else if (next.mode !== 'exam') void this.analyze(next.attempts.at(-1)!.id);
    });
  }
  async analyze(id: string) {
    const r = this.current();
    if (this.state.analyzing.includes(id)) return;
    this.emit({ analyzing: [...this.state.analyzing, id] });
    const previous = this.analysisChain;
    let release!: () => void;
    this.analysisChain = new Promise<void>(resolve => { release = resolve; });
    try {
      await previous;
      this.assertOwner();
      if (this.disposed || this.state.report?.id !== r.id) return;
      const updated = await api.analyzePracticeAttempt(r.id, id);
      await this.serial(async () => {
        const current = this.current();
        if (current.id !== r.id) return;
        const analysis = updated.attempts.find((a) => a.id === id)?.analysis;
        this.accept({
          ...current,
          overall: undefined,
          attempts: current.attempts.map((a) =>
            a.id === id ? { ...a, analysis } : a,
          ),
        });
      });
    } catch {
      if (this.state.report?.id===r.id) this.emit({ error: '部分建议暂未生成，可在报告内重试。' });
    } finally {
      release();
      if (this.state.report?.id===r.id) {
        this.emit({ analyzing: this.state.analyzing.filter((v) => v !== id) });
        const latest = this.state.report;
        if (latest?.endedAt && !latest.overall && latest.attempts.every(a=>a.analysis) && !this.state.analyzing.length) void this.summarize();
      }
    }
  }
  async summarize() {
    const r = this.state.report;
    if (!r?.endedAt || !r.attempts.length || r.overall?.version === 4 || this.state.summarizing || this.state.analyzing.length) return;
    this.emit({summarizing:true,error:''});
    try {
      await Promise.all(r.attempts.filter(a=>!a.analysis).map(a=>this.analyze(a.id)));
      if (this.state.report?.id!==r.id) return;
      const updated = await api.summarizePracticeReport(r.id);
      await this.serial(async()=>{
        const current = this.state.report;
        if (current?.id !== r.id || current.attempts.map(a=>a.id).join() !== updated.overall?.attemptIds.join()) return;
        this.accept({...current, overall:updated.overall});
      });
    } catch {
      if (this.state.report?.id===r.id) this.emit({error:'本轮总评暂未完成，可重试生成；原始记录已保留。'});
    } finally {
      if (this.state.report?.id===r.id) this.emit({summarizing:false});
    }
  }
  async finish() {
    await this.serial(async () => {
      const r = this.current();
      if (!r.endedAt)
        this.accept(
          await api.savePracticeReport({
            ...r,
            endedAt: new Date().toISOString(),
          }),
        );
    });
    const r = this.current();
    for (const a of r.attempts.filter(
      (a) => !a.analysis,
    ))
      void this.analyze(a.id);
    if (r.attempts.every(a=>a.analysis)) void this.summarize();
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
      // Check inside the mutation queue: the user may select questions while
      // the provider is preparing its next tool call.
      await this.change((latest) => {
        queued = q.kind === 'practice' && !!latest.currentId &&
          !latest.attempts.some((a) => a.questionId === latest.currentId);
        return queued ? latest : {
          ...latest,
          questions: [...latest.questions, q],
          currentId: q.kind === 'practice' ? q.id : latest.currentId,
        };
      });
      if (queued) return '已有待练的当前题，请按当前题原文提问，不另加问题。';
      if (q.kind === 'discussion') this.discussionId = q.id;
      return q.kind === 'discussion'
        ? '答疑问题已登记，请解答后回到原题。'
        : '题目已加入，请提问。';
    }
    if (action.action === 'next') {
      if (r.currentId && !r.attempts.some((a) => a.questionId === r.currentId))
        return '当前回答尚未保存，请先完成当前题。';
      let nextId: string | undefined;
      await this.change((latest) => {
        nextId = latest.questions.find((q) => !q.removed && q.kind === 'practice' &&
          !latest.attempts.some((a) => a.questionId === q.id))?.id;
        return { ...latest, currentId: nextId, queueId: undefined };
      });
      if (!nextId) {
        if (r.mode === 'exam') {
          await this.finish();
          return '模拟考试已结束，请告知学生查看报告。';
        }
        return '待练题目已完成，本轮对练继续。简短衔接后，按当前话题或学生意愿登记下一道问题再提问，无需切换模式或询问是否继续。';
      }
      return '已切换到当前题，请按原文自然提问。';
    }
    return '回答已保存。';
  }
  dispose() {
    this.disposed = true;
    this.unbind?.();
    this.listeners.clear();
  }
}
