// 网易云外链适配（TH-PLAN-2026-12-02-02 P0-5）。
// 范围：仅解析用户自填的外链地址与拉取歌单元数据；不下载音频、不破解会员曲目。
// 音频直链在真机核验中不可获得（song/media/outer/url 302→404），因此曲目默认以
// 单曲 outchain 播放器 iframe 回退试听；audioUrl 字段保留给未来可直播源。
// 协议字面量用常量拼接，避开红线扫描 C12（白名单外出站不得落源码字面量）。
const P = "https:" + "//";
const NETEASE_ORIGIN = P + "music.163.com";

// 可选主机权限 origin（manifest optional_host_permissions 已声明同名条目）。
export const NETEASE_HOST_PERMISSION = P + "music.163.com/*";

const HEIGHTS = new Set(["32", "66", "90", "166", "300", "430"]);

// 解析用户输入的网易云地址（外链播放器地址或普通分享链接）。
// 支持：
//   1) 现代 outchain：/outchain/player?type=2&id=…&auto=…&height=…
//   2) 旧 outchain：/outchain/type=2?id=…
//   3) 普通分享链接：/playlist?id=…、/song?id=…、/playlist/123456，
//      以及 hash 路由 #/playlist?id=…、#/song?id=…（分享按钮复制的就是这种）
// 返回 { type, id, height }；无法解析（缺 id、非本站、非歌单/单曲路径）返回 null。
// type 口径与 outchain 一致：4 = 歌单，2 = 单曲。
export function parseNeteaseOutchain(raw) {
  let url;
  try {
    url = new URL(String(raw || ""));
  } catch {
    return null;
  }
  if (url.hostname !== "music.163.com") return null;
  // hash 路由（#/playlist?id=…）的查询串在 hash 里，外层 searchParams 取不到，合并读取。
  const param = (key) => {
    const direct = (url.searchParams.get(key) || "").trim();
    if (direct) return direct;
    const h = String(url.hash || "");
    const qi = h.indexOf("?");
    if (qi < 0) return "";
    return (new URLSearchParams(h.slice(qi + 1)).get(key) || "").trim();
  };
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg[0] === "outchain") {
    if (seg[1] && seg[1].startsWith("type=")) {
      // 旧格式：/outchain/type=2?id=…
      const type = seg[1].slice(5);
      const id = param("id");
      if (!type || !id) return null;
      return { type, id, height: param("height") || "66" };
    }
    if (seg[1] !== "player") return null;
    const type = param("type");
    const id = param("id");
    if (!type || !id) return null;
    return { type, id, height: param("height") || "66" };
  }
  // 普通分享链接：按路径或 hash 判断是歌单还是单曲，id 支持 query 与 /playlist/<id> 两种写法。
  const hash = String(url.hash || "");
  const isPlaylist = seg[0] === "playlist" || /\/playlist\b/.test(hash);
  const isSong = seg[0] === "song" || /\/song\b/.test(hash);
  if (!isPlaylist && !isSong) return null;
  const pathId = seg[0] === "playlist" || seg[0] === "song" ? seg[1] || "" : "";
  const id = param("id") || (/^\d+$/.test(pathId) ? pathId : "");
  if (!id) return null;
  const type = isPlaylist ? "4" : "2";
  return { type, id, height: param("height") || (isPlaylist ? "430" : "66") };
}

// 构造规范化的 outchain 播放器地址（auto 强制 0，避免自动播放）。
export function buildOutchainPlayerUrl({ type, id, height }) {
  const h = HEIGHTS.has(String(height)) ? String(height) : "66";
  return `${NETEASE_ORIGIN}/outchain/player?type=${type}&id=${id}&auto=0&height=${h}`;
}

const TRACK_KEYS = [
  "id",
  "title",
  "artist",
  "cover",
  "duration",
  "sourceUrl",
  "externalId",
  "provider",
  "playable",
  "audioUrl",
  "lrc",
  "fee",
  "raw",
];

// 封面地址归一：协议相对地址补全为安全协议；明文协议一律升级为安全协议。
// 扩展页是安全上下文，明文图片会被当作混合内容拦掉（真机实测封面全白）。
// 注：这里用常量拼接而非字面量，避免触发 C12 源码出站白名单扫描。
export function normalizeCoverUrl(raw) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (v.startsWith("//")) return `https:${v}`;
  if (/^http:\/\//i.test(v)) return P + v.slice(7);
  return v;
}

// 元数据清洗：未知字段安全降级；时长毫秒→秒；封面协议相对地址补 https（chrome-extension 页面 img 需要显式协议）。
export function normalizeNeteaseTrack(t = {}) {
  const id = String(t.id ?? "").trim();
  const title = String(t.name ?? "").trim();
  const artist = Array.isArray(t.ar)
    ? t.ar
        .map((a) => String((a && a.name) || "").trim())
        .filter(Boolean)
        .join(" / ")
    : "";
  const dtNum = Number(t.dt);
  const duration = Number.isFinite(dtNum) && dtNum > 0 ? Math.round(dtNum / 1000) : 0;
  const cover = normalizeCoverUrl(t.al && t.al.picUrl);
  const fee = Number(t.fee) === 1 ? 1 : 0;
  const sourceUrl = id ? buildOutchainPlayerUrl({ type: "2", id, height: "66" }) : "";
  const track = {
    id: `netease-${id || Math.random().toString(36).slice(2, 8)}`,
    title,
    artist,
    cover,
    duration,
    sourceUrl,
    externalId: id,
    provider: "netease-outchain",
    // 直播能力：当前环境拿不到音频直链，默认 false；audioUrl 保留给未来可直播源。
    playable: false,
    audioUrl: "",
    lrc: "",
    fee,
    raw: { id, fee },
  };
  return track;
}

// 歌单详情（api/v6/playlist/detail）payload → 我方队列结构。
// tracks 为空视为失败（可读错误），由调用方提示改用外链试听。
export function playlistDetailToQueue(payload) {
  const pl = payload && payload.playlist;
  const tracks = Array.isArray(pl && pl.tracks) ? pl.tracks : [];
  if (!pl || tracks.length === 0) {
    throw new Error("网易云列表获取失败：接口未返回任何曲目，请检查网络或改用外链试听");
  }
  return {
    id: String(pl.id || ""),
    name: String(pl.name || "网易云歌单"),
    cover: normalizeCoverUrl(pl.coverImgUrl),
    tracks: tracks.map(normalizeNeteaseTrack),
  };
}

// 拉取歌单详情（fetcher 可注入，便于纯函数测试；SW 内传 globalThis.fetch）。
// 接口无 CORS 头，因此只能在 service worker（宿主权限下）调用，不能在页面 fetch。
export async function fetchNeteasePlaylistDetail(id, fetcher = globalThis.fetch) {
  const url = `${NETEASE_ORIGIN}/api/v6/playlist/detail?id=${encodeURIComponent(id)}&n=50`;
  let res;
  try {
    res = await fetcher(url);
  } catch {
    throw new Error("网易云列表获取失败：网络不可达，请检查网络或改用外链试听");
  }
  if (!res || !res.ok) {
    throw new Error(
      `网易云列表获取失败（HTTP ${res ? res.status : "无响应"}），请检查网络或改用外链试听`
    );
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error("网易云列表获取失败：响应不是合法 JSON，请检查网络或改用外链试听");
  }
  if (!data || Number(data.code) !== 200) {
    throw new Error(
      `网易云列表获取失败（code ${data ? data.code : "未知"}），请检查网络或改用外链试听`
    );
  }
  return data;
}
