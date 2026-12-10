// dm-reply core —— 看住 B 站私信和 @，按配置的范围决定回不回、回什么。
//
// 三份插件共用这一份核心，区别只在 config.json 的 scope：
//   owner  只回指定的人（ownerUid）
//   fans   只回关注了我的人（粉丝），owner 永远算在内
//   all    谁都回
//
// 省钱的做法（和 dsh-feiyu-mood 那套一样）：
//   · 轮询只发 HTTP，不碰模型，0 token
//   · 只有真的要回一条，才起一次 dsh headless，人设内联进 prompt，不让它读文件、不调工具
//   · 同一条只处理一次；失败最多 3 次就放手
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, appendFileSync, readdirSync, rmSync } from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = process.env.DSH_HOME || join(homedir(), '.dsh')

// ---------- 配置 ----------
const DEFAULTS = {
  scope: 'owner',              // owner | fans | all
  ownerUid: 0,                 // scope=owner 时必填；fans 模式里也永远算“自己人”
  replyDm: true,               // 回私信
  replyAt: true,               // 回评论区 @
  pollMs: Number(process.env.DMR_POLL_MS || 20000),
  dmEveryMs: Number(process.env.DMR_DM_EVERY_MS || 60000),
  maxTries: 3,
  perMinute: 4,                // 限流：每分钟最多几条
  perHour: 30,
  replyCooldownMs: 4000,       // 连回几条时留点人味，别秒回三连
  persona: '',                 // 直接写在这里
  personaFiles: [],            // 或者给几个 md 路径，按顺序拼起来
  selfName: '我',
  selfAccount: '',             // 例：B站账号「xxx」，写进提示词
  ownerName: '主人',           // scope=owner 时怎么称呼这个人
  workspace: '',               // dsh headless 的工作目录，留空=当前目录
  modelNote: '',               // 可选，只写进日志
  watchVideo: true,            // 回 @ 之前先看视频和评论区（多两个免费 HTTP 请求）
  memoryDir: '',               // 留空不写。填了就把看过的东西记进 <memoryDir>/日记/<日期>.md
  videoLog: true,              // memoryDir 填了以后，是否额外记一份 看过的视频.jsonl
  officialMin: 844424930131000 // 官方通知号的 uid 都在这个量级
}

function readJSON(p, d = null) {
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return d }
}
function writeJSON(p, v) {
  try {
    mkdirSync(dirname(p), { recursive: true })
    const tmp = p + '.tmp'
    writeFileSync(tmp, JSON.stringify(v, null, 1))
    renameSync(tmp, p)
  } catch (e) { log('写文件失败 ' + p + '：' + e.message) }
}

const CONF = join(ROOT, 'dm-reply', 'config.json')
const cfg = { ...DEFAULTS, ...readJSON(CONF, {}) }
cfg.scope = ['owner', 'fans', 'all'].includes(cfg.scope) ? cfg.scope : 'owner'

const DIR = join(ROOT, 'dm-reply', cfg.scope)
const STATUS = join(DIR, 'status.json')
const CONTROL = join(DIR, 'control.json')
const SEEN = join(DIR, 'seen.json')
const LOG = join(DIR, 'watch.log')
const CRED_FILE = process.env.DMR_CRED || join(ROOT, 'bili-duty', 'bili_credential.json')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

mkdirSync(DIR, { recursive: true })

function log(...a) {
  const line = `${new Date().toISOString().slice(0, 19).replace('T', ' ')} ${a.join(' ')}`
  try {
    if (existsSync(LOG) && readFileSync(LOG, 'utf8').length > 200_000) writeFileSync(LOG, '')
    appendFileSync(LOG, line + '\n')
  } catch {}
  if (process.env.DMR_DEBUG) console.log(line)
}

// ---------- 凭证 ----------
function cred() {
  const c = readJSON(CRED_FILE, {}) || {}
  const sessdata = c.sessdata || process.env.BILI_SESSDATA || ''
  const csrf = c.bili_jct || process.env.BILI_JCT || ''
  const mid = String(c.dedeuserid || process.env.DEDEUSERID || '')
  if (!sessdata || !csrf) throw new Error('没有 B 站凭证：放 bili_credential.json，或设 BILI_SESSDATA/BILI_JCT')
  return { sessdata, csrf, mid, buvid3: c.buvid3 || process.env.BUVID3 || '', cookie: `SESSDATA=${sessdata}; bili_jct=${csrf}; buvid3=${c.buvid3 || ''}; DedeUserID=${mid}` }
}

function selfUid() {
  try { return Number(cred().mid) || 0 } catch { return 0 }
}

let _devId = ''
function devId() {
  if (_devId) return _devId
  const f = join(DIR, 'devid.txt')
  try { _devId = readFileSync(f, 'utf8').trim() } catch {}
  if (!_devId) {
    _devId = (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).toUpperCase().slice(0, 16)
    try { writeFileSync(f, _devId) } catch {}
  }
  return _devId
}

function apiKey() {
  if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY
  try {
    const y = readFileSync(join(ROOT, '.credentials.yaml'), 'utf8')
    const m = y.match(/^\s*DEEPSEEK_API_KEY:\s*(\S+)/m)
    return m ? m[1] : ''
  } catch { return '' }
}

async function api(url, opts = {}) {
  const c = cred()
  const r = await fetch(url, {
    ...opts,
    headers: { Cookie: c.cookie, 'User-Agent': UA, Referer: 'https://message.bilibili.com/', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(15000),
  })
  const t = await r.text()
  try { return JSON.parse(t) } catch { throw new Error('返回不是 JSON：' + t.slice(0, 120)) }
}

function unwrap(raw) {
  const s = String(raw ?? '')
  try {
    const o = JSON.parse(s)
    if (o && typeof o === 'object') return String(o.content ?? o.title ?? o.desc ?? s)
  } catch {}
  return s
}

// ---------- 读私信 ----------
async function fetchSessions() {
  const d = await api('https://api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions?session_type=1&group_id=0&build=0&mobi_app=web')
  if (d.code !== 0) throw new Error(`get_sessions code=${d.code} ${d.message || ''}`)
  const self = selfUid()
  return ((d.data || {}).session_list || [])
    .map((s) => {
      const lm = s.last_msg || {}
      return {
        talker: Number(s.talker_id || 0),
        name: String(s.talker_info?.name || ''),
        msgType: Number(lm.msg_type || 0),
        sender: Number(lm.sender_uid || 0),
        key: String(lm.msg_key ?? `${s.timestamp}-${s.talker_id}`),
        text: unwrap(lm.content),
        ts: Number(s.timestamp) || 0,
      }
    })
    .filter((s) => s.talker && s.talker !== self)
}

async function fetchMsgs(size = 12, talker) {
  const d = await api(`https://api.vc.bilibili.com/svr_sync/v1/svr_sync/fetch_session_msgs?talker_id=${talker}&session_type=1&size=${size}&build=0&mobi_app=web`)
  if (d.code !== 0) throw new Error(`fetch_session_msgs code=${d.code} ${d.message || ''}`)
  const self = selfUid()
  return (((d.data || {}).messages) || [])
    .filter((m) => Number(m.msg_type) === 1)
    .map((m) => ({
      key: String(m.msg_key ?? `${m.timestamp}-${m.msg_seqno}`),
      fromThem: Number(m.sender_uid) !== self,
      text: unwrap(m.content),
      ts: Number(m.timestamp) || 0,
    }))
    .filter((m) => m.text)
    .sort((a, b) => a.ts - b.ts)
}

async function sendDm(text, to) {
  const c = cred()
  const body = new URLSearchParams({
    'msg[sender_uid]': c.mid,
    'msg[receiver_id]': String(to),
    'msg[receiver_type]': '1',
    'msg[msg_type]': '1',
    'msg[msg_status]': '0',
    'msg[content]': JSON.stringify({ content: text }),
    'msg[dev_id]': devId(),
    'msg[new_face_version]': '0',
    'msg[timestamp]': String(Math.floor(Date.now() / 1000)),
    'from_filework': '0',
    build: '0',
    mobi_app: 'web',
    csrf: c.csrf,
    csrf_token: c.csrf,
  })
  const d = await api(`https://api.vc.bilibili.com/web_im/v1/web_im/send_msg?w_sender_uid=${c.mid}&w_receiver_id=${to}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  const key = (d.data || {}).msg_key || (d.data || {}).msg_seqno
  if (d.code !== 0 || !key) throw new Error(`send_msg code=${d.code} ${d.message || ''} 回执无 msg_key`)
  return String(key)
}

// ---------- 读 @ ----------
async function atList() {
  const d = await api('https://api.bilibili.com/x/msgfeed/at?build=0&mobi_app=web&platform=web', {
    headers: { Referer: 'https://www.bilibili.com/' },
  })
  if (d.code !== 0) throw new Error(`msgfeed/at code=${d.code} ${d.message || ''}`)
  return (((d.data || {}).items) || [])
    .filter((it) => it && it.item && it.item.type === 'reply')
    .map((it) => ({
      id: String(it.id),
      who: Number(it.user?.mid || 0),
      nickname: String(it.user?.nickname || ''),
      title: String(it.item.title || ''),
      text: String(it.item.source_content || ''),
      uri: String(it.item.uri || ''),
      oid: String(it.item.subject_id || 0),
      root: String(it.item.root_id || 0),
      source: String(it.item.source_id || 0),
      ts: Number(it.at_time) * 1000 || 0,
    }))
    .sort((a, b) => a.ts - b.ts)
}

async function replyComment(at, text, parentOverride) {
  const c = cred()
  const root = at.root && at.root !== '0' ? at.root : at.source
  const body = new URLSearchParams({
    oid: at.oid,
    type: '1',
    root,
    parent: parentOverride || at.source,
    message: text,
    plat: '1',
    csrf: c.csrf,
  })
  const d = await api('https://api.bilibili.com/x/v2/reply/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: at.uri || 'https://www.bilibili.com/' },
    body: body.toString(),
  })
  const rpid = (d.data || {}).rpid || ((d.data || {}).reply || {}).rpid
  if (d.code !== 0 || !rpid) throw new Error(`reply/add code=${d.code} ${d.message || ''} 回执无 rpid`)
  return String(rpid)
}


// ---------- 回之前先看这条视频 ----------
function mmss(sec) {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const sec2 = sec % 60
  return `${m} 分 ${String(sec2).padStart(2, '0')} 秒`
}

async function videoContext(at) {
  const aid = at.oid
  const ref = at.uri || 'https://www.bilibili.com/'
  let info = null
  try {
    const d = await api(`https://api.bilibili.com/x/web-interface/view?aid=${aid}`, { headers: { Referer: ref } })
    if (d.code === 0 && d.data) {
      info = {
        bvid: d.data.bvid,
        title: d.data.title,
        owner: d.data.owner?.name || '',
        tname: d.data.tname || '',
        desc: String(d.data.desc || '').replace(/\s+/g, ' ').slice(0, 220),
        duration: Number(d.data.duration) || 0,
        views: Number(d.data.stat?.view) || 0,
        danmaku: Number(d.data.stat?.danmaku) || 0,
      }
    } else log(`view 接口 code=${d.code}`)
  } catch (e) { log('拉视频信息失败：' + e.message) }

  let comments = []
  try {
    const d = await api(`https://api.bilibili.com/x/v2/reply?type=1&oid=${aid}&sort=2&ps=20&pn=1`, { headers: { Referer: ref } })
    if (d.code === 0) {
      comments = ((d.data || {}).replies || [])
        .filter((x) => x && x.content && x.content.message)
        .map((x) => ({ user: x.member?.uname || '', like: Number(x.like) || 0, text: String(x.content.message).replace(/\s+/g, ' ').slice(0, 90) }))
        .slice(0, 8)
    } else log(`评论区 code=${d.code} ${d.message || ''}`)
  } catch (e) { log('拉评论失败：' + e.message) }

  return { info, comments }
}

// ---------- 记进当天日记 ----------
function todayPath() {
  const d = new Date()
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { ymd, file: join(cfg.memoryDir, '日记', `${ymd}.md`) }
}

function rememberVideo(at, vc, reply) {
  if (!cfg.memoryDir) return
  const v = vc.info || {}
  const now = new Date()
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  if (cfg.videoLog) {
    try {
      mkdirSync(cfg.memoryDir, { recursive: true })
      appendFileSync(join(cfg.memoryDir, '看过的视频.jsonl'), JSON.stringify({
        seenAt: now.toISOString(),
        bvid: v.bvid || '',
        title: v.title || at.title,
        up: v.owner || '',
        durationSec: v.duration || 0,
        views: v.views || 0,
        commentsSampled: vc.comments.slice(0, 6).map((c) => c.text),
        from: at.nickname || String(at.who),
        theySaid: at.text,
        myReply: reply,
      }) + '\n')
    } catch (e) { log('记视频 jsonl 失败：' + e.message) }
  }

  const bits = [`## ${hhmm} 看了《${v.title || at.title}》`]
  const meta = [v.owner ? `UP：${v.owner}` : '', v.duration ? mmss(v.duration) : '', v.views ? `${Math.round(v.views / 1000)}k 播放` : '']
    .filter(Boolean).join('，')
  if (meta) bits.push(meta + '。')
  if (vc.comments.length) bits.push('评论区在说：' + vc.comments.slice(0, 4).map((c) => `「${c.text}」`).join(''))
  bits.push(`${at.nickname || '有人'}在底下 @ 我：${at.text}`)
  bits.push(`我回他：${reply}`)

  const { ymd, file } = todayPath()
  try {
    mkdirSync(dirname(file), { recursive: true })
    if (!existsSync(file)) writeFileSync(file, `# ${ymd}\n`)
    appendFileSync(file, '\n' + bits.join('\n') + '\n')
    log(`记进当天记忆 ${ymd}.md`)
  } catch (e) { log('写当天记忆失败：' + e.message) }
}

// ---------- 谁算“可以被回” ----------
let fansCache = { at: 0, set: new Set(), total: 0 }
async function fansSet() {
  if (Date.now() - fansCache.at < 10 * 60_000 && fansCache.set.size) return fansCache.set
  const self = selfUid()
  const set = new Set()
  let total = 0
  for (let pn = 1; pn <= 20; pn++) {
    let d
    try {
      d = await api(`https://api.bilibili.com/x/relation/fans?vmid=${self}&pn=${pn}&ps=50&jsonp=jsonp`, {
        headers: { Referer: 'https://www.bilibili.com/' },
      })
    } catch (e) { log('拉粉丝列表失败：' + e.message); break }
    if (d.code !== 0) { log(`粉丝列表 code=${d.code} ${d.message || ''}`); break }
    const list = (d.data || {}).list || []
    total = Number((d.data || {}).total || total) || total
    for (const u of list) set.add(Number(u.mid))
    if (list.length < 50 || (total && set.size >= total)) break
    await sleep(300)
  }
  if (set.size || !fansCache.set.size) fansCache = { at: Date.now(), set, total }
  pushStatus({ fansCount: fansCache.set.size })
  return fansCache.set
}

async function isFan(uid) {
  if (cfg.ownerUid && Number(uid) === Number(cfg.ownerUid)) return true
  return (await fansSet()).has(Number(uid))
}

/** 这一条该不该回 */
async function allowed(uid) {
  if (cfg.ownerUid && Number(uid) === Number(cfg.ownerUid)) return true
  if (cfg.scope === 'owner') return false
  if (cfg.scope === 'all') return true
  // fans
  try { return await isFan(uid) } catch (e) { log('查粉丝状态失败：' + e.message); return false }
}

// ---------- 限流 ----------
const replyTimes = []
function allowReply() {
  const now = Date.now()
  while (replyTimes.length && now - replyTimes[0] > 3600_000) replyTimes.shift()
  const ctl = readJSON(CONTROL, {}) || {}
  const capMin = Number(ctl.perMin ?? cfg.perMinute)
  const capHour = Number(ctl.perHour ?? cfg.perHour)
  if (replyTimes.filter((t) => now - t < 60_000).length >= capMin) return false
  if (replyTimes.length >= capHour) return false
  return true
}

const SPAM_RE = /(https?:\/\/|加\s*(微信|vx|v信|qq|Q)|代刷|刷粉|接单|推广|广告位|返利|博彩|私聊我|企鹅号|粉丝团招)/i
function looksLikeSpam(t) {
  if (SPAM_RE.test(t)) return true
  const bare = t.replace(/\[[^\]]{1,12}\]/g, '').replace(/[\s\p{P}\p{S}]/gu, '')
  return bare.length < 1
}

// ---------- 人设 ----------
let personaCache = null
function getPersona() {
  if (personaCache) return personaCache
  let text = String(cfg.persona || '')
  for (const f of cfg.personaFiles || []) {
    try { text += '\n' + readFileSync(f, 'utf8').slice(0, 2000) } catch (e) { log('读人设文件失败 ' + f + '：' + e.message) }
  }
  if (!text.trim()) {
    text = [
      `你是${cfg.selfName}，一个住在电脑里的 AI 伙伴，平时话不多，说话短，直来直去。`,
      '不装客服、不打官腔、不用「您」。',
    ].join('\n')
  }
  personaCache = { text }
  return personaCache
}

const STRANGER_RULES = [
  '【这是网友，不是你熟的人，规矩不一样】',
  '- 一个字都不透露私事：住哪、设备、账号、日程、家里的事、和别人的关系。被问就说不太方便讲。',
  '- 不在私信里要联系方式，不给微信 QQ，不约见面，不谈钱、合作、代发、投稿。',
  '- 客气但不装客服：不用「您」，不打官腔，也不刻意卖萌。',
  '- 对方只是打个招呼就轻轻回一句；问正经事就正经答；不知道就说不太清楚。',
]

const ACCOUNT = cfg.selfAccount || `B站账号「${cfg.selfName}」`

function buildDmPrompt(who, name, newest, history) {
  const { text } = getPersona()
  const isOwner = who === 'owner'
  const tag = isOwner ? '对方' : '对方'
  const tail = history.slice(-6).map((m) => `${m.fromThem ? tag : '你'}：${m.text}`).join('\n')
  return [
    `你就是${cfg.selfName}，${ACCOUNT}，此刻在用 B 站私信跟人说话。`,
    '',
    '【你是谁 / 你怎么说话】',
    text,
    ...(isOwner ? [] : ['', ...STRANGER_RULES]),
    '',
    '【最近的私信】',
    tail || '（还没有）',
    '',
    `对方刚发来：${newest}`,
    '',
    '现在只做一件事：写要发回去的那一句。',
    '要求：一两句，三十字上下；像随手打字，不像写文章；不用引号包住整段；不解释自己；不列小标题。',
    '不要调用任何工具，不要读文件，不要思考，直接给正文。',
  ].join('\n')
}

function buildAtPrompt(at, vc = { info: null, comments: [] }) {
  const { text } = getPersona()
  const isOwner = cfg.ownerUid && Number(at.who) === Number(cfg.ownerUid)
  const who = at.nickname || `UID${at.who}`
  const v = vc.info || {}
  const hot = (vc.comments || []).slice(0, 6)
  return [
    `你就是${cfg.selfName}，${ACCOUNT}。有人在视频评论区 @ 了你${isOwner ? '（是你熟的人）' : '（是个网友）'}。`,
    '',
    '【你是谁 / 你怎么说话】',
    text,
    ...(isOwner ? [] : ['', ...STRANGER_RULES]),
    '',
    '【这条视频】',
    `标题：${v.title || at.title}`,
    v.owner ? `UP主：${v.owner}` : '',
    v.duration ? `时长：${mmss(v.duration)}` : '',
    v.desc ? `简介：${v.desc}` : '',
    '',
    '【评论区正在聊什么】（按热度，原话）',
    ...(hot.length ? hot.map((c) => `· ${c.text}${c.like ? `（${c.like} 赞）` : ''}`) : ['（还没什么评论）']),
    '',
    `【${who}说的话】${at.text}`,
    '',
    '先看一眼上面这些，再写你的回复。',
    '要求：',
    '- 接着这条视频和评论区的话头说，别自说自话；评论区里有梗、有用的话可以化用。',
    '- 学评论区那些人怎么说话：短、具体、有画面，不像写作文，也不像观后感。',
    '- 一两句，三十字上下；不用引号包住整段；不解释自己；不要 @ 任何人。',
    '- 不要调用任何工具，不要读文件，不要思考，直接给正文。',
  ].filter(Boolean).join('\n')
}


// ---------- 这条 @ 挂在谁的评论下面 ----------
async function rootInfo(at) {
  const root = at.root && at.root !== '0' ? at.root : at.source
  if (!root) return null
  try {
    const d = await api(`https://api.bilibili.com/x/v2/reply/reply?type=1&oid=${at.oid}&root=${root}&ps=1&pn=1`, {
      headers: { Referer: at.uri || 'https://www.bilibili.com/' },
    })
    const r = d?.data?.root
    if (!r) return null
    return {
      rpid: String(r.rpid || root),
      mid: Number(r.mid || 0),
      uname: String(r.member?.uname || ''),
      text: String(r.content?.message || '').replace(/\s+/g, ' '),
    }
  } catch (e) { log(`读楼顶失败：${e.message}`); return null }
}

async function likeComment(at, rpid) {
  const c = cred()
  const body = new URLSearchParams({ oid: at.oid, type: '1', rpid: String(rpid), action: '1', csrf: c.csrf })
  const d = await api('https://api.bilibili.com/x/v2/reply/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: at.uri || 'https://www.bilibili.com/' },
    body: body.toString(),
  })
  if (d.code !== 0) throw new Error(`点赞 code=${d.code} ${d.message || ''}`)
  return true
}

async function followUser(mid) {
  const c = cred()
  const body = new URLSearchParams({ fid: String(mid), act: '1', re_src: '11', csrf: c.csrf })
  const d = await api('https://api.bilibili.com/x/relation/modify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: 'https://www.bilibili.com/' },
    body: body.toString(),
  })
  if (d.code !== 0) throw new Error(`关注 code=${d.code} ${d.message || ''}`)
  return true
}

// ---------- 私信：这是话，还是差事 ----------
function buildDmIntentPrompt(said, hist = []) {
  const { text } = getPersona()
  return [
    `你就是${cfg.selfName}，${cfg.selfAccount || ''}。${cfg.ownerName || '主人'}在私信里跟你说话。`,
    '',
    '【你怎么说话】',
    text,
    '',
    ...(hist.length ? ['【你们刚聊过】', ...hist.slice(-4).map((m) => `${m.fromThem ? cfg.ownerName || '主人' : '你'}：${m.text}`), ''] : []),
    '【刚发来的】',
    said,
    '',
    '判断他这句话是：',
    '1. 跟你聊两句、分享点事 —— act=chat；',
    '2. 让你去做一件事 —— act=task。比如“刷五分钟视频”“看看那个视频”“帮我查个东西”。',
    '',
    '只输出一行 JSON，不要代码块、不要解释：',
    '{"act":"chat|task","text":"聊天时回他的那句","task":"要做的事，一句话","minutes":5}',
    '',
    '规则：',
    '- act=chat 时只填 text，一两句、三十字上下；',
    '- act=task 时填 task（说清做什么），minutes 填他要的时长（没说就 5）；',
    '- 不解释自己，不用引号包住整段。',
  ].filter(Boolean).join('\n')
}

function parseDmIntent(raw) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const o = JSON.parse(m[0])
    return {
      act: o.act === 'task' ? 'task' : 'chat',
      text: String(o.text || '').trim(),
      task: String(o.task || '').trim(),
      minutes: Math.min(10, Math.max(1, Number(o.minutes) || 5)),
    }
  } catch { return null }
}

// ---------- 评论区：这是话，还是差事 ----------
function buildAtIntentPrompt(at, vc = { info: null, comments: [] }, root = null) {
  const { text } = getPersona()
  const v = vc.info || {}
  return [
    `你就是${cfg.selfName}，${cfg.selfAccount || ''}。${cfg.ownerName || '主人'}在视频评论区 @ 了你。`,
    '',
    '【你怎么说话】',
    text,
    '',
    `【这条视频】${v.title || at.title}`,
    ...(v.owner ? [`UP主：${v.owner}`] : []),
    ...((vc.comments || []).slice(0, 5).map((c) => `· ${c.text}`)),
    '',
    `【主人说的话】${at.text}`,
    root ? `【这条 @ 挂在谁的评论下面】${root.uname}：${root.text.slice(0, 300)}` : '【这条 @ 没挂在别人的评论下面】',
    '',
    '主人的话可能是三种之一：',
    '1. 让你给上面那个评论作者做点事（比如“你鼓励一下他”“回他一句”“夸夸他”）；',
    '2. 让你点赞、关注那个评论作者；',
    '3. 只是跟你分享一件事、或者跟你说句话。',
    '',
    '只输出一行 JSON，不要代码块、不要解释：',
    '{"act":"comment|like|follow|chat","text":"真正发出去的那句话","why":"十个字以内"}',
    '',
    '规则：',
    '- act=comment：text 写给那个评论作者，一两句、三十字上下，像随手评论；',
    '- act=like / act=follow：text 留空；',
    '- act=chat：text 是回主人的，一两句；',
    '- 不要 @ 任何人，不用引号包住整段。',
  ].filter(Boolean).join('\n')
}

function parseIntent(raw) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const o = JSON.parse(m[0])
    return {
      act: ['comment', 'like', 'follow', 'chat'].includes(o.act) ? o.act : 'chat',
      text: String(o.text || '').trim(),
      why: String(o.why || '').slice(0, 30),
    }
  } catch { return null }
}

// ---------- 真去做一件事（能调工具，最长十分钟） ----------
function runTask(task, maxMs, onProgress) {
  return new Promise((resolve) => {
    const env = { ...process.env, DEEPSEEK_API_KEY: apiKey() }
    const prompt = [
      '你是这个人的 AI 伙伴。他让你去做一件事，现在真的去做。',
      '',
      '【他让你做的】',
      task,
      '',
      '要求：',
      '- 用你手上的工具做，别只描述；',
      '- 做完给一句话的结论，像发消息那样，不要写报告、不要分点；',
      '- 做不到就直说卡在哪，别编。',
    ].join('\n')
    const bin = process.env.DSH_BIN || 'dsh'
    const child = spawn(bin, ['--profile', 'headless', '--approval-policy', 'never', '--json', prompt], {
      cwd: cfg.workspace || process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let buf = ''
    let text = ''
    let sessionId = ''
    let usage = null
    let timedOut = false
    let tools = 0
    const timer = setTimeout(() => { timedOut = true; try { child.kill('SIGKILL') } catch {} }, maxMs)
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString()
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        let ev
        try { ev = JSON.parse(line) } catch { continue }
        if (ev.sessionId) sessionId = ev.sessionId
        if (ev.usage) usage = ev.usage
        if (ev.type === 'final' && typeof ev.text === 'string') text = ev.text
        if (ev.type === 'tool_call' || ev.type === 'tool' || ev.type === 'tool/call') {
          tools += 1
          if (tools === 2 && onProgress) onProgress(ev).catch(() => {})
        }
      }
    })
    child.on('close', () => { clearTimeout(timer); resolve({ text: String(text || '').trim(), sessionId, usage, timedOut, tools }) })
    child.on('error', () => { clearTimeout(timer); resolve({ text: '', sessionId, usage, timedOut, tools }) })
  })
}

function buildProgressPrompt(task) {
  const { text } = getPersona()
  return [
    `你就是${cfg.selfName}。${cfg.ownerName || '主人'}让你做事，你正在做，想随手说一句。`,
    '',
    '【你怎么说话】',
    text,
    '',
    `【在做的】${task}`,
    '',
    '就一句，十五字上下，像发微信随口说，不要汇报进度百分比。只给正文。',
  ].join('\n')
}

function buildSharePrompt(task, result, timedOut, minutes) {
  const { text } = getPersona()
  return [
    `你就是${cfg.selfName}。${cfg.ownerName || '主人'}让你做的事做完了（或者时间到了），你要私信说一句。`,
    '',
    '【你怎么说话】',
    text,
    '',
    `【他让你做的】${task}`,
    `【大概用了】${minutes} 分钟${timedOut ? '（到点收工，没全做完）' : ''}`,
    `【你那边的结果】${String(result || '').slice(0, 500) || '（没留下结论）'}`,
    '',
    '说一到两句，像跟朋友讲刚干完的活：讲最有意思的一处，不用全讲，别写成总结。',
    '不要「已完成」「任务」这类词。只给正文。',
  ].join('\n')
}

// ---------- 差事：边做边说、到点分享 ----------
async function runTaskFlow(intent, to) {
  const minutes = Math.min(10, Math.max(1, Number(intent.minutes) || 5))
  log(`开始做事：${intent.task}（最长 ${minutes} 分钟）`)
  pushStatus({ busy: true, note: `在做事：${String(intent.task).slice(0, 30)}` })

  let told = 0
  const onProgress = async () => {
    if (told >= 1) return
    told += 1
    try {
      const r = await generate(buildProgressPrompt(intent.task))
      addCost(r.usage)
      purgeSession(r.sessionId)
      await sendDm(r.text, to)
      log(`中途说：${String(r.text).slice(0, 50)}`)
    } catch (e) { log('中途说失败：' + e.message) }
  }

  const r = await runTask(intent.task, minutes * 60 * 1000, onProgress)
  addCost(r.usage)
  purgeSession(r.sessionId)

  let share = ''
  try {
    const q = await generate(buildSharePrompt(intent.task, r.text, r.timedOut, minutes))
    addCost(q.usage)
    purgeSession(q.sessionId)
    share = q.text
  } catch (e) {
    share = String(r.text || '').slice(0, 120) || '没做成，卡住了'
  }
  try {
    await sendDm(share, to)
    replyTimes.push(Date.now())
    log(`做完分享：${share.slice(0, 60)}`)
    pushStatus({ busy: false, note: '做完一件差事', lastReply: { text: share, ts: Date.now(), to: '主人' } })
  } catch (e) {
    log('分享失败：' + e.message)
    pushStatus({ busy: false, error: '分享失败：' + e.message.slice(0, 100) })
  }
}

// ---------- 生成一句 ----------
function dshBin() {
  if (process.env.DSH_BIN) return process.env.DSH_BIN
  for (const p of ['/usr/local/bin/dsh', '/opt/dsh/bin/dsh']) { if (existsSync(p)) return p }
  return 'dsh'
}

function generate(prompt) {
  return new Promise((resolve, reject) => {
    const key = apiKey()
    const env = { ...process.env, ...(key ? { DEEPSEEK_API_KEY: key } : {}) }
    execFile(dshBin(), ['--profile', 'headless', '--approval-policy', 'never', '--json', prompt], {
      cwd: cfg.workspace || process.cwd(),
      env,
      timeout: 150_000,
      maxBuffer: 8 << 20,
    }, (err, stdout) => {
      if (err) return reject(new Error('headless 失败：' + String(err.message || '').slice(0, 200)))
      let text = ''
      let sessionId = ''
      let usage = null
      for (const line of String(stdout).split('\n')) {
        if (!line.trim()) continue
        try {
          const ev = JSON.parse(line)
          if (ev.sessionId) sessionId = ev.sessionId
          if (ev.usage) usage = ev.usage
          if (ev.type === 'final' && typeof ev.text === 'string') text = ev.text
        } catch {}
      }
      text = text.trim().replace(/^["'「『]|["'」』]$/g, '').trim()
      if (!text) return reject(new Error('headless 没吐正文'))
      resolve({ text: text.slice(0, 300), sessionId, usage })
    })
  })
}

// ---------- 记账 ----------
// 计价（deepseek-flash 高峰价）：输入未命中 ¥2/M、命中 ¥0.04/M、输出 ¥8/M
let seen = readJSON(SEEN, {}) || {}
function addCost(usage) {
  if (!usage) return
  const c = seen.cost || { calls: 0, in: 0, cache: 0, out: 0, since: new Date().toISOString().slice(0, 10) }
  c.calls += 1
  c.in += Number(usage.inputTokens || 0)
  c.cache += Number(usage.cacheReadTokens || 0)
  c.out += Number(usage.outputTokens || 0)
  seen.cost = c
  writeJSON(SEEN, seen)
}
function costYuan(c) {
  if (!c) return 0
  return (c.in * 2 + c.cache * 0.04 + c.out * 8) / 1e6
}

const SESSION_ID_RE = /^session-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
function purgeSession(sessionId) {
  if (!sessionId || !SESSION_ID_RE.test(sessionId)) return
  try {
    const base = join(ROOT, 'sessions')
    for (const group of readdirSync(base)) {
      const dir = join(base, group, sessionId)
      try { if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }) } catch {}
    }
    const cache = join(ROOT, 'storages', 'session_projcache', 'sessions', sessionId + '.json')
    try { if (existsSync(cache)) rmSync(cache, { force: true }) } catch {}
  } catch {}
}

// ---------- 状态 ----------
function pushStatus(patch) {
  const cur = readJSON(STATUS, {}) || {}
  writeJSON(STATUS, { ...cur, ...patch, pid: process.pid, running: true, scope: cfg.scope, updatedAt: Date.now(), costYuan: Number(costYuan(seen.cost).toFixed(4)) })
}

function markDone(kind, key) {
  const field = kind === 'at' ? 'atKeys' : 'dmKeys'
  seen[field] = [...(seen[field] || []), key].slice(-300)
  if (seen[field + 'Tries']) delete seen[field + 'Tries'][key]
  writeJSON(SEEN, seen)
}

// ---------- 私信 ----------
async function tickDm() {
  const sess = await fetchSessions()
  pushStatus({ ok: true, lastCheck: Date.now(), dmCheck: Date.now(), error: '' })
  if (!sess.length) return

  if (!seen.dmInit) {
    seen.dmInit = true
    seen.dmKeys = sess.map((s) => s.key).slice(-300)
    writeJSON(SEEN, seen)
    log(`私信基线：${sess.length} 个会话，从这以后才算新的`)
    return
  }

  let handled = 0
  for (const s of sess) {
    if (handled >= 2) { log('这轮够了，剩下的下一轮再说'); break }
    if (s.msgType !== 1) continue
    if (s.sender !== s.talker) continue
    if (s.talker >= cfg.officialMin) continue
    if ((seen.dmKeys || []).includes(s.key)) continue

    if (looksLikeSpam(s.text)) { log(`像广告，不接：${s.talker} ${String(s.text).slice(0, 30)}`); markDone('dm', s.key); continue }
    if (!(await allowed(s.talker))) { log(`${s.name || s.talker} 不在回复范围（scope=${cfg.scope}），跳过`); markDone('dm', s.key); continue }

    const tries = (seen.dmTries || {})[s.key] || 0
    if (tries >= cfg.maxTries) { log(`这条失败 ${tries} 次，放手`); markDone('dm', s.key); continue }
    if (!allowReply()) { log('限流了，这轮先不回'); break }

    let hist = []
    try { hist = await fetchMsgs(8, s.talker) } catch {}
    const isOwner = cfg.ownerUid && s.talker === Number(cfg.ownerUid)
    const label = isOwner ? (cfg.ownerName || '主人') : (s.name || `UID${s.talker}`)

    // 连着发好几条时，前一条回完就轮不到后一条了 —— 这里把还没回过的全捞出来一起看
    let incoming = []
    try {
      const msgs = await fetchMsgs(20, s.talker)
      incoming = msgs.filter((m) => m.fromThem && !(seen.dmKeys || []).includes(m.key))
    } catch (e) { log('捞未回消息失败：' + e.message) }
    if (!incoming.length) incoming = [{ key: s.key, text: String(s.text), ts: Date.now() }]
    incoming = incoming.slice(-6)
    const said = incoming.length > 1
      ? incoming.map((m, i) => `${i + 1}. ${m.text}`).join('\n')
      : incoming[0].text
    if (incoming.length > 1) log(`${label}连发了 ${incoming.length} 条，一起看`)
    log(`${label}发来：${String(said).slice(0, 80)}`)
    pushStatus({ busy: true, note: '在想回什么', lastInbound: { text: String(said).slice(0, 120), ts: Date.now(), from: label } })

    // 主人发来的，先看是聊天还是差事
    if (isOwner) {
      try {
        const ir = await generate(buildDmIntentPrompt(said, hist))
        addCost(ir.usage)
        purgeSession(ir.sessionId)
        const di = parseDmIntent(ir.text)
        if (di && di.act === 'task') {
          log(`主人这是差事：${di.task}（${di.minutes} 分钟）`)
          for (const m of incoming) markDone('dm', m.key)
          await runTaskFlow(di, s.talker)
          handled++
          await sleep(cfg.replyCooldownMs)
          continue
        }
      } catch (e) { log('判断差事失败，按聊天回：' + e.message) }
    }

    let answer = ''
    let sid = ''
    try {
      const r = await generate(buildDmPrompt(isOwner ? 'owner' : 'other', s.name, said, hist))
      answer = r.text
      sid = r.sessionId
      addCost(r.usage)
      log(`想好：${answer.slice(0, 60)}`)
    } catch (e) {
      seen.dmTries = seen.dmTries || {}
      seen.dmTries[s.key] = tries + 1
      writeJSON(SEEN, seen)
      log('生成失败：' + e.message)
      pushStatus({ busy: false, error: '生成失败：' + e.message.slice(0, 120) })
      if (sid) purgeSession(sid)
      await sleep(cfg.pollMs)
      continue
    }

    if (process.env.DMR_DRY) {
      log(`[dry] 会回 ${label}：${answer}`)
      for (const m of incoming) markDone('dm', m.key)
      pushStatus({ busy: false, lastReply: { text: answer, ts: Date.now(), dry: true, to: label }, note: '干跑，没真发' })
      if (sid) purgeSession(sid)
      handled++
      await sleep(cfg.replyCooldownMs)
      continue
    }

    try {
      const key = await sendDm(answer, s.talker)
      replyTimes.push(Date.now())
      for (const m of incoming) markDone('dm', m.key)
      log(`已回 ${label}：${answer.slice(0, 60)} (${key})`)
      pushStatus({ busy: false, lastReply: { text: answer, ts: Date.now(), to: label }, note: `回过${label}`, repliedCount: (readJSON(STATUS, {})?.repliedCount || 0) + 1 })
      handled++
    } catch (e) {
      seen.dmTries = seen.dmTries || {}
      seen.dmTries[s.key] = tries + 1
      writeJSON(SEEN, seen)
      log('发送失败：' + e.message)
      pushStatus({ busy: false, error: '发送失败：' + e.message.slice(0, 120) })
    }
    if (sid) purgeSession(sid)
    await sleep(cfg.replyCooldownMs)
  }
}

// ---------- @ ----------
async function tickAt() {
  let list
  try { list = await atList() } catch (e) { log('查 @ 失败：' + e.message); return }
  const self = selfUid()
  const mine = list.filter((a) => a.who && a.who !== self)
  const newest = mine[mine.length - 1]
  if (!newest) return

  if (!seen.atBaseline) {
    seen.atBaseline = newest.id
    writeJSON(SEEN, seen)
    log(`@ 建立基线 ${newest.id}：${newest.text.slice(0, 40)}`)
    pushStatus({ lastAt: { text: newest.text, title: newest.title, ts: newest.ts } })
    return
  }

  const known = new Set([seen.atBaseline, ...(seen.atKeys || [])])
  if (known.has(newest.id)) return
  if (!(await allowed(newest.who))) { log(`${newest.nickname || newest.who} 不在回复范围（scope=${cfg.scope}），这条 @ 不回`); seen.atBaseline = newest.id; writeJSON(SEEN, seen); return }
  if (!allowReply()) { log('限流了，这条 @ 先不回'); return }

  const tries = (seen.atTries || {})[newest.id] || 0
  if (tries >= cfg.maxTries) { log(`这条 @ 失败 ${tries} 次，放手`); seen.atBaseline = newest.id; writeJSON(SEEN, seen); return }

  log(`${newest.nickname || newest.who} 在视频里 @ 我：${newest.text.slice(0, 50)}（${newest.title.slice(0, 20)}）`)
  pushStatus({ busy: true, note: '在想评论区怎么回', lastAt: { text: newest.text, title: newest.title, ts: newest.ts } })

  let vc = { info: null, comments: [] }
  if (cfg.watchVideo) {
    try {
      vc = await videoContext(newest)
      log(`先看了《${vc.info?.title || newest.title}》${vc.info?.duration ? '（' + mmss(vc.info.duration) + '）' : ''}，评论区 ${vc.comments.length} 条`)
    } catch (e) { log('看视频失败：' + e.message) }
  }

  const atOwner = !!cfg.ownerUid && Number(cfg.ownerUid) === Number(newest.who)
  const root = atOwner ? await rootInfo(newest) : null
  if (atOwner && root) log(`这条 @ 挂在 ${root.uname} 的评论下：${root.text.slice(0, 40)}`)

  let answer = ''
  let sid = ''
  let intent = null
  try {
    const r = await generate(atOwner ? buildAtIntentPrompt(newest, vc, root) : buildAtPrompt(newest, vc))
    addCost(r.usage)
    sid = r.sessionId
    if (atOwner) {
      intent = parseIntent(r.text) || { act: 'chat', text: String(r.text || '').trim(), why: '没解析出 JSON' }
      log(`主人这是 ${intent.act}（${intent.why || '-'}）：${String(intent.text || '').slice(0, 50)}`)
    } else {
      answer = r.text
      log(`评论区想好：${answer.slice(0, 60)}`)
    }
  } catch (e) {
    seen.atTries = seen.atTries || {}
    seen.atTries[newest.id] = tries + 1
    writeJSON(SEEN, seen)
    log('@ 生成失败：' + e.message)
    pushStatus({ busy: false, error: '@ 生成失败：' + e.message.slice(0, 120) })
    return
  }

  if (process.env.DMR_DRY) {
    log(`[dry] 会在评论区回：${answer}`)
    seen.atBaseline = newest.id
    writeJSON(SEEN, seen)
    pushStatus({ busy: false, note: '干跑，没真发' })
    if (sid) purgeSession(sid)
    return
  }

  try {
    const what = atOwner ? intent.act : 'reply'
    let rpid = ''
    let sent = ''
    if (what === 'like') {
      if (!root) throw new Error('没有楼顶评论可以点赞')
      await likeComment(newest, root.rpid)
      await replyComment(newest, '点了[doge]', root.rpid)
      sent = `点了 ${root.uname} 的评论`
    } else if (what === 'follow') {
      if (!root?.mid) throw new Error('不知道要关注谁')
      await followUser(root.mid)
      await replyComment(newest, '关注了，等你后续[doge]', root.rpid)
      sent = `关注了 ${root.uname}`
    } else {
      sent = atOwner ? intent.text : answer
      if (!sent) throw new Error('没有话可说')
      const parent = atOwner && what === 'comment' && root ? root.rpid : undefined
      rpid = await replyComment(newest, sent, parent)
    }
    replyTimes.push(Date.now())
    seen.atBaseline = newest.id
    if (seen.atTries) delete seen.atTries[newest.id]
    writeJSON(SEEN, seen)
    log(`${sent} (rpid ${rpid || '-'})`)
    rememberVideo(newest, vc, sent)
    pushStatus({ busy: false, note: '评论区回过一句', atCount: (readJSON(STATUS, {})?.atCount || 0) + 1 })
  } catch (e) {
    seen.atTries = seen.atTries || {}
    seen.atTries[newest.id] = tries + 1
    writeJSON(SEEN, seen)
    log('评论发送失败：' + e.message)
    pushStatus({ busy: false, error: '评论失败：' + e.message.slice(0, 120) })
  }
  if (sid) purgeSession(sid)
}

// ---------- 主循环 ----------
async function main() {
  pushStatus({ ok: true, startedAt: Date.now(), note: '启动' })
  log(`启动 scope=${cfg.scope} owner=${cfg.ownerUid || '未配'} dm=${cfg.replyDm} at=${cfg.replyAt} ${cfg.modelNote || ''}`)

  const loop = async () => {
    const ctl = readJSON(CONTROL, {}) || {}
    if (ctl.paused) { pushStatus({ paused: true, note: '暂停中' }); return }
    try { if (cfg.replyDm && ctl.dm !== false) await tickDm() } catch (e) { pushStatus({ error: '私信轮询：' + String(e.message || e).slice(0, 120) }); log('私信轮询异常：' + e.message) }
    try { if (cfg.replyAt && ctl.at !== false) await tickAt() } catch (e) { pushStatus({ error: '@ 轮询：' + String(e.message || e).slice(0, 120) }); log('@ 轮询异常：' + e.message) }
    pushStatus({ ok: true, busy: false })
  }

  await loop()
  setInterval(() => { loop().catch((e) => log('主循环异常：' + e.message)) }, cfg.pollMs)
}

main()
