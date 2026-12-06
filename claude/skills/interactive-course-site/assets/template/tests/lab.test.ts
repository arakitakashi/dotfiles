import { describe, expect, it } from 'vitest';
import {
  completeTask, emptyLab, findSecrets, goalPracticed, labContext, labProgress, labSig, matchOutput, normalize, answerLabPredict, reconcileLab, redact, resetTask, sanitizeLab, MAX_PASTE,
} from '../src/ui/lab';
import type { Course, Lab, Lesson } from '../src/types';

const lab: Lab = {
  title: '行列を自分で詰まらせる', summary: '窓口 1 つのサーバーに要求を重ねる。', minutes: 15, cost: 'なし',
  requires: [{ name: 'Node.js 20 以上', check: 'node --version' }],
  files: [{ path: 'server.mjs', content: 'console.log("ok")\n', note: '窓口 1 つのサーバー' }],
  tasks: [
    { kind: 'do', title: '1 件だけ送る', why: '基準の時間を測る。', run: 'curl -s -w "%{http_code}" localhost:3000', explain: 'KAISETSU-1', goal: 0, step: 1,
      expect: { sample: 'ok\n200', checks: [{ label: 'ステータスが 200', re: '\\b200\\b' }, { label: 'エラーが出ていない', re: 'ECONNREFUSED', absent: true }] } },
    { kind: 'break', title: '10 件を同時に送る', why: '待ち時間がどう伸びるかを見る。', run: 'node burst.mjs', explain: 'KAISETSU-2', goal: 0,
      predict: { question: '10 件目は何秒で返る?', options: ['1 秒', '10 秒'], answer: 1, explain: 'HIMITSU' },
      expect: { sample: 'last: 10.0s', checks: [{ label: '最後の応答が 9 秒以上', re: 'last: (9|1\\d)\\.' }] } },
    { kind: 'explore', title: '窓口を 2 つにする', why: '自分で直す。', hint: 'HINTO', explain: 'KAISETSU-3', goal: 1 },
  ],
  cleanup: { run: 'kill %1' },
};
const lesson = {
  id: 'l1', title: 'キューの話', summary: '並ぶと何が起きるか', minutes: 5, level: 'beginner', metrics: [], legend: [],
  goals: [{ text: '行列が伸びる理由', step: 1 }, { text: '窓口を増やす効果', step: 2 }], steps: [], lab,
} as unknown as Lesson;
const course = { id: 'c', title: '行列', tagline: '並ぶしくみ', lang: 'ja', modules: [{ id: 'm', title: 'm', hue: 'blue', lessons: [lesson] }], glossary: {} } as unknown as Course;

describe('lab: 出力の照合', () => {
  const ex = lab.tasks[0].expect!;
  it('条件をすべて満たすと ok になり、条件ごとの結果を返す', () => {
    const r = matchOutput(ex, 'ok\n200');
    expect(r.ok).toBe(true);
    expect(r.results).toEqual([{ label: 'ステータスが 200', ok: true }, { label: 'エラーが出ていない', ok: true }]);
  });
  it('満たさない条件があれば ok にならず、どれが外れたかが分かる', () => {
    const r = matchOutput(ex, 'curl: (7) ECONNREFUSED');
    expect(r.ok).toBe(false);
    expect(r.results.map((x) => x.ok)).toEqual([false, false]);
  });
  it('空の貼り付けは、absent の条件だけでは通さない', () => {
    expect(matchOutput({ sample: 'x', checks: [{ label: 'エラーなし', re: 'error', absent: true }] }, '   ').ok).toBe(false);
  });
  it('端末の色コードと改行コードの違いを吸収する', () => {
    expect(normalize('\u001b[32mok\u001b[0m\r\n200\r\n')).toBe('ok\n200');
    expect(matchOutput(ex, '\u001b[32mok\u001b[0m\r\n200').ok).toBe(true);
  });
  it('長すぎる貼り付けは切り詰めてから照合する', () => {
    expect(normalize('a'.repeat(MAX_PASTE + 500)).length).toBe(MAX_PASTE);
  });
  it('壊れた正規表現は、落とさずに「満たさない」として扱う', () => {
    expect(matchOutput({ sample: '', checks: [{ label: 'x', re: '(' }] }, 'abc').ok).toBe(false);
  });
});

describe('lab: 秘密の検出', () => {
  it('API キーらしい文字列を見つけて伏せる', () => {
    const text = 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345\nkey=sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA\nAKIAABCDEFGHIJKLMNOP';
    expect(findSecrets(text).length).toBe(3);
    const r = redact(text);
    expect(r.count).toBe(3);
    expect(r.text).not.toContain('sk-ant-api03');
    expect(r.text).not.toContain('AKIAABCDEFGHIJKLMNOP');
    expect(r.text).not.toContain('abcdefghijklmnopqrstuvwxyz012345');
  });
  it('同じキーが、別の文字に続く形と単独の形で 2 回出ても、両方を伏せる', () => {
    const key = 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUV';
    const r = redact(`> Authorization: Bearer ${key}.\n> x-api-key: ${key}\nexport K=${key}\nBearer ${key}/x`);
    expect(r.text).not.toContain(key);
    expect(r.text).not.toContain('ABCDEFGHIJKLMNOPQRSTUV');
  });
  it('空白が長く続く出力でも、すぐに終わる', () => {
    const t0 = Date.now();
    findSecrets(`Bearer${' '.repeat(60000)}x\n${'\n'.repeat(60000)}`);
    expect(Date.now() - t0).toBeLessThan(500);
  });
  it('ふつうの出力は変えない', () => {
    expect(redact('HTTP/1.1 200 OK\nx-request-id: 42').count).toBe(0);
    expect(findSecrets('Bearer test')).toEqual([]);
  });
});

describe('lab: 進み具合', () => {
  it('手順を終えると数に入り、対応する学習目標が「手を動かした」になる', () => {
    let s = emptyLab();
    expect(labProgress(s, lesson)).toEqual({ done: 0, total: 3, complete: false });
    s = completeTask(s, 'l1', 0, 'match', 1000);
    expect(labProgress(s, lesson).done).toBe(1);
    // 目標 0 には手順が 2 つある。両方終えるまでは付かない
    expect(goalPracticed(s, lesson, 0)).toBe(false);
    s = completeTask(s, 'l1', 1, 'self', 2000);
    expect(goalPracticed(s, lesson, 0)).toBe(true);
    expect(goalPracticed(s, lesson, 1)).toBe(false);
    s = completeTask(s, 'l1', 2, 'self', 3000);
    expect(labProgress(s, lesson)).toEqual({ done: 3, total: 3, complete: true });
  });
  it('手順のない学習目標には付かない', () => {
    const l2 = { ...lesson, goals: [...lesson.goals, { text: '別の目標', step: 3 }] } as Lesson;
    const s = [0, 1, 2].reduce((acc, k) => completeTask(acc, 'l1', k, 'self', 1), emptyLab());
    expect(goalPracticed(s, l2, 2)).toBe(false);
  });
  it('やり直すと、その手順の記録と予測が消える', () => {
    let s = answerLabPredict(emptyLab(), 'l1', 1, 0);
    s = completeTask(s, 'l1', 1, 'match', 1);
    s = resetTask(s, 'l1', 1);
    expect(s.tasks['l1:1']).toBeUndefined();
    expect(s.predicts['l1:1']).toBeUndefined();
  });
  it('予測は最初の答えを残す', () => {
    let s = answerLabPredict(emptyLab(), 'l1', 1, 0);
    s = answerLabPredict(s, 'l1', 1, 1);
    expect(s.predicts['l1:1']).toBe(0);
  });
});

describe('lab: 保存', () => {
  it('内容が変わったレッスンの記録だけを捨てる', () => {
    let s = reconcileLab(completeTask(emptyLab(), 'l1', 0, 'match', 1), course);
    expect(s.tasks['l1:0']).toBeDefined();
    expect(s.sig.l1).toBe(labSig(lesson));
    const changed = { ...lesson, lab: { ...lab, tasks: lab.tasks.slice(1) } } as Lesson;
    s = reconcileLab(s, { ...course, modules: [{ ...course.modules[0], lessons: [changed] }] } as Course);
    expect(s.tasks['l1:0']).toBeUndefined();
  });
  it('範囲外の手順や選択肢を指す記録は捨てる', () => {
    const s = reconcileLab({ tasks: { 'l1:0': { via: 'self', at: 1 }, 'l1:9': { via: 'self', at: 1 } }, predicts: { 'l1:1': -1, 'l1:0': 0 }, cleaned: {}, sig: {} }, course);
    expect(Object.keys(s.tasks)).toEqual(['l1:0']);
    expect(s.predicts).toEqual({});
  });
  it('レッスン id がオブジェクトの組み込みの名前でも、記録を取り違えない', () => {
    const odd = { ...lesson, id: 'constructor' } as Lesson;
    expect(labProgress(emptyLab(), odd).done).toBe(0);
    expect(goalPracticed(emptyLab(), odd, 0)).toBe(false);
  });
  it('壊れた保存データは、形の合う項目だけ残す', () => {
    const s = sanitizeLab({ tasks: { 'l1:0': { via: 'match', at: 5 }, bad: 1, 'l1:1': { via: 'x', at: 1 } }, predicts: { 'l1:1': 1, z: 'a' }, cleaned: { l1: 9 }, sig: { l1: 'abc', x: 2 } });
    expect(s).toEqual({ tasks: { 'l1:0': { via: 'match', at: 5 } }, predicts: { 'l1:1': 1 }, cleaned: { l1: 9 }, sig: { l1: 'abc' } });
    expect(sanitizeLab(null)).toEqual(emptyLab());
    expect(sanitizeLab([1, 2])).toEqual(emptyLab());
  });
});

describe('lab: AI に渡す文脈', () => {
  it('いまの手順・コマンド・貼った出力（秘密は伏せる）・照合の結果を含む', () => {
    const c = labContext(lesson, 0, emptyLab(), { text: 'boom sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA', results: [{ label: 'ステータスが 200', ok: false }] }, 'ja');
    expect(c).toContain('行列を自分で詰まらせる');
    expect(c).toContain('1 件だけ送る');
    expect(c).toContain('curl -s -w');
    expect(c).toContain('server.mjs');
    expect(c).toContain('boom');
    expect(c).not.toContain('sk-ant-api03');
    expect(c).toContain('ステータスが 200');
  });
  it('予測に未回答のあいだは、予測の解説・出力の例・手順の説明を渡さない', () => {
    const c = labContext(lesson, 1, emptyLab(), undefined, 'ja');
    expect(c).toContain('10 件目は何秒で返る?');
    expect(c).not.toContain('HIMITSU');
    expect(c).not.toContain('KAISETSU-2');
    expect(c).not.toContain('last: 10.0s');
  });
  it('予測に答えても、手順を終えるまでは、正解・予測の解説・手順の説明を渡さない', () => {
    const s = answerLabPredict(emptyLab(), 'l1', 1, 0);
    const c = labContext(lesson, 1, s, undefined, 'ja');
    expect(c).not.toContain('HIMITSU');
    expect(c).not.toContain('KAISETSU-2');
    // 切り分けに要る、照合の条件と出力の例は渡す（画面にも出ている）
    expect(c).toContain('last: 10.0s');
    const done = labContext(lesson, 1, completeTask(s, 'l1', 1, 'match', 1), undefined, 'ja');
    expect(done).toContain('HIMITSU');
    expect(done).toContain('KAISETSU-2');
  });
  it('予測のない手順でも、終えるまでは説明を渡さない', () => {
    expect(labContext(lesson, 0, emptyLab(), undefined, 'ja')).not.toContain('KAISETSU-1');
    expect(labContext(lesson, 0, completeTask(emptyLab(), 'l1', 0, 'self', 1), undefined, 'ja')).toContain('KAISETSU-1');
  });
  it('先の手順の説明は渡さない', () => {
    expect(labContext(lesson, 0, emptyLab(), undefined, 'ja')).not.toContain('KAISETSU-3');
  });
});
