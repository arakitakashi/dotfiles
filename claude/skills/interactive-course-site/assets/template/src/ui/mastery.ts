/**
 * 学習理解度の記録と判定。画面にも保存にも触れない純関数を中心に置く（時刻は引数で受ける）。
 *
 * 材料は 3 つ:
 *   - 確認問題（Lesson.checks）の正誤。問題ごとに最新の結果を持つ
 *   - AI による説明の採点（学習目標ごと）
 *   - 予測問題の正誤（外すと、その先の学習目標に「要復習」の印が付く）
 *
 * 段階は学習目標ごとに決まる: 未着手 → 読んだ → 理解した → 定着。
 * 「定着」は、日を空けた復習でも確認問題に全問正解できたときに付く。
 */
import type { Course, Lesson } from '../types';
import type { Progress } from './progress';

export type Level = 'none' | 'read' | 'understood' | 'retained';
export const LEVELS: Level[] = ['none', 'read', 'understood', 'retained'];

export interface CheckResult { choice: number; right: boolean; at: number }
export interface Verdict { verdict: 'ok' | 'partial' | 'no'; note: string; at: number }
/** streak = 間隔を守って全問正解した回数。due = 次に復習するとよい時刻。 */
export interface Review { streak: number; due: number }

export interface Mastery {
  /** `${lessonId}:${問題の添字}` → 最新の結果 */
  checks: Record<string, CheckResult>;
  /** レッスン id → いま解いている回の回答（問題の添字 → 選択肢） */
  round: Record<string, Record<number, number>>;
  review: Record<string, Review>;
  /** `${lessonId}:${学習目標の添字}` → AI の最新の判定 */
  ai: Record<string, Verdict>;
  /** レッスン id → 記録を取ったときの確認問題と学習目標の指紋。内容が変わったら、そのレッスンの記録を捨てる */
  sig: Record<string, string>;
}

export const emptyMastery = (): Mastery => ({ checks: {}, round: {}, review: {}, ai: {}, sig: {} });

const DAY = 86_400_000;
/** 復習の間隔（日）。全問正解を重ねるごとに延びる。 */
export const INTERVALS = [1, 3, 7];

/** 確認問題に答える。同じ回で答え直すことはできない（答えを見てからの選び直しを数えない）。 */
export function answerCheck(m: Mastery, lesson: Lesson, k: number, choice: number, now: number): Mastery {
  const checks = lesson.checks ?? [];
  const round = m.round[lesson.id] ?? {};
  if (!checks[k] || k in round) return m;
  const next: Mastery = {
    ...m,
    checks: { ...m.checks, [`${lesson.id}:${k}`]: { choice, right: choice === checks[k].answer, at: now } },
    round: { ...m.round, [lesson.id]: { ...round, [k]: choice } },
  };
  const r = next.round[lesson.id];
  if (!checks.every((_, i) => i in r)) return next;
  // 1 回分を解き終えた。全問正解なら復習の予定を進め、1 問でも外したら最初からにする
  const pass = checks.every((c, i) => r[i] === c.answer);
  const prev = m.review[lesson.id];
  let review: Review;
  if (!pass) review = { streak: 0, due: now + DAY };
  else if (!prev || prev.streak === 0) review = { streak: 1, due: now + INTERVALS[0] * DAY };
  else if (now >= prev.due) review = { streak: prev.streak + 1, due: now + INTERVALS[Math.min(prev.streak, INTERVALS.length - 1)] * DAY };
  else review = prev; // 予定より早い解き直しは、復習として数えない
  return { ...next, review: { ...next.review, [lesson.id]: review } };
}

/** もう一度解く。これまでの最新の結果は、答え直すまで残る。 */
export function resetRound(m: Mastery, lessonId: string): Mastery {
  const { [lessonId]: _drop, ...rest } = m.round;
  return { ...m, round: rest };
}

export function recordVerdict(m: Mastery, lessonId: string, goal: number, v: Verdict): Mastery {
  return { ...m, ai: { ...m.ai, [`${lessonId}:${goal}`]: v } };
}

/** 予測問題が確かめている学習目標。その予測より先で最初に達成される目標とみなす。 */
export function predictGoal(lesson: Lesson, stepIdx: number): number {
  let best = -1;
  lesson.goals.forEach((g, i) => { if (g.step >= stepIdx + 1 && (best < 0 || g.step < lesson.goals[best].step)) best = i; });
  return best < 0 ? lesson.goals.length - 1 : best;
}

export interface GoalStatus { level: Level; weak: boolean }

export function goalStatus(m: Mastery, p: Progress, lesson: Lesson, gi: number): GoalStatus {
  const goal = lesson.goals[gi];
  if ((p.reached[lesson.id] ?? -1) + 1 < goal.step) return { level: 'none', weak: false };
  const results = (lesson.checks ?? []).map((c, k) => (c.goal === gi ? m.checks[`${lesson.id}:${k}`] ?? null : undefined)).filter((r) => r !== undefined) as (CheckResult | null)[];
  const answered = results.filter((r): r is CheckResult => !!r);
  const lastWrong = Math.max(-1, ...answered.filter((r) => !r.right).map((r) => r.at));
  const lastRight = Math.max(-1, ...answered.filter((r) => r.right).map((r) => r.at));
  const allRight = results.length > 0 && results.every((r) => r?.right);
  const ai = m.ai[`${lesson.id}:${gi}`];
  // 判定は新しいものを優先する（問題を外したあとの「説明できた」、全問正解のあとの「説明できなかった」）
  const aiOk = ai?.verdict === 'ok' && ai.at > lastWrong;
  const aiNo = ai?.verdict === 'no' && ai.at > lastRight;
  const understood = (allRight && !aiNo) || aiOk;
  if (understood) return { level: (m.review[lesson.id]?.streak ?? 0) >= 2 ? 'retained' : 'understood', weak: false };
  const predictMissed = lesson.steps.some((s, i) => s.predict && predictGoal(lesson, i) === gi && `${lesson.id}:${i}` in p.answers && p.answers[`${lesson.id}:${i}`] !== s.predict.answer);
  return { level: 'read', weak: lastWrong >= 0 || aiNo || predictMissed };
}

export interface LessonStatus { level: Level; weak: boolean; due: boolean; goals: GoalStatus[]; review: Review | null }

export function lessonStatus(m: Mastery, p: Progress, lesson: Lesson, now: number): LessonStatus {
  const goals = lesson.goals.map((_, gi) => goalStatus(m, p, lesson, gi));
  // 学習目標のないレッスンは、判定の材料がないので未着手のままにする
  const level = !goals.length ? 'none' : LEVELS[Math.min(...goals.map((g) => LEVELS.indexOf(g.level)), LEVELS.length - 1)];
  const review = m.review[lesson.id] ?? null;
  return { level, weak: goals.some((g) => g.weak), due: !!review && review.streak >= 1 && now >= review.due, goals, review };
}

/** いま復習するとよいレッスン（要復習の目標がある、または復習の予定日を過ぎた）。 */
export function reviewList(m: Mastery, p: Progress, course: Course, now: number): { lesson: Lesson; status: LessonStatus }[] {
  return course.modules.flatMap((mod) => mod.lessons).map((lesson) => ({ lesson, status: lessonStatus(m, p, lesson, now) })).filter((x) => x.status.weak || x.status.due);
}

/** コース全体で、各段階にある学習目標の数。 */
export function levelCounts(m: Mastery, p: Progress, course: Course): Record<Level, number> {
  const out: Record<Level, number> = { none: 0, read: 0, understood: 0, retained: 0 };
  for (const mod of course.modules) for (const l of mod.lessons) l.goals.forEach((_, gi) => { out[goalStatus(m, p, l, gi).level]++; });
  return out;
}

/** 確認問題と学習目標の指紋。記録は添字で持つので、並べ替えや書き換えのあとに古い記録を別の問題へ当てない。 */
export function lessonSig(lesson: Lesson): string {
  const src = JSON.stringify([lesson.goals.map((g) => [g.text, g.step]), (lesson.checks ?? []).map((c) => [c.question, c.options, c.answer, c.goal])]);
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h << 5) + h + src.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** 内容が変わったレッスンの記録を捨て、いまの指紋を控える。読み込んだ直後に 1 度通す。 */
export function reconcile(m: Mastery, course: Course): Mastery {
  const out: Mastery = { checks: { ...m.checks }, round: { ...m.round }, review: { ...m.review }, ai: { ...m.ai }, sig: { ...m.sig } };
  for (const mod of course.modules) for (const l of mod.lessons) {
    const sig = lessonSig(l);
    if (out.sig[l.id] && out.sig[l.id] !== sig) {
      for (const k of Object.keys(out.checks)) if (k.startsWith(`${l.id}:`)) delete out.checks[k];
      for (const k of Object.keys(out.ai)) if (k.startsWith(`${l.id}:`)) delete out.ai[k];
      delete out.round[l.id];
      delete out.review[l.id];
    }
    out.sig[l.id] = sig;
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 保存されていた値を、形の合う項目だけ残して読む（壊れた値で画面を止めない）。 */
export function sanitize(raw: unknown): Mastery {
  const out = emptyMastery();
  if (!isObj(raw)) return out;
  if (isObj(raw.checks)) for (const [k, v] of Object.entries(raw.checks)) if (isObj(v) && num(v.choice) && typeof v.right === 'boolean' && num(v.at)) out.checks[k] = { choice: v.choice, right: v.right, at: v.at };
  if (isObj(raw.round)) for (const [k, v] of Object.entries(raw.round)) if (isObj(v)) out.round[k] = Object.fromEntries(Object.entries(v).filter(([i, c]) => /^\d+$/.test(i) && num(c))) as Record<number, number>;
  if (isObj(raw.review)) for (const [k, v] of Object.entries(raw.review)) if (isObj(v) && num(v.streak) && num(v.due)) out.review[k] = { streak: v.streak, due: v.due };
  if (isObj(raw.ai)) for (const [k, v] of Object.entries(raw.ai)) if (isObj(v) && (v.verdict === 'ok' || v.verdict === 'partial' || v.verdict === 'no') && num(v.at)) out.ai[k] = { verdict: v.verdict, note: typeof v.note === 'string' ? v.note : '', at: v.at };
  if (isObj(raw.sig)) for (const [k, v] of Object.entries(raw.sig)) if (typeof v === 'string') out.sig[k] = v;
  return out;
}

/** localStorage は使えない環境があるので、失敗しても動くようにする。 */
export function loadMastery(key: string): Mastery {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return sanitize(JSON.parse(raw));
  } catch { /* 保存なしで続行 */ }
  return emptyMastery();
}

export function saveMastery(key: string, m: Mastery): void {
  try { localStorage.setItem(key, JSON.stringify(m)); } catch { /* 保存なしで続行 */ }
}
