/*
 * 九号出行 App 自动签到（Loon 本地版 v1.0，2026-12-22）
 *
 * 两种运行模式，共用同一个文件：
 *   1) http-request 模式：打开九号出行签到页时，自动捕获请求头里的
 *      Authorization + device_id，存入 $persistentStore。凭证没变化时静默。
 *   2) cron / generic 模式：先查签到状态，未签到才签到，已签自动跳过。
 *
 * 接口（2026-12-22 真机抓包确认）：
 *   状态 GET  /portal/api/user-sign/v2/status?t=<毫秒时间戳>
 *   签到 POST /portal/api/user-sign/v2/sign   body: {"deviceId":"..."}
 *   H5 页面发的是加密 body，服务端同时接受上面的明文 body
 *   （社区脚本 waistu/Ninebot、KotoriMinami/qinglong-sign 同此写法）。
 *
 * 说明：
 *   - Authorization 等同于登录凭证，只保存在本机 Loon 的持久化存储里，
 *     本脚本不会把凭证打印到日志或通知中，也不要分享给任何人。
 *   - 凭证失效时重新打开 App 签到页即可重新捕获。
 *   - 仅供本人账号日常签到使用，自动化可能触发 App 风控或违反其
 *     用户协议，风险自担。
 */

const STORE_KEY = "ninebot_val";
const LAST_SIGN_KEY = "ninebot_last_sign";
const BASE = "https://cn-cbu-gateway.ninebot.com";

let finished = false;

function done(result) {
  if (finished) return;
  finished = true;
  $done(result || {});
}

function notify(subtitle, body) {
  console.log(`[九号出行签到] ${subtitle || ""} ${body || ""}`);
  $notification.post("九号出行签到", subtitle || "", body || "");
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function readStore() {
  try {
    const raw = $persistentStore.read(STORE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

/* ---------- 捕获模式 ---------- */

function capture() {
  const headers = $request.headers || {};
  const lower = {};
  Object.keys(headers).forEach((k) => {
    lower[k.toLowerCase()] = headers[k];
  });
  const authorization = lower["authorization"] || "";
  const deviceId =
    lower["device_id"] || lower["deviceid"] || lower["device-id"] || lower["uid"] || "";
  if (!authorization || !deviceId) {
    done({});
    return;
  }
  const prev = readStore();
  const val = {
    authorization,
    deviceId,
    userAgent: lower["user-agent"] || (prev && prev.userAgent) || "",
    capturedAt: Date.now(),
  };
  const changed =
    !prev ||
    prev.authorization !== authorization ||
    prev.deviceId !== deviceId;
  $persistentStore.write(JSON.stringify(val), STORE_KEY);
  if (changed) {
    notify("凭证已捕获", "九号出行自动签到已就绪，每天定时自动签到。");
  }
  done({});
}

/* ---------- 签到模式 ---------- */

function request(method, url, headers, body) {
  return new Promise((resolve) => {
    const params = { url, headers, timeout: 15000, node: "DIRECT", insecure: false };
    if (body !== undefined) params.body = body;
    $httpClient[method](params, (error, response, data) => {
      if (error) {
        resolve({ error: String(error) });
        return;
      }
      let json = null;
      try {
        json = JSON.parse(data);
      } catch (e) {
        /* 非 JSON 响应按失败处理 */
      }
      resolve({ status: response && response.status, json, data });
    });
  });
}

function buildHeaders(val) {
  return {
    Accept: "application/json, text/plain, */*",
    Authorization: val.authorization,
    "Accept-Language": "zh-CN,zh-Hans;q=0.9",
    "Content-Type": "application/json",
    Origin: "https://h5-bj.ninebot.com",
    Referer: "https://h5-bj.ninebot.com/",
    from_platform_1: "1",
    language: "zh",
    device_id: val.deviceId,
    "User-Agent":
      val.userAgent ||
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Segway v6",
  };
}

async function status(val) {
  const url = `${BASE}/portal/api/user-sign/v2/status?t=${Date.now()}`;
  return request("get", url, buildHeaders(val));
}

async function sign(val) {
  const url = `${BASE}/portal/api/user-sign/v2/sign`;
  return request(
    "post",
    url,
    buildHeaders(val),
    JSON.stringify({ deviceId: val.deviceId })
  );
}

function isAuthFailure(res) {
  if (res.status === 401 || res.status === 403) return true;
  const msg = (res.json && (res.json.msg || res.json.message)) || "";
  return /登录|授权|token|auth/i.test(msg);
}

async function runSign() {
  const val = readStore();
  if (!val || !val.authorization || !val.deviceId) {
    notify("未捕获凭证", "打开九号出行签到页一次，即可自动捕获凭证。");
    done({});
    return;
  }

  const st = await status(val);
  if (st.error || !st.json || st.json.code !== 0) {
    if (isAuthFailure(st)) {
      notify("凭证失效", "打开九号出行签到页重新捕获凭证。");
    } else {
      notify(
        "状态查询失败",
        st.error || (st.json && st.json.msg) || `HTTP ${st.status || "?"}`
      );
    }
    done({});
    return;
  }

  const data = st.json.data || {};
  if (data.currentSignStatus === 1) {
    $persistentStore.write(todayStr(), LAST_SIGN_KEY);
    notify("今日已签到", `连续签到 ${data.consecutiveDays || 0} 天，无需重复签到。`);
    done({});
    return;
  }

  const res = await sign(val);
  if (res.json && res.json.code === 0) {
    $persistentStore.write(todayStr(), LAST_SIGN_KEY);
    const after = await status(val);
    const days =
      after.json && after.json.data
        ? after.json.data.consecutiveDays
        : data.consecutiveDays;
    notify("签到成功", `连续签到 ${days || 0} 天。`);
  } else if (isAuthFailure(res)) {
    notify("凭证失效", "打开九号出行签到页重新捕获凭证。");
  } else {
    notify(
      "签到失败",
      res.error || (res.json && res.json.msg) || `HTTP ${res.status || "?"}`
    );
  }
  done({});
}

function runCheck() {
  const val = readStore();
  if (!val || !val.authorization) {
    notify("未捕获凭证", "打开九号出行签到页一次，即可自动捕获凭证。");
  } else {
    const when = val.capturedAt
      ? new Date(val.capturedAt).toLocaleString("zh-CN", { hour12: false })
      : "未知";
    notify(
      "凭证已就绪",
      `捕获于 ${when}\n上次签到日期：${$persistentStore.read(LAST_SIGN_KEY) || "无"}`
    );
  }
  done({});
}

/* ---------- 入口 ---------- */

const isCapture = typeof $request !== "undefined" && $request && $request.url;
const scriptName =
  (typeof $script !== "undefined" && $script && $script.name) || "";

if (isCapture) {
  capture();
} else if (/凭证检查/.test(scriptName)) {
  runCheck();
} else {
  runSign();
}
