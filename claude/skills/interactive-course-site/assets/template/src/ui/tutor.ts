/**
 * AI との対話（チューター）のロジック。画面にも通信にも触れない純関数だけを置く。
 *
 *   - stepContext    いまのステップを、AI に渡す文脈の文字列にする（未回答の予測は答えを渡さない）
 *   - systemPrompt   コース単位で変わらない指示と用語集（ステップで変わらないので、キャッシュが効く）
 *   - toApiMessages  会話の履歴を API の形にする（文脈は変わったときだけ付ける）
 *   - buildRequest   Messages API への要求
 *   - handoffPrompt  API キーがないとき、ほかの AI に貼り付けて聞くための質問文
 *   - renderReply    AI の応答を、限られた記法だけ解釈して HTML にする
 */
import type { Course, Lesson } from '../types';
import { escapeHtml, plain } from './richtext';
import { chapterLabel } from './i18n';

export interface TutorMsg {
  role: 'user' | 'assistant';
  text: string;
  /** 読者の発言にだけ付く。その質問をした時点のステップの文脈 */
  ctx?: string;
  /** true なら、ctx を保存しない（ラボでの発言。文脈に、読者が貼り付けた出力が入っている） */
  volatile?: boolean;
}

/** いま読者が見ているステップ。指標とつまみは、画面に出ている表記のまま渡す。 */
export interface StepView {
  lesson: Lesson;
  /** 0 始まり */
  stepIdx: number;
  /** 予測問題に未回答で、図と本文が止まっている */
  held: boolean;
  /** 予測問題で読者が選んだ添字 */
  choice?: number;
  metrics: [label: string, value: string][];
  knobs: [label: string, value: string][];
  /** ハンズオンのラボを開いているときの文脈（ui/lab.ts の labContext）。あれば、ステップの代わりにこれを渡す */
  labContext?: string;
}

export const MODELS: [id: string, name: string][] = [
  ['claude-opus-5-5', 'Claude Opus 5.5'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5'],
];
export const DEFAULT_MODEL = MODELS[0][0];

const isJa = (lang: string): boolean => lang.startsWith('ja');
const letter = (k: number): string => String.fromCharCode(65 + k);

const L = {
  ja: {
    lesson: 'レッスン', before: 'これまでのステップ', now: 'いまのステップ', step: 'ステップ', figure: '図の状態', figurePrev: '図の状態（1 つ前のステップのまま止まっている）',
    metrics: '指標', knobs: 'つまみ', body: '本文', note: '補足', changes: '変わったこと', table: '表', takeaways: '要点',
    predict: '予測問題', chose: '読者の答え', right: '正解', explain: '解説',
    held: '読者はまだこの予測問題に答えていません。正解も、正解をほぼ特定できる手がかりも明かさないでください。考える観点を 1 つ示すにとどめ、答えを選ぶよう促してください。',
    question: '質問',
  },
  en: {
    lesson: 'Lesson', before: 'Steps so far', now: 'Current step', step: 'Step', figure: 'Diagram', figurePrev: 'Diagram (held at the previous step)',
    metrics: 'Metrics', knobs: 'Knobs', body: 'Text', note: 'Note', changes: 'What changed', table: 'Table', takeaways: 'Takeaways',
    predict: 'Prediction', chose: 'Reader chose', right: 'Correct', explain: 'Explanation',
    held: 'The reader has not answered this prediction yet. Do not reveal the answer or any hint that nearly gives it away. Offer one angle to think from and encourage them to pick an option.',
    question: 'Question',
  },
};

export function stepContext(view: StepView, lang: string): string {
  if (view.labContext != null) return view.labContext;
  const l = isJa(lang) ? L.ja : L.en;
  const { lesson, stepIdx: i, held } = view;
  const s = lesson.steps[i];
  const out: string[] = [`# ${l.lesson}: ${lesson.title}`, lesson.summary, ''];

  if (i > 0) {
    out.push(`## ${l.before}`);
    lesson.steps.slice(0, i).forEach((p, k) => out.push(`${k + 1}. ${p.title} — ${p.body.map(plain).join(' ')}`));
    out.push('');
  }

  out.push(`## ${l.now}: ${l.step} ${i + 1} / ${lesson.steps.length}（${chapterLabel(lang, s.chapter)}）${s.title}`);
  const options = s.predict?.options.map((o, k) => `${letter(k)}. ${plain(o)}`).join(' / ');
  if (held) {
    // 答えを映した図・本文・解説は渡さない。渡していないものは、AI も漏らせない
    if (i > 0) out.push(`${l.figurePrev}: ${lesson.steps[i - 1].alt}`);
    out.push(`${l.predict}: ${plain(s.predict!.question)}`, options!, '', l.held);
    return out.join('\n');
  }

  out.push(`${l.figure}: ${s.alt}`);
  if (view.metrics.length) out.push(`${l.metrics}: ${view.metrics.map(([k, v]) => `${k} ${v}`).join(' / ')}`);
  if (view.knobs.length) out.push(`${l.knobs}: ${view.knobs.map(([k, v]) => `${k} = ${v}`).join(' / ')}`);
  out.push(`${l.body}: ${s.body.map(plain).join('\n')}`);
  if (s.predict) {
    out.push(`${l.predict}: ${plain(s.predict.question)}`, options!);
    if (view.choice != null) out.push(`${l.chose}: ${letter(view.choice)}`);
    out.push(`${l.right}: ${letter(s.predict.answer)}`, `${l.explain}: ${plain(s.predict.explain)}`);
  }
  if (s.callout) out.push(`${l.note}: ${plain(s.callout.text)}`);
  if (s.changes?.length) out.push(`${l.changes}: ${s.changes.map(plain).join(' / ')}`);
  if (s.table) out.push(`${l.table}:`, ...s.table.map((r) => r.map(plain).join(' | ')));
  if (s.takeaways) out.push(`${l.takeaways}:`, ...s.takeaways.map((t) => `- ${plain(t)}`));
  return out.join('\n');
}

/** ハンズオンが on のコースにだけ足す指示。off のコースのシステムプロンプトは変えない。 */
const HANDS_ON = {
  ja: `

ハンズオンについて:
ブロックが「ハンズオン」で始まるときは、読者はラボを開いていて、自分の端末でコマンドを実行しています。ブロックには、いまの手順、コマンド、読者が貼った出力（あれば）、照合の結果が入っています。
- 貼られた出力は読者の環境のものです。書き手の出力の例と見比べて、どこが違うかを具体的に指摘します。
- うまくいかないときは、原因を 1 つずつ切り分けます。1 度に示す確認のコマンドは 1 つにして、結果を貼ってもらいます。
- 読者がまだ実行していない手順の結果を、先に言い切りません。「自分で試す」の手順では、答えのコマンドを渡す前に、観点を 1 つ示します。読者が求めたら、答えを示してかまいません。
- データを消すコマンドや、ラボの範囲を超えて環境を変えるコマンドを勧めるときは、何が起きるかを先に伝えます。API キーなどの秘密の値を貼るよう求めません。「[伏せた値]」は、送る前に伏せられた秘密の値です。`,
  en: `

About the hands-on labs:
When the block starts with "Hands-on", the reader has a lab open and is running commands in their own terminal. The block carries the current task, its command, the output the reader pasted (if any) and the match result.
- The pasted output comes from the reader's machine. Compare it with the author's sample and point to the concrete difference.
- When something fails, narrow the cause down one step at a time: suggest one diagnostic command, and ask for its output.
- Do not state the result of a task the reader has not run yet. For "Try it yourself" tasks, offer one angle before handing over the command; give the answer if the reader asks for it.
- Before suggesting a command that deletes data or changes the machine beyond the lab, say what it will do. Never ask the reader to paste secrets such as API keys. "[伏せた値]" marks a secret that was masked before sending.`,
};

export function systemPrompt(course: Course): string {
  const title = course.title.replace(/[{}]/g, '');
  const glossary = Object.entries(course.glossary).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  if (!isJa(course.lang)) {
    return `You are the tutor built into an interactive course titled "${title}" (${course.tagline}). The reader steps through a diagram one change at a time; each step has a short text, metrics and sometimes a prediction question. They open this chat beside the diagram when something does not click, or when they want to test themselves.

Each reader message that starts a new situation carries a block describing the lesson and the step they are looking at. Treat that block as what the reader sees on screen right now, and answer about it. Later messages in the same step omit the block.

How to help:
- Answer the question that was asked, briefly: usually two to five sentences. Go longer only when the reader asks for depth.
- Explain with the lesson's own example, numbers and terms, so the answer connects to the diagram in front of them. When another angle helps, give one concrete example or analogy rather than a list of them.
- When the reader asks to be quizzed, ask one question at a time and wait. When they offer their own explanation, say what is right, what is missing or wrong, and what to reread.
- The lesson is your source of truth. If the reader asks about something the lesson does not cover (other products, newer versions, exact limits), you may answer from general knowledge, but say plainly that it is not from the lesson and may be out of date. If you do not know, say so.
- If you think the lesson itself is wrong or oversimplified, say so and explain why; do not paper over it.
- When the step block says the reader has not answered a prediction yet, do not give the answer away. Help them reason toward it.

Format: plain prose in the reader's language. You may use **bold** for a key term, \`code\` for identifiers, and short "- " lists. No headings, tables or links, since the chat window is narrow and renders only those marks.

Glossary of the course:
${glossary}${course.handsOn ? HANDS_ON.en : ''}`;
  }
  return `あなたは、インタラクティブな学習コース「${title}」（${course.tagline}）に組み込まれたチューターです。読者は、図が 1 ステップに 1 つずつ変化していくのを見ながら学んでいます。各ステップには短い本文と指標があり、予測問題が付くこともあります。読者は、腑に落ちないところがあるときや、理解を確かめたいときに、図の横でこの対話を開きます。

読者の発言のうち、状況が変わった最初のものには、レッスンと、いま見ているステップを説明するブロックが付きます。これは「読者がいま画面で見ているもの」です。それについて答えてください。同じステップでの続きの発言には、ブロックは付きません。

助け方:
- 聞かれたことに、短く答えます。ふつうは 2〜5 文です。読者が深掘りを求めたときだけ長くします。
- レッスン自身の例・数値・用語を使って説明し、目の前の図とつながるようにします。別の角度が役に立つときは、具体例かたとえを 1 つだけ出します。
- 問題を出してほしいと言われたら、1 問ずつ出して、答えを待ちます。読者が自分の言葉で説明してきたら、合っている点、抜けや誤り、読み直すとよい箇所を伝えます。
- 事実の拠り所はレッスンの内容です。レッスンにない事柄（ほかの製品、新しい版、正確な上限値など）を聞かれたら、一般的な知識で答えてかまいませんが、レッスンにない話であること、古くなっているかもしれないことをはっきり断ります。分からないときは、分からないと言います。
- レッスンの説明が誤っている、または単純化しすぎていると考えたら、取りつくろわずに、そう伝えて理由を説明します。
- ステップのブロックに「読者はまだ予測問題に答えていない」とあるときは、答えを明かしません。考える手助けにとどめます。

書き方: 読者の言語で、ふつうの文章で書きます。使える記法は、重要語の **太字**、識別子の \`code\`、短い「- 」の箇条書きだけです。対話の窓は狭く、この 3 つしか表示できないので、見出し・表・リンクは使いません。

このコースの用語集:
${glossary}${course.handsOn ? HANDS_ON.ja : ''}`;
}

export interface ApiMessage { role: 'user' | 'assistant'; content: string }

/** 会話を API の形にする。文脈は、窓の先頭と、前の質問から変わったときにだけ付ける。 */
export function toApiMessages(thread: TutorMsg[], max = 24): ApiMessage[] {
  let from = Math.max(0, thread.length - max);
  while (from < thread.length && thread[from].role !== 'user') from++;
  let lastCtx: string | undefined;
  return thread.slice(from).map((m) => {
    if (m.role === 'assistant') return { role: m.role, content: m.text };
    const attach = m.ctx != null && m.ctx !== lastCtx;
    if (m.ctx != null) lastCtx = m.ctx;
    return { role: m.role, content: attach ? `<step>\n${m.ctx}\n</step>\n\n${m.text}` : m.text };
  });
}

export interface TutorRequest {
  model: string;
  max_tokens: number;
  system: { type: 'text'; text: string; cache_control: { type: 'ephemeral' } }[];
  messages: ApiMessage[];
  output_config: { effort: 'medium'; format?: { type: 'json_schema'; schema: Record<string, unknown> } };
  betas?: string[];
  fallbacks?: 'default';
}

export function buildRequest(course: Course, thread: TutorMsg[], model: string): TutorRequest {
  const req: TutorRequest = {
    model,
    // 応答は短いが、考える分のトークンもここに含まれるので余裕を持たせる
    max_tokens: 8000,
    system: [{ type: 'text', text: systemPrompt(course), cache_control: { type: 'ephemeral' } }],
    messages: toApiMessages(thread),
    output_config: { effort: 'medium' },
  };
  // 安全上の理由で断られたときに、API 側で別のモデルへ回してもらう（Haiku は対象外）
  if (!model.includes('haiku')) { req.betas = ['server-side-fallback-2026-07-01']; req.fallbacks = 'default'; }
  return req;
}

/** API キーがないとき用。ほかの AI の画面に貼り付ければ、同じ文脈で聞ける。 */
export function handoffPrompt(course: Course, view: StepView, question: string): string {
  const l = isJa(course.lang) ? L.ja : L.en;
  return `${systemPrompt(course)}\n\n<step>\n${stepContext(view, course.lang)}\n</step>\n\n${l.question}: ${question}`;
}

export interface Preset { id: string; label: string; prompt: string }

/** lab = true は、ハンズオンのラボを開いているとき用（ステップではなく、手順と出力について頼む）。 */
export function presets(lang: string, lab = false): Preset[] {
  if (lab) {
    return isJa(lang)
      ? [
        { id: 'lab-read', label: '出力の読み方', prompt: 'この手順の出力の、どこを見ればよいかを教えてください。' },
        { id: 'lab-debug', label: '原因を切り分けて', prompt: 'この手順がうまくいきません。原因を一緒に切り分けてください。確かめるコマンドは 1 つずつお願いします。' },
        { id: 'lab-why', label: 'なぜこうなる?', prompt: 'この手順の結果が、なぜそうなるのかを、レッスンの図と結び付けて説明してください。まだ実行していない場合は、答えを言わずに考える観点だけ教えてください。' },
        { id: 'lab-more', label: 'もう一歩試すなら', prompt: 'この手順を終えました。理解を深めるために、次に自分で変えて試すとよいことを 1 つ提案してください。' },
      ]
      : [
        { id: 'lab-read', label: 'How to read this', prompt: 'Tell me which part of this task’s output I should look at.' },
        { id: 'lab-debug', label: 'Help me debug', prompt: 'This task is not working. Help me narrow down the cause, one diagnostic command at a time.' },
        { id: 'lab-why', label: 'Why does this happen?', prompt: 'Explain why this task produces this result, tying it to the lesson’s diagram. If I have not run it yet, give me an angle to think from instead of the answer.' },
        { id: 'lab-more', label: 'What to try next', prompt: 'I finished this task. Suggest one thing I could change and try myself to deepen my understanding.' },
      ];
  }
  return isJa(lang)
    ? [
      { id: 'rephrase', label: '別の言い方で', prompt: 'このステップで起きていることを、本文とは別の言い方で説明してください。' },
      { id: 'example', label: '例をもう 1 つ', prompt: 'このステップの内容が当てはまる、別の具体例を 1 つ挙げてください。' },
      { id: 'quiz', label: '問題を出して', prompt: 'ここまでの理解を確かめる問題を 1 問出してください。私が答えるまで、答えは言わないでください。' },
      { id: 'check', label: '自分の説明を見てもらう', prompt: 'いまから、このステップの内容を自分の言葉で説明します。合っている点と、抜けや誤りを教えてください。まず「どうぞ」とだけ返してください。' },
    ]
    : [
      { id: 'rephrase', label: 'Say it another way', prompt: 'Explain what is happening in this step in different words from the text.' },
      { id: 'example', label: 'One more example', prompt: 'Give one other concrete example where this step applies.' },
      { id: 'quiz', label: 'Quiz me', prompt: 'Ask me one question to check my understanding so far. Do not give the answer until I reply.' },
      { id: 'check', label: 'Check my explanation', prompt: 'I am going to explain this step in my own words. Tell me what is right and what is missing or wrong. Reply with just "Go ahead" first.' },
    ];
}

/** AI の応答を HTML にする。太字・コード・段落・改行・箇条書きだけを解釈し、リンクは作らない。 */
export function renderReply(text: string): string {
  const inline = (src: string): string => src.split(/(`[^`\n]+`)/).map((part) =>
    part.length > 2 && part.startsWith('`') && part.endsWith('`')
      ? `<code>${escapeHtml(part.slice(1, -1))}</code>`
      : escapeHtml(part).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')).join('');
  return text.trim().split(/\n{2,}/).filter((b) => b.trim()).map((block) => {
    const lines = block.split('\n');
    return lines.every((x) => /^\s*[-・]\s+/.test(x))
      ? `<ul>${lines.map((x) => `<li>${inline(x.replace(/^\s*[-・]\s+/, ''))}</li>`).join('')}</ul>`
      : `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}

/* ───────── 保存（このブラウザの中だけ） ───────── */

export interface TutorSettings {
  /** API キー。persist が false のあいだは保存しない（タブを閉じると消える） */
  key: string;
  persist: boolean;
  model: string;
  open: boolean;
}

const SETTINGS = 'tutor:settings';
export const emptySettings = (): TutorSettings => ({ key: '', persist: false, model: DEFAULT_MODEL, open: false });

/** localStorage は使えない環境があるので、失敗しても動くようにする。 */
export function loadSettings(): TutorSettings {
  try {
    const raw = localStorage.getItem(SETTINGS);
    if (raw) {
      const s = { ...emptySettings(), ...JSON.parse(raw) } as TutorSettings;
      if (!MODELS.some(([id]) => id === s.model)) s.model = DEFAULT_MODEL;
      return s;
    }
  } catch { /* 保存なしで続行 */ }
  return emptySettings();
}

export function saveSettings(s: TutorSettings): void {
  // 「保存する」を選んでいないキーは、ディスクに書かない
  try { localStorage.setItem(SETTINGS, JSON.stringify({ ...s, key: s.persist ? s.key : '' })); } catch { /* 保存なしで続行 */ }
}

export type Threads = Record<string, TutorMsg[]>;

export function loadThreads(key: string): Threads {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as Threads;
  } catch { /* 保存なしで続行 */ }
  return {};
}

/**
 * 保存する形にする。1 レッスンあたり末尾 60 件まで（文脈の文字列を持つので、際限なく増やさない）。
 * ラボでの発言の文脈は落とす（読者が貼り付けた出力を、このブラウザにも残さない）。
 */
export function storedThreads(t: Threads): Threads {
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.slice(-60).map((m) => (m.volatile ? { role: m.role, text: m.text } : m))]));
}

export function saveThreads(key: string, t: Threads): void {
  try { localStorage.setItem(key, JSON.stringify(storedThreads(t))); } catch { /* 保存なしで続行 */ }
}

/* ───────── 説明の採点（理解度の管理が on のとき） ───────── */

export interface Grade { verdict: 'ok' | 'partial' | 'no'; feedback: string }

const GRADE_SCHEMA = {
  type: 'object',
  properties: { verdict: { type: 'string', enum: ['ok', 'partial', 'no'] }, feedback: { type: 'string' } },
  required: ['verdict', 'feedback'],
  additionalProperties: false,
};

/** 学習目標に到達するまでのステップ。読者はここまでを読み終えている。 */
function lessonDigest(lesson: Lesson, upto: number): string {
  return lesson.steps.slice(0, upto).map((s, k) =>
    [`${k + 1}. ${s.title}`, ...s.body.map(plain), s.callout ? plain(s.callout.text) : '', ...(s.takeaways ?? []).map((x) => `- ${plain(x)}`)].filter(Boolean).join('\n')).join('\n\n');
}

export function gradeSystemPrompt(course: Course): string {
  const title = course.title.replace(/[{}]/g, '');
  return isJa(course.lang)
    ? `あなたは、学習コース「${title}」の採点者です。読者が、レッスンの学習目標 1 つを自分の言葉で説明します。その説明から、目標を理解しているかを判定してください。判定は読者の理解度の記録に残り、復習の要否を決めるので、甘くも辛くもせず、説明に書かれていることだけで判断します。

判定の基準:
- ok: 目標の中心にある仕組みや理由を、自分の言葉で正しく述べている。細部の抜けや言い回しの粗さは問わない。
- partial: 方向は合っているが、中心の仕組みか理由のどちらかが抜けている、またはあいまいで、理解しているとは言い切れない。
- no: 重要な誤りがある。または、目標の文を言い換えただけ・ほとんど何も述べていないなど、理解を示す中身がない。

レッスンの内容が事実の拠り所です。レッスンにない正しい知識で補って説明していても減点しません。

feedback は読者に向けて 2〜3 文で書きます。合っている点、抜けや誤り（あれば）、読み直すとよいステップの番号を伝えます。記法は **太字** とバッククォートのコードだけ使えます。読者の言語で書きます。`
    : `You grade explanations for the course "${title}". The reader explains one learning goal of a lesson in their own words; decide from that explanation whether they understand the goal. The verdict is stored in the reader's mastery record and drives review scheduling, so be neither lenient nor harsh, and judge only what the explanation actually says.

Verdicts:
- ok: states the core mechanism or reason behind the goal correctly in their own words. Missing detail or rough wording is fine.
- partial: on the right track, but the core mechanism or the reason is missing or too vague to be sure.
- no: contains a significant error, or shows no real understanding (restates the goal, or says almost nothing).

The lesson is the source of truth. Do not penalise correct knowledge that goes beyond it.

Write feedback to the reader in two or three sentences: what is right, what is missing or wrong (if anything), and which step number to reread. You may use **bold** and backtick code only. Write in the reader's language.`;
}

export function gradeRequest(course: Course, lesson: Lesson, goal: number, explanation: string, model: string): TutorRequest {
  const g = lesson.goals[goal];
  const req: TutorRequest = {
    model,
    max_tokens: 8000,
    system: [{ type: 'text', text: gradeSystemPrompt(course), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `<lesson title="${lesson.title}">\n${lessonDigest(lesson, g.step)}\n</lesson>\n\n<goal>${g.text}</goal>\n\n<explanation>\n${explanation}\n</explanation>` }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: GRADE_SCHEMA } },
  };
  if (!model.includes('haiku')) { req.betas = ['server-side-fallback-2026-07-01']; req.fallbacks = 'default'; }
  return req;
}

/** 採点の応答（JSON）を読む。形が違えば null（記録しない）。 */
export function parseGrade(text: string): Grade | null {
  try {
    const o = JSON.parse(text) as Partial<Grade>;
    if ((o.verdict === 'ok' || o.verdict === 'partial' || o.verdict === 'no') && typeof o.feedback === 'string' && o.feedback.trim()) return { verdict: o.verdict, feedback: o.feedback.trim() };
  } catch { /* 形が違う */ }
  return null;
}
