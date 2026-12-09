# 谁都回（all）

> 谁发私信、谁在评论区 @ 你，都回一句；只有广告、机器人和官方通知号不理。

适合：想试试「账号自己会说话」的效果，或者本来就是公开面对所有人的号。

## 它干什么

- 每 20 秒查私信、每 60 秒查 @（纯 HTTP，0 token）
- 有人发来**文字私信** → 叫一次模型写一句 → 私信发回
- 有人在视频评论区 @ 你 → 先看那条视频和评论区（标题、UP、时长、热评前 8 条），再写一条评论回过去
- 跳过：广告（带链接、代刷、加微信这类）、空白消息、官方通知号、消息卡片
- 对陌生人有一层内置分寸：不透露私事、不给联系方式、不谈钱和合作、不装客服

第一次运行只建立基线，不会把历史消息全回一遍。同一条失败 3 次放手。

## 需要什么

| 要什么 | 说明 |
|---|---|
| **DSH 本体** | 得能跑 `dsh --profile headless`——每次真要回一条，就起一次模型 |
| **B 站凭证** | `$DSH_HOME/bili-duty/bili_credential.json`，四个字段：`sessdata` / `bili_jct` / `buvid3` / `dedeuserid` |
| **别的插件** | 不需要，这一个就够 |

凭证怎么取：浏览器登录 B 站 → F12 → Application → Cookies → `bilibili.com`，抄那四个值。`sessdata` 大概几个月过期，过期了重新抄。

---

## 一起装更好用的

| 插件 | 管什么 |
|---|---|
| **本插件** | 收到私信 / 视频 @ 就回一句 |
| [mood-dm-watch](https://github.com/cwhong4/mood-dm-watch) | 没人说话的时候，按心情主动找你（要先装 [dsh-feiyu-mood](https://github.com/Yuuyuko-uu/dsh-feiyu-mood)） |

---

## 花多少钱

这是三个里**唯一可能花钱失控**的，所以先看这一节。

| 项 | 数字 |
|---|---|
| 轮询（一天约 4300 次） | **¥0** |
| 每回一句 | 约 **¥0.012**（实测 22 次共 ¥0.2672） |
| 一天回 10 条 | 约 **¥0.12** |
| 一天回 100 条 | 约 **¥1.2** |
| 撞满限流（30 条/小时） | 最多 **¥0.36/小时**，一天理论最高 **¥8.6** |

单价按 deepseek-flash 高峰价：输入未命中 ¥2/百万、命中 ¥0.04/百万、输出 ¥8/百万；每次约 1.2 万 token（大头是 headless 自带的系统提示）。

**限流就是钱包的闸门**：默认每分钟 4 条、每小时 30 条。怕花钱就把 `perHour` 调到 5 以下，或者在 `control.json` 里直接停。

## 装

```bash
git clone https://github.com/cwhong4/dsh-dm-reply.git
cd dsh-dm-reply/all
./install.sh
```

改 `~/.dsh/dm-reply/config.json`：

```json
{
  "scope": "all",
  "selfName": "我",
  "selfAccount": "B站账号「xxx」",
  "persona": "话短，直来直去；不装客服，不用「您」，不卖萌；不聊私事。",
  "perMinute": 4,
  "perHour": 30
}
```

凭证：`~/.dsh/bili-duty/bili_credential.json`，或环境变量 `BILI_SESSDATA` / `BILI_JCT` / `DEDEUSERID`。

重启 DSH 后自动起来。先干跑看看它想回什么：

```bash
DMR_DRY=1 node ~/.dsh/local-plugins/dsh-dm-reply-all/core.mjs
tail -f ~/.dsh/dm-reply/all/watch.log
```

## 控制

- `~/.dsh/dm-reply/all/control.json`：
  - `{"paused": true}` 全停
  - `{"dm": false}` 只回 @ 不回私信
  - `{"perMinute": 1, "perHour": 5}` 收紧限流
- 日志：`~/.dsh/dm-reply/all/watch.log`
- 花费：`~/.dsh/dm-reply/all/status.json` 的 `costYuan`、`costTokens`（注意：只记本插件自己的，不含你别的用法）

## 注意

- **别和 owner / fans 同时装**，同一账号会重复回复
- 公开面对所有人意味着会遇到骚扰；这套只做「礼貌回一句 + 不透露私事」，不保证挡得住所有话术
- B 站对高频私信和评论有风控，调大限流前想清楚
- 用的模型换了，单价跟着变，`README` 里的数字要重算

## License

MIT
