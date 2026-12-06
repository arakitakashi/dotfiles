# Microsoft 365 Copilot スキル：不満ログからスキルと Linter を育てる

参考：まつにぃ（@yugen_matuni）「Copilotへの毎日の文句をMicrosoft Listsに貯めて、スキルとLinterを育てる」（2026-11-21）

## 仕組み

不満を SKILL.md に書き足し続けるのではなく、4つの置き場所に振り分ける。

| 層 | 置き場所 | 入れるもの |
|---|---|---|
| Linter | スキル同梱の `scripts/` | 機械的に判定できるもの（日付と曜日、敬称など） |
| 定常ルール | `SKILL.md` | どの場面でも守るルール（理由付きで短く） |
| 場面別ノウハウ | `references/` と AI運用ノウハウ リスト | 特定の場面だけのノウハウ |
| 生ログ | AI改善ログ リスト | 依頼・出力・指摘の原文。棚卸しで上の3層に振り分ける |

```text
業務チャット ──不満──> feedback-logger ──> [AI改善ログ]（原文のまま）
                                              │ 数件たまったら新しいチャットで
                                              v
                              skill-feedback-loop-pro（4層に振り分け → 承認）
                                 │                          │
                       [AI運用ノウハウ]               Linter / SKILL.md の修正案
                                 │ 承認済み＋該当場面だけ        │
                                 v                          v
                              daily-reply-kit（文面作成 → lint_reply.py で検査）
```

## スキル

| スキル | 役割 | 呼び出し例 |
|---|---|---|
| `feedback-logger` | 不満が出た会話の原文を AI改善ログに1件記録する | 「今の文句を改善ログに入れて」 |
| `skill-feedback-loop-pro` | 改善ログを棚卸しし、承認分を AI運用ノウハウへ登録する | 「改善ログを棚卸しして」 |
| `daily-reply-kit` | 社外メール・日程調整・社内チャットの文面を作り、Linter で検査する | 「このメモから日程調整メールを作って」 |

## リストの列定義

内部名を英字で作ってから、表示名を日本語に変える。

### AI改善ログ（生ログ。業務スキルからは参照しない）

| 内部名 | 種類 | 選択肢・内容 |
|---|---|---|
| Title | 1行テキスト（既定） | 不満の一言要約 |
| Status | 選択肢 | 未実施（既定）/ 対応中 / 実施済み / 見送り |
| TargetSkill | 1行テキスト | 対象のスキル名・用途名 |
| SceneTag | 選択肢 | 全般 / 社外メール / 日程調整 / 社内チャット |
| PromptLog | 複数行テキスト | 依頼の原文 |
| BadOutputLog | 複数行テキスト | 問題があった出力の抜粋 |
| FeedbackLog | 複数行テキスト | 指摘の原文 |
| ExpectedBehavior | 複数行テキスト | 期待する振る舞い |
| TargetLayer | 選択肢 | 未分類（既定）/ Linterスクリプト / SKILL.md定常ルール / 場面別ノウハウ / 見送り |
| ResolutionNote | 複数行テキスト | 登録先ノウハウ ID・反映内容 |
| ResolvedDate | 日付のみ | 反映日 |

### AI運用ノウハウ（承認済みルール）

| 内部名 | 種類 | 選択肢・内容 |
|---|---|---|
| Title | 1行テキスト（既定） | ノウハウ名 |
| ApprovalStatus | 選択肢 | 下書き（既定）/ 承認済み / 廃止 |
| SceneTag | 選択肢 | 全般 / 社外メール / 日程調整 / 社内チャット |
| RuleLayer | 選択肢 | Linterスクリプト / 定常ルール / 場面別ノウハウ |
| RuleBody | 複数行テキスト | 具体的な決まり・判断基準 |
| Reason | 複数行テキスト | どんな失敗からこの決まりにしたか |
| SourceLogIds | 1行テキスト | 元の AI改善ログ ID（例：`1,3`） |
| ApprovedDate | 日付のみ | 承認日 |

## siteId と listId の取得

1. リストの URL（末尾の `/AllItems.aspx` より前）を Copilot チャット（Work IQ オン）に貼り、「このリストにテストとして1件追加して」と頼む。
2. 確認カードに表示される siteId と listId を控え、「キャンセル」を押す。
3. 控えた ID で、SKILL.md 内の `<<AI改善ログの listId>>` などを置き換える。

## ZIP の作成と登録

```bash
./build.sh   # dist/{スキル名}.zip を作る
```

1. Copilot の「プラグイン」→「チャット」タブ→「新しいエージェント」横の下向き矢印→「スキルのアップロード」から、3つの ZIP を登録する。
2. 更新するときは、古いスキルを「…」→「削除」で消してから新しい ZIP を上げる（同じ名前でも上書きされず2つ並ぶ）。

前提：Microsoft 365 Copilot ライセンスと Work IQ がオンであること。画面とツールはテナントの設定によって異なる。

## Linter のテスト

```bash
python3 -m unittest discover -s tests
```
