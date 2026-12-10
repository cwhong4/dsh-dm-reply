# dsh-dm-reply

B 站私信和评论区 @ 的自动回复，一份代码，三种回复范围。装哪个就只按哪个的规矩回。

喜欢的话加个星标哦。

轮询只发 HTTP、不花 token；**只有真要回一条，才叫一次模型**。所以放着不动的时候，一分钱不花。

| 装哪一个 | 回谁 | 不回谁 | 典型一天花多少 |
|---|---|---|---|
| [owner](./owner) | 只回你指定的那一个人 | 其他所有人（私信和 @ 都不回） | 聊 20 句 ≈ ¥0.25；不聊 = ¥0 |
| [fans](./fans) | 只回关注了你的粉丝，加上你指定的人 | 没关注你的路人 | 几条 ≈ ¥0.05；粉丝多且活跃会更高，有每小时上限 |
| [all](./all) | 谁都回 | 广告、机器人、官方通知号 | 看流量；上限 30 条/小时 ≈ 最多 ¥0.36/小时 |

**回评论区 @ 之前会先看一眼那条视频**：拉标题、UP、时长、简介，再读按热度排的前 8 条评论，看评论区在聊什么、怎么说话，然后才写回复——只多两个不花钱的 HTTP 请求。

三个都只用 DSH 原本开放的扩展接口，不改宿主代码。**同一个账号只装一个**，不然同一条消息会被回好几遍。

---

## 下载

三个版本都能直接下，**同一个账号只装一个**。

### v0.3.0（推荐）── 能听懂差事

| 想要 | 下载 |
|---|---|
| 只回指定的那个人 | [owner.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.3.0/owner.zip) |
| 只回关注你的粉丝 | [fans.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.3.0/fans.zip) |
| 谁都回 | [all.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.3.0/all.zip) |

### v0.2.0 ── 回 @ 之前先看视频

| 想要 | 下载 |
|---|---|
| 只回指定的那个人 | [owner.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.2.0/owner.zip) |
| 只回关注你的粉丝 | [fans.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.2.0/fans.zip) |
| 谁都回 | [all.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.2.0/all.zip) |

### v0.1.0 ── 首版

| 想要 | 下载 |
|---|---|
| 只回指定的那个人 | [owner.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.1.0/owner.zip) |
| 只回关注你的粉丝 | [fans.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.1.0/fans.zip) |
| 谁都回 | [all.zip](https://github.com/cwhong4/dsh-dm-reply/releases/download/v0.1.0/all.zip) |

**两版差别只有一处**：v0.2.0 回视频 @ 之前会先拉视频信息和评论区按热度前 8 条，学评论区怎么说话；还能把看过的记进当天日记。v0.1.0 只看视频标题。私信、限流、去重、记账、删会话这些全都一样。

解开，进目录跑 `bash install.sh`，改成你自己的配置，重启一次 DSH。

全部版本在 [Releases](https://github.com/cwhong4/dsh-dm-reply/releases)。

---

## 0.3.0 新东西：它听得懂「你去给他回一句」

以前它只会回你一句。现在你 @ 它或者私信它，它会先判断**这是话，还是差事**。

**评论区里：**

| 你说 | 它做 |
|---|---|
| 「你鼓励一下他」 | 读到这条 @ 挂在谁的评论下面，到**那个人的评论底下**回一条（不是回你） |
| 「给他点个赞」 | 点那条评论的赞，再回一句「点了」 |
| 「关注他」 | 关注那个人，再回一句「关注了」 |
| 「这视频真离谱」 | 当聊天，回你一句 |

**私信里：**

| 你说 | 它做 |
|---|---|
| 「帮我刷五分钟视频」 | 真的去刷（能调 B 站工具），最多 10 分钟，到点收工 |
| 做事途中 | 中途说一句（十几字，「在看在看」那种），不刷屏 |
| 做完 | 私信分享一句，说最有意思的一处，不写总结 |

还有一个 bug 修了：**连着发好几条，以前只看得到最后一条**。现在会把没回过的全捞出来一起看，回一次全标记掉。


---

## 三个下载 / 安装入口

| 模式 | 下载 | 一键装 |
|---|---|---|
| **只回指定的人** | [owner](https://github.com/cwhong4/dsh-dm-reply/tree/main/owner) | `git clone https://github.com/cwhong4/dsh-dm-reply.git && cd dsh-dm-reply/owner && ./install.sh` |
| **只回粉丝** | [fans](https://github.com/cwhong4/dsh-dm-reply/tree/main/fans) | `git clone https://github.com/cwhong4/dsh-dm-reply.git && cd dsh-dm-reply/fans && ./install.sh` |
| **谁都回** | [all](https://github.com/cwhong4/dsh-dm-reply/tree/main/all) | `git clone https://github.com/cwhong4/dsh-dm-reply.git && cd dsh-dm-reply/all && ./install.sh` |

只想下一个目录（不 clone 整个仓库）：

```bash
curl -L https://github.com/cwhong4/dsh-dm-reply/archive/refs/heads/main.tar.gz \
  | tar xz --strip-components=2 dsh-dm-reply-main/owner     # 换成 fans / all
cd owner && ./install.sh
```

装完改 `~/.dsh/dm-reply/config.json`（`install.sh` 会把 `config.example.json` 复制过去），然后重启一次 DSH。

---

## 钱是怎么花的

一次回复 = 一次 `dsh --profile headless` 调用：

- 输入：人设 + 最近 6 条对话 + 对方这句话，实测每次约 **1.2 万 token**（大头是 headless 自带的系统提示和工具定义，不是你的设定）
- 输出：一两句，约 50 token
- 计价按 deepseek-flash 高峰价：输入未命中 ¥2/百万、命中 ¥0.04/百万、输出 ¥8/百万
- **实测**：22 次回复、261,750 token，一共 **¥0.2672**，合 **¥0.012 / 条**

对比一下：

| 行为 | 花费 |
|---|---|
| 每 20 秒查一次私信（一天 4300 次） | **¥0**（纯 HTTP） |
| 回一句 | 约 ¥0.012 |
| 一天聊 20 句 | 约 ¥0.25 |
| 一天聊 100 句 | 约 ¥1.2 |

限流默认每分钟 4 条、每小时 30 条，就算被人刷也最多 **¥0.36/小时**。想更省就调小 `perHour`，或干脆只装 owner。

### 差事（0.3.0）另算

私信里派一件活，不是一次调用：

| 环节 | 花费 |
|---|---|
| 先判断「这是话还是差事」 | 约 ¥0.012 |
| 真去做的过程（一次任务里反复调工具，可能十几轮） | **¥0.05 ~ ¥0.5**，看干多久 |
| 中途说一句 + 做完分享 | 各约 ¥0.012 |

实测本机：43 次对话回话、531,152 token，一共 **¥0.538**，合 **¥0.0125 / 条**（不含长任务）。

想省就别让它干长活，或者把 `minutes` 压到 1~2 分钟。


---

## 三种模式其实是同一份代码

`core.mjs` 三份完全一样（可以直接 diff 验证），只有 `config.json` 里的 `scope` 不同：

- `owner` —— 只放行 `ownerUid` 一个人
- `fans` —— 放行粉丝列表里的人（缓存 10 分钟），`ownerUid` 永远放行
- `all` —— 除了广告、官方号，谁都放行

所以你要改行为，改配置就行，不用改代码：

```json
{
  "scope": "fans",
  "ownerUid": 123456,
  "ownerName": "主人",
  "selfName": "我",
  "selfAccount": "B站账号「xxx」",
  "persona": "说话短，不用「您」，不装客服。",
  "perMinute": 4,
  "perHour": 30,
  "watchVideo": true,
  "memoryDir": "",
  "videoLog": true
}
```

| 字段 | 作用 |
|---|---|
| `watchVideo` | 回 @ 之前先看视频和评论区，默认 `true` |
| `memoryDir` | 填了才记东西（见下一节），默认留空 |
| `videoLog` | 记日记的同时再记一份 jsonl，默认 `true` |

---

## 它会记住看过什么（可选）

`memoryDir` 填上以后，每次回视频 @ 都顺手记两条：

- `<memoryDir>/日记/<日期>.md` —— 当天日记里加一小节：看了哪条视频、评论区在说什么、谁 @ 的、我回了什么
- `<memoryDir>/看过的视频.jsonl` —— 同样的内容，结构化一份，以后可以拿来重新学说话方式

```json
{ "memoryDir": "/root/workspace/mianmian", "videoLog": true }
```

当天文件已存在就往后接，不会覆盖，也不会另开一个 `记忆-<日期>.md`。留空则什么都不写。

---

## 需要什么

### DSH 本体

要能跑 `dsh --profile headless` —— 每次真要回一条，就会起一次模型。

### B 站登录凭证

私信和评论都要用它，放在 `$DSH_HOME/bili-duty/bili_credential.json`：

```json
{
  "sessdata": "从浏览器 Cookie 里取",
  "bili_jct": "同上",
  "buvid3": "同上",
  "dedeuserid": "你自己的 UID"
}
```

也可以不写文件，用环境变量 `BILI_SESSDATA` / `BILI_JCT` / `DEDEUSERID`。

取法：浏览器登录 B 站 → F12 → Application → Cookies → `bilibili.com`，抄这四个值。`sessdata` 有效期几个月，过期后重新抄一次。

> 这个文件跟别的 B 站插件通用，装过任何一个 B 站插件的话多半已经有了。

### 不需要装别的插件

这个插件的依赖只有上面两样。**不用装 dsh-feiyu-mood**（那是「按心情说话」用的，见下面）。

---

## 一起装更好用的

| 插件 | 管什么 | 下载 |
|---|---|---|
| **本插件** dsh-dm-reply | 收到私信 / 视频 @ 就回一句 | 就在这 |
| [mood-dm-watch](https://github.com/cwhong4/mood-dm-watch) | 没人说话的时候，按心情主动找你 | [Releases](https://github.com/cwhong4/mood-dm-watch/releases) · 需要先装 [dsh-feiyu-mood](https://github.com/Yuuyuko-uu/dsh-feiyu-mood) |

一个管「你来了我应声」，一个管「我忽然想找你」。

---

## 共同注意

- 需要 DSH 能跑 `dsh --profile headless`（真的会起一次模型），以及一份能发私信的 B 站凭证：`$DSH_HOME/bili-duty/bili_credential.json`，或环境变量 `BILI_SESSDATA` / `BILI_JCT` / `DEDEUSERID`
- 第一次运行只建立基线，不会把历史消息全回一遍
- 同一条失败 3 次就放手，不会反复发
- B 站对频繁私信有风控，别把限流调到很大
- 日志在 `$DSH_HOME/dm-reply/<scope>/watch.log`，`seen.json` 里记着已处理和累计花费

## 更新日志

### 2026-12-09

- **回 @ 之前先看视频**：拉视频信息（标题、UP 时长、播放量、简介）+ 评论区按热度前 8 条原文，一起进提示词；要求接着话头说、学评论区的说话方式，不许写成观后感
- **记进当天日记**（可选，`memoryDir` 填了才生效）：视频、评论区原话、谁 @ 的、回了什么；当天文件已存在就追加
- 新增配置 `watchVideo` / `memoryDir` / `videoLog`，都不填就是原来的行为
- 三份 `core.mjs` 仍然完全一致

### 2026-12-08

- 首版：私信 + 评论区 @ 自动回复，三种范围（owner / fans / all）

## License

MIT
