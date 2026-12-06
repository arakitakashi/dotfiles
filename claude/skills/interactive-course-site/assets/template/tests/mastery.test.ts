import { describe, expect, it } from 'vitest';
import { answerCheck, emptyMastery, goalStatus, lessonStatus, predictGoal, reconcile, recordVerdict, resetRound, reviewList, sanitize, type Mastery } from '../src/ui/mastery';
import { emptyProgress, type Progress } from '../src/ui/progress';
import type { Course, Lesson } from '../src/types';

const scene = { entities: [] };
const step = (title: string, extra: object = {}) => ({ short: title, chapter: 'setup' as const, title, body: ['a', 'b'], metrics: {}, scene, alt: title, ...extra });
const lesson: Lesson = {
  id: 'l1', title: 'L', summary: 's', minutes: 5, level: 'beginner', metrics: [], legend: [],
  goals: [{ text: 'G0', step: 2 }, { text: 'G1', step: 4 }],
  steps: [step('1'), step('2', { predict: { question: 'q', options: ['a', 'b'], answer: 1, explain: 'e' } }), step('3'), step('4')],
  checks: [
    { question: 'c0', options: ['x', 'y', 'z'], answer: 0, explain: 'e', goal: 0 },
    { question: 'c1', options: ['x', 'y', 'z'], answer: 1, explain: 'e', goal: 1 },
    { question: 'c2', options: ['x', 'y', 'z'], answer: 2, explain: 'e', goal: 1 },
  ],
};
const course = { id: 'c', modules: [{ id: 'm', title: 'm', hue: 'blue', lessons: [lesson] }] } as unknown as Course;
const DAY = 86_400_000;
const read: Progress = { ...emptyProgress(), reached: { l1: 3 } };
const solve = (m: Mastery, choices: number[], now: number): Mastery => choices.reduce((acc, c, k) => answerCheck(acc, lesson, k, c, now), resetRound(m, 'l1'));

describe('mastery: 学習目標の段階', () => {
  it('到達していない目標は未着手、到達しただけなら読んだ', () => {
    expect(goalStatus(emptyMastery(), { ...emptyProgress(), reached: { l1: 1 } }, lesson, 1)).toEqual({ level: 'none', weak: false });
    expect(goalStatus(emptyMastery(), read, lesson, 1)).toEqual({ level: 'read', weak: false });
  });
  it('その目標の確認問題に全部正解すると、理解した', () => {
    const m = solve(emptyMastery(), [0, 1, 0], 1000);
    expect(goalStatus(m, read, lesson, 0).level).toBe('understood');
    // 目標 1 は 2 問のうち 1 問を外したので、読んだのまま要復習
    expect(goalStatus(m, read, lesson, 1)).toEqual({ level: 'read', weak: true });
  });
  it('同じ回で答え直しても、結果は変わらない', () => {
    const m = answerCheck(answerCheck(emptyMastery(), lesson, 0, 2, 1000), lesson, 0, 0, 2000);
    expect(m.checks['l1:0']).toEqual({ choice: 2, right: false, at: 1000 });
  });
  it('予測問題を外すと、その先の目標に要復習が付く', () => {
    expect(predictGoal(lesson, 1)).toBe(0);
    expect(goalStatus(emptyMastery(), { ...read, answers: { 'l1:1': 0 } }, lesson, 0)).toEqual({ level: 'read', weak: true });
    expect(goalStatus(emptyMastery(), { ...read, answers: { 'l1:1': 1 } }, lesson, 0).weak).toBe(false);
  });
});

describe('mastery: 間隔を空けた復習', () => {
  it('全問正解で 1 日後に復習、日を空けてもう一度全問正解すると定着', () => {
    let m = solve(emptyMastery(), [0, 1, 2], 0);
    expect(m.review.l1).toEqual({ streak: 1, due: DAY });
    expect(lessonStatus(m, read, lesson, DAY - 1).due).toBe(false);
    expect(lessonStatus(m, read, lesson, DAY).due).toBe(true);
    expect(reviewList(m, read, course, DAY).length).toBe(1);
    m = solve(m, [0, 1, 2], DAY + 5);
    expect(m.review.l1).toEqual({ streak: 2, due: DAY + 5 + 3 * DAY });
    expect(lessonStatus(m, read, lesson, DAY + 6).level).toBe('retained');
  });
  it('予定より早い解き直しは、復習として数えない', () => {
    const m = solve(solve(emptyMastery(), [0, 1, 2], 0), [0, 1, 2], 1000);
    expect(m.review.l1.streak).toBe(1);
  });
  it('1 問でも外すと最初からになり、次の全問正解で 1 回目に戻る', () => {
    let m = solve(solve(emptyMastery(), [0, 1, 2], 0), [0, 0, 2], DAY);
    expect(m.review.l1.streak).toBe(0);
    expect(lessonStatus(m, read, lesson, DAY).weak).toBe(true);
    m = solve(m, [0, 1, 2], DAY + 10);
    expect(m.review.l1.streak).toBe(1);
    expect(lessonStatus(m, read, lesson, DAY + 10).level).toBe('understood');
  });
});

describe('mastery: AI の採点', () => {
  it('説明できたと判定されると、理解した（外した問題より新しい判定を優先する）', () => {
    let m = solve(emptyMastery(), [0, 0, 2], 1000);
    m = recordVerdict(m, 'l1', 1, { verdict: 'ok', note: '', at: 2000 });
    expect(goalStatus(m, read, lesson, 1).level).toBe('understood');
    // そのあと問題を外すと、また要復習に戻る
    m = solve(m, [0, 0, 2], 3000);
    expect(goalStatus(m, read, lesson, 1)).toEqual({ level: 'read', weak: true });
  });
  it('全問正解のあとでも、説明できなかったと判定されると要復習', () => {
    let m = solve(emptyMastery(), [0, 1, 2], 1000);
    m = recordVerdict(m, 'l1', 0, { verdict: 'no', note: '', at: 2000 });
    expect(goalStatus(m, read, lesson, 0)).toEqual({ level: 'read', weak: true });
  });
  it('部分的という判定では段階を変えない', () => {
    const m = recordVerdict(emptyMastery(), 'l1', 0, { verdict: 'partial', note: '', at: 1 });
    expect(goalStatus(m, read, lesson, 0)).toEqual({ level: 'read', weak: false });
  });
});

describe('mastery: 保存データの扱い', () => {
  it('壊れた値は、形の合う項目だけ残して読む', () => {
    expect(sanitize(null)).toEqual(emptyMastery());
    expect(sanitize({ checks: null, round: { l1: 3 }, review: { l1: { streak: 'x' } }, ai: { 'l1:0': { verdict: 'great', at: 1 } } })).toEqual(emptyMastery());
    const m = sanitize({ checks: { 'l1:0': { choice: 0, right: true, at: 5 } }, round: { l1: { 0: 0, x: 1 } }, junk: 1 });
    expect(m.checks['l1:0'].right).toBe(true);
    expect(m.round.l1).toEqual({ 0: 0 });
    expect(() => lessonStatus(m, read, lesson, 10)).not.toThrow();
  });
  it('学習目標のないレッスンは未着手のまま', () => {
    expect(lessonStatus(emptyMastery(), read, { ...lesson, goals: [], checks: [] }, 0).level).toBe('none');
  });
  it('確認問題を書き換えたレッスンは、古い記録を捨てる（添字のずれた記録を別の問題に当てない）', () => {
    let m = reconcile(solve(emptyMastery(), [0, 1, 2], 0), course);
    m = recordVerdict(m, 'l1', 0, { verdict: 'ok', note: '', at: 1 });
    expect(reconcile(m, course).checks['l1:0']).toBeDefined();
    const changed = { ...lesson, checks: [...lesson.checks!].reverse() };
    const after = reconcile(m, { ...course, modules: [{ ...course.modules[0], lessons: [changed] }] } as Course);
    expect(after.checks).toEqual({});
    expect(after.review).toEqual({});
    expect(after.ai).toEqual({});
    expect(goalStatus(after, read, changed, 0)).toEqual({ level: 'read', weak: false });
  });
});
