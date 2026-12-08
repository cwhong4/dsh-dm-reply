# dsh-dm-reply

B 站私信和评论区 @ 的自动回复，一份代码，三种回复范围。装哪个就只按哪个的规矩回。

喜欢的话加个星标哦。

轮询只发 HTTP、不花 token；**只有真要回一条，才叫一次模型**。所以放着不动的时候，一分钱不花。

| 装哪一个 | 回谁 | 不回谁 | 典型一天花多少 |
|---|---|---|---|
| [owner](./owner) | 只回你指定的那一个人 | 其他所有人（私信和 @ 都不回） | 聊 20 句 ≈ ¥0.25；不聊 = ¥0 |
| [fans](./fans) | 只回关注了你的粉丝，加上你指定的人 | 没关注你的路人 | 几条 ≈ ¥0.05；粉丝多且活跃会更高，有每小时上限 |
| [all](./all) | 谁都回 | 广告、机器人、官方通知号 | 看流量；上限 30 条/小时 ≈ 最多 ¥0.36/小时 |

三个都只用 DSH 原本开放的扩展接口，不改宿主代码。**同一个账号只装一个**，不然同一条消息会被回好几遍。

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
  "perHour": 30
}
```

---

## 共同注意

- 需要 DSH 能跑 `dsh --profile headless`（真的会起一次模型），以及一份能发私信的 B 站凭证：`$DSH_HOME/bili-duty/bili_credential.json`，或环境变量 `BILI_SESSDATA` / `BILI_JCT` / `DEDEUSERID`
- 第一次运行只建立基线，不会把历史消息全回一遍
- 同一条失败 3 次就放手，不会反复发
- B 站对频繁私信有风控，别把限流调到很大
- 日志在 `$DSH_HOME/dm-reply/<scope>/watch.log`，`seen.json` 里记着已处理和累计花费

## License

MIT
