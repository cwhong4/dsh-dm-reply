# 只回指定的人（owner）

> B 站上只有**一个人**的私信和 @ 会被回；其他人发什么都不理。

适合：账号基本只跟一个人说话（主人 / 对象 / 自己小号），不想应付陌生人。

## 它干什么

- 每 20 秒看一次私信，每 60 秒看一次 @（都是纯 HTTP，不花 token）
- 发现**你指定的那个人**发来新消息 → 叫一次 `dsh --profile headless` 写一句 → 用私信发回去
- 那个人的视频评论区 @ 你 → 先看那条视频和评论区（标题、UP、时长、热评前 8 条），再写一条评论回过去
- 其他人：看一眼就跳过，日志里记一行「不在回复范围」，**不花一分钱**
- 广告、机器人、官方通知号：直接跳过

第一次运行只建立基线，不会把历史消息全回一遍。同一条失败 3 次就放手。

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

| 项 | 数字 |
|---|---|
| 轮询（一天约 4300 次） | **¥0** |
| 每回一句 | 约 **¥0.012**（实测 22 次共 ¥0.2672） |
| 一天聊 20 句 | 约 **¥0.25** |
| 一天聊 100 句 | 约 **¥1.2** |
| 一条消息都不来 | **¥0** |

单价按 deepseek-flash 高峰价：输入未命中 ¥2/百万、命中 ¥0.04/百万、输出 ¥8/百万。每次调用约 1.2 万 token，大头是 headless 自带的系统提示，不是你的设定。

限流默认每分钟 4 条、每小时 30 条，最多 **¥0.36/小时**。

## 装

```bash
git clone https://github.com/cwhong4/dsh-dm-reply.git
cd dsh-dm-reply/owner
./install.sh
```

然后改 `~/.dsh/dm-reply/config.json`：

```json
{
  "scope": "owner",
  "ownerUid": 123456789,
  "ownerName": "主人",
  "selfName": "我",
  "selfAccount": "B站账号「xxx」",
  "personaFiles": ["/path/to/说话方式.md", "/path/to/事实.md"]
}
```

- `ownerUid`：**必填**，那个人的 UID（空间页地址里那串数字）
- `personaFiles`：可选，按顺序读进来拼成人设；不填就用 `persona` 字段里的文字，再没有就用中性默认

凭证：放到 `~/.dsh/bili-duty/bili_credential.json`，或者设环境变量 `BILI_SESSDATA` / `BILI_JCT` / `DEDEUSERID`。

重启一次 DSH，插件自己起来。不想重启可以先手动跑：

```bash
DMR_DRY=1 node ~/.dsh/local-plugins/dsh-dm-reply-owner/core.mjs   # 干跑，不发
```

## 干跑 / 暂停

- `DMR_DRY=1`：只写日志，不真发
- `~/.dsh/dm-reply/owner/control.json` 写 `{"paused": true}` 暂停，`{"dm": false}` 只回 @ 不回私信
- `control.json` 里还能临时改限流：`{"perMinute": 1, "perHour": 5}`

## 日志

```bash
tail -f ~/.dsh/dm-reply/owner/watch.log
```

`~/.dsh/dm-reply/owner/status.json` 里能看到已回几条、累计 token 和 `costYuan`。

## 注意

- **同一个 B 站账号别同时装 owner / fans / all**，会重复回复同一条消息
- 需要 `dsh` 命令可用（找不到时设 `DSH_BIN`）；headless 用哪个模型由你的 DSH 配置决定，换贵模型单价会变
- B 站对频繁私信有风控，别把限流放大

## License

MIT
