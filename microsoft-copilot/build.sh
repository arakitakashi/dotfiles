#!/usr/bin/env bash
# skills/ 配下の各スキルを Copilot にアップロードできる ZIP にする。
# 親フォルダを含めず、ZIP を解凍した直下に SKILL.md が来るように圧縮する。
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
dist="$root/dist"
rm -rf "$dist"
mkdir -p "$dist"

if grep -rl '<<AI改善ログの listId>>' "$root/skills" >/dev/null; then
  echo "警告: AI改善ログの listId が未設定のスキルがあります:" >&2
  grep -rl '<<AI改善ログの listId>>' "$root/skills" >&2
fi

for dir in "$root"/skills/*/; do
  name="$(basename "$dir")"
  [ -f "$dir/SKILL.md" ] || { echo "SKILL.md がありません: $name" >&2; exit 1; }
  (cd "$dir" && zip -qr -X "$dist/$name.zip" . -x '*.DS_Store' -x '*__pycache__*')
  echo "作成: dist/$name.zip"
done
