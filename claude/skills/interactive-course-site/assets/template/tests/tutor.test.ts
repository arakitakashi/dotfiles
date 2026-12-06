import { describe, expect, it } from 'vitest';
import { gradeRequest, parseGrade, buildRequest, handoffPrompt, presets, renderReply, stepContext, storedThreads, systemPrompt, toApiMessages, type StepView, type TutorMsg } from '../src/ui/tutor';
import type { Course, Lesson } from '../src/types';

const scene = { entities: [] };
const lesson: Lesson = {
  id: 'l1', title: 'キューの話', summary: '並ぶと何が起きるか', minutes: 5, level: 'beginner', metrics: [], legend: [], goals: [],
  steps: [
    { short: '準備', chapter: 'setup', title: '最初の状態', body: ['客が **1 人** 並ぶ。', '窓口は 1 つ。'], metrics: {}, scene, alt: '窓口に客が 1 人いる。' },
    {
      short: '予測', chapter: 'problem', title: '客が増えると', body: ['行列は ==待ち行列== になる。', '待ち時間が伸びる。'], metrics: {}, scene, alt: '行列が 10 人に伸びた。',
      callout: { kind: 'insight', text: '到着が処理を上回ると列は伸び続ける。' },
      predict: { question: '客が 2 倍になると待ち時間は?', options: ['変わらない', '2 倍', '2 倍より大きく伸びる'], answer: 2, explain: 'HIMITSU: 窓口が詰まるので跳ね上がります。' },
    },
    { short: '解決', chapter: 'solution', title: 'MIRAI の窓口を増やす', body: ['窓口を 2 つにする。', '列が縮む。'], metrics: {}, scene, alt: '窓口が 2 つ。' },
  ],
};
const course = {
  id: 'c', title: '行列{入門}', tagline: '並ぶしくみ', lang: 'ja', theme: 'paper', projection: 'flat', modules: [{ id: 'm', title: 'm', hue: 'blue', lessons: [lesson] }],
  metrics: {}, roles: {}, flowKinds: {}, glossary: { 待ち行列: '処理を待つ要求の列。' },
} as Course;

const view = (stepIdx: number, held = false, choice?: number): StepView => ({ lesson, stepIdx, held, choice, metrics: [['待ち時間', '3 秒']], knobs: [] });

describe('tutor: ステップの文脈', () => {
  it('いまのステップの本文・図・指標を含み、記法は外す', () => {
    const c = stepContext(view(0), 'ja');
    expect(c).toContain('キューの話');
    expect(c).toContain('最初の状態');
    expect(c).toContain('客が 1 人 並ぶ。');
    expect(c).toContain('窓口に客が 1 人いる。');
    expect(c).toContain('待ち時間 3 秒');
  });
  it('先のステップの内容は渡さない', () => {
    expect(stepContext(view(1, false, 2), 'ja')).not.toContain('MIRAI');
  });
  it('予測に未回答のあいだは、本文・正解・解説を渡さない', () => {
    const c = stepContext(view(1, true), 'ja');
    expect(c).toContain('客が 2 倍になると待ち時間は?');
    expect(c).toContain('2 倍より大きく伸びる');
    expect(c).not.toContain('HIMITSU');
    expect(c).not.toContain('待ち時間が伸びる。');
    expect(c).not.toContain('到着が処理を上回る');
    // 図は 1 つ前の状態を伝える（答えを映した図の説明を渡さない）
    expect(c).toContain('窓口に客が 1 人いる。');
    expect(c).not.toContain('行列が 10 人に伸びた。');
  });
  it('最初のステップに予測があっても、未回答なら答えを渡さず、落ちない', () => {
    const first: Lesson = { ...lesson, steps: [{ ...lesson.steps[1] }] };
    const c = stepContext({ lesson: first, stepIdx: 0, held: true, metrics: [], knobs: [] }, 'ja');
    expect(c).toContain('客が 2 倍になると待ち時間は?');
    expect(c).not.toContain('HIMITSU');
  });
  it('回答後は、読者の答え・正解・解説を渡す', () => {
    const c = stepContext(view(1, false, 1), 'ja');
    expect(c).toContain('HIMITSU');
    expect(c).toContain('B');
    expect(c).toContain('C');
  });
});

describe('tutor: ハンズオンのラボ', () => {
  it('ラボを開いているあいだは、ステップではなくラボの文脈を渡す', () => {
    const c = stepContext({ ...view(1, false, 2), labContext: 'LAB-CONTEXT' }, 'ja');
    expect(c).toBe('LAB-CONTEXT');
    expect(handoffPrompt(course, { ...view(0), labContext: 'LAB-CONTEXT' }, 'q')).toContain('LAB-CONTEXT');
  });
  it('ハンズオンの指示は、on のコースのシステムプロンプトにだけ入る', () => {
    expect(systemPrompt(course)).not.toContain('ハンズオン');
    expect(systemPrompt({ ...course, handsOn: true })).toContain('ハンズオン');
  });
  it('ラボでの発言の文脈（貼った出力を含む）は保存しない。ステップの文脈は保存する', () => {
    const out = storedThreads({ l1: [{ role: 'user', text: 'q1', ctx: 'STEP-CTX' }, { role: 'assistant', text: 'a1' }, { role: 'user', text: 'q2', ctx: 'PASTED-OUTPUT', volatile: true }] });
    expect(JSON.stringify(out)).not.toContain('PASTED-OUTPUT');
    expect(out.l1[0].ctx).toBe('STEP-CTX');
    expect(out.l1[2].text).toBe('q2');
  });
  it('頼み方の候補は、ラボ用とステップ用で分かれる', () => {
    const ids = (lab: boolean): string[] => presets('ja', lab).map((p) => p.id);
    expect(ids(true).every((id) => id.startsWith('lab-'))).toBe(true);
    expect(ids(false).some((id) => id.startsWith('lab-'))).toBe(false);
    expect(presets('en', true).length).toBe(presets('ja', true).length);
  });
});

describe('tutor: API へ送るメッセージ', () => {
  const u = (text: string, ctx: string): TutorMsg => ({ role: 'user', text, ctx });
  const a = (text: string): TutorMsg => ({ role: 'assistant', text });
  it('文脈は、最初の質問と、文脈が変わった質問にだけ付ける', () => {
    const m = toApiMessages([u('q1', 'CTX-A'), a('a1'), u('q2', 'CTX-A'), a('a2'), u('q3', 'CTX-B')]);
    expect(m.map((x) => x.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(m[0].content).toContain('CTX-A');
    expect(m[0].content).toContain('q1');
    expect(m[2].content).not.toContain('CTX-A');
    expect(m[4].content).toContain('CTX-B');
  });
  it('長い履歴は末尾だけを送り、必ず読者の発言から始め、先頭に文脈を付け直す', () => {
    const thread: TutorMsg[] = [];
    for (let i = 0; i < 20; i++) thread.push(u(`q${i}`, 'CTX'), a(`a${i}`));
    thread.push(u('last', 'CTX'));
    const m = toApiMessages(thread, 6);
    expect(m.length).toBeLessThanOrEqual(6);
    expect(m[0].role).toBe('user');
    expect(m[0].content).toContain('CTX');
    expect(m[m.length - 1].content).toContain('last');
  });
});

describe('tutor: 要求の組み立て', () => {
  const thread: TutorMsg[] = [{ role: 'user', text: 'なぜ?', ctx: 'CTX' }];
  it('システムプロンプトに用語集を入れ、キャッシュの目印を付ける', () => {
    const r = buildRequest(course, thread, 'claude-opus-5-5');
    expect(r.model).toBe('claude-opus-5-5');
    expect(r.system[0].text).toContain('待ち行列');
    expect(r.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(r.fallbacks).toBe('default');
    expect(r.betas).toContain('server-side-fallback-2026-07-01');
  });
  it('Haiku にはサーバー側フォールバックを付けない', () => {
    const r = buildRequest(course, thread, 'claude-haiku-5-5');
    expect(r.fallbacks).toBeUndefined();
    expect(r.betas).toBeUndefined();
  });
  it('システムプロンプトはステップによって変わらない', () => {
    expect(systemPrompt(course)).toBe(systemPrompt(course));
    expect(systemPrompt(course)).not.toContain('最初の状態');
  });
});

describe('tutor: 持ち出し用の質問文', () => {
  it('質問と文脈を含み、未回答の予測の解説は含まない', () => {
    const p = handoffPrompt(course, view(1, true), 'ヒントをください');
    expect(p).toContain('ヒントをください');
    expect(p).toContain('客が 2 倍になると待ち時間は?');
    expect(p).not.toContain('HIMITSU');
  });
});

describe('tutor: 説明の採点', () => {
  it('目標までのステップだけを渡し、JSON の形を指定する', () => {
    const r = gradeRequest(course, { ...lesson, goals: [{ text: '行列が伸びる理由', step: 2 }] }, 0, '到着が多いから', 'claude-opus-5-5');
    const body = r.messages[0].content;
    expect(body).toContain('行列が伸びる理由');
    expect(body).toContain('到着が多いから');
    expect(body).toContain('客が増えると');
    expect(body).not.toContain('MIRAI');
    expect(r.output_config.format?.type).toBe('json_schema');
  });
  it('応答の JSON を読み、形が違えば記録しない', () => {
    expect(parseGrade('{"verdict":"ok","feedback":"よい"}')).toEqual({ verdict: 'ok', feedback: 'よい' });
    expect(parseGrade('{"verdict":"great","feedback":"x"}')).toBeNull();
    expect(parseGrade('{"verdict":"ok","feedback":""}')).toBeNull();
    expect(parseGrade('not json')).toBeNull();
  });
});

describe('tutor: 応答の描画', () => {
  it('HTML を無害化する', () => {
    expect(renderReply('<img src=x onerror=1>')).toBe('<p>&lt;img src=x onerror=1&gt;</p>');
  });
  it('太字・コード・段落・改行・箇条書きだけを変換する', () => {
    expect(renderReply('**要点** は `a<b`\n次の行\n\n- 一\n- 二')).toBe('<p><b>要点</b> は <code>a&lt;b</code><br>次の行</p><ul><li>一</li><li>二</li></ul>');
  });
  it('用語やリンクの記法は解釈しない（AI の出力からリンクを作らせない）', () => {
    expect(renderReply('==x== [[l1#2|y]]')).toBe('<p>==x== [[l1#2|y]]</p>');
  });
});
