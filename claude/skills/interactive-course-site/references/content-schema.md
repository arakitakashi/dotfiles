# 内容のスキーマと雛形の構成

型定義の正本は `src/types.ts`（コメントつき）。ここは全体像と、書くときに迷いやすい点の早見表。

## 雛形の構成

```
index.html
src/
  main.ts                 起動
  types.ts                内容の型（正本）
  tones.ts                指標の閾値の部品（below / above / exactly / within / plain）
  validate.ts             内容の検証規則
  content/
    course.ts             コース定義: 役割・粒子・指標・用語集・モジュール  ← 書き換える
    lessons/<id>.ts       レッスン 1 本 = 1 ファイル                      ← 書き足す
  engine/                 図のエンジン（原則さわらない）
    stage.ts              シーンの切り替え、カメラ、粒子
    entities.ts           エンティティの描画
    diff.ts tween.ts flows.ts project.ts icons.ts
  ui/                     画面（原則さわらない）
    app.ts                骨組み、ルーティング、解説カード、キーボード
    palette.ts pages.ts   検索、チートシート・用語集
    mastery.ts            学習理解度の記録と判定（段階、復習の間隔）
    lab.ts                ハンズオンのロジック（出力の照合、秘密の検出、進み具合、AI に渡す文脈、保存）
    lab-view.ts           ラボの画面（手順のカード、一覧）
    tutor.ts              AI との対話のロジック（文脈の組み立て、要求、応答の描画、保存）
    tutor-panel.ts        対話の窓
    tutor-client.ts       Claude API の呼び出し（中継サーバーに替えるならここ）
    progress.ts search.ts richtext.ts i18n.ts
  styles/
    tokens.css            書体・寸法・モーション
    themes.css            配色（テーマ 3 種 × ライト・ダーク、役割色）
    app.css stage.css     部品のスタイル
    fonts.css             Web フォントの定義（遅延読み込み）
scripts/
  validate-content.mjs    内容と配色の検証
  capture-steps.mjs       全ステップの撮影
  smoke.mjs               実ブラウザでの通し確認
tests/                    エンジン・画面ロジック・検証規則の単体テスト
```

書き換えるのは `content/` と、必要に応じて `styles/themes.css`・`engine/icons.ts`・`ui/i18n.ts`。
エンジンと画面は、題材に合わない点があったときだけ、理由を持って変える。

## URL

| URL | 表示 |
|---|---|
| `#/<lesson-id>/<step>` | レッスンのステップ（step は 1 始まり）。すべてのステップが共有できる URL を持つ |
| `#/` | 前回の続き。初回は最初のレッスン。入口のページは挟まない |
| `#/~cheatsheet` | チートシート（recap の要点から自動生成） |
| `#/~mastery` | 理解度（`Course.mastery` が true のときだけ） |
| `#/<lesson-id>/lab` | そのレッスンのラボ（`Course.handsOn` が true で、レッスンに `lab` があるときだけ） |
| `#/~labs` | ラボの一覧（`Course.handsOn` が true のときだけ） |
| `#/~glossary/<用語>` | 用語集（`Course.glossary` と本文の `==用語==` から自動生成） |

## 学習理解度の管理

`Course.mastery: true` で有効になる。既定は off で、off のあいだは画面にも保存にも何も出ない。

| 項目 | ふるまい |
|---|---|
| 確認問題 | `Lesson.checks` に書いた選択式の問題が、最後のステップ（recap）に出る。各問題は `goal`（`Lesson.goals` の 0 始まりの添字）で学習目標 1 つに結び付く |
| 段階 | 学習目標ごとに、未着手（まだそのステップに届いていない）→ 読んだ → 理解した（その目標の確認問題に全部正解、または AI が「説明できている」と判定）→ 定着（日を空けた復習でも全問正解） |
| 要復習 | 確認問題を外した、AI が「説明できていない」と判定した、その目標の手前の予測問題を外した、のどれかで付く |
| 復習の間隔 | 全問正解から 1 日後、次は 3 日後、その次は 7 日後。予定より早い解き直しは復習に数えない。1 問でも外すと最初から |
| AI による採点 | 対話の窓の「説明を採点してもらう」。読者が到達した学習目標を選び、自分の言葉で説明する。API キーが要る |
| 理解度のページ | 段階の内訳、いま復習するとよいレッスン、目標ごとの段階と AI の講評 |
| 保存 | そのブラウザの中だけ（`course:<id>:mastery`） |

```ts
checks: [
  {
    question: '上限を 2 倍にすると、何が起きますか?',
    options: ['…', '…', '…'],   // 3〜4 個。誤答はありがちな誤解から作る
    answer: 1,                   // 0 始まり
    explain: '…',                // 1〜2 文。正誤どちらでも意味が通るように
    goal: 0,                     // Lesson.goals の添字
  },
],
```

検証（`npm run validate`）は、on のときに確認問題がないレッスンを error、確認問題のない学習目標を warn にする。

## ハンズオン（ラボ）

`Course.handsOn: true` で有効になる。既定は off で、off のあいだは画面にも保存にも何も出ない。
ラボはレッスンごとに 1 つ（`Lesson.lab`）。手元で動かせないレッスンには付けなくてよい。書き方は `lab-design.md`。

| 項目 | 内容 |
|---|---|
| 入口 | 上部ナビの「ハンズオン」（一覧）、レッスンの見出しの「手を動かす」、最後のステップのカード |
| 画面 | 目次 \| 手順 \| AI との対話。準備するもの、ファイル（コピー・保存）、手順、後片付けの順に並ぶ |
| 手順 | `do`（動かす）・`break`（壊してみる）・`explore`（コマンドを自分で組み立てる）。実行前の予測（`predict`）に答えるまで、貼り付け欄と出力の例は出ない。正誤は、手順を終えてから出る |
| 照合 | 読者が貼った出力を、`expect.checks` の正規表現とブラウザの中で照合する。外部には送らない。`expect` のない手順は自己申告。照合に通らないときは、外れた条件を示し、「AI に聞く」と「出力は違うが、狙いは確かめられた」（自己申告）を出す |
| AI との対話 | ラボを開いているあいだは、いまの手順・コマンド・ファイル・貼った出力・照合の結果が渡る。API キーらしい文字列は伏せる。予測に未回答のあいだは、解説と出力の例を渡さない |
| 理解度との連携 | 理解度の管理が on のとき、学習目標に結び付けた手順（`goal`）をすべて終えると、理解度のページに「手を動かした」の印が付く（段階は変えない） |
| 保存 | そのブラウザの中だけ（`course:<id>:lab`）。残すのは、終えた手順・予測の答え・後片付けの印。**貼った出力は保存しない**。ラボの内容を書き換えると、そのレッスンのラボの記録だけを捨てる |
| 安全 | サイトはコマンドを実行しない。読者が自分の端末で実行する |

```ts
lab: {
  title: '上限を、自分の手で超えてみる',
  summary: '何を自分の手で確かめるか。模擬を使うなら、何を省いたか。',
  minutes: 20,
  cost: 'なし',
  requires: [{ name: 'Node.js 20 以上', check: 'node --version' }],
  files: [{ path: 'gateway.mjs', note: '入口の役をする小さなサーバー', content: `…` }],
  tasks: [
    {
      kind: 'do',                    // 'do' | 'break' | 'explore'
      title: '1 件だけ送る',
      why: '狙いと、出力のどこを見るか。結果は書かない。',
      run: 'curl -s -i localhost:8787/chat | head -1',   // explore では省ける（hint を付ける）
      predict: { question: '…', options: ['…', '…'], answer: 1, explain: '…' },   // 任意
      expect: {                      // 任意。省くと自己申告
        checks: [{ label: 'ステータスが 200', re: 'HTTP/1\\.1 200' }],   // absent: true で「出ていないこと」
        sample: 'HTTP/1.1 200 OK',   // 実際に実行して得た出力
      },
      explain: '何が起きたか。図のどの変化に当たるか。',
      trouble: [{ symptom: '…', fix: '…' }],
      goal: 0, step: 3,              // 対応する学習目標（0 始まり）と図のステップ（1 始まり）
    },
  ],
  cleanup: { run: 'kill "$(cat gateway.pid)"; rm -f gateway.pid gateway.log' },
}
```

検証（`npm run validate`）は、on のときに次を確かめる。

- error: ラボのあるレッスンが 1 つもない / 後片付けがない / `expect.sample` が自分の `checks` を満たさない / 正規表現が不正 / コマンド・ファイル・出力の例に API キーらしい文字列がある / ファイルのパスが作業用のディレクトリの外を指す / `explore` 以外でコマンドがない / `goal`・`step` が範囲外 / 用語やリンク先がない
- warn: 手順が 3〜8 個の範囲外 / `break` の手順がない / 予測が 1 つもない / 照合する手順が半分に満たない / どの手順も学習目標に結び付いていない

## AI との対話

解説カードの下に、開閉式の対話の窓がある。読者は図と本文を見たまま、いまのステップについて質問できる。書き手が用意するものはない。

| 項目 | ふるまい |
|---|---|
| AI に渡すもの | レッスンの題と概要、ここまでのステップの見出しと本文、いまのステップの本文・図の代替テキスト（`alt`）・指標・つまみの値・callout・表・要点、コースの用語集 |
| 予測問題 | 未回答のあいだは、そのステップの本文・正解・解説・答えを映した図の説明を渡さない（渡していないので、AI も漏らせない） |
| API キー | 読者が自分の Claude API キーを画面で入れる。ブラウザから Anthropic の API へだけ送る。「このブラウザに保存する」を選ばなければ、タブを閉じると消える |
| キーがないとき | API は呼ばず、同じ文脈を入れた質問文を作って表示する。ほかの AI に貼り付けて聞ける |
| 会話 | レッスンごとに分かれ、そのブラウザにだけ残る |
| 出さないとき | `Course.tutor: false` |

`alt` は図が見えない読者のための文だが、AI にとっても「図で何が起きているか」を知る唯一の手がかりになる。図の状態を具体的に書く（何がどこへ流れ、何が赤くなっているか）。

配布側でキーを持って読者に入力させない形にするには、`ui/tutor-client.ts` の `ask()` を、自分の中継サーバーを呼ぶ実装に差し替える。中継サーバーには、費用の上限と乱用対策（認証、利用者ごとのレート制限）を必ず持たせる。静的サイトのコードや設定にキーを書いてはいけない。

通し確認（`npm run smoke`）は API を模擬するので、キーがなくても通る。実際の応答の質は、自分のキーを入れて最初のレッスンで確かめる。

## Course

```ts
export const course: Course = {
  id: 'js-runtime',              // 進捗の保存キーになる。公開後は変えない
  title: 'JavaScript の{実行モデル}', // {} の中に蛍光ペンが付く
  tagline: '…',
  lang: 'ja',
  theme: 'paper',                // 'paper' | 'slate' | 'studio'
  projection: 'iso',             // 'iso' | 'flat'
  roles: { main: { hue: 'blue', icon: 'cpu', name: 'メインスレッド' }, … },
  flowKinds: { task: { label: 'タスク', hue: 'amber', shape: 'square' }, … },
  metrics: { frame: { label: 'フレーム時間', icon: 'window', unit: 'ms', tone: below(16.7, 50) }, … },
  glossary: { イベントループ: '定義を 1〜2 文で。', … },
  modules: [{ id: 'runtime', title: '実行のしくみ', hue: 'blue', lessons: [eventLoop] }],
};
```

- `metrics[].tone` は値を受け取って `'good' | 'warn' | 'bad' | 'neutral'` を返す関数。`src/tones.ts` の部品を使う: `below(良の上限, 注意の上限)`、`above(良の下限, 注意の下限)`、`exactly(目標, 許容)`、`within(下限, 上限)`、`plain`（色を付けない）
- 粒子の `shape` は `dot` / `square` / `diamond` / `ring`（抽象的な印）と `letter` / `sealed` / `coin` / `key`（封筒・鍵つき封筒・硬貨・鍵の絵）。色だけでなく形でも区別できるようにする（色覚の違いへの配慮）
- アイコン名は `src/engine/icons.ts` にあるもの。足りなければ同じ書式（24×24、線画）で足す

## Lesson

```ts
export const eventLoop: Lesson = {
  id: 'event-loop',     // URL になる。英数字とハイフン
  title: 'イベントループ',
  summary: '問い・逆説・対比の 1 文。',
  minutes: 12,
  level: 'beginner',    // 'beginner' | 'intermediate' | 'advanced'
  metrics: ['frame', 'delay', 'waiting'],   // HUD に出す 3〜5 個
  legend: ['click', 'task', 'frame'],       // 凡例の並び順（流れている種類だけが表示される）
  goals: [{ text: 'タスクキューとイベントループの規則', step: 3 }, …],
  steps: [ … ],
  checks: [ … ],        // 理解度の管理が on のとき
  lab: { … },           // ハンズオンが on で、手元で動かせるレッスンのとき
};
```

## Step

```ts
{
  short: '列に並ぶ',            // タイムラインの名前
  chapter: 'technique',         // setup | problem | solution | technique | tradeoff | insight | recap
  title: '仕事は 1 列に並んで待っている',
  body: ['第 1 段落（何が起きたか）', '第 2 段落（なぜ・だから何か）'],
  callout: { kind: 'insight', text: '…' },   // insight | tip | warn | next
  changes: ['+ タスクキュー', '~ 応答 8 ms → 3,000 ms'],
  metrics: { frame: 3000, delay: 3000, waiting: 3 },   // Lesson.metrics の全キー。未計測は null
  alt: '図が見えない読者への説明。',
  scene: { entities: [...], links: [...], flows: [...] },

  // 任意
  predict: { question: '…', options: ['A', 'B', 'C'], answer: 1, explain: '…' },
  knobs: [{ id: 'chunk', label: '1 かたまりの長さ', min: 5, max: 200, step: 5, value: 50, unit: ' ms' }],
  sceneFor: (v) => scene({ … v.chunk … }),
  metricsFor: (v) => ({ frame: v.chunk }),
  takeaways: ['recap 用の要点。4〜5 個'],
  table: [['', '案 A', '案 B'], ['観点', '…', '…']],   // 1 行目が見出し。2・3 列目に色が付く
}
```

- `knobs` を使うときも `scene` と `metrics` は必要（初期値での状態。検証と撮影に使われる）
- `predict` は最初のステップには置けない

## Scene

```ts
{
  entities: [
    { id: 'main', kind: 'block', at: [2, 1], role: 'main', label: 'メイン', sub: 'スレッド', gauge: 0.12 },
    { id: 'db', kind: 'store', at: [4, 2], role: 'db', label: '注文 DB' },
    { id: 'user', kind: 'actor', at: [0, 0], role: 'user', label: '利用者', count: '1,000 人' },
    { id: 'alice', kind: 'figure', at: [0, 2], role: 'person', label: 'Alice', look: { outfit: 'teal', hair: 'long', holds: 'phone' }, say: '残高？' },
    { id: 'tower', kind: 'prop', model: 'tower', at: [2, 3], role: 'radio', label: '基地局' },
    { id: 'dc', kind: 'prop', model: 'rack', units: 3, at: [5, 3], role: 'server', label: 'データセンター' },
    { id: 'az', kind: 'zone', at: [1.5, -1], size: [6, 4], role: 'zone', label: '東京' },
    { id: 'q', kind: 'queue', at: [3, 4], role: 'queue', label: '待ち行列', items: ['a', 'b'], capacity: 4 },
    { id: 'p', kind: 'panel', at: [6, 3], role: 'ledger', label: '内訳', head: ['項目', '時間'], rows: [['DNS', '20 ms'], ['遅い問い合わせ', '900 ms', 'bad'], ['合計', '920 ms']], total: true },
  ],
  links: [{ from: 'user', to: 'main', label: 'クリック' }, { from: 'main', to: 'db', style: 'dashed', via: [[3, 3]] }],
  flows: [{ id: 'req', route: ['user', 'lb', ['s1', 's2'], 'db'], kind: 'req', rate: 1.2, pick: 'rr', bounce: 'res' }],
  camera: { focus: ['main', 'db'] },   // 省略時は全体が収まるように合わせる
}
```

- 実在の人は `figure`、実在の建物・機器・組織は `prop`（`model` は `tower` `bank` `rack` `database` `phone` `laptop` `house` `building` `satellite` `router` `cloud`）、抽象的な仕組み（キュー・スタック・工程）は `block` / `queue`。使い分けと各項目は `scene-design.md` の 3 節
- 粒子は、`route` の隣り合う 2 つの間にリンクがあればその線に沿って流れ、なければ直線で飛ぶ
- `flows[].id` はレッスン内で意味の同じ流れに同じ id を付ける
- 種類ごとの項目と描かれ方は `scene-design.md`、全項目は `src/types.ts`

## コマンド

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバー |
| `npm run validate` | 内容と配色の検証（`--strict` で警告も失敗にする） |
| `npm test` | 単体テスト |
| `npm run capture -- <オプション>` | 全ステップの撮影（`captures/` に保存） |
| `npm run lab` | ラボの一覧。`npm run lab -- <lesson-id>` でファイルを `labs/<lesson-id>/` に書き出す。`--run` を付けると、手順を順に実行して出力を照合し、後片付けまで行う（書き手の確認用。`--keep` で後片付けを省く） |
| `npm run smoke` | 実ブラウザでの通し確認 |
| `npm run check` | 検証 → テスト → ビルド → 通し確認 |
| `npm run build` | `dist/` に静的サイトを出力。任意の静的ホスティングに置ける |

## 画面の文言・言語

- 画面の文言は `src/ui/i18n.ts`。日本語と英語がある。他の言語は同じ形で足し、`strings()` の分岐に加える
- `Course.lang` で切り替わる。本文の分量の検査も、言語に応じて文字数か語数かを切り替える
- 右から左へ書く言語（`ar` `he` `fa` `ur`）では、`<html dir="rtl">` が自動で付き、← → キーの向きも反転する

## テストと内容の関係

- 単体テスト（`npm test`）は `tests/fixtures/` の固定データに対して回る。`src/content/` を書き換えてもテストは影響を受けない
- 自分の内容を検査するのは `npm run validate`（型と分量）、`npm run capture`（見た目）、`npm run smoke`（操作）
