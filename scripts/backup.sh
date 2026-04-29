#!/usr/bin/env bash
# trading-signal-watcher GitHubバックアップスクリプト
# データベース（data/*.sqlite）を別ブランチ "backup" に force-add してpushする。

set -euo pipefail

cd "$(dirname "$0")/.."

TIMESTAMP=$(date +"%Y%m%d-%H%M%S")
BRANCH="backup"
WT="$(mktemp -d -t tsw-backup-XXXXXX)"

cleanup() {
  if [ -d "$WT/.git" ] || [ -e "$WT/.git" ]; then
    git worktree remove --force "$WT" 2>/dev/null || rm -rf "$WT"
  else
    rm -rf "$WT"
  fi
}
trap cleanup EXIT

# リモートにbackupブランチが無ければorphanで作成
if ! git ls-remote --heads origin "$BRANCH" | grep -q "$BRANCH"; then
  echo "==> Creating orphan backup branch on remote"
  TMP_WT="$(mktemp -d -t tsw-backup-init-XXXXXX)"
  git worktree add --detach "$TMP_WT"
  (
    cd "$TMP_WT"
    git checkout --orphan "$BRANCH"
    git rm -rf . 2>/dev/null || true
    cat > README.md <<EOF
# trading-signal-watcher backups

このブランチは ${BRANCH} 用です。data/ 配下のSQLiteファイルを定期的にforce-addしてpushしています。
PC移行時はこのブランチをチェックアウトして data/ をmainブランチへコピーしてください。
EOF
    git add README.md
    git commit -m "init backup branch"
    git push -u origin "$BRANCH"
  )
  git worktree remove --force "$TMP_WT" 2>/dev/null || rm -rf "$TMP_WT"
fi

# バックアップ用ワークツリー追加
git fetch origin "$BRANCH"
git worktree add "$WT" "$BRANCH"

# data/ をワークツリーへコピー（gitignoreされていてもコピー対象）
mkdir -p "$WT/data"
if [ -d data ]; then
  cp -Rf data/. "$WT/data/" 2>/dev/null || true
fi

cd "$WT"
git add -Af data/

if git diff --cached --quiet; then
  echo "==> No changes to backup"
  exit 0
fi

git commit -m "backup $TIMESTAMP"
git push origin "$BRANCH"

echo "==> Backup completed: $TIMESTAMP"
