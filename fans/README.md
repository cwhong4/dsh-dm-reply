# 只回粉丝（fans）

> 关注了你的人发私信、在评论区 @ 你，都会回一句；没关注的路人，不理。

适合：B 站有粉丝、想维持「会回人」的感觉，又不想被陌生人刷。

## 它干什么

- 每 20 秒查私信、每 60 秒查 @（纯 HTTP，0 token）
- 私信来自**粉丝列表里的人** → 叫一次模型写一句 → 私信发回
- 粉丝在视频评论区 @ 你 → 先看那条视频和评论区（标题、UP、时长、热评前 8 条），再写一条评论回过去
- 没关注你的人：跳过，日志记一行「不在回复范围」
- 你指定的 `ownerUid`（自己 / 主人）永远算在内，哪怕他没关注你
- 粉丝列表缓存 10 分钟，不会每轮都去拉；广告、官方号直接跳过

第一次运行只建立基线。同一条失败 3 次放手。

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
| 轮询 + 拉粉丝列表 | **¥0** |
| 每回一句 | 约 **¥0.012**（实测 22 次共 ¥0.2672） |
| 粉丝 100 人、一天来 5 条 | 约 **¥0.06** |
| 一天回 30 条（撞到每小时上限） | 约 **¥0.36/小时**，一天理论最高 ¥8.6，实际远低于此 |
| 没人发消息 | **¥0** |

单价按 deepseek-flash 高峰价：输入未命中 ¥2/百万、命中 ¥0.04/百万、输出 ¥8/百万；每次约 1.2 万 token。

限流默认每分钟 4 条、每小时 30 条 —— 这是**钱的闸门**，也是防被刷的闸门。粉丝量大就调小 `perHour`。

## 装

```bash
git clone https://github.com/cwhong4/dsh-dm-reply.git
cd dsh-dm-reply/fans
./install.sh
```

改 `~/.dsh/dm-reply/config.json`：

```json
{
  "scope": "fans",
  "ownerUid": 123456789,
  "ownerName": "主人",
  "selfName": "我",
  "selfAccount": "B站账号「xxx」",
  "persona": "话短，直来直去；不装客服，不用「您」，不卖萌。",
  "perMinute": 4,
  "perHour": 30
}
```

- `ownerUid`：选填，填了这个人永远放行
- 粉丝判断走 `x/relation/fans`，账号要能读自己的粉丝列表（正常登录状态就行）

凭证：`~/.dsh/bili-duty/bili_credential.json`，或环境变量 `BILI_SESSDATA` / `BILI_JCT` / `DEDEUSERID`。

重启 DSH 后自动起来；也可以先干跑：

```bash
DMR_DRY=1 node ~/.dsh/local-plugins/dsh-dm-reply-fans/core.mjs
```

## 控制

- `~/.dsh/dm-reply/fans/control.json`：`{"paused": true}` 暂停；`{"perMinute": 1, "perHour": 5}` 收紧限流
- 日志：`~/.dsh/dm-reply/fans/watch.log`
- 状态/花费：`~/.dsh/dm-reply/fans/status.json`

## 注意

- **别和 owner / all 同时装**（同一账号会重复回）
- 粉丝列表只翻前 20 页（1000 人）；更大的号，超出的人会被当成「不在范围」
- 对陌生人说话有内置分寸：不透露私事、不给联系方式、不谈钱和合作
- B 站私信有风控，别把限流调大

## License

MIT
