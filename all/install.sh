#!/usr/bin/env bash
# 安装一个 dm-reply 插件（owner / fans / all 三份都一样用法）。
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DSH_HOME_DIR="${DSH_HOME:-$HOME/.dsh}"
PROFILE="${DSH_PROFILE:-web}"
PKG_NAME="$(python3 -c "import json,sys;print(json.load(open('$SRC_DIR/package.json'))['name'])" 2>/dev/null || basename "$SRC_DIR")"
DEST="$DSH_HOME_DIR/local-plugins/$PKG_NAME"
PATCH="$DSH_HOME_DIR/profiles/$PROFILE/cordis.patch.yml"

echo "包名     = $PKG_NAME"
echo "DSH_HOME = $DSH_HOME_DIR"
echo "profile  = $PROFILE"

if [ ! -d "$DSH_HOME_DIR" ]; then
  echo "找不到 $DSH_HOME_DIR —— 先把 DSH 跑起来，或者 export DSH_HOME=/你的/.dsh" >&2
  exit 1
fi

mkdir -p "$(dirname "$DEST")"
if [ "$SRC_DIR" != "$DEST" ]; then
  rm -rf "$DEST"
  mkdir -p "$DEST"
  cp -r "$SRC_DIR"/. "$DEST"/
  rm -rf "$DEST/.git"
fi
echo "已复制到 $DEST"

mkdir -p "$DSH_HOME_DIR/dm-reply"
if [ ! -f "$DSH_HOME_DIR/dm-reply/config.json" ]; then
  cp "$SRC_DIR/config.example.json" "$DSH_HOME_DIR/dm-reply/config.json"
  echo "已生成配置：$DSH_HOME_DIR/dm-reply/config.json（记得填 ownerUid / persona）"
fi

if [ -f "$PATCH" ]; then
  if grep -q "$PKG_NAME" "$PATCH"; then
    echo "cordis.patch.yml 里已经有 $PKG_NAME，跳过"
  else
    cat >> "$PATCH" <<EOF

# $PKG_NAME
- insert:
    - id: $PKG_NAME
      name: $DEST/index.mjs
EOF
    echo "已登记到 $PATCH"
  fi
else
  echo "没找到 $PATCH —— 手动把下面这段加到你的 cordis.patch.yml："
  echo
  echo "- insert:"
  echo "    - id: $PKG_NAME"
  echo "      name: $DEST/index.mjs"
fi

cat <<EOF

接下来：
  1) 改 $DSH_HOME_DIR/dm-reply/config.json（ownerUid、人设、限流）
  2) 准备 B 站凭证：$DSH_HOME_DIR/bili-duty/bili_credential.json 或 BILI_SESSDATA / BILI_JCT
  3) 干跑一轮确认：DMR_DRY=1 node "$DEST/core.mjs"
  4) 重启一次 DSH

日志：$DSH_HOME_DIR/dm-reply/<scope>/watch.log
EOF
