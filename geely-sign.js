/*
 * 吉利汽车 App 自动签到（Loon 本地版 v6，2026-12-25）
 *
 * 两种运行模式，共用同一个文件：
 *   1) http-request 模式：打开吉利汽车 App 时，自动捕获请求头里的
 *      token + deviceSN（+ appVersion / User-Agent / platform），
 *      存入 $persistentStore。token 没变化时静默，只更新元信息。
 *   2) cron / generic 模式：定时签到，并查询累计签到天数与能量体。
 *
 * v2 优化：
 *   - 捕获范围扩大到几个常用接口，单个接口改名也不容易失效；
 *   - 复用捕获到的真实 User-Agent / App 版本，不再写死旧机型；
 *   - App 版本号缓存 7 天，不必每次都查 iTunes；
 *   - 签到前随机延迟 0~120 秒（手动测试不延迟），避免整点规律；
 *   - 网络错误自动重试（最多 3 次，间隔递增）；
 *   - 记录当天签到成功日期：插件在 08:10 与 13:10 各跑一次，
 *     第一次成功后第二次自动跳过，早上漏签中午自动补签；
 *   - 累计天数与能量体并行查询，通知更快；
 *   - HTTP 401/403 也识别为凭证失效，单独提醒重新捕获。
 *
 * v3 优化：
 *   - 插件增加 21:10 第三次补签，早中都漏签晚上还能补；
 *   - 通知显示能量体较上次的变化（+N），一眼看出签到收益；
 *   - 连续失败天数统计，连续多天失败时通知会明确升级提醒；
 *   - 风控类返回自动等 60 秒换新时间戳再试一次；
 *   - 凭证检查增加上次签到日期、连续失败、能量体记录；
 *   - 捕获时间只在凭证变化时更新，另记最近一次见到凭证的时间。
 *
 * v6 优化（2026-12-25 真机实测后）：
 *   - 点赞不记账的根因是参数类型，不是域名：app.geely.com 点赞
 *     接口需 flag:"true"（字符串）+ sourceType:2（数字），旧版
 *     传反了（布尔 + 字符串）。网关 api-gw-toc 的 X-Ca 签名模板
 *     确实不可复用，但根本不需要走网关；
 *   - 签到前先查 getSignMsg 的 likedToday：已点赞不重复点，
 *     未点赞才自动点赞（文章池按日轮换，失败换下一篇，最多
 *     3 篇，间隔 2 秒），回读 likedToday=true 再签到，签后
 *     取消点赞；回读仍为 false 才提醒 App 内手动点赞兜底；
 *   - 今天已签到（toDaySign）直接短路，不重复点赞/签到。
 *
 * v5（已废弃）：误判为网关签名问题，改为手动点赞提醒。
 *
 * 可选参数（插件 argument 里改）：
 *   delayMax=120  随机延迟上限秒数，0 表示不延迟
 *   notify=1      签到成功是否通知，0 表示只在失败时通知
 *   force=1       忽略“今天已签到”记录，强制再签一次（手动测试用）
 *   check=1       只检查是否已捕获 token 并通知结果，不签到、不联网
 *
 * 说明：
 *   - token 等同于登录凭证，只保存在本机 Loon 的持久化存储里，
 *     本脚本不会把 token 打印到日志或通知中，也不要分享给任何人。
 *   - 接口与签名方式参考公开的社区脚本（2025-07-05 更新版）整理，
 *     吉利 App 升级后接口/风控可能变化，失效时需重新抓包确认。
 *   - 仅供本人账号日常签到使用，自动化可能触发 App 风控或违反其
 *     用户协议，风险自担。
 */

const STORE_KEY = "geely_val";
const LAST_SIGN_KEY = "geely_last_sign";
const VERSION_CACHE_KEY = "geely_version_cache";
const ENERGY_KEY = "geely_last_energy";
const FAIL_KEY = "geely_fail_streak";
const LIKE_TEMPLATE_KEY = "geely_like_template";
const CID = "BLqo2nmmoPgGuJtFDWlUjRI2b1b";
const SIGN_SALT = "0]3K@'9MK+6Jf";
const FALLBACK_APP_VERSION = "3.25.0";
const ITUNES_LOOKUP_URL = "https://itunes.apple.com/cn/lookup?id=1518762715";
const VERSION_CACHE_TTL = 7 * 24 * 3600 * 1000;

let finished = false;

function parseConfig() {
  const cfg = { delayMax: 120, notify: 1, force: 0, check: 0 };
  try {
    if (typeof $argument === "string" && $argument) {
      $argument.split(",").forEach((pair) => {
        const idx = pair.indexOf("=");
        if (idx > 0) {
          const k = pair.slice(0, idx).trim();
          const v = pair.slice(idx + 1).trim();
          if (k in cfg) cfg[k] = Number(v);
        }
      });
    } else if (typeof $argument === "object" && $argument) {
      Object.keys(cfg).forEach((k) => {
        if ($argument[k] !== undefined) cfg[k] = Number($argument[k]);
      });
    }
  } catch (e) {
    /* 参数解析失败就用默认值 */
  }
  if (!(cfg.delayMax >= 0)) cfg.delayMax = 120;
  if (cfg.delayMax > 120) cfg.delayMax = 120; // 上限 120 秒，保证总时长预算可控

  // 兜底：即使 argument 没传进来，也按脚本名称识别手动入口，
  // 避免点「凭证检查」却进入带随机延迟的签到流程导致页面空白等待。
  try {
    const scriptName =
      typeof $script !== "undefined" && $script && $script.name
        ? String($script.name)
        : "";
    if (scriptName.indexOf("凭证检查") !== -1) {
      cfg.check = 1;
      cfg.delayMax = 0;
    } else if (scriptName.indexOf("手动测试") !== -1) {
      cfg.force = 1;
      cfg.delayMax = 0;
    }
  } catch (e) {
    /* 忽略 */
  }
  return cfg;
}

const CONFIG = parseConfig();

function finish() {
  if (finished) return;
  finished = true;
  // http-request 模式必须 $done({}) 表示放行原请求；
  // 无参数 $done() 在 Loon 里是中断请求。cron/generic 模式用 $done()。
  if (typeof $request !== "undefined" && $request) {
    $done({});
  } else {
    $done();
  }
}

function notify(subtitle, body) {
  // 同时写进脚本日志：手动运行的页面只显示日志，
  // 只发通知的话页面会是空白（通知还可能被系统收进通知中心）。
  log((subtitle ? subtitle + "\n" : "") + (body || ""));
  $notification.post("吉利汽车签到", subtitle || "", body || "");
}

function log(msg) {
  console.log("[吉利汽车签到] " + msg);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function todayStr(d) {
  const t = d || new Date();
  const m = String(t.getMonth() + 1).padStart(2, "0");
  const day = String(t.getDate()).padStart(2, "0");
  return t.getFullYear() + "-" + m + "-" + day;
}

function readJSON(key) {
  try {
    const raw = $persistentStore.read(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

/* ---------------- 模式一：捕获 token ---------------- */

function captureToken() {
  try {
    // App 内点赞只记录时间供凭证检查诊断，不保存请求头模板
    // （自动点赞走 app 域名，不需要网关签名模板）。
    if ($request && /likeOrDisLike/.test($request.url || "")) {
      $persistentStore.write(
        JSON.stringify({ capturedAt: Date.now() }),
        LIKE_TEMPLATE_KEY
      );
      log("已记录 App 内点赞时间（内容不打印）");
    }
    const headers = {};
    const raw = ($request && $request.headers) || {};
    Object.keys(raw).forEach((k) => {
      headers[k.toLowerCase()] = raw[k];
    });

    const token = headers["token"] || headers["x-token"] || "";
    const devicesn =
      headers["devicesn"] || headers["device-sn"] || headers["x-devicesn"] || "";
    const appVersion =
      headers["appversion"] || headers["app-version"] || headers["version"] || "";
    const userAgent = headers["user-agent"] || "";
    const platform = headers["platform"] || "iOS";

    if (!token || !devicesn) {
      log("本次请求未带 token/deviceSN，跳过捕获");
      return finish();
    }

    const old = readJSON(STORE_KEY);
    const credentialChanged =
      !old || old.token !== token || old.devicesn !== devicesn;

    const val = {
      token,
      devicesn,
      appVersion: appVersion || (old && old.appVersion) || "",
      userAgent: userAgent || (old && old.userAgent) || "",
      platform: platform || (old && old.platform) || "iOS",
      capturedAt: credentialChanged
        ? Date.now()
        : (old && old.capturedAt) || Date.now(),
      lastSeenAt: Date.now(),
    };

    const ok = $persistentStore.write(JSON.stringify(val), STORE_KEY);
    if (!ok) {
      notify("获取凭证失败 ❌", "写入持久化存储失败，请检查 Loon 脚本权限。");
    } else if (credentialChanged) {
      notify(
        "获取凭证成功 🎉",
        "已保存 token 与 deviceSN，可等待定时签到，或在 Loon 里手动运行一次签到脚本测试。"
      );
      log("已保存新的 token/deviceSN（内容不打印）");
    } else {
      // token 没变，只静默刷新 appVersion / User-Agent 等元信息
      log("token 未变化，已静默刷新元信息");
    }
  } catch (e) {
    log("捕获异常: " + (e && e.message ? e.message : e));
  }
  finish();
}

/* ---------------- HTTP 封装 ---------------- */

function httpRequest(options) {
  return new Promise((resolve) => {
    const method = options.body !== undefined ? "post" : "get";
    const params = {
      url: options.url,
      headers: options.headers || {},
      timeout: 15000,
      node: "DIRECT",
      insecure: false,
    };
    if (options.body !== undefined) params.body = options.body;

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return; settled = true;
      resolve({ code: "network_error", message: "请求超时", data: null, __status: 0 });
    }, 20000);
    $httpClient[method](params, (error, response, data) => {
      if (settled) return; settled = true; clearTimeout(timer);
      const status = response && response.status ? response.status : 0;
      if (error) {
        resolve({
          code: "network_error",
          message: String(error),
          data: null,
          __status: status,
        });
        return;
      }
      let parsed = null;
      try {
        parsed = JSON.parse(data);
      } catch (e) {
        parsed = null;
      }
      if (parsed && typeof parsed === "object") {
        parsed.code = parsed.code !== undefined ? String(parsed.code) : "";
        parsed.__status = status;
        resolve(parsed);
      } else {
        resolve({
          code: "bad_response",
          message: "响应无法解析（HTTP " + status + "）",
          data: null,
          __status: status,
        });
      }
    });
  });
}

function isRetryable(res) {
  return (
    res.code === "network_error" ||
    res.code === "bad_response" ||
    res.__status >= 500
  );
}

/* ---------------- 模式二：定时签到 ---------------- */

function compareVersion(a, b) {
  const pa = String(a || "0").split(".").map(Number);
  const pb = String(b || "0").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

async function getAppVersion(savedVersion) {
  const cache = readJSON(VERSION_CACHE_KEY);
  const cacheFresh =
    cache && cache.version && Date.now() - (cache.checkedAt || 0) < VERSION_CACHE_TTL;

  let latest = cacheFresh ? cache.version : "";
  if (!cacheFresh) {
    const res = await httpRequest({ url: ITUNES_LOOKUP_URL });
    const v = res && res.results && res.results[0] && res.results[0].version;
    if (v) {
      latest = v;
      $persistentStore.write(
        JSON.stringify({ version: v, checkedAt: Date.now() }),
        VERSION_CACHE_KEY
      );
    } else if (cache && cache.version) {
      latest = cache.version;
    }
  }

  // 捕获到的版本与商店最新版取较高者，避免 App 已升级却还报旧版本
  const candidates = [savedVersion, latest, FALLBACK_APP_VERSION].filter(Boolean);
  candidates.sort(compareVersion);
  return candidates[candidates.length - 1];
}

function userAgentFor(cred, appVersion) {
  if (cred.userAgent) return cred.userAgent;
  return "GLMainProject/" + appVersion + " (iPhone; iOS 17.6.1; Scale/2.00)";
}

async function signInOnce(cred, appVersion) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = md5("cId=" + CID + "&ts=" + ts + SIGN_SALT);
  const body = JSON.stringify({ cId: CID, ts: String(ts) });

  const headers = {
    "X-Data-Sign": sign,
    appVersion: appVersion,
    deviceSN: cred.devicesn,
    sweet_security_info: JSON.stringify({
      appVersion: appVersion,
      deviceUUID: cred.devicesn,
      geelyDeviceId: cred.devicesn,
    }),
    token: cred.token,
    platform: cred.platform || "iOS",
    "User-Agent": userAgentFor(cred, appVersion),
    "Content-Type": "application/json",
  };

  return httpRequest({
    url: "https://app.geely.com/api/v1/userSign/sign/risk",
    headers,
    body,
  });
}

let deadlineAt = 0; // 本次运行总时长上限（时间戳），超限放弃重试
function timeLeftMs() { return deadlineAt ? deadlineAt - Date.now() : Infinity; }

async function signInWithRetry(cred, appVersion) {
  const delays = [0, 3000, 8000];
  let res = null;
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (attempt > 0 && timeLeftMs() < 25000) {
      log("已达总时长预算，放弃继续重试");
      break;
    }
    if (delays[attempt]) {
      log("签到请求失败，" + delays[attempt] / 1000 + " 秒后重试（第 " + attempt + " 次）");
      await sleep(delays[attempt]);
    }
    res = await signInOnce(cred, appVersion);
    if (!isRetryable(res)) return res;
    log("签到请求可重试错误：" + (res.message || res.code));
  }
  return res;
}

async function getSignState(cred) {
  const now = new Date();
  const body = JSON.stringify({
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1),
  });
  const res = await httpRequest({
    url: "https://app.geely.com/api/v1/userSign/getSignMsg",
    headers: {
      token: cred.token,
      "Content-Type": "application/json",
      "User-Agent":
        cred.userAgent ||
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/ios/geelyApp",
    },
    body,
  });
  if (res.code === "success" && res.data) return res.data;
  log("签到状态查询失败：" + (res.message || res.code));
  return null;
}

async function getSignMsg(cred, appVersion) {
  const data = await getSignState(cred);
  if (data && data.continuousSignDay !== undefined) {
    return "本月累计签到：" + data.continuousSignDay + " 天";
  }
  return "";
}

/* ---------------- 自动点赞（签到前置） ----------------
 * 根因纠正（2026-12-25 真机实测）：app.geely.com 点赞接口能记账，
 * 前提是参数类型与 App 一致——flag 必须是字符串 "true"/"false"，
 * sourceType 必须是数字 2。旧版传反（布尔 + 字符串），返回
 * success 却不落账，一度误判为网关域名/签名问题。
 * 记账判据用 getSignMsg 的 likedToday 回读，不靠点赞接口返回值。
 */
const LIKE_ARTICLE_POOL = [
  "2133756609699209216",
  "2133025544659521536",
  "2133019861230698496",
  "2124683418750087168",
  "2133740853057966080",
  "2132402869301895168",
  "2128358553294098432",
  "2128420883784679424",
];

async function likeOnce(cred, appVersion, flag, sourceId) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = md5(
    "cId=" + CID + "&flag=" + flag + "&sourceId=" + sourceId +
    "&sourceType=2&ts=" + ts + SIGN_SALT
  );
  const body = JSON.stringify({
    flag: flag, // 字符串 "true"/"false"，不能传布尔
    ts: String(ts),
    sourceType: 2, // 数字，不能传字符串
    cId: CID,
    sourceId: sourceId,
  });
  const res = await httpRequest({
    url: "https://app.geely.com/api/v2/like/likeOrDisLike/risk",
    headers: {
      "X-Data-Sign": sign,
      appVersion: appVersion,
      deviceSN: cred.devicesn,
      sweet_security_info: JSON.stringify({
        appVersion: appVersion,
        deviceUUID: cred.devicesn,
        geelyDeviceId: cred.devicesn,
      }),
      token: cred.token,
      platform: cred.platform || "iOS",
      "User-Agent": userAgentFor(cred, appVersion),
      "Content-Type": "application/json; charset=UTF-8",
    },
    body,
  });
  log((flag === "true" ? "点赞" : "取消点赞") + "文章 " + sourceId +
      " 返回：" + (res.message || res.code) + " HTTP " + res.__status);
  return res;
}

// 确保今日点赞已记账。返回 { ok, sourceId, line }；
// sourceId 非空表示本次脚本点的赞，签到后需取消。
async function ensureLiked(cred, appVersion, knownState) {
  const state = knownState !== undefined ? knownState : await getSignState(cred);
  if (state && state.likedToday === true) {
    log("点赞阶段：likedToday=true，今天已点赞，不重复点");
    return { ok: true, sourceId: null, line: "社区点赞：今日已点赞（未重复点）" };
  }
  if (!state) {
    // 状态查不到时不盲目点赞，交给签到结果判断
    log("点赞阶段：状态查询失败，跳过自动点赞，直接尝试签到");
    return { ok: true, sourceId: null, line: "社区点赞：状态未知，未自动点赞" };
  }
  log("点赞阶段：likedToday=false，开始自动点赞");
  const dayIndex = Math.floor(Date.now() / 86400000);
  const maxTry = Math.min(3, LIKE_ARTICLE_POOL.length);
  for (let i = 0; i < maxTry; i++) {
    const sourceId = LIKE_ARTICLE_POOL[(dayIndex + i) % LIKE_ARTICLE_POOL.length];
    if (i > 0) await sleep(2000); // 低频，防风控
    const res = await likeOnce(cred, appVersion, "true", sourceId);
    if (res.code !== "success") {
      log("点赞阶段：第 " + (i + 1) + " 篇未成功，换下一篇");
      continue;
    }
    await sleep(1500);
    const after = await getSignState(cred);
    if (after && after.likedToday === true) {
      log("点赞阶段：回读 likedToday=true，记账确认");
      return { ok: true, sourceId: sourceId, line: "社区点赞：自动点赞成功（已回读确认）" };
    }
    log("点赞阶段：接口 success 但回读 likedToday 仍为 false，换下一篇");
  }
  return { ok: false, sourceId: null, line: "社区点赞：自动点赞未记账" };
}

async function getEnergy(cred, appVersion) {
  const res = await httpRequest({
    url: "https://app.geely.com/api/v1/growthSystem/energyBody/summary",
    headers: {
      appVersion: appVersion,
      deviceSN: cred.devicesn,
      token: cred.token,
      platform: cred.platform || "iOS",
      "User-Agent": userAgentFor(cred, appVersion),
    },
  });
  if (res.code === "success" && res.data && res.data.total !== undefined) {
    const total = parseFloat(res.data.total);
    if (!isFinite(total)) return "";
    const prev = readJSON(ENERGY_KEY);
    let delta = "";
    if (prev && typeof prev.total === "number" && prev.date !== todayStr()) {
      const d = Math.round((total - prev.total) * 100) / 100;
      if (d > 0) delta = "（较上次 +" + d + "）";
      else if (d < 0) delta = "（较上次 " + d + "）";
    }
    $persistentStore.write(
      JSON.stringify({ total: total, date: todayStr() }),
      ENERGY_KEY
    );
    return "能量体：" + total + delta;
  }
  return "";
}


function recordFailure() {
  const prev = readJSON(FAIL_KEY) || { streak: 0, lastDate: "" };
  if (prev.lastDate !== todayStr()) {
    prev.streak = (prev.streak || 0) + 1;
    prev.lastDate = todayStr();
    $persistentStore.write(JSON.stringify(prev), FAIL_KEY);
  }
  return prev.streak;
}

function clearFailure() {
  $persistentStore.write(
    JSON.stringify({ streak: 0, lastDate: todayStr() }),
    FAIL_KEY
  );
}

async function runCheckin() {
  // 凭证检查模式：只报告是否已捕获，不签到、不联网、不显示 token 内容
  if (CONFIG.check) {
    const cred = readJSON(STORE_KEY);
    if (!cred || !cred.token || !cred.devicesn) {
      notify(
        "尚未捕获 token ❌",
        "本地还没有保存凭证。请确认插件与 MitM 已开启，然后打开吉利汽车 App（必要时退出账号重新登录）再检查。"
      );
    } else {
      const when = cred.capturedAt
        ? new Date(cred.capturedAt).toLocaleString("zh-CN", { hour12: false })
        : "未知（旧版本捕获）";
      const tpl = readJSON(LIKE_TEMPLATE_KEY);
      const tplLine = tpl && tpl.capturedAt
        ? new Date(tpl.capturedAt).toLocaleString("zh-CN", { hour12: false }) +
          "（仅诊断；自动点赞走 app 域名，不依赖此记录）"
        : "无记录（不影响自动点赞）";
      notify(
        "已捕获 token ✅",
        "捕获时间：" + when +
          "\n最近见到凭证：" + (cred.lastSeenAt ? new Date(cred.lastSeenAt).toLocaleString("zh-CN", { hour12: false }) : "未知") +
          "\nApp 版本：" + (cred.appVersion || "未知") +
          "\ntoken 长度：" + String(cred.token).length +
          "\ndeviceSN 长度：" + String(cred.devicesn).length +
          "\n今天签到状态：" +
          ($persistentStore.read(LAST_SIGN_KEY) === todayStr() ? "已签到" : "未记录") +
          "\n上次签到日期：" + ($persistentStore.read(LAST_SIGN_KEY) || "无") +
          "\n连续失败：" + ((readJSON(FAIL_KEY) || {}).streak || 0) + " 天" +
          "\n能量体记录：" +
          ((readJSON(ENERGY_KEY) || {}).total !== undefined
            ? (readJSON(ENERGY_KEY) || {}).total
            : "无") +
          "\n最近 App 内点赞：" + tplLine
      );
    }
    return finish();
  }

  // 今天已经签到成功过就直接跳过（13:10 的补签任务靠这个防重复）
  const today = todayStr();
  if (!CONFIG.force && $persistentStore.read(LAST_SIGN_KEY) === today) {
    log("今天（" + today + "）已签到成功，跳过本次任务");
    return finish();
  }

  const cred = readJSON(STORE_KEY);
  if (!cred || !cred.token || !cred.devicesn) {
    notify(
      "尚未获取凭证 ❌",
      "请先开启 MitM 与捕获脚本，打开一次吉利汽车 App 获取 token 后再运行。"
    );
    return finish();
  }

  // 总时长预算：定时任务 timeout=300s，手动 timeout=180s，均预留余量
  deadlineAt = Date.now() + (CONFIG.delayMax > 0 ? 270 : 150) * 1000;
  try {
    if (CONFIG.delayMax > 0) {
      const delaySec = Math.floor(Math.random() * (CONFIG.delayMax + 1));
      if (delaySec > 0) {
        log("随机延迟 " + delaySec + " 秒后签到");
        await sleep(delaySec * 1000);
      }
    }

    const appVersion = await getAppVersion(cred.appVersion);
    log("使用 App 版本：" + appVersion);

    // 先查状态：今天已签到直接短路，不重复点赞/签到。
    const preState = await getSignState(cred);
    if (preState && preState.toDaySign === true) {
      log("状态回读：toDaySign=true，今天已签到，短路跳过（likedToday=" +
          preState.likedToday + "）");
      $persistentStore.write(today, LAST_SIGN_KEY);
      clearFailure();
      if (CONFIG.notify !== 0) {
        notify("", "签到：今天已签到" +
          (preState.continuousSignDay !== undefined
            ? "\n本月累计签到：" + preState.continuousSignDay + " 天" : ""));
      }
      return finish();
    }

    // 点赞前置：likedToday=false 才自动点赞，回读确认后才签到。
    const likeRes = await ensureLiked(cred, appVersion, preState);
    const likeLine = likeRes.line;
    if (!likeRes.ok) {
      const streak = recordFailure();
      notify(
        "签到待手动点赞 ⚠️",
        "自动点赞未记账（已试文章池多篇并回读确认）。" +
          "\n请打开吉利汽车 App，给任意社区内容点赞一次；" +
          "点赞后 13:10 / 21:10 补签会自动完成签到，也可以手动运行测试立即签。" +
          (streak >= 2 ? "\n已连续 " + streak + " 天未签上。" : "")
      );
      return finish();
    }
    log("签到阶段：点赞前置已满足，开始签到");
    let res = await signInWithRetry(cred, appVersion);
    // 风控类返回：等 60 秒换新时间戳再试一次（手动测试不等待）
    if (
      res.code !== "success" &&
      /风控|频繁|稍后|risk/i.test(res.message || "") &&
      CONFIG.delayMax > 0 &&
      timeLeftMs() > 100000
    ) {
      log("疑似风控返回，60 秒后重试一次");
      await sleep(60000);
      res = await signInWithRetry(cred, appVersion);
    }
    const message = res.message || res.code || "未知结果";
    const alreadySigned = /已签到/.test(message);
    const success = res.code === "success" || alreadySigned;

    const looksExpired =
      !alreadySigned &&
      (res.__status === 401 ||
        res.__status === 403 ||
        /token|登录|失效|过期|重新登录/i.test(message));

    if (looksExpired) {
      const streak = recordFailure();
      notify(
        "凭证可能已失效 ⚠️",
        "签到返回：" + message +
          "\n请打开吉利汽车 App 重新捕获 token（必要时退出后重新登录）。" +
          (streak >= 2 ? "\n已连续 " + streak + " 天失败，请尽快处理。" : "")
      );
      return finish();
    }

    if (!success) {
      const streak = recordFailure();
      const needLike = /点赞/.test(message);
      if (needLike) {
        // 业务前置未完成，不是签名/凭证问题：明确提醒手动点赞。
        log("签到被拒：未完成内容点赞（业务前置），自动点赞未能记账，需手动兜底");
        notify(
          "签到待手动点赞 ⚠️",
          "签到返回：" + message +
            "\n自动点赞未记账，请打开吉利汽车 App，给任意社区内容点赞一次；" +
            "点赞后 13:10 / 21:10 补签会自动完成签到，也可以手动运行测试立即签。" +
            (streak >= 2 ? "\n已连续 " + streak + " 天未签上。" : "")
        );
        return finish();
      }
      const kind =
        res.code === "network_error"
          ? (/超时/.test(message) ? "网络超时" : "网络异常")
          : /风控|频繁|稍后|risk/i.test(message)
            ? "疑似风控"
            : "接口返回异常";
      notify(
        "签到失败（" + kind + "）❌",
        "签到返回：" + message +
          "\n稍后补签任务会再试一次，也可以手动运行测试。" +
          (streak >= 2 ? "\n已连续 " + streak + " 天失败，建议打开 App 手动签到并检查凭证。" : "")
      );
      return finish();
    }

    clearFailure();

    // 成功或今日已签到：记录日期，13:10 的补签任务会自动跳过
    $persistentStore.write(today, LAST_SIGN_KEY);

    // 成功后并行查询累计天数与能量体（最长约 20s，纳入预算）。
    let extra = [];
    if (timeLeftMs() > 30000) {
      extra = await Promise.all([
        getSignMsg(cred, appVersion).catch(() => ""),
        getEnergy(cred, appVersion).catch(() => ""),
      ]);
    } else {
      log("剩余预算不足，跳过签到后查询");
    }
    // 签到成功后取消本次脚本的点赞（当日 likedToday 记录不回溯）。
    let finalLikeLine = likeLine;
    if (likeRes.sourceId) {
      if (timeLeftMs() > 25000) {
        try {
          await sleep(2000);
          const unlikeRes = await likeOnce(cred, appVersion, "false", likeRes.sourceId);
          finalLikeLine += unlikeRes.code === "success" ? "（已取消）" : "（取消失败）";
        } catch (e) {
          finalLikeLine += "（取消异常）";
          log("取消点赞异常: " + (e && e.message ? e.message : e));
        }
      } else {
        finalLikeLine += "（预算不足，未取消）";
        log("剩余预算不足，跳过取消点赞");
      }
    }
    if (CONFIG.notify !== 0) {
      notify("", ["签到：" + message, finalLikeLine]
        .concat(extra.filter(Boolean)).join("\n"));
    }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    log("签到异常: " + msg);
    notify("签到异常 ❌", msg);
  }
  finish();
}

/* ---------------- 入口 ---------------- */

if (typeof $request !== "undefined" && $request) {
  captureToken();
} else {
  runCheckin();
}

/* ---------------- 纯 JS MD5（避免远程加载 CryptoJS） ----------------
 * 标准 MD5 算法实现，输入按 UTF-8 编码，输出小写十六进制。
 * 已用空串、"abc" 等标准向量验证。
 */

function md5(input) {
  function utf8Bytes(str) {
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) {
        bytes.push(c);
      } else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        const c2 = str.charCodeAt(++i);
        const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        bytes.push(
          0xe0 | (c >> 12),
          0x80 | ((c >> 6) & 0x3f),
          0x80 | (c & 0x3f)
        );
      }
    }
    return bytes;
  }

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = [];
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
  }

  const bytes = utf8Bytes(input);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  // 64 位小端长度（本脚本输入很短，高 32 位为 0）
  for (let i = 0; i < 4; i++) bytes.push((bitLen >>> (8 * i)) & 0xff);
  for (let i = 0; i < 4; i++) bytes.push(0);

  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;

  const leftRotate = (x, c) => (x << c) | (x >>> (32 - c));

  for (let chunk = 0; chunk < bytes.length; chunk += 64) {
    const M = [];
    for (let i = 0; i < 16; i++) {
      const j = chunk + i * 4;
      M[i] =
        bytes[j] |
        (bytes[j + 1] << 8) |
        (bytes[j + 2] << 16) |
        (bytes[j + 3] << 24);
    }

    let A = a0, B = b0, C = c0, D = d0;

    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) | 0;
      A = D;
      D = C;
      C = B;
      B = (B + leftRotate(F, S[i])) | 0;
    }

    a0 = (a0 + A) | 0;
    b0 = (b0 + B) | 0;
    c0 = (c0 + C) | 0;
    d0 = (d0 + D) | 0;
  }

  function toHexLE(n) {
    let s = "";
    for (let i = 0; i < 4; i++) {
      const b = (n >>> (8 * i)) & 0xff;
      s += (b < 16 ? "0" : "") + b.toString(16);
    }
    return s;
  }

  return toHexLE(a0) + toHexLE(b0) + toHexLE(c0) + toHexLE(d0);
}
