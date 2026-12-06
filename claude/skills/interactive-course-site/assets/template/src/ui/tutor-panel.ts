/**
 * AI との対話の窓。解説カードの下に置く開閉式のパネル。
 * 図と本文を見たまま質問できるように、モーダルにはしない。
 *
 * API キーがあれば、その場で Claude に聞く。なければ、同じ文脈を入れた質問文を作り、
 * ほかの AI の画面に貼り付けて聞けるようにする。
 */
import type { Course } from '../types';
import { icon } from '../engine/icons';
import { escapeHtml } from './richtext';
import type { Strings } from './i18n';
import {
  MODELS, buildRequest, gradeRequest, handoffPrompt, parseGrade, loadSettings, loadThreads, presets, renderReply, saveSettings, saveThreads, stepContext,
  type StepView, type Threads, type TutorMsg, type TutorRequest, type TutorSettings,
} from './tutor';
import { TutorFailure, ask, type TutorRun } from './tutor-client';

const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T => root.querySelector(sel) as T;

/** 理解度の管理が on のときに渡す。採点できる学習目標と、判定の記録先。 */
export interface Grading {
  goals: () => { idx: number; text: string }[];
  record: (lessonId: string, goal: number, verdict: 'ok' | 'partial' | 'no', note: string) => void;
}

export class TutorPanel {
  private settings: TutorSettings;
  private threads: Threads;
  private lessonId = '';
  private run: TutorRun | null = null;
  private storeKey: string;
  private gradeMode = false;
  /** ハンズオンのラボを開いている（頼み方の候補と案内文が変わる） */
  private labMode = false;

  constructor(private host: HTMLElement, private course: Course, private t: Strings, private view: () => StepView | null, private grading?: Grading) {
    this.settings = loadSettings();
    this.storeKey = `course:${course.id}:tutor`;
    this.threads = loadThreads(this.storeKey);
    host.innerHTML = this.shell();
    this.bind();
    this.setOpen(this.settings.open, false);
    this.renderState();
  }

  /** ステップやレッスンが変わったときに呼ぶ。会話はレッスンごとに分ける。 */
  sync(): void {
    const v = this.view();
    if (!v) return;
    if (v.lesson.id !== this.lessonId) {
      this.run?.abort();
      this.lessonId = v.lesson.id;
      this.setGradeMode(false);
      this.renderLog();
    }
    $(this.host, '.tutor__held').hidden = !v.held;
    const lab = v.labContext != null;
    if (lab !== this.labMode) {
      this.labMode = lab;
      this.host.querySelectorAll('[data-tutor="preset"]').forEach((b) => b.remove());
      $(this.host, '.tutor__presets').insertAdjacentHTML('afterbegin', this.presetsHtml());
      this.setGradeMode(false);
      // 理解度の管理が off のコースでは setGradeMode が何もしないので、案内文はここでも切り替える
      const ta = $<HTMLTextAreaElement>(this.host, 'textarea');
      const label = lab ? this.t.tutorLabPlaceholder : this.t.tutorPlaceholder;
      ta.placeholder = label;
      ta.setAttribute('aria-label', label);
      if (!this.thread.length) this.renderLog();
      this.renderState();
    }
  }

  private presetsHtml(): string {
    return presets(this.course.lang, this.labMode).map((p) => `<button class="chipbtn" data-tutor="preset" data-id="${p.id}">${escapeHtml(p.label)}</button>`).join('');
  }

  /** 入力欄に下書きを入れて窓を開く（ラボの「AI に聞く」から）。書きかけがあれば上書きしない。 */
  prefill(text: string): void {
    this.setOpen(true, false);
    const ta = $<HTMLTextAreaElement>(this.host, 'textarea');
    if (!ta.value.trim()) ta.value = text;
    ta.focus();
  }

  private get thread(): TutorMsg[] { return (this.threads[this.lessonId] ??= []); }

  private shell(): string {
    const t = this.t;
    return `
<button class="tutor__bar" data-tutor="toggle" aria-expanded="false" aria-controls="tutor-body">
  <span class="tutor__ico">${icon('message', 15)}</span><span class="tutor__name">${t.tutor}</span>
  <span class="tutor__state"></span>${icon('chevron-down', 14)}
</button>
<div class="tutor__body" id="tutor-body" hidden>
  <div class="tutor__log" role="log" aria-live="polite" aria-label="${t.tutor}" tabindex="0"></div>
  <p class="tutor__held" hidden>${icon('target', 12)}${t.tutorHeld}</p>
  <div class="tutor__presets" role="group" aria-label="${t.tutorPresets}">${this.presetsHtml()}${this.grading ? `<button class="chipbtn tutor__gradebtn" data-tutor="grade" aria-pressed="false">${icon('target', 12)}${t.gradeStart}</button>` : ''}</div>
  <label class="tutor__field tutor__grade" hidden><span>${t.gradeGoal}</span><select name="goal"></select></label>
  <form class="tutor__form">
    <textarea rows="2" aria-label="${t.tutorPlaceholder}" placeholder="${t.tutorPlaceholder}"></textarea>
    <button class="btn btn--pop tutor__send" type="submit"></button>
  </form>
  <div class="tutor__foot">
    <button class="tutor__link" data-tutor="settings" aria-expanded="false" aria-controls="tutor-settings">${icon('key', 12)}${t.tutorSettings}</button>
    <button class="tutor__link" data-tutor="clear">${t.tutorClear}</button>
  </div>
  <div class="tutor__settings" id="tutor-settings" hidden>
    <label class="tutor__field"><span>${t.tutorKey}</span><input type="password" name="key" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"></label>
    <label class="tutor__check"><input type="checkbox" name="persist"><span>${t.tutorPersist}</span></label>
    <label class="tutor__field"><span>${t.tutorModel}</span><select name="model">${MODELS.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
    <p class="tutor__note">${t.tutorKeyNote}</p>
  </div>
</div>`;
  }

  private setOpen(open: boolean, focus = true): void {
    this.settings.open = open;
    saveSettings(this.settings);
    this.host.classList.toggle('is-open', open);
    this.host.parentElement?.classList.toggle('tutor-open', open);
    $(this.host, '.tutor__bar').setAttribute('aria-expanded', String(open));
    $(this.host, '.tutor__body').hidden = !open;
    if (open) {
      this.scrollLog();
      if (focus) $<HTMLTextAreaElement>(this.host, 'textarea').focus({ preventScroll: true });
    }
  }

  private renderState(): void {
    const t = this.t, has = !!this.settings.key, busy = !!this.run;
    $(this.host, '.tutor__state').textContent = has ? '' : t.tutorNoKey;
    const send = $<HTMLButtonElement>(this.host, '.tutor__send');
    send.innerHTML = busy ? `<span>${t.tutorStop}</span>` : `<span>${this.gradeMode ? t.gradeSend : has ? t.tutorSend : t.tutorMake}</span>${icon('arrow-right', 15)}`;
    this.host.querySelectorAll<HTMLButtonElement>('[data-tutor="preset"], [data-tutor="grade"]').forEach((b) => { b.disabled = busy; });
    $<HTMLInputElement>(this.host, '[name="key"]').value = this.settings.key;
    $<HTMLInputElement>(this.host, '[name="persist"]').checked = this.settings.persist;
    $<HTMLSelectElement>(this.host, '[name="model"]').value = this.settings.model;
  }

  private bubble(m: TutorMsg): string {
    const who = m.role === 'user' ? this.t.tutorYou : this.t.tutorAi;
    return `<div class="tmsg tmsg--${m.role}"><span class="sr-only">${who}: </span><div class="tmsg__text">${m.role === 'user' ? `<p>${escapeHtml(m.text).replace(/\n/g, '<br>')}</p>` : renderReply(m.text)}</div></div>`;
  }

  private renderLog(): void {
    const log = $(this.host, '.tutor__log');
    log.innerHTML = this.thread.length ? this.thread.map((m) => this.bubble(m)).join('') : `<p class="tutor__empty">${this.labMode ? this.t.tutorLabLead : this.t.tutorLead}</p>`;
    this.scrollLog();
  }

  private scrollLog(): void {
    const log = $(this.host, '.tutor__log');
    log.scrollTop = log.scrollHeight;
  }

  private notice(text: string, tone: 'bad' | 'neutral' = 'neutral'): void {
    const log = $(this.host, '.tutor__log');
    log.querySelector('.tutor__empty')?.remove();
    log.insertAdjacentHTML('beforeend', `<p class="tutor__notice" data-tone="${tone}">${escapeHtml(text)}</p>`);
    this.scrollLog();
  }

  private submit(text: string): void {
    const q = text.trim();
    const v = this.view();
    if (!q || !v || this.run) return;
    if (this.gradeMode) return this.submitGrade(v, q);
    if (!this.settings.key) return this.handoff(v, q);
    this.send(q, v, this.t.tutorThinking, (th) => buildRequest(this.course, th, this.settings.model));
  }

  /** 採点: 読者の説明を AI が判定し、学習目標の理解度として記録する。 */
  private submitGrade(v: StepView, q: string): void {
    const t = this.t, g = this.grading!;
    if (!this.settings.key) { this.notice(t.gradeNeedKey, 'bad'); return this.setSettingsOpen(true); }
    const goal = Number($<HTMLSelectElement>(this.host, '[name="goal"]').value);
    const lesson = v.lesson;
    this.setGradeMode(false);
    // 採点できなかったら、採点のモードと選んでいた目標を戻す（そのまま送り直して、ふつうの質問として送られないように）
    const again = (): void => { this.setGradeMode(true); const sel = $<HTMLSelectElement>(this.host, '[name="goal"]'); if ([...sel.options].some((o) => o.value === String(goal))) sel.value = String(goal); };
    this.send(`${t.gradeLabel}「${lesson.goals[goal].text}」\n${q}`, v, t.grading, () => gradeRequest(this.course, lesson, goal, q, this.settings.model), (full) => {
      const grade = parseGrade(full);
      if (!grade) return null;
      // 記録に失敗しても、対話の窓は止めない
      try { g.record(lesson.id, goal, grade.verdict, grade.feedback); } catch { return null; }
      return `**${t.gradeVerdict}: ${{ ok: t.gradeOk, partial: t.gradePartial, no: t.gradeNo }[grade.verdict]}**\n\n${grade.feedback}`;
    }, again);
  }

  /**
   * 読者の発言を会話に足し、要求を送り、応答を確定する。
   * finish を渡すと、応答は流しながら表示せず、全部届いてから finish の戻り値を表示する（null なら失敗として扱う）。
   */
  private send(userText: string, v: StepView, waiting: string, makeRequest: (th: TutorMsg[]) => TutorRequest, finish?: (full: string) => string | null, onFail?: () => void): void {
    const ta = $<HTMLTextAreaElement>(this.host, 'textarea');
    const lessonId = this.lessonId;
    // 「会話を消す」で配列ごと差し替わる。結果は、送信時の会話がまだ生きているときだけ書き込む
    const th = this.thread;
    const alive = (): boolean => this.threads[lessonId] === th;
    const user: TutorMsg = { role: 'user', text: userText, ctx: stepContext(v, this.course.lang), ...(v.labContext != null ? { volatile: true } : {}) };
    th.push(user);
    const log = $(this.host, '.tutor__log');
    log.querySelector('.tutor__empty')?.remove();
    log.querySelectorAll('.tutor__notice, .handoff').forEach((n) => n.remove());
    log.insertAdjacentHTML('beforeend', this.bubble(user) + `<div class="tmsg tmsg--assistant is-live"><span class="sr-only">${this.t.tutorAi}: </span><div class="tmsg__text"><p class="tutor__wait">${waiting}</p></div></div>`);
    const liveBubble = log.lastElementChild as HTMLElement;
    const userBubble = liveBubble.previousElementSibling as HTMLElement;
    const live = $(liveBubble, '.tmsg__text');
    // 流れている途中の断片を、読み上げが何度も読まないようにする
    log.setAttribute('aria-busy', 'true');
    this.scrollLog();
    const draft = ta.value.trim() === userText || finish ? '' : ta.value;
    ta.value = draft;
    ta.focus({ preventScroll: true });

    let acc = '', queued = false;
    const paint = (): void => { queued = false; if (acc) live.innerHTML = renderReply(acc); this.scrollLog(); };
    const run = ask(this.settings.key, makeRequest(th), (delta) => {
      if (finish) return;
      acc += delta;
      if (!queued) { queued = true; requestAnimationFrame(paint); }
    }, () => { acc = ''; });
    this.run = run;
    this.renderState();

    /** 応答（途中までの分を含む）を確定する。何も届いていなければ、発言ごと取り消す。 */
    const settle = (reply: string): boolean => {
      if (this.run === run) this.run = null;
      log.removeAttribute('aria-busy');
      this.renderState();
      const kept = !!reply && alive();
      if (kept) {
        th.push({ role: 'assistant', text: reply });
        live.innerHTML = renderReply(reply);
        liveBubble.classList.remove('is-live');
      } else {
        if (alive() && th[th.length - 1] === user) th.pop();
        liveBubble.remove();
        userBubble.remove();
        if (alive() && this.lessonId === lessonId && !th.length) this.renderLog();
      }
      if (alive()) saveThreads(this.storeKey, this.threads);
      this.scrollLog();
      return kept;
    };
    const here = (): boolean => alive() && this.lessonId === lessonId;
    const original = userText.includes('\n') && finish ? userText.slice(userText.indexOf('\n') + 1) : userText;
    const fail = (kind: 'auth' | 'rate' | 'network' | 'api' | 'abort', partial: string): void => {
      // 何も残せなければ、書いた文を入力欄へ戻す（待つあいだに書いた下書きは消さない）
      if (!settle(partial) && here() && !ta.value) ta.value = original;
      if (here()) onFail?.();
      if (!here() || kind === 'abort') return;
      const t = this.t;
      this.notice({ auth: t.tutorErrAuth, rate: t.tutorErrRate, network: t.tutorErrNetwork, api: t.tutorErrApi }[kind], 'bad');
      if (kind === 'auth') this.setSettingsOpen(true);
    };
    run.done.then(({ text: full, stop }) => {
      if (stop === 'refusal') {
        settle('');
        if (!here()) return;
        if (!ta.value) ta.value = original;
        onFail?.();
        return this.notice(this.t.tutorRefused, 'bad');
      }
      const reply = finish ? finish(full) : full.trim();
      if (reply == null) return fail('api', '');
      settle(reply);
      if (here() && stop === 'max_tokens') this.notice(this.t.tutorTruncated);
    }, (e: unknown) => fail(e instanceof TutorFailure ? e.kind : 'api', finish ? '' : acc.trim()));
  }

  private setGradeMode(on: boolean): void {
    const t = this.t, g = this.grading;
    if (!g) return;
    const goals = on ? g.goals() : [];
    if (on && !goals.length) { on = false; this.notice(t.gradeNone); }
    this.gradeMode = on;
    $(this.host, '.tutor__grade').hidden = !on;
    $(this.host, '[data-tutor="grade"]').setAttribute('aria-pressed', String(on));
    const ta = $<HTMLTextAreaElement>(this.host, 'textarea');
    const label = on ? t.gradePlaceholder : this.labMode ? t.tutorLabPlaceholder : t.tutorPlaceholder;
    ta.placeholder = label;
    ta.setAttribute('aria-label', label);
    if (on) {
      $(this.host, '[name="goal"]').innerHTML = goals.map((x) => `<option value="${x.idx}">${escapeHtml(x.text)}</option>`).join('');
      ta.focus({ preventScroll: true });
    }
    this.renderState();
  }

  /** API キーがないとき: 同じ文脈を入れた質問文を見せ、コピーできるようにする。 */
  private handoff(v: StepView, q: string): void {
    const t = this.t;
    const log = $(this.host, '.tutor__log');
    log.querySelector('.tutor__empty')?.remove();
    log.querySelectorAll('.handoff').forEach((n) => n.remove());
    log.insertAdjacentHTML('beforeend', `<div class="handoff">
      <p>${t.tutorHandoff}</p>
      <textarea readonly rows="3" aria-label="${t.tutorHandoffLabel}">${escapeHtml(handoffPrompt(this.course, v, q))}</textarea>
      <div class="handoff__row">
        <button class="chipbtn" data-tutor="copy">${t.tutorCopy}</button>
        <a class="tutor__link" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">${t.tutorOpenClaude}</a>
      </div>
    </div>`);
    this.scrollLog();
  }

  private async copy(btn: HTMLElement): Promise<void> {
    const ta = btn.closest('.handoff')!.querySelector('textarea')!;
    try { await navigator.clipboard.writeText(ta.value); btn.textContent = this.t.tutorCopied; } catch {
      // クリップボードを使えない環境では、全文を選択して手でコピーできるようにする
      ta.focus(); ta.select();
    }
  }

  private setSettingsOpen(open: boolean): void {
    $(this.host, '.tutor__settings').hidden = !open;
    $(this.host, '[data-tutor="settings"]').setAttribute('aria-expanded', String(open));
    if (open) $<HTMLInputElement>(this.host, '[name="key"]').focus({ preventScroll: true });
  }

  private bind(): void {
    this.host.addEventListener('click', (ev) => {
      const b = (ev.target as Element).closest<HTMLElement>('[data-tutor]');
      if (!b) return;
      switch (b.dataset.tutor) {
        case 'toggle': return this.setOpen(!this.settings.open);
        case 'grade': return this.setGradeMode(!this.gradeMode);
        case 'preset': this.setGradeMode(false); return this.submit(presets(this.course.lang, this.labMode).find((p) => p.id === b.dataset.id)!.prompt);
        case 'settings': return this.setSettingsOpen($(this.host, '.tutor__settings').hidden);
        case 'copy': return void this.copy(b);
        case 'clear':
          this.threads[this.lessonId] = [];
          this.run?.abort();
          saveThreads(this.storeKey, this.threads);
          return this.renderLog();
      }
    });

    const form = $<HTMLFormElement>(this.host, '.tutor__form');
    const ta = $<HTMLTextAreaElement>(form, 'textarea');
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (this.run) return this.run.abort();
      this.submit(ta.value);
    });
    ta.addEventListener('keydown', (ev) => {
      // 変換の確定に使う Enter では送らない。Shift+Enter は改行
      if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229) return;
      ev.preventDefault();
      if (!this.run) this.submit(ta.value);
    });

    $(this.host, '.tutor__settings').addEventListener('change', (ev) => {
      const el = ev.target as HTMLInputElement | HTMLSelectElement;
      if (el.name === 'goal') return;
      if (el.name === 'key') this.settings.key = el.value.trim();
      if (el.name === 'persist') this.settings.persist = (el as HTMLInputElement).checked;
      if (el.name === 'model') this.settings.model = el.value;
      saveSettings(this.settings);
      this.renderState();
    });
  }
}
