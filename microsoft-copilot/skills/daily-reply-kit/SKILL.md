---
name: daily-reply-kit
description: 業務のメモや依頼から、社外メール・日程調整メール・社内チャットの文面を作る。「このメモから日程調整メールを作って」「お礼メールを書いて」「社内チャットに投げる文を作って」「返信文を作って」と言われたときに使う。出力前に同梱の Linter（scripts/lint_reply.py）で検査し、PASS した完成版だけを出す。
---

# daily-reply-kit

## 1. 定常ルール（すべての場面で守る）

- **完成版を1案だけ**出す。前置き・解説・「調整ポイント」などの見出しは付けない。
  理由：毎回の解説や複数案は読み飛ばす手間になるため。
  例外：利用者が「3パターン」「比較案」など複数案を明示したときは、その数だけ出す。
- 入力メモにない事実・期限・URL・担当者名を**推測で補わない**。不足は文面の後に「確認事項」として1〜3行で書く。
  理由：もっともらしい誤情報は、送信後に取り返しがつかないため。

## 2. Work IQ の参照制限

参照してよいのは、利用者の入力・このチャットで添付されたファイル・下記の AI運用ノウハウ だけ。

- **AI改善ログ リストは参照しない**（失敗の生ログが混じっており、業務の回答に使うと誤りが混入するため）。
- AI運用ノウハウ リストは、**ApprovalStatus＝承認済み**かつ **SceneTag＝全般 または今回の場面**の行だけを読み、RuleBody に従う。下書き・廃止の行は使わない。
  - siteId：`imhds-my.sharepoint.com,97c798f0-4789-4b8a-bd7a-d7ffdf4bb073,726e3376-7d60-4299-a692-d28b72e3bfbf`
  - listId：`62eb646f-6a23-4d9b-9ee8-8cc999397eff`

## 3. 場面別の読み分け

依頼から場面を1つ決め、該当する references だけを読む。

| 場面 | SceneTag | 読むファイル | Linter の mode |
|---|---|---|---|
| 社外の相手へのメール（お礼・依頼・報告など） | 社外メール | `references/external_email.md` | `external_email` |
| 候補日を出す・日程を確定する連絡 | 日程調整 | `references/external_email.md` と `references/scheduling.md` | `scheduling` |
| Teams など社内向けのチャット | 社内チャット | `references/internal_chat.md` | `internal_chat` |

社外への日程調整は「日程調整」として扱う。

## 4. 出力前の Linter（必ず実行）

文面ができたら、出力する前に必ず実行する。

```bash
python scripts/lint_reply.py --mode {mode} --file draft.txt
```

- 年が書かれていない日付は `--year`（既定は今年）で曜日を検算する。年をまたぐ可能性があり基準年が分からないときは、推測せず「確認事項」に書く。
- 利用者が複数案を明示したときだけ `--allow-multi` を付ける。
- 出力は JSON。`status` が `FAIL` なら、`errors` の各 `message` に従ってすべて直し、もう一度実行する。
- **PASS になった文面だけ**を利用者に出す。Linter の結果や修正の経緯は出さない。
- 日付と曜日は頭で計算せず、Linter の結果に従う。
