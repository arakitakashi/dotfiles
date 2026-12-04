"""daily-reply-kit/scripts/lint_reply.py の CLI をブラックボックスでテストする。

実行: python3 -m unittest discover -s tests
"""

import json
import subprocess
import sys
import unittest
from pathlib import Path

SCRIPT = (
    Path(__file__).resolve().parent.parent
    / "skills"
    / "daily-reply-kit"
    / "scripts"
    / "lint_reply.py"
)


def run(text: str, *args: str) -> tuple[int, dict]:
    proc = subprocess.run(
        [sys.executable, "-I", str(SCRIPT), *args],
        input=text,
        capture_output=True,
        text=True,
        check=False,
    )
    return proc.returncode, json.loads(proc.stdout)


def rules(result: dict) -> list[str]:
    return [e["rule"] for e in result["errors"]]


class TestSingleDraft(unittest.TestCase):
    def test_multiple_drafts_fail(self) -> None:
        text = "【案1】\nお世話になっております。\n【案2】\nいつもありがとうございます。\n"
        code, res = run(text, "--mode", "external_email")
        self.assertEqual(code, 1)
        self.assertIn("single-draft-only", rules(res))

    def test_allow_multi_passes(self) -> None:
        text = "【案1】\nお世話になっております。\n【案2】\nいつもありがとうございます。\n"
        code, res = run(text, "--mode", "external_email", "--allow-multi")
        self.assertEqual(code, 0)
        self.assertEqual(res["status"], "PASS")


class TestCommentary(unittest.TestCase):
    def test_commentary_heading_fails(self) -> None:
        text = "佐藤様\n\n本文です。\n\n■調整ポイント\n・丁寧にしました\n"
        _, res = run(text, "--mode", "external_email")
        self.assertIn("no-commentary", rules(res))

    def test_word_in_body_is_ok(self) -> None:
        text = "佐藤様\n\n変更方針について打ち合わせさせてください。\n"
        _, res = run(text, "--mode", "external_email")
        self.assertNotIn("no-commentary", rules(res))


class TestHonorific(unittest.TestCase):
    def test_title_only_addressee_fails(self) -> None:
        text = "株式会社ABC\n佐藤部長\n\nお世話になっております。\n"
        _, res = run(text, "--mode", "external_email")
        self.assertIn("honorific-sama-required", rules(res))

    def test_sama_passes(self) -> None:
        text = "株式会社ABC\n営業部長 佐藤様\n\nお世話になっております。\n"
        code, res = run(text, "--mode", "external_email")
        self.assertEqual(code, 0, res)

    def test_title_in_body_is_ok(self) -> None:
        text = "佐藤様\n\n本件は弊社の部長にも共有いたします。\n"
        _, res = run(text, "--mode", "external_email")
        self.assertNotIn("honorific-sama-required", rules(res))

    def test_not_checked_in_internal_chat(self) -> None:
        _, res = run("佐藤部長\n確認お願いします。\n", "--mode", "internal_chat")
        self.assertNotIn("honorific-sama-required", rules(res))


class TestEmoji(unittest.TestCase):
    def test_emoji_in_internal_chat_fails(self) -> None:
        _, res = run("確認お願いします🙏\n", "--mode", "internal_chat")
        self.assertIn("no-emoji-in-internal-chat", rules(res))

    def test_plain_internal_chat_passes(self) -> None:
        code, _ = run("確認お願いします。\n", "--mode", "internal_chat")
        self.assertEqual(code, 0)


class TestScheduling(unittest.TestCase):
    def test_weekday_mismatch(self) -> None:
        # 2026-11-25 は水曜
        _, res = run("・2026年11月25日（木）10:00〜\n", "--mode", "scheduling")
        self.assertIn("weekday-mismatch", rules(res))
        self.assertIn("水", res["errors"][0]["message"])

    def test_weekday_required(self) -> None:
        _, res = run("・2026年11月26日 14:00〜\n", "--mode", "scheduling")
        self.assertIn("weekday-required", rules(res))

    def test_invalid_date(self) -> None:
        _, res = run("・2026年2月30日（月）\n", "--mode", "scheduling")
        self.assertIn("invalid-date", rules(res))

    def test_default_year_from_option(self) -> None:
        # 2027-01-08 は金曜
        code, res = run("・1月8日（金）10:00〜\n", "--mode", "scheduling", "--year", "2027")
        self.assertEqual(code, 0, res)

    def test_weekday_with_youbi_suffix(self) -> None:
        code, res = run("・2026年11月25日（水曜日）\n", "--mode", "scheduling")
        self.assertEqual(code, 0, res)

    def test_slash_date_requires_unified_format(self) -> None:
        _, res = run("・11/25（水）10:00〜\n", "--mode", "scheduling", "--year", "2026")
        self.assertIn("date-format", rules(res))

    def test_url_is_not_a_date(self) -> None:
        text = "・2026年11月25日（水）\nhttps://example.com/12/3\n"
        code, res = run(text, "--mode", "scheduling")
        self.assertEqual(code, 0, res)

    def test_mismatch_checked_in_other_modes(self) -> None:
        _, res = run("佐藤様\n\n2026年11月25日（木）に伺います。\n", "--mode", "external_email")
        self.assertIn("weekday-mismatch", rules(res))

    def test_valid_scheduling_passes(self) -> None:
        text = (
            "株式会社ABC\n佐藤様\n\n候補日をお送りします。\n"
            "・2026年11月25日（水）10:00〜11:00\n"
            "・2026年11月26日（木）14:00〜15:00\n"
            "会議URLは日程確定後にお送りいたします。\n"
        )
        code, res = run(text, "--mode", "scheduling")
        self.assertEqual(code, 0, res)
        self.assertEqual(res["errors"], [])


class TestCli(unittest.TestCase):
    def test_reads_file(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "draft.txt"
            p.write_text("確認お願いします😀\n", encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, "-I", str(SCRIPT), "--mode", "internal_chat", "--file", str(p)],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("no-emoji-in-internal-chat", proc.stdout)

    def test_error_has_line_number(self) -> None:
        _, res = run("1行目\n確認😀\n", "--mode", "internal_chat")
        self.assertEqual(res["errors"][0]["line"], 2)


if __name__ == "__main__":
    unittest.main()
