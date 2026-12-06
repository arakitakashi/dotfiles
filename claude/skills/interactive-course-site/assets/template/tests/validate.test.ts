import { describe, expect, it } from 'vitest';
import { course } from './fixtures/course';
import { contrast, validateCourse, type Issue } from '../src/validate';
import type { Course, Lab, Lesson, Step } from '../src/types';

/**
 * 固定データ（tests/fixtures）のコースを複製し、1 か所だけ壊して検証する。
 * 実際の内容（src/content）は、テストではなく `npm run validate` が検査する。
 */
function broken(mutate: (lesson: Lesson, course: Course) => void): Issue[] {
  const c: Course = { ...course, modules: course.modules.map((m) => ({ ...m, lessons: m.lessons.map((l) => ({ ...l, goals: l.goals.map((g) => ({ ...g })), steps: l.steps.map((s) => ({ ...s })) })) })) };
  mutate(c.modules[0].lessons[0], c);
  return validateCourse(c);
}
const errors = (issues: Issue[]): string[] => issues.filter((i) => i.level === 'error').map((i) => i.rule);
const warns = (issues: Issue[]): string[] => issues.filter((i) => i.level === 'warn').map((i) => i.rule);

describe('validateCourse: 理解度の管理（確認問題）', () => {
  const check = (goal = 0) => ({ question: 'q', options: ['a', 'b', 'c'], answer: 0, explain: 'e', goal });
  const full = (l: Lesson): void => { l.checks = l.goals.map((_, gi) => check(gi)).concat([check(0), check(0)]).slice(0, 5); };
  it('off のあいだは、確認問題がなくても何も言わない', () => {
    expect(validateCourse(course)).toEqual([]);
  });
  it('on なのに確認問題がないとエラー', () => {
    expect(errors(broken((_l, c) => { c.mastery = true; }))).toContain('checks');
  });
  it('目標をすべて確かめる確認問題がそろっていれば通る', () => {
    const issues = broken((l, c) => { c.mastery = true; full(l); });
    expect(issues.filter((i) => i.rule.startsWith('check'))).toEqual([]);
  });
  it('goal の添字や answer が範囲外だとエラー', () => {
    expect(errors(broken((l, c) => { c.mastery = true; full(l); l.checks![0].goal = 99; }))).toContain('checks');
    expect(errors(broken((l, c) => { c.mastery = true; full(l); l.checks![0].answer = 9; }))).toContain('checks');
  });
  it('確認問題のない学習目標があると警告', () => {
    expect(warns(broken((l, c) => { c.mastery = true; l.checks = [check(0), check(0), check(0)]; }))).toContain('check-goal');
  });
});

describe('validateCourse: ハンズオン（ラボ）', () => {
  const lab = (): Lab => ({
    title: 't', summary: 's', minutes: 10, cost: 'なし', requires: [{ name: 'Node.js', check: 'node --version' }],
    files: [{ path: 'a/server.mjs', content: 'x' }],
    tasks: [
      { kind: 'do', title: 'a', why: 'w', run: 'node a/server.mjs', explain: 'e', goal: 0, expect: { sample: 'ok 200', checks: [{ label: '200', re: '200' }] } },
      { kind: 'break', title: 'b', why: 'w', run: 'node a/server.mjs --bad', explain: 'e', goal: 0, predict: { question: 'q', options: ['a', 'b'], answer: 0, explain: 'e' }, expect: { sample: 'ng 500', checks: [{ label: '500', re: '500' }] } },
      { kind: 'explore', title: 'c', why: 'w', hint: 'h', explain: 'e' },
    ],
    cleanup: { run: 'rm -rf a' },
  });
  const on = (edit: (l: Lab, lesson: Lesson) => void = () => {}): Issue[] => broken((l, c) => { c.handsOn = true; l.lab = lab(); edit(l.lab, l); });
  const labIssues = (issues: Issue[]): Issue[] => issues.filter((i) => i.rule.startsWith('lab'));

  it('off のあいだは、ラボがあってもなくても何も言わない', () => {
    expect(validateCourse(course)).toEqual([]);
    expect(broken((l) => { l.lab = { ...lab(), tasks: [] }; })).toEqual([]);
  });
  it('on なのにラボのあるレッスンが 1 つもないとエラー', () => {
    expect(errors(broken((_l, c) => { c.handsOn = true; }))).toContain('lab');
  });
  it('そろったラボは通る', () => {
    expect(labIssues(on())).toEqual([]);
  });
  it('後片付けがないとエラー', () => {
    expect(errors(on((l) => { l.cleanup.run = ' '; }))).toContain('lab-cleanup');
  });
  it('出力の例が自分の条件を満たさないとエラー', () => {
    expect(errors(on((l) => { l.tasks[0].expect!.sample = 'ok 404'; }))).toContain('lab-sample');
  });
  it('不正な正規表現はエラー', () => {
    expect(errors(on((l) => { l.tasks[0].expect!.checks[0].re = '('; }))).toContain('lab-expect');
  });
  it('コマンドやファイルに API キーらしい文字列があるとエラー', () => {
    expect(errors(on((l) => { l.tasks[0].run = 'curl -H "x-api-key: sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA" x'; }))).toContain('lab-secret');
    expect(errors(on((l) => { l.files![0].content = 'KEY=AKIAABCDEFGHIJKLMNOP'; }))).toContain('lab-secret');
  });
  it('作業用のディレクトリの外を指すパスはエラー', () => {
    expect(errors(on((l) => { l.files![0].path = '../x.sh'; }))).toContain('lab-file');
    expect(errors(on((l) => { l.files![0].path = '/etc/hosts'; }))).toContain('lab-file');
  });
  it('explore 以外でコマンドがないとエラー', () => {
    expect(errors(on((l) => { delete l.tasks[0].run; }))).toContain('lab');
  });
  it('goal や step が範囲外だとエラー', () => {
    expect(errors(on((l) => { l.tasks[0].goal = 99; }))).toContain('lab');
    expect(errors(on((l) => { l.tasks[0].step = 0; }))).toContain('lab');
  });
  it('壊してみる手順・予測がないと警告', () => {
    expect(warns(on((l) => { l.tasks[1].kind = 'do'; }))).toContain('lab-break');
    expect(warns(on((l) => { delete l.tasks[1].predict; }))).toContain('lab-predict');
  });
  it('定義のない用語を拾う', () => {
    expect(errors(on((l) => { l.tasks[0].why = '==なぞの語== を見る'; }))).toContain('glossary');
  });
});

describe('validateCourse', () => {
  it('固定データのコースはエラーも警告もない', () => {
    expect(validateCourse(course)).toEqual([]);
  });

  it('最初のステップは準備か問題でなければならない', () => {
    expect(errors(broken((l) => { l.steps[0].chapter = 'technique'; }))).toContain('first-step');
  });

  it('最後は recap で、要点か表が要る', () => {
    expect(errors(broken((l) => { l.steps[l.steps.length - 1].chapter = 'insight'; }))).toContain('recap');
    expect(errors(broken((l) => { delete l.steps[l.steps.length - 1].takeaways; }))).toContain('recap');
  });

  it('解決の前に問題がなければならない', () => {
    expect(errors(broken((l) => { l.steps[1].chapter = 'solution'; }))).toContain('problem-first');
  });

  it('定義のない用語を拾う', () => {
    expect(errors(broken((l) => { l.steps[2].body = ['==未定義の用語== を使った段落です。これは検証で落ちるはず。', l.steps[2].body[1]]; }))).toContain('glossary');
  });

  it('存在しないレッスンへのリンクを拾う', () => {
    expect(errors(broken((l) => { l.steps[2].body = ['[[no-such-lesson#2|別のレッスン]] を参照してください。これは検証で落ちるはずです。', l.steps[2].body[1]]; }))).toContain('xref');
  });

  it('学習目標のステップ番号が範囲外', () => {
    expect(errors(broken((l) => { l.goals[0].step = 99; }))).toContain('goal-step');
  });

  it('リンクや粒子が存在しない id を指している', () => {
    expect(errors(broken((l) => { l.steps[0].scene = { ...l.steps[0].scene, links: [{ from: 'main', to: 'ghost' }] }; }))).toContain('scene-ref');
    expect(errors(broken((l) => { l.steps[0].scene = { ...l.steps[0].scene, flows: [{ id: 'f', route: ['main', 'nowhere'], kind: 'click', rate: 1 }] }; }))).toContain('scene-ref');
  });

  it('未定義の役割・粒子の種類・指標', () => {
    expect(errors(broken((l) => { l.steps[0].scene = { ...l.steps[0].scene, entities: [...l.steps[0].scene.entities, { id: 'x', kind: 'block', at: [9, 9], role: 'nope', label: 'X' }] }; }))).toContain('vocabulary');
    expect(errors(broken((l) => { l.metrics = [...l.metrics, 'nope']; }))).toContain('vocabulary');
  });

  it('指標の値が抜けている', () => {
    expect(errors(broken((l) => { l.steps[3].metrics = { frame: 5 }; }))).toContain('metrics');
  });

  it('予測問題の不備', () => {
    const p = { question: 'q', options: ['a', 'b'], answer: 5, explain: 'e' };
    expect(errors(broken((l) => { l.steps[4].predict = p; }))).toContain('predict');
    expect(errors(broken((l) => { l.steps[0].predict = { ...p, answer: 0 }; }))).toContain('predict');
  });

  it('差分の書式', () => {
    expect(errors(broken((l) => { l.steps[1].changes = ['何かが変わった']; }))).toContain('changes');
  });

  it('本文の分量は警告になる', () => {
    const long = 'とても長い段落です。'.repeat(30);
    expect(warns(broken((l) => { l.steps[1].body = [long, long]; }))).toContain('body-length');
    expect(warns(broken((l) => { l.steps[1].body = ['短い段落がひとつだけあるステップです。これは警告になります。']; }))).toContain('body-shape');
  });

  it('図が変わらないステップ・変わりすぎるステップは警告になる', () => {
    expect(warns(broken((l) => { l.steps[2] = { ...l.steps[2], scene: l.steps[1].scene } as Step; }))).toContain('scene-diff');
  });

  it('大きすぎる図を警告する', () => {
    const w = warns(broken((l) => {
      const s = l.steps[0].scene;
      l.steps[0].scene = { ...s, entities: [...s.entities, { id: 'far', kind: 'block', at: [30, 0], role: 'main', label: '遠い' }] };
    }));
    expect(w).toContain('scene-size');
  });

  it('図形の重なりを警告する', () => {
    const w = warns(broken((l) => {
      const s = l.steps[0].scene;
      l.steps[0].scene = { ...s, entities: [...s.entities, { id: 'dup', kind: 'block', at: [2.1, 0.9], role: 'main', label: '重なり' }] };
    }));
    expect(w).toContain('overlap');
  });
});

describe('validateCourse: 人物（figure）と建物・機器（prop）', () => {
  /** 最初のステップの図に 1 つ足して検証する。離れた場所に置き、重なりの警告と混ざらないようにする */
  const withEntity = (x: Record<string, unknown>): Issue[] => broken((l) => {
    const s = l.steps[0].scene;
    l.steps[0].scene = { ...s, entities: [...s.entities, { id: 'x', at: [0, 3], ...x } as never] };
  });
  const rules = (issues: Issue[], rule: string): Issue[] => issues.filter((i) => i.level === 'error' && i.rule === rule);

  it('正しい指定は通る', () => {
    expect(rules(withEntity({ kind: 'prop', model: 'tower', role: 'main', label: '基地局' }), 'prop')).toEqual([]);
    expect(rules(withEntity({ kind: 'prop', model: 'rack', units: 3 }), 'prop')).toEqual([]);
    expect(rules(withEntity({ kind: 'figure', role: 'user', label: 'Alice', count: 3, look: { outfit: 'teal', hair: 'long', skin: 2, holds: 'phone' } }), 'figure')).toEqual([]);
  });

  it('未知の model はエラー', () => {
    expect(rules(withEntity({ kind: 'prop', model: 'ufo' }), 'prop')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'prop' }), 'prop')).toHaveLength(1);
  });

  it('units が範囲外・整数でない、または台数を持たない絵に付けるとエラー', () => {
    expect(rules(withEntity({ kind: 'prop', model: 'rack', units: 0 }), 'prop')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'prop', model: 'rack', units: 2.5 }), 'prop')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'prop', model: 'rack', units: 9 }), 'prop')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'prop', model: 'bank', units: 2 }), 'prop')).toHaveLength(1);
  });

  it('figure の見た目と人数の不正な指定はエラー', () => {
    expect(rules(withEntity({ kind: 'figure', look: { outfit: 'pink' } }), 'figure')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'figure', look: { hair: 'mohawk' } }), 'figure')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'figure', look: { skin: 7 } }), 'figure')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'figure', look: { holds: 'sword' } }), 'figure')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'figure', count: 0 }), 'figure')).toHaveLength(1);
    expect(rules(withEntity({ kind: 'figure', count: 6 }), 'figure')).toHaveLength(1);
  });

  it('未知の kind はエラー', () => {
    expect(errors(withEntity({ kind: 'robot' }))).toContain('vocabulary');
  });

  it('粒子の形（flowKinds の shape）が未知だとエラー', () => {
    expect(errors(broken((_l, c) => { c.flowKinds = { ...c.flowKinds, click: { ...c.flowKinds.click, shape: 'star' as never } }; }))).toContain('vocabulary');
    expect(errors(broken((_l, c) => { c.flowKinds = { ...c.flowKinds, click: { ...c.flowKinds.click, shape: 'letter' } }; }))).toEqual([]);
  });
});

describe('contrast', () => {
  it('白と黒は 21:1', () => expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 0));
  it('同じ色は 1:1', () => expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5));
});
