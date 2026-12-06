/**
 * Claude API の呼び出し。読者が入力した API キーを使い、ブラウザから直接呼ぶ。
 * SDK は対話を使うときにだけ読み込む（使わない読者には配らない）。
 *
 * 公開サイトでキーを配布側が持ちたいときは、ここを中継サーバーへの呼び出しに差し替える。
 */
import type { TutorRequest } from './tutor';

export type FailKind = 'auth' | 'rate' | 'network' | 'api' | 'abort';

export class TutorFailure extends Error {
  constructor(public kind: FailKind, detail = '') { super(detail); }
}

export interface TutorRun {
  abort: () => void;
  /** stop は API の stop_reason（'refusal' と 'max_tokens' は呼び出し側で読者に伝える） */
  done: Promise<{ text: string; stop: string | null }>;
}

/**
 * onReset は、API 側のフォールバックで別のモデルが引き継いだときに呼ばれる。
 * 断ったモデルの書きかけは応答に含めないので、呼び出し側はそれまでの表示を捨てる。
 */
export function ask(apiKey: string, request: TutorRequest, onText: (delta: string) => void, onReset: () => void): TutorRun {
  let abort = (): void => { /* 接続前 */ };
  let aborted = false;
  const done = (async () => {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    try {
      // キーは読者自身のもので、このブラウザから Anthropic の API へだけ送る
      const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
      const stream = client.beta.messages.stream(request);
      abort = () => stream.abort();
      if (aborted) stream.abort();
      stream.on('streamEvent', (ev) => {
        if (ev.type === 'content_block_start' && ev.content_block.type === 'fallback') onReset();
        else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') onText(ev.delta.text);
      });
      const msg = await stream.finalMessage();
      // 最後に引き継いだモデルの出力だけを採る
      const from = msg.content.map((b) => b.type).lastIndexOf('fallback') + 1;
      const text = msg.content.slice(from).map((b) => (b.type === 'text' ? b.text : '')).join('');
      return { text, stop: msg.stop_reason };
    } catch (e) {
      if (e instanceof Anthropic.APIUserAbortError) throw new TutorFailure('abort');
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new TutorFailure('auth', e.message);
      if (e instanceof Anthropic.RateLimitError) throw new TutorFailure('rate', e.message);
      if (e instanceof Anthropic.APIConnectionError) throw new TutorFailure('network', e.message);
      if (e instanceof Anthropic.APIError) throw new TutorFailure('api', e.message);
      throw new TutorFailure('api', e instanceof Error ? e.message : String(e));
    }
  })();
  return { abort: () => { aborted = true; abort(); }, done };
}
