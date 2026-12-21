// 九号出行自动签到 for Loon
// 接口: cn-cbu-gateway.ninebot.cn/app-api/api/user-sign/v2/*
// 请求体为加密字段 a，无法本地生成；捕获模式保存状态/签到两个接口的
// 白名单请求头与原始请求体，签到模式原样重放。凭证只存本地，日志不打原文。

const KEY = "ninebot_sign_state_v1";
const BASE = "https://cn-cbu-gateway.ninebot.cn/app-api/api/user-sign/v2";
const HEADER_WHITELIST = [
  "access-token", "access_token", "device-id", "authorization",
  "content-type", "user-agent", "app-version", "platform", "language"
];
const START = Date.now();
const BUDGET_MS = 270000;

function notify(title, sub, body) { $notification.post(title, sub || "", body || ""); }
function log(msg) { console.log("[ninebot] " + msg); }
function timeLeft() { return BUDGET_MS - (Date.now() - START); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function loadState() {
  try { return JSON.parse($persistentStore.read(KEY) || "{}"); } catch (e) { return {}; }
}
function saveState(st) { $persistentStore.write(JSON.stringify(st), KEY); }

// ---------- 捕获模式 ----------
function capture() {
  const url = $request.url || "";
  log("capture hit, path=" + url.split("?")[0].split("/").slice(-3).join("/"));
  const isStatus = url.indexOf("/my-page/status") !== -1;
  const isSign = /\/sign(\?|$)/.test(url);
  if (!isStatus && !isSign) return $done({});

  const headers = {};
  for (const k in $request.headers) {
    if (HEADER_WHITELIST.indexOf(k.toLowerCase()) !== -1) headers[k] = $request.headers[k];
  }
  const st = loadState();
  const before = JSON.stringify(st);
  if (Object.keys(headers).length) st.headers = headers;
  const body = typeof $request.body === "string" ? $request.body : "";
  if (body) {
    if (isStatus) st.statusBody = body;
    if (isSign) st.signBody = body;
  }
  st.capturedAt = new Date().toISOString();
  saveState(st);
  if (JSON.stringify(st) !== before) {
    const parts = [];
    if (st.headers) parts.push("令牌");
    if (st.statusBody) parts.push("状态请求");
    if (st.signBody) parts.push("签到请求");
    notify("九号出行签到", "凭证已保存", "已捕获：" + parts.join("、") + "。之后每天自动签到。");
    log("captured " + (isStatus ? "status" : "sign") + ", headers=" + Object.keys(headers).length + ", bodyLen=" + body.length);
  }
  $done({});
}

// ---------- 请求 ----------
function post(path, st, body) {
  return new Promise(resolve => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; resolve({ error: "timeout" }); }
    }, 20000);
    $httpClient.post(
      { url: BASE + path, headers: st.headers || {}, body: body || "{}" },
      (error, response, data) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        let json = null;
        try { json = JSON.parse(data); } catch (e) {}
        resolve({ error: error || null, status: response ? response.status : 0, json });
      }
    );
  });
}

function classify(res) {
  if (!res || res.error) return res && res.error === "timeout" ? "网络超时" : "网络错误";
  if (res.status === 401 || res.status === 403) return "凭证失效";
  if (!res.json) return "响应异常";
  const msg = String(res.json.msg || res.json.message || "");
  if (/token|登录|未授权|unauthor/i.test(msg)) return "凭证失效";
  if (/频繁|风控|risk|稍后再试/i.test(msg)) return "疑似风控";
  return msg || ("code=" + res.json.code);
}

async function runSign(manual) {
  const st = loadState();
  if (!st.headers || !st.statusBody) {
    notify("九号出行签到", "还没有凭证", "请先打开九号出行 App 的签到页面一次，捕获令牌后再试。");
    return $done();
  }
  if (!manual) await sleep(Math.floor(Math.random() * 60000));

  for (let attempt = 1; attempt <= 3; attempt++) {
    const statusRes = await post("/my-page/status", st, st.statusBody);
    log("status attempt=" + attempt + " http=" + statusRes.status + " code=" + (statusRes.json && statusRes.json.code));
    if (!statusRes.error && statusRes.json && statusRes.json.code === 0) {
      const d = statusRes.json.data || {};
      const days = d.consecutiveDays || d.signDays || 0;
      const doneToday = d.currentSignStatus === 1 || d.todaySigned === true || d.isSign === 1;
      if (doneToday) {
        notify("九号出行签到", "今日已签到", days ? "已连续签到 " + days + " 天" : "");
        return $done();
      }
      if (!st.signBody) {
        notify("九号出行签到", "缺签到请求样本", "请在 App 里手动签到一次，捕获签到请求后明天起自动签到。");
        return $done();
      }
      const signRes = await post("/sign", st, st.signBody);
      log("sign http=" + signRes.status + " code=" + (signRes.json && signRes.json.code));
      if (!signRes.error && signRes.json && signRes.json.code === 0) {
        notify("九号出行签到", "签到成功", days ? "已连续签到 " + (days + 1) + " 天" : "");
        return $done();
      }
      const why = classify(signRes);
      if (why === "凭证失效") {
        notify("九号出行签到", "签到失败：凭证失效", "请打开九号出行 App 签到页重新捕获。");
        return $done();
      }
      if (attempt === 3 || timeLeft() < 60000) {
        notify("九号出行签到", "签到失败：" + why, "已重试 " + attempt + " 次，补签任务会再试。");
        return $done();
      }
    } else {
      const why = classify(statusRes);
      if (why === "凭证失效") {
        notify("九号出行签到", "状态查询失败：凭证失效", "请打开九号出行 App 签到页重新捕获。");
        return $done();
      }
      if (attempt === 3 || timeLeft() < 60000) {
        notify("九号出行签到", "状态查询失败：" + why, "已重试 " + attempt + " 次，补签任务会再试。");
        return $done();
      }
    }
    await sleep(5000 * attempt);
  }
  $done();
}

function check() {
  const st = loadState();
  const has = v => (v ? "有" : "缺");
  log("check headers=" + has(st.headers) + " statusBody=" + has(st.statusBody) + " signBody=" + has(st.signBody));
  notify("九号出行签到", "凭证检查",
    "令牌：" + has(st.headers) + "；状态请求：" + has(st.statusBody) +
    "；签到请求：" + has(st.signBody) +
    (st.capturedAt ? "；捕获于 " + st.capturedAt.slice(0, 10) : ""));
  $done();
}

// ---------- 入口 ----------
let arg = {};
if (typeof $argument === "object" && $argument) arg = $argument;
else if (typeof $argument === "string" && $argument) {
  if ($argument === "manual" || $argument === "check") arg.mode = $argument;
  try { arg = JSON.parse($argument); } catch (e) {
    $argument.split(",").forEach(pair => {
      const i = pair.indexOf("=");
      if (i > 0) arg[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
    });
  }
}
log("entry mode=" + (arg.mode || "cron") + " hasRequest=" + (typeof $request !== "undefined" && !!($request && $request.url)));
if (typeof $request !== "undefined" && $request && $request.url) {
  capture();
} else if (arg.mode === "check") {
  check();
} else {
  runSign(arg.mode === "manual");
}
