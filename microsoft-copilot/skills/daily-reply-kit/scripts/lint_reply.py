#!/usr/bin/env python3
"""メール・チャット文面の機械的チェック（標準ライブラリのみ）。

使い方:
    python lint_reply.py --mode scheduling --file draft.txt
    python lint_reply.py --mode internal_chat < draft.txt

オプション:
    --mode         external_email | scheduling | internal_chat（必須）
    --year         年の書かれていない日付に使う基準年（既定: 今年）
    --allow-multi  利用者が複数案を明示したときだけ付ける
    --file         検査する文面のファイル。省略時は標準入力

出力: {"status": "PASS" | "FAIL", "mode": ..., "errors": [{rule, line, excerpt, message}]}
終了コード: 0 = PASS, 1 = FAIL, 2 = 引数エラー
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path

MODES = ("external_email", "scheduling", "internal_chat")
WEEKDAYS = "月火水木金土日"  # date.weekday() の 0=月 に対応

HEAD = r"^\s*(?:#{1,6}\s*|[【■◆●▼\[＜<]|\*\*)?\s*"
MULTI_DRAFT_RE = re.compile(
    HEAD + r"(?:案\s*[0-9０-９一二三四五]|パターン\s*[0-9０-９A-EＡ-Ｅ]|[A-EＡ-Ｅ]\s*案|第[一二三四五]案)"
)
_COMMENTARY_WORDS = r"(?:調整ポイント|変更のポイント|変更方針|作成意図)"
# 見出し記号付き、または行がその語（＋閉じ記号・コロン）だけのときに見出しとみなす
COMMENTARY_RE = re.compile(
    r"^\s*(?:#{1,6}\s*|[【■◆●▼\[＜<]|\*\*)\s*" + _COMMENTARY_WORDS
    + r"|^\s*" + _COMMENTARY_WORDS + r"\s*[】\]＞>*]*\s*[:：]?\s*$"
)
TITLES = ("部長", "課長", "係長", "社長", "専務", "常務", "室長", "マネージャー")
TITLE_ONLY_RE = re.compile(r"(?:" + "|".join(TITLES) + r")\s*[、，,。]?\s*$")
EMOJI_RE = re.compile(
    "[\U0001f000-\U0001faff☀-➿⬀-⯿️‍]|:[a-z0-9_+-]+:"
)
URL_RE = re.compile(r"https?://\S+")
DATE_RE = re.compile(
    r"(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日"
    r"(?:\s*[（(]\s*([月火水木金土日])(?:曜日?)?\s*[）)])?"
)
SLASH_DATE_RE = re.compile(r"(?<![\d/])(?:\d{4}/)?\d{1,2}/\d{1,2}(?![\d/])")
ADDRESSEE_LINES = 5  # 宛名とみなす先頭の非空行数


def lint(text: str, mode: str, year: int, allow_multi: bool) -> list[dict]:
    errors: list[dict] = []

    def add(rule: str, lineno: int, line: str, message: str) -> None:
        errors.append(
            {"rule": rule, "line": lineno, "excerpt": line.strip()[:80], "message": message}
        )

    lines = text.splitlines()
    multi_hits: list[tuple[int, str]] = []
    nonempty_seen = 0

    for lineno, line in enumerate(lines, start=1):
        if line.strip():
            nonempty_seen += 1

        if MULTI_DRAFT_RE.search(line):
            multi_hits.append((lineno, line))

        if COMMENTARY_RE.search(line):
            add("no-commentary", lineno, line,
                "解説の見出しは出さない。完成した文面だけを出力する")

        if (
            mode in ("external_email", "scheduling")
            and line.strip()
            and nonempty_seen <= ADDRESSEE_LINES
            and TITLE_ONLY_RE.search(line)
        ):
            add("honorific-sama-required", lineno, line,
                "宛名を役職で止めない。「（役職）〇〇様」の形にする")

        if mode == "internal_chat" and EMOJI_RE.search(line):
            add("no-emoji-in-internal-chat", lineno, line,
                "社内チャットでは絵文字を使わない（利用者が明示した場合を除く）")

        body = URL_RE.sub("", line)
        for m in DATE_RE.finditer(body):
            y = int(m.group(1)) if m.group(1) else year
            month, day, wd = int(m.group(2)), int(m.group(3)), m.group(4)
            try:
                date = dt.date(y, month, day)
            except ValueError:
                add("invalid-date", lineno, line, f"{y}年{month}月{day}日は存在しない日付")
                continue
            actual = WEEKDAYS[date.weekday()]
            if wd is None:
                if mode == "scheduling":
                    add("weekday-required", lineno, line,
                        f"{month}月{day}日に曜日がない。{y}年なら（{actual}）")
            elif wd != actual:
                add("weekday-mismatch", lineno, line,
                    f"{y}年{month}月{day}日は（{actual}）。（{wd}）は誤り")

        if mode == "scheduling" and SLASH_DATE_RE.search(body):
            add("date-format", lineno, line,
                "日付表記を「M月D日（曜）」にそろえる")

    if not allow_multi and len(multi_hits) >= 2:
        lineno, line = multi_hits[1]
        add("single-draft-only", lineno, line,
            "完成版は1案だけ出す。複数案は利用者が明示したときだけ（--allow-multi）")

    errors.sort(key=lambda e: e["line"])
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--mode", required=True, choices=MODES)
    parser.add_argument("--year", type=int, default=dt.date.today().year)
    parser.add_argument("--allow-multi", action="store_true")
    parser.add_argument("--file", type=Path)
    args = parser.parse_args(argv)

    text = args.file.read_text(encoding="utf-8") if args.file else sys.stdin.read()
    errors = lint(text, args.mode, args.year, args.allow_multi)
    result = {"status": "FAIL" if errors else "PASS", "mode": args.mode, "errors": errors}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
