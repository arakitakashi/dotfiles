/**
 * コンテンツの型定義。レッスンは「データ」であり、画面やアニメーションのコードを含まない。
 * 各ステップは図の「完全な状態」(Scene) を宣言し、エンジンが前ステップとの差分を補間する。
 */

/** ステップの物語上の役割。タイムラインの点とバッジの色になる。 */
export type Chapter =
  | 'setup' // 壊れる前の平穏な状態を見せる
  | 'problem' // 症状・破綻を見せる
  | 'solution' // 問題を直す構造の変更
  | 'technique' // 仕組みを 1 つ足す・詳しく見る
  | 'tradeoff' // 選択肢の比較と代償
  | 'insight' // 一般化・名前を与える
  | 'recap'; // まとめ

export type Level = 'beginner' | 'intermediate' | 'advanced';
export type Tone = 'good' | 'warn' | 'bad' | 'neutral';
/** 役割色。意味は Course.roles で題材ごとに割り当てる。 */
export type Hue = 'sand' | 'green' | 'blue' | 'violet' | 'amber' | 'red' | 'teal' | 'rose' | 'slate';

export interface Course {
  id: string;
  /** サイト名。2 語目以降を蛍光ペンで強調したいときは `{}` で囲む。例: 'Event {Loop}' */
  title: string;
  tagline: string;
  lang: string;
  /** styles/themes.css のプリセット名 */
  theme: 'paper' | 'slate' | 'studio';
  /** 図の投影法。iso = 等角のジオラマ、flat = 平面の構成図 */
  projection: 'iso' | 'flat';
  modules: Module[];
  /** 指標の定義。レッスンはキーで参照する */
  metrics: Record<string, MetricDef>;
  /** エンティティの役割 → 色とアイコン。図の記号体系をコース全体で固定する */
  roles: Record<string, RoleDef>;
  /** 図を流れる粒子の種類。凡例に出る */
  flowKinds: Record<string, FlowKindDef>;
  /** 用語集。本文の ==用語== はここに定義が必要（検証スクリプトが確認する） */
  glossary: Record<string, string>;
  /**
   * AI との対話の窓（解説カードの下）。既定で出る。false にすると出さない。
   * 読者が自分の API キーを入れて使う。キーがなければ、貼り付け用の質問文を作る。
   */
  tutor?: boolean;
  /**
   * 学習理解度の管理。true にすると、レッスン末の確認問題（Lesson.checks）、理解度のページ、
   * 間隔を空けた復習の提案、AI による説明の採点が有効になる。既定は false（何も出ない）。
   */
  mastery?: boolean;
  /**
   * ハンズオン。true にすると、レッスンごとのラボ（Lesson.lab）、ラボの一覧のページ、
   * 貼り付けた出力の照合が有効になる。既定は false（何も出ない）。
   */
  handsOn?: boolean;
  /** 題材固有の図形。Entity.kind = 'custom' から名前で参照する */
  renderers?: Record<string, CustomRenderer>;
}

export interface Module {
  id: string;
  title: string;
  hue: Hue;
  lessons: Lesson[];
}

export interface Lesson {
  id: string;
  title: string;
  /** 1 文のフック。定義ではなく、問い・逆説・対比で書く */
  summary: string;
  minutes: number;
  level: Level;
  /** HUD に常時出す指標のキー（3〜5 個） */
  metrics: string[];
  /** 凡例に出す粒子の種類 */
  legend: string[];
  /** 学習目標。step（1 始まり）に到達するとチェックが点く */
  goals: Goal[];
  steps: Step[];
  /**
   * 確認問題（3〜5 問が目安、多くて 6 問）。Course.mastery が true のとき、最後のステップ（recap）に出る。
   * 学習目標ごとに理解度を記録するので、各問題を 1 つの目標に結び付ける。
   */
  checks?: Check[];
  /**
   * ハンズオンのラボ。Course.handsOn が true のとき、レッスンの「手を動かす」から開く。
   * 図で見た変化を、読者が自分の環境で起こして確かめる。手元で動かせないレッスンには置かなくてよい。
   */
  lab?: Lab;
}

export interface Lab {
  title: string;
  /** 何を自分の手で確かめるかを 1〜2 文で */
  summary: string;
  minutes: number;
  /** 費用。かからないなら「なし」と書く。課金がある場合は目安の額と、後片付けで止まることを書く */
  cost: string;
  /** 必要な道具。check は、入っていることと版を確かめるコマンド */
  requires: LabRequirement[];
  /** 読者が作業用のディレクトリに置くファイル。画面からコピー・保存でき、`npm run lab` でも書き出せる */
  files?: LabFile[];
  /** 手順（3〜8 個）。1 手順 = コマンド 1 つと狙い 1 つ */
  tasks: LabTask[];
  /** 後片付け。起動したものを止め、作ったものを消すコマンド */
  cleanup: { run: string; note?: string };
}

export interface LabRequirement {
  name: string;
  check: string;
  note?: string;
}

export interface LabFile {
  /** 作業用のディレクトリからの相対パス */
  path: string;
  content: string;
  /** このファイルが何をするものかを 1 文で */
  note?: string;
}

/** do = 手順どおりに動かす / break = わざと壊して失敗を起こす / explore = コマンドを自分で考える */
export type LabTaskKind = 'do' | 'break' | 'explore';

export interface LabTask {
  kind: LabTaskKind;
  /** 見出し。何を起こすか、何を確かめるか */
  title: string;
  /** 狙い。なぜこれを実行するのか、どこを見るのかを 1〜2 文で */
  why: string;
  /** 実行するコマンド（複数行可）。explore では省いてよい（読者が自分で組み立てる） */
  run?: string;
  /** explore のヒント。畳んで出す */
  hint?: string;
  /** 実行前の予測。答えるまで、出力の例と貼り付け欄を出さない */
  predict?: Predict;
  /** 出力の照合。省くと自己申告（「できた」を押す）になる */
  expect?: LabExpect;
  /** 何が起きたかの説明。手順を終えたあとに出る */
  explain: string;
  /** よくあるつまずきと直し方 */
  trouble?: { symptom: string; fix: string }[];
  /** 対応する学習目標。Lesson.goals の添字（0 始まり） */
  goal?: number;
  /** 対応する図のステップ（1 始まり）。「図ではここ」のリンクになる */
  step?: number;
}

export interface LabExpect {
  /** 貼り付けた出力が満たすべき条件。すべて満たすと完了になる */
  checks: LabCheck[];
  /** 書き手が実際に実行して得た出力。検証スクリプトが、この出力が checks を満たすことを確かめる */
  sample: string;
}

export interface LabCheck {
  /** 読者に見せる条件の説明。例: 「ステータスが 429」 */
  label: string;
  /** 正規表現（文字列）。環境で変わる値（時刻、ID、ポート）に依存させない */
  re: string;
  flags?: string;
  /** true にすると「含まれていないこと」を条件にする */
  absent?: boolean;
}

export interface Check {
  question: string;
  /** 選択肢（3〜4 個）。誤答は、ありがちな誤解から作る */
  options: string[];
  /** 正解の添字（0 始まり） */
  answer: number;
  /** 答え合わせの 1〜2 文。正誤どちらでも読んで意味が通るように書く */
  explain: string;
  /** 確かめる学習目標。Lesson.goals の添字（0 始まり） */
  goal: number;
}

export interface Goal {
  text: string;
  step: number;
}

export interface Step {
  /** タイムライン用の短いラベル（全角 9 字 / 英 3 語まで） */
  short: string;
  chapter: Chapter;
  /** 見出し。名詞の定義ではなく、状況・問い・命令で書く */
  title: string;
  /** 本文。原則 2 段落（何が起きたか / なぜ・だから何か）。記法は ui/richtext.ts を参照 */
  body: string[];
  callout?: Callout;
  /** 前ステップからの差分。'+ 追加' / '~ 変更' / '- 削除' の形で書く */
  changes?: string[];
  /** このステップ時点の指標値。null は未計測（「—」表示） */
  metrics: Record<string, number | string | null>;
  scene: Scene;
  /** 図の代替テキスト。図が見えない読者にこのステップの状態を 1〜2 文で伝える */
  alt: string;
  /**
   * 予測問題。「結果を見せるステップ」に置く。答えを選ぶまで、図は 1 つ前の状態で止まり、本文も隠れ、
   * 「次へ」と → キーでは先へ進めない（タイムラインや URL で別のステップへ飛ぶことはできる）。
   */
  predict?: Predict;
  /** 読者が動かせるパラメータ。指定時は sceneFor / metricsFor で値に応じた状態を返す */
  knobs?: Knob[];
  sceneFor?: (values: Record<string, number>) => Scene;
  metricsFor?: (values: Record<string, number>) => Record<string, number | string | null>;
  /** recap 用の要点（4〜5 個）。チートシートに自動で載る */
  takeaways?: string[];
  /** 比較表・決定表。1 行目が見出し */
  table?: string[][];
}

export interface Callout {
  /** insight = 1 文の教訓 / tip = 実在の製品・補足 / warn = 誤解と落とし穴 / next = 次レッスンへの問い */
  kind: 'insight' | 'tip' | 'warn' | 'next';
  text: string;
}

export interface Predict {
  question: string;
  options: string[];
  /** 正解の添字（0 始まり） */
  answer: number;
  /** 答え合わせの 1〜2 文。正誤どちらでも読んで意味が通るように書く */
  explain: string;
}

export interface Knob {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  /**
   * 値の見せ方（省略時は「値 + unit」）。段階の名前を出したいとき（1 → '弱'）や、
   * 桁をまたぐ量を対数で動かしたいとき（つまみは指数にして、ここと sceneFor で 10 ** v に直す）に使う。
   */
  format?: (value: number) => string;
}

export interface MetricDef {
  label: string;
  icon?: string;
  unit?: string;
  /** 桁区切りや小数の整形が要るとき */
  format?: (v: number) => string;
  /** 値 → 状態色。閾値は必須（数値に良し悪しの手触りを与えるため） */
  tone: (v: number) => Tone;
}

export interface RoleDef {
  hue: Hue;
  icon?: string;
  /** 凡例や検索に出す呼び名 */
  name?: string;
}

/**
 * 粒子の形。dot / square / ring / diamond は抽象的な印。
 * letter（封筒）/ sealed（鍵つき封筒）/ coin（硬貨）/ key（鍵）は実物の絵で、メッセージ・暗号文・お金・鍵の受け渡しに使う。
 */
export type FlowShape = 'dot' | 'square' | 'ring' | 'diamond' | 'letter' | 'sealed' | 'coin' | 'key';

export interface FlowKindDef {
  label: string;
  hue: Hue;
  shape: FlowShape;
}

/* ───────── シーン ───────── */

export interface Scene {
  entities: Entity[];
  links?: Link[];
  flows?: Flow[];
  /** 省略時は全体が収まるように自動で合わせる */
  camera?: { focus?: string[]; pad?: number };
}

export type EntityState = 'ok' | 'hot' | 'down' | 'dim' | 'ghost' | 'focus';

interface EntityBase {
  /** ステップをまたいで同じ id なら同じ物として補間される */
  id: string;
  /**
   * グリッド座標 [列, 行]。右が列+、下が行+。0.5 刻みで置ける。
   * iso では列と行を同じだけ動かした位置（[0,0] → [2,2] や [2,-2]）に置くと、線が床の目に沿って見える。
   */
  at: [number, number];
  role?: string;
  label?: string;
  sub?: string;
  state?: EntityState;
}

export interface BlockEntity extends EntityBase {
  kind: 'block' | 'store';
  /** 0〜1。上に小さなメーターを出す */
  gauge?: number;
  gaugeLabel?: string;
  /** 横に出すピル型ラベル */
  pill?: string;
  /** 小さな状態タグ（'DOWN' など） */
  tag?: string;
  size?: number;
}

export interface ActorEntity extends EntityBase {
  kind: 'actor';
  /** 群衆として見せる人数ラベル（'1,000 人' など） */
  count?: string;
  pill?: string;
}

/** 人物の見た目。省略した項目は既定（服は役割の色、髪は short、肌は 1、持ち物なし）になる */
export interface FigureLook {
  /** 服の色。省略時は role の色 */
  outfit?: Hue;
  hair?: 'short' | 'long' | 'bun' | 'cap' | 'none';
  /** 肌の色の段階（1〜3） */
  skin?: 1 | 2 | 3;
  /** 手に持つ物 */
  holds?: 'phone' | 'laptop' | 'card';
}

/**
 * 実在の人物。台座の上に立つ人形として描く。
 * 抽象的な「利用者」の記号で済むなら actor、誰なのか（Alice、攻撃者、窓口の係）が物語に効くなら figure。
 */
export interface FigureEntity extends EntityBase {
  kind: 'figure';
  look?: FigureLook;
  /** 並べて描く人数（1〜5）。群衆や「同じ立場の人たち」を見せる */
  count?: number;
  /** 頭の上の吹き出し（「残高？」など）。短く */
  say?: string;
  /** 下に出す短い注記 */
  pill?: string;
  tag?: string;
}

/** prop の組み込みの絵の名前。engine/props.ts の PROP_MODELS と一致させる */
export type PropModel =
  | 'tower' // 基地局の鉄塔（電波の弧が動く）
  | 'bank' // 銀行（柱と三角屋根の建物）
  | 'rack' // サーバーラック（units で台数）
  | 'database' // 積み重ねた円盤
  | 'phone' // スマートフォン
  | 'laptop' // ノート PC
  | 'house' // 家
  | 'building' // ビル・会社・事業者（units で階数）
  | 'satellite' // 人工衛星
  | 'router' // ルーター・Wi-Fi
  | 'cloud'; // 雲（クラウド・インターネット）

/**
 * 実在の建物・機器・組織。model で組み込みの絵を選ぶ。名前は下のピルに出る。
 * 抽象的な仕組み（キュー・スタック・処理の工程）は block / queue を使う。
 */
export interface PropEntity extends EntityBase {
  kind: 'prop';
  model: PropModel;
  /** rack の台数（1〜4）、building の階数（2〜8）。他の絵には付けない */
  units?: number;
  /** 0〜1。上に小さなメーターを出す */
  gauge?: number;
  gaugeLabel?: string;
  /** 下に出す短い注記 */
  pill?: string;
  /** 小さな状態タグ（'DOWN' など） */
  tag?: string;
}

export interface ZoneEntity extends EntityBase {
  kind: 'zone';
  /**
   * 領域の大きさ。flat では [列数, 行数] の矩形で at は左上。
   * iso では床の目に沿った平行四辺形で、[右下方向の長さ, 左下方向の長さ]（単位は半マス）、at は奥の角。
   */
  size: [number, number];
}

export interface QueueEntity extends EntityBase {
  kind: 'queue';
  /** 並んでいる要素。文字列がそのままラベルになる */
  items: string[];
  capacity?: number;
  /** stack = 縦に積む（コールスタックなど）。既定は横に並べる */
  layout?: 'row' | 'stack';
  /** 要素の色。items と同じ添字。省略時は role の色 */
  itemHues?: Hue[];
}

export interface PanelEntity extends EntityBase {
  kind: 'panel';
  /**
   * [左, 右, 状態色?] の行。状態色は行全体（左右とも）に付く。最後の行を合計として強調するなら total: true。
   * role を付けると、見出しの帯がその役割の色になる。
   */
  rows?: [string, string, Tone?][];
  /** rows の列見出し [左, 右]（「借方 / 貸方」「項目 / 時間」など）。データ行と区別して描かれる */
  head?: [string, string];
  /** 等幅で見せる行（コード・式） */
  lines?: string[];
  /** 0〜1 の棒 */
  bars?: [string, number, Tone?][];
  total?: boolean;
  /** 強調する lines の添字 */
  mark?: number[];
}

export interface NoteEntity extends EntityBase {
  kind: 'note';
  tone?: Tone;
}

export interface CustomEntity extends EntityBase {
  kind: 'custom';
  renderer: string;
  props?: Record<string, unknown>;
}

export type Entity =
  | BlockEntity
  | ActorEntity
  | FigureEntity
  | PropEntity
  | ZoneEntity
  | QueueEntity
  | PanelEntity
  | NoteEntity
  | CustomEntity;

export interface Link {
  from: string;
  to: string;
  /** solid = 通常 / dashed = 非同期・任意 / off = 今は使われない / beat = 定期的な確認 / cut = 切断 */
  style?: 'solid' | 'dashed' | 'off' | 'beat' | 'cut';
  label?: string;
  /** 途中で通るグリッド座標（折れ線にしたいとき） */
  via?: [number, number][];
  /** 矢印なしの関連 */
  plain?: boolean;
}

export interface Flow {
  id: string;
  /**
   * 通過するエンティティ id の列。配列を入れるとそこで分岐する。
   * 例: ['users', 'lb', ['s1', 's2', 's3'], 'db']
   */
  route: (string | string[])[];
  kind: string;
  /** 1 秒あたりの粒子数 */
  rate: number;
  /** 分岐の選び方。rr = 順番 / 数値配列 = 重み */
  pick?: 'rr' | number[];
  /** kind を順に切り替えるパターン（'req','req','heavy' など） */
  pattern?: string[];
  /** 終点で折り返す。値は戻りの kind */
  bounce?: string;
  /** 終点での演出 */
  end?: 'pop' | 'burst' | 'none';
  /** グリッド単位 / 秒。既定 3 */
  speed?: number;
}

/* ───────── カスタム描画 ───────── */

export interface RenderCtx {
  /** グリッド座標 → 画面座標（エンティティ原点からの相対 px） */
  project: (x: number, y: number) => [number, number];
  projection: 'iso' | 'flat';
  esc: (s: string) => string;
  icon: (name: string, x: number, y: number, size?: number) => string;
  pill: (text: string, x: number, y: number, opts?: { icon?: string; tone?: Tone; small?: boolean }) => string;
}

export interface CustomRenderer {
  /** エンティティ原点 (0,0) を基準にした SVG 文字列を返す。色は CSS 変数 (--h-blue-top など) を使う */
  draw: (entity: CustomEntity, ctx: RenderCtx) => string;
  /** カメラ合わせ用の大きさ（px）。[左, 上, 右, 下] */
  bounds: (entity: CustomEntity) => [number, number, number, number];
  /** リンクが接続する縁（px）。数値なら円、[横, 縦] なら矩形（横長・縦長の図形に使う） */
  radius?: number | [number, number];
}
