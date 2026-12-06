/**
 * ハンズオン（ラボ）のロジック。画面にも通信にも触れない純関数だけを置く。
 *
 *   - matchOutput   読者が貼った出力を、手順の条件と照合する（このブラウザの中だけで行う）
 *   - redact        API キーらしい文字列を伏せる（AI に渡す前に通す）
 *   - labProgress   手順の進み具合 / goalPracticed 学習目標に対応する手順を終えたか
 *   - labContext    いまの手順を、AI に渡す文脈の文字列にする
 *
 * 貼り付けた出力そのものは保存しない。残すのは「どの手順を、どうやって終えたか」だけ。
 */
import type { Course, LabExpect, Lesson } from '../types';
import { plain } from './richtext';

/** 照合する出力の上限。書き手の正規表現を、際限なく長い文字列に当てない */
export const MAX_PASTE = 20000;

export interface TaskRecord { via: 'match' | 'self'; at: number }

export interface LabState {
  /** `${lessonId}:${手順の添字}` → 終えた記録 */
  tasks: Record<string, TaskRecord>;
  /** `${lessonId}:${手順の添字}` → 実行前の予測で選んだ添字 */
  predicts: Record<string, number>;
  /** lessonId → 後片付けを済ませた時刻 */
  cleaned: Record<string, number>;
  /** lessonId → ラボの指紋（内容が変わったら記録を捨てる） */
  sig: Record<string, string>;
}

export const emptyLab = (): LabState => ({ tasks: {}, predicts: {}, cleaned: {}, sig: {} });

/* ───────── 出力の照合 ───────── */

/** 端末の色コードと改行コードの違いを取り除き、長さを切り詰める。 */
export function normalize(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, MAX_PASTE);
}

export interface MatchResult { ok: boolean; results: { label: string; ok: boolean }[] }

export function matchOutput(expect: LabExpect, pasted: string): MatchResult {
  const text = normalize(pasted);
  const results = expect.checks.map((c) => {
    let hit = false, valid = true;
    try { hit = new RegExp(c.re, c.flags ?? 'm').test(text); } catch { valid = false; }
    // 何も貼っていないのに「含まれていないこと」の条件だけで通る、ということがないようにする
    return { label: c.label, ok: valid && !!text && (c.absent ? !hit : hit) };
  });
  return { ok: results.length > 0 && results.every((r) => r.ok), results };
}

/* ───────── 秘密の検出 ───────── */

/** 秘密らしい文字列の形。丸括弧のグループがあれば、その部分だけを秘密として扱う。 */
const SECRETS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{16,}/g,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  // 空白の数に上限を置く（長い空白の上を何度も走査しない）
  /\bBearer[ \t]{1,8}([A-Za-z0-9._~+/-]{24,}=*)/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];

/** 形に合った文字列を、重なりも含めてすべて集める。調べるのは、照合と同じく先頭の MAX_PASTE 文字まで。 */
function allSecrets(text: string): string[] {
  const src = text.slice(0, MAX_PASTE);
  const found = new Set<string>();
  for (const re of SECRETS) for (const m of src.matchAll(re)) found.add(m[1] ?? m[0]);
  return [...found];
}

/** キーや秘密鍵らしい文字列を返す。長い一致に含まれる短い一致（sk-ant-… の中の sk-…）は数えない。 */
export function findSecrets(text: string): string[] {
  return allSecrets(text).filter((a, _i, all) => !all.some((b) => b !== a && b.includes(a)));
}

/**
 * 秘密らしい文字列を伏せる。見つけたものは、長い順にすべて置き換える
 * （同じキーが、別の文字に続く形と単独の形で出てきても、どちらも残さない）。MAX_PASTE より後ろは捨てる。
 */
export function redact(text: string): { text: string; count: number } {
  let out = text.slice(0, MAX_PASTE);
  const secrets = allSecrets(out);
  for (const s of [...secrets].sort((a, b) => b.length - a.length)) out = out.split(s).join('[伏せた値]');
  return { text: out, count: findSecrets(text).length };
}

/* ───────── 進み具合 ───────── */

const key = (lessonId: string, k: number): string => `${lessonId}:${k}`;
/** 記録があるか。id が組み込みの名前（constructor など）でも取り違えないように、自分の項目だけを見る */
export const has = (rec: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(rec, k);

export function completeTask(s: LabState, lessonId: string, k: number, via: TaskRecord['via'], now: number): LabState {
  return { ...s, tasks: { ...s.tasks, [key(lessonId, k)]: { via, at: now } } };
}

/** 予測は最初の答えを残す（実行したあとに選び直せない）。 */
export function answerLabPredict(s: LabState, lessonId: string, k: number, choice: number): LabState {
  return has(s.predicts, key(lessonId, k)) ? s : { ...s, predicts: { ...s.predicts, [key(lessonId, k)]: choice } };
}

export function resetTask(s: LabState, lessonId: string, k: number): LabState {
  const tasks = { ...s.tasks }, predicts = { ...s.predicts };
  delete tasks[key(lessonId, k)];
  delete predicts[key(lessonId, k)];
  return { ...s, tasks, predicts };
}

export function markCleaned(s: LabState, lessonId: string, now: number): LabState {
  return { ...s, cleaned: { ...s.cleaned, [lessonId]: now } };
}

export function labProgress(s: LabState, lesson: Lesson): { done: number; total: number; complete: boolean } {
  const total = lesson.lab?.tasks.length ?? 0;
  const done = (lesson.lab?.tasks ?? []).filter((_, k) => has(s.tasks, key(lesson.id, k))).length;
  return { done, total, complete: total > 0 && done === total };
}

/** 学習目標に対応する手順を、すべて終えたか。対応する手順がなければ false。 */
export function goalPracticed(s: LabState, lesson: Lesson, gi: number): boolean {
  const ks = (lesson.lab?.tasks ?? []).map((t, k) => (t.goal === gi ? k : -1)).filter((k) => k >= 0);
  return ks.length > 0 && ks.every((k) => has(s.tasks, key(lesson.id, k)));
}

/** 最初の、まだ終えていない手順。全部終えていれば最後の手順。 */
export function firstOpenTask(s: LabState, lesson: Lesson): number {
  const tasks = lesson.lab?.tasks ?? [];
  const k = tasks.findIndex((_, i) => !has(s.tasks, key(lesson.id, i)));
  return k < 0 ? Math.max(0, tasks.length - 1) : k;
}

/* ───────── AI に渡す文脈 ───────── */

const CTX = {
  ja: {
    head: 'ハンズオン', lesson: 'レッスン', requires: '必要な道具', files: 'ファイル', before: 'これまでの手順', now: 'いまの手順', kind: { do: '手順', break: '壊してみる', explore: '自分で試す' },
    why: '狙い', run: 'コマンド', noRun: 'コマンドは読者が自分で組み立てる', hint: 'ヒント（読者にはまだ見せていないかもしれない。まず観点だけを示す）', criteria: '照合の条件',
    pasted: '読者が貼った出力', result: '照合の結果', pass: '満たす', fail: '満たさない', sample: '書き手の環境での出力の例', explain: 'この手順の説明',
    predict: '実行前の予測', chose: '読者の答え', right: '正解', done: '読者はこの手順を終えている', open: '読者はこの手順をまだ終えていない',
    held: '読者はまだこの予測に答えていません。正解も、実行結果も明かさないでください。考える観点を 1 つ示し、先に予測を選ぶよう促してください。',
    waiting: '読者は予測を選びましたが、まだ手順を終えていません。予測が当たっているかどうかは、読者が実行して確かめるまで言わないでください。',
    trouble: 'よくあるつまずき',
  },
  en: {
    head: 'Hands-on', lesson: 'Lesson', requires: 'Requirements', files: 'Files', before: 'Tasks so far', now: 'Current task', kind: { do: 'Task', break: 'Break it', explore: 'Try it yourself' },
    why: 'Aim', run: 'Command', noRun: 'The reader builds the command themselves', hint: 'Hint (the reader may not have opened it yet; start with an angle only)', criteria: 'Match criteria',
    pasted: 'Output the reader pasted', result: 'Match result', pass: 'met', fail: 'not met', sample: 'Sample output from the author’s machine', explain: 'Explanation of this task',
    predict: 'Prediction before running', chose: 'Reader chose', right: 'Correct', done: 'The reader has finished this task', open: 'The reader has not finished this task yet',
    held: 'The reader has not answered this prediction yet. Do not reveal the answer or the result of running the command. Offer one angle to think from and encourage them to predict first.',
    waiting: 'The reader has picked a prediction but has not finished the task. Do not say whether the prediction is right until they have run the command and seen for themselves.',
    trouble: 'Common problems',
  },
};

const letter = (k: number): string => String.fromCharCode(65 + k);
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}\n…` : s);

export interface Pasted { text: string; results: { label: string; ok: boolean }[] }

/** いまの手順を、AI に渡す文脈にする。予測に未回答のあいだは、答えにつながるものを渡さない。 */
export function labContext(lesson: Lesson, k: number, s: LabState, pasted: Pasted | undefined, lang: string): string {
  const l = lang.startsWith('ja') ? CTX.ja : CTX.en;
  const lab = lesson.lab!;
  const task = lab.tasks[k];
  const out: string[] = [`# ${l.head}: ${lab.title}（${l.lesson}: ${lesson.title}）`, plain(lab.summary), ''];
  out.push(`## ${l.requires}`, ...lab.requires.map((r) => `- ${r.name}（${r.check}）`), '');
  if (lab.files?.length) {
    out.push(`## ${l.files}`);
    for (const f of lab.files) out.push(`### ${f.path}${f.note ? ` — ${plain(f.note)}` : ''}`, '```', clip(f.content.trimEnd(), 3000), '```');
    out.push('');
  }
  if (k > 0) {
    out.push(`## ${l.before}`);
    lab.tasks.slice(0, k).forEach((p, i) => out.push(`${i + 1}. ${p.title}${p.run ? ` — ${p.run.split('\n').join(' ; ')}` : ''}`));
    out.push('');
  }

  out.push(`## ${l.now}: ${k + 1} / ${lab.tasks.length}（${l.kind[task.kind]}）${task.title}`, `${l.why}: ${plain(task.why)}`);
  out.push(task.run ? `${l.run}:\n${task.run}` : l.noRun);
  const done = has(s.tasks, key(lesson.id, k));
  const held = !!task.predict && !has(s.predicts, key(lesson.id, k));
  if (task.predict) {
    out.push(`${l.predict}: ${plain(task.predict.question)}`, task.predict.options.map((o, i) => `${letter(i)}. ${plain(o)}`).join(' / '));
    if (held) { out.push('', l.held); return out.join('\n'); }
    out.push(`${l.chose}: ${letter(s.predicts[key(lesson.id, k)])}`);
    // 正誤は、画面でも手順を終えるまで出さない。渡していないものは、AI も漏らせない
    out.push(done ? `${l.right}: ${letter(task.predict.answer)} — ${plain(task.predict.explain)}` : l.waiting);
  }
  if (task.hint) out.push(`${l.hint}: ${plain(task.hint)}`);
  if (task.expect) out.push(`${l.criteria}: ${task.expect.checks.map((c) => c.label).join(' / ')}`, `${l.sample}:\n${clip(task.expect.sample, 1500)}`);
  if (task.trouble?.length) out.push(`${l.trouble}:`, ...task.trouble.map((x) => `- ${plain(x.symptom)} → ${plain(x.fix)}`));
  if (done) out.push(`${l.explain}: ${plain(task.explain)}`);
  out.push(done ? l.done : l.open);
  if (pasted?.text.trim()) {
    out.push('', `${l.pasted}:`, '```', clip(redact(normalize(pasted.text)).text, 4000), '```');
    if (pasted.results.length) out.push(`${l.result}: ${pasted.results.map((r) => `${r.label} = ${r.ok ? l.pass : l.fail}`).join(' / ')}`);
  }
  return out.join('\n');
}

/* ───────── 保存（このブラウザの中だけ） ───────── */

/** ラボの指紋。記録は手順の添字で持つので、並べ替えや書き換えのあとに古い記録を別の手順へ当てない。 */
export function labSig(lesson: Lesson): string {
  const src = JSON.stringify((lesson.lab?.tasks ?? []).map((t) => [t.kind, t.title, t.run ?? '', t.goal ?? -1, t.predict ? [t.predict.question, t.predict.options, t.predict.answer] : null, t.expect?.checks ?? null]));
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h << 5) + h + src.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** 内容が変わったレッスンの記録を捨て、いまの指紋を控える。読み込んだ直後に 1 度通す。 */
export function reconcileLab(s: LabState, course: Course): LabState {
  const out: LabState = { tasks: { ...s.tasks }, predicts: { ...s.predicts }, cleaned: { ...s.cleaned }, sig: { ...s.sig } };
  for (const mod of course.modules) for (const l of mod.lessons) {
    const sig = labSig(l);
    if (out.sig[l.id] && out.sig[l.id] !== sig) {
      for (const k of Object.keys(out.tasks)) if (k.startsWith(`${l.id}:`)) delete out.tasks[k];
      for (const k of Object.keys(out.predicts)) if (k.startsWith(`${l.id}:`)) delete out.predicts[k];
      delete out.cleaned[l.id];
    }
    out.sig[l.id] = sig;
    // 範囲外の手順や選択肢を指す記録（壊れた保存データ）は捨てる
    const tasks = l.lab?.tasks ?? [];
    const idx = (k: string): number => (/^\d+$/.test(k.slice(l.id.length + 1)) ? Number(k.slice(l.id.length + 1)) : -1);
    for (const k of Object.keys(out.tasks)) if (k.startsWith(`${l.id}:`) && !tasks[idx(k)]) delete out.tasks[k];
    for (const k of Object.keys(out.predicts)) if (k.startsWith(`${l.id}:`)) {
      const n = tasks[idx(k)]?.predict?.options.length ?? 0;
      if (!(Number.isInteger(out.predicts[k]) && out.predicts[k] >= 0 && out.predicts[k] < n)) delete out.predicts[k];
    }
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 保存されていた値を、形の合う項目だけ残して読む（壊れた値で画面を止めない）。 */
export function sanitizeLab(raw: unknown): LabState {
  const out = emptyLab();
  if (!isObj(raw)) return out;
  if (isObj(raw.tasks)) for (const [k, v] of Object.entries(raw.tasks)) if (isObj(v) && (v.via === 'match' || v.via === 'self') && num(v.at)) out.tasks[k] = { via: v.via, at: v.at };
  if (isObj(raw.predicts)) for (const [k, v] of Object.entries(raw.predicts)) if (num(v)) out.predicts[k] = v;
  if (isObj(raw.cleaned)) for (const [k, v] of Object.entries(raw.cleaned)) if (num(v)) out.cleaned[k] = v;
  if (isObj(raw.sig)) for (const [k, v] of Object.entries(raw.sig)) if (typeof v === 'string') out.sig[k] = v;
  return out;
}

/** localStorage は使えない環境があるので、失敗しても動くようにする。 */
export function loadLab(storeKey: string): LabState {
  try {
    const raw = localStorage.getItem(storeKey);
    if (raw) return sanitizeLab(JSON.parse(raw));
  } catch { /* 保存なしで続行 */ }
  return emptyLab();
}

export function saveLab(storeKey: string, s: LabState): void {
  try { localStorage.setItem(storeKey, JSON.stringify(s)); } catch { /* 保存なしで続行 */ }
}
