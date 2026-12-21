//2026/12/19
/*
@Name：拼多多打卡（自动获取 CK）
@Author：TG@ZenMoFiShi
@Version：1.0.0
[rewrite_local]
^https:\/\/m\.pinduoduo\.net\/ url script-request-header https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/pdddk.js?v=1.0.0
^https:\/\/api\.pinduoduo\.com\/api\/ url script-request-header https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/pdddk.js?v=1.0.0
^https:\/\/mobile\.yangkeduo\.com\/ url script-request-header https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/pdddk.js?v=1.0.0

[task_local]
18 8 * * * https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/pdddk.js?v=1.0.0, tag=拼多多打卡, require-devices=18784FD7C73A, enabled=true

[MITM]
hostname = m.pinduoduo.net, api.pinduoduo.com, mobile.yangkeduo.com
*/

const PDD_NAME = "拼多多打卡";
const PDD_STATE_KEY = "pdd_qx_state_v1";
const PDD_API_BASE = "https://m.pinduoduo.net/proxy/api/api";
const PDD_DEFAULT_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Model/iPhone15,3 phh_ios_version/8.35.0 phh_ios_build/202612071710 pversion/0";
const PDD_PAGE_URL = "https://m.pinduoduo.net/tandy_vase.html?__rp_name=xbrand_points_landing&_pdd_fs=1&_pdd_tc=ffffff&_pdd_sbs=1&access_from=home&anchor_module=point_sign_module";

function pddHeader(headers, name) {
    const keys = Object.keys(headers || {});
    const target = String(name).toLowerCase();
    for (let i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === target) return String(headers[keys[i]] || "");
    }
    return "";
}

function pddLoad() {
    try {
        const raw = $persistentStore.read(PDD_STATE_KEY);
        const obj = JSON.parse(raw || "{}");
        return obj && typeof obj === "object" ? obj : {};
    } catch (e) {
        return {};
    }
}

function pddSave(state) {
    $persistentStore.write(JSON.stringify(state), PDD_STATE_KEY);
}

function pddNotify(title, body) {
    console.log("[拼多多打卡] " + title + (body ? " | " + body : ""));
    $notification.post(PDD_NAME, title, body || "");
}

function pddLog(text) {
    console.log("[拼多多打卡] " + text);
}

function pddError(err) {
    return (err && (err.message || err.error)) || String(err || "未知错误");
}

function pddSleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function pddParseCookie(str) {
    const map = {};
    String(str || "").split(";").forEach(part => {
        const idx = part.indexOf("=");
        if (idx <= 0) return;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (key) map[key] = val;
    });
    return map;
}

function pddCookieLine(map) {
    return Object.keys(map || {}).filter(k => map[k] !== undefined && map[k] !== "").map(k => k + "=" + map[k]).join("; ");
}

function pddMergeCookies(dst, src) {
    let changed = false;
    Object.keys(src || {}).forEach(key => {
        const val = String(src[key] === undefined ? "" : src[key]);
        if (!val) return;
        if (String(dst[key] === undefined ? "" : dst[key]) !== val) {
            dst[key] = val;
            changed = true;
        }
    });
    return changed;
}

function pddNum(val, fallback) {
    const n = Number(val);
    return isFinite(n) ? n : fallback;
}

function pddCaptureRequest(req) {
    const url = String((req && req.url) || "");
    const headers = (req && req.headers) || {};
    const st = pddLoad();
    const isApiHost = /^https?:\/\/api\.pinduoduo\.com\//i.test(url);
    if (!st.cookies || typeof st.cookies !== "object") st.cookies = {};

    let dirty = false;
    const oldToken = st.token || "";

    // 只保存打卡必需的 Cookie 项，其余一律不落盘；旧版本多存的项一并清理
    const PDD_COOKIE_KEYS = ["PDDAccessToken", "pdd_user_id", "pdd_user_uin"];
    const cookieMap = pddParseCookie(pddHeader(headers, "cookie"));
    // 换账号防护：本次请求带来新 token 时，先清空旧 uid/uin/anti-token，
    // 只用本次请求携带的字段重建，避免新 token 配旧 uid 的混合凭证
    const incomingToken = pddHeader(headers, "accesstoken").trim() || cookieMap.PDDAccessToken || "";
    if (incomingToken && oldToken && incomingToken !== oldToken) {
        st.uid = "";
        st.uin = "";
        st.antiToken = "";
        delete st.cookies.pdd_user_id;
        delete st.cookies.pdd_user_uin;
        dirty = true;
        pddLog("检测到 token 变化，已清空旧 uid/uin/anti-token 待重建");
    }
    const keptCookies = {};
    PDD_COOKIE_KEYS.forEach(k => { if (cookieMap[k]) keptCookies[k] = cookieMap[k]; });
    if (Object.keys(keptCookies).length && pddMergeCookies(st.cookies, keptCookies)) dirty = true;
    Object.keys(st.cookies).forEach(k => {
        if (PDD_COOKIE_KEYS.indexOf(k) < 0) { delete st.cookies[k]; dirty = true; }
    });
    if (st.apiCookies) { delete st.apiCookies; dirty = true; }

    const hdrToken = pddHeader(headers, "accesstoken").trim();
    const web = st.cookies || {};

    if (hdrToken) {
        if (hdrToken !== oldToken) {
            st.token = hdrToken;
            st.cookies = st.cookies || {};
            st.cookies.PDDAccessToken = hdrToken;
            dirty = true;
        }
    } else if (web.PDDAccessToken && web.PDDAccessToken !== oldToken) {
        st.token = web.PDDAccessToken;
        dirty = true;
    }

    const uidMatch = url.match(/[?&]pdduid=(\d+)/);
    const uidCandidate = (uidMatch && uidMatch[1] !== "0" ? uidMatch[1] : "") || (web.pdd_user_id && web.pdd_user_id !== "0" ? web.pdd_user_id : "");
    if (uidCandidate && uidCandidate !== "0" && uidCandidate !== st.uid) {
        st.uid = uidCandidate;
        dirty = true;
    }
    if (web.pdd_user_uin && web.pdd_user_uin !== st.uin) {
        st.uin = web.pdd_user_uin;
        dirty = true;
    }

    const anti = pddHeader(headers, "anti-token").trim();
    if (anti && anti.length >= 20 && anti !== st.antiToken) {
        st.antiToken = anti;
        dirty = true;
    }

    const ua = pddHeader(headers, "user-agent").trim();
    if (ua && !isApiHost && /iPhone|iPad|Android/i.test(ua) && ua !== st.ua) {
        st.ua = ua;
        dirty = true;
    }

    const referer = pddHeader(headers, "referer").trim();
    if (referer && /xbrand_points_landing|tandy_vase/i.test(referer) && referer !== st.pageUrl) {
        st.pageUrl = referer;
        dirty = true;
    }

    const tokenChanged = !!(st.token && st.token !== oldToken);
    if (dirty) {
        st.updatedAt = Date.now();
        pddSave(st);
        if (tokenChanged) {
            pddLog("CK 已" + (oldToken ? "更新" : "获取") + "，Cookie 项数=" + Object.keys(st.cookies || {}).length + "，anti-token=" + (st.antiToken ? "有" : "无"));
            if (!oldToken) {
                pddNotify("CK 获取成功", "登录凭证已自动保存，每日自动打卡");
            } else {
                pddNotify("CK 已更新", "已捕获新的登录凭证");
            }
        }
    }
}

function pddBuildCookie(st) {
    const map = Object.assign({}, st.cookies || {});
    if (st.token) map.PDDAccessToken = st.token;
    if (st.uid) map.pdd_user_id = st.uid;
    if (st.uin) map.pdd_user_uin = st.uin;
    return pddCookieLine(map);
}

function pddPostOnce(st, path, payload) {
    const url = PDD_API_BASE + path + (path.indexOf("?") >= 0 ? "&" : "?") + "pdduid=" + encodeURIComponent(st.uid || "0");
    const headers = {
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
        "Content-Type": "application/json;charset=UTF-8",
        "Origin": "https://m.pinduoduo.net",
        "Referer": st.pageUrl || PDD_PAGE_URL,
        "User-Agent": st.ua || PDD_DEFAULT_UA,
        "Cookie": pddBuildCookie(st),
        "p-mode": "1"
    };
    if (st.antiToken) headers["anti-token"] = st.antiToken;
    const opts = {
        url: url,
        method: "POST",
        headers: headers,
        body: JSON.stringify(payload || {}),
        timeout: 15000,
        node: "DIRECT"
    };
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error("请求超时"));
        }, 20000);
        $httpClient.post(opts, (err, res, data) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (err) { reject(new Error(pddError(err))); return; }
            let json = null;
            try { json = JSON.parse(data || ""); } catch (e) { json = null; }
            resolve({ status: res && res.status, json: json, body: data || "" });
        });
    });
}

let pddDeadlineAt = 0; // 本次运行总时长上限（时间戳），超限放弃重试
async function pddPost(st, path, payload) {
    let lastErr = null;
    for (let i = 0; i < 3; i++) {
        if (pddDeadlineAt && Date.now() > pddDeadlineAt) {
            throw new Error("请求超时（已达总时长上限，放弃重试）");
        }
        try {
            const res = await pddPostOnce(st, path, payload);
            if (res.status >= 500 && i < 2) { await pddSleep(3000 * (i + 1)); continue; }
            return res;
        } catch (e) {
            lastErr = e;
            if (i < 2) await pddSleep(3000 * (i + 1));
        }
    }
    throw lastErr || new Error("请求失败");
}

function pddRespCode(json) {
    if (!json || typeof json !== "object") return null;
    if (json.error_code !== undefined && json.error_code !== null) return pddNum(json.error_code, null);
    if (json.errorCode !== undefined && json.errorCode !== null) return pddNum(json.errorCode, null);
    return null;
}

function pddRespMsg(json) {
    if (!json || typeof json !== "object") return "";
    return String(json.error_msg || json.errorMsg || json.message || json.toast || "");
}

function pddIsAuthFail(json) {
    const code = pddRespCode(json);
    return code === 40001 || code === 40003 || code === 43058;
}

function pddIsRisk(json) {
    const code = pddRespCode(json);
    const msg = pddRespMsg(json);
    return code === 54001 || code === 54002 || code === 54003 || code === 43042 || code === 10018 || /风控|验证|拦截|频繁|异常|anti/i.test(msg);
}

function pddAnalyzeIndex(json) {
    const root = (json && (json.result || json.data)) || {};
    const signIn = root.signIn || root.sign_in || {};
    const rawList = signIn.sevenSignItemList || signIn.seven_sign_item_list || [];
    const list = Array.isArray(rawList) ? rawList : [];
    const btn = signIn.signBtnStatus !== undefined ? pddNum(signIn.signBtnStatus, -1) : pddNum(signIn.sign_btn_status, -1);
    let today = null;
    for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (it && (it.todayItem === true || it.today_item === true)) { today = it; break; }
    }
    if (!today) {
        for (let i = 0; i < list.length; i++) {
            const it = list[i];
            if (it && (pddNum(it.status, -1) === 0 || pddNum(it.status, -1) === 3)) { today = it; break; }
        }
    }
    const status = today ? pddNum(today.status, -1) : -1;
    const isDraw = !!(today && (today.isDraw === true || today.is_draw === true));
    let state = "unknown";
    if (isDraw) state = "draw";
    else if (today && status === 0) state = "can";
    else if (today && (status === 1 || status === 3)) state = "signed";
    else if (!today && btn === 0) state = "can";
    else if (!today && btn > 0) state = "signed";
    else if (status === 4) state = "notSign";
    const daysRaw = signIn.signInStatus !== undefined ? signIn.signInStatus : signIn.sign_in_status;
    const days = daysRaw !== undefined && daysRaw !== null && daysRaw !== "" && isFinite(Number(daysRaw)) ? Number(daysRaw) : null;
    const pointRaw = root.point !== undefined ? root.point : root.userPoint;
    const point = pointRaw !== undefined && pointRaw !== null && pointRaw !== "" && isFinite(Number(pointRaw)) ? Number(pointRaw) : null;
    return {
        state: state,
        status: status,
        btn: btn,
        isDraw: isDraw,
        days: days,
        point: point,
        hasSignModule: !!(root.signIn || root.sign_in)
    };
}

function pddSummary(info) {
    const parts = [];
    if (info && info.point !== null && info.point !== undefined) parts.push("积分：" + info.point);
    if (info && info.days !== null && info.days !== undefined) parts.push("连续打卡：" + info.days + " 天");
    return parts.join("\n");
}

async function pddCron() {
    const st = pddLoad();
    const isManual = /手动测试/.test((typeof $script !== "undefined" && $script && $script.name) || "");
    // 总时长预算：定时任务 timeout=300s，手动 timeout=240s，均预留 30s 余量
    pddDeadlineAt = Date.now() + (isManual ? 210 : 270) * 1000;
    if (!isManual && st.lastRunDate === pddToday() && (st.lastResult === "signed" || st.lastResult === "draw")) {
        pddLog("今日已完成，跳过补打");
        return;
    }
    if (!isManual) {
        const delaySec = Math.floor(Math.random() * 61);
        pddLog("随机延迟 " + delaySec + " 秒");
        await pddSleep(delaySec * 1000);
    }
    if (!st.token && !st.uid) {
        pddNotify("未获取到 CK", "请先打开拼多多 → 百亿补贴会员页（打卡页）一次，自动获取登录凭证");
        return;
    }
    if (!st.token || !st.uid) {
        pddNotify("CK 不完整", "缺少 " + (!st.token ? "PDDAccessToken" : "pdd_user_id") + "，请打开拼多多百亿补贴会员页一次");
        return;
    }
    pddLog("开始打卡");

    let indexRes;
    try {
        indexRes = await pddPost(st, "/brand-burberry/bybt_point/index", { access_from: "home", isPostRisk: true });
    } catch (e) {
        st.failStreak = (st.failStreak || 0) + 1; pddSave(st);
        pddNotify(/超时/.test(pddError(e)) ? "打卡失败（网络超时）" : "打卡失败（网络异常）", "网络请求失败：" + pddError(e) + (st.failStreak >= 2 ? "\n已连续失败 " + st.failStreak + " 次，请打开拼多多打卡页刷新 CK" : ""));
        return;
    }
    pddLog("index HTTP=" + indexRes.status + " code=" + pddRespCode(indexRes.json));

    if (pddIsAuthFail(indexRes.json)) {
        pddNotify("拼多多 CK 已失效", "请打开拼多多 App 或百亿补贴会员打卡页一次，自动捕获新的 CK");
        return;
    }
    if (!indexRes.json || indexRes.json.success === false) {
        const msg = pddRespMsg(indexRes.json) || ("HTTP " + indexRes.status);
        const code = pddRespCode(indexRes.json);
        pddNotify(pddIsRisk(indexRes.json) ? "打卡失败（疑似风控）" : "打卡失败（接口返回异常）", (code !== null ? "错误码：" + code + "\n" : "") + msg);
        return;
    }

    const before = pddAnalyzeIndex(indexRes.json);
    pddLog("状态=" + before.state + "，btn=" + before.btn + "，今日status=" + before.status + "，积分=" + before.point + "，连续=" + before.days);

    if (before.state === "signed") {
        pddNotify("今日已打卡", pddSummary(before) || "明日可继续打卡");
        st.lastRunDate = pddToday();
        st.lastResult = "signed";
        pddSave(st);
        return;
    }
    if (before.state === "draw") {
        pddNotify("今日为打卡抽奖日", "已跳过，不自动抽奖" + (pddSummary(before) ? "\n" + pddSummary(before) : ""));
        st.lastRunDate = pddToday();
        st.lastResult = "draw";
        pddSave(st);
        return;
    }
    if (before.state !== "can") {
        pddNotify("今日暂不可打卡", (before.hasSignModule ? "未找到可打卡状态" : "页面未返回打卡模块") + (pddSummary(before) ? "\n" + pddSummary(before) : ""));
        st.lastRunDate = pddToday();
        st.lastResult = "unknown";
        pddSave(st);
        return;
    }

    let signRes;
    try {
        signRes = await pddPost(st, "/brand-burberry/bybt_point/manual_sign", { is_draw: false, isPostRisk: true });
    } catch (e) {
        pddNotify(/超时/.test(pddError(e)) ? "打卡失败（网络超时）" : "打卡失败（网络异常）", "签到请求失败：" + pddError(e));
        return;
    }
    pddLog("manual_sign HTTP=" + signRes.status + " code=" + pddRespCode(signRes.json));

    if (pddIsAuthFail(signRes.json)) {
        pddNotify("拼多多 CK 已失效", "请打开拼多多 App 或百亿补贴会员打卡页一次，自动捕获新的 CK");
        return;
    }
    if (!signRes.json || signRes.json.success === false) {
        const msg = pddRespMsg(signRes.json) || ("HTTP " + signRes.status);
        const code = pddRespCode(signRes.json);
        if (/已打卡|已签到|已签|重复/.test(msg)) {
            pddNotify("今日已打卡", (pddSummary(before) ? pddSummary(before) + "\n" : "") + msg);
            return;
        }
        pddNotify(pddIsRisk(signRes.json) ? "打卡失败（疑似风控）" : "打卡失败（接口返回异常）", (code !== null ? "错误码：" + code + "\n" : "") + msg);
        return;
    }

    const signResult = (signRes.json && (signRes.json.result || {})) || {};
    const toast = String(signResult.toast || signRes.json.toast || "").trim();

    await pddSleep(1000);
    let after = before;
    try {
        const again = await pddPost(st, "/brand-burberry/bybt_point/index", { access_from: "home", isPostRisk: true });
        if (again.json && again.json.success !== false && !pddIsAuthFail(again.json)) after = pddAnalyzeIndex(again.json);
    } catch (e) {
        pddLog("复查失败：" + pddError(e));
    }

    // 成功判定收紧：复查状态为 signed，或签到响应有明确成功字段（success===true 且带 result/toast）才算成功；
    // 空对象/无明确字段不算，不写已签到，留给补打任务重试
    const explicitOk = signRes.json.success === true && (!!toast || Object.keys(signResult).length > 0);
    if (after.state !== "signed" && !explicitOk) {
        st.failStreak = (st.failStreak || 0) + 1;
        pddSave(st);
        pddNotify("打卡结果未确认", "签到接口未返回明确成功结果，补打任务会再试一次" + (st.failStreak >= 2 ? "\n已连续失败 " + st.failStreak + " 次，请打开拼多多打卡页刷新 CK" : ""));
        return;
    }

    const lines = [];
    if (toast) lines.push(toast);
    if (after.point !== null && before.point !== null && after.point !== before.point) {
        lines.push("积分：" + before.point + " → " + after.point + "（+" + (after.point - before.point) + "）");
    } else if (after.point !== null) {
        lines.push("积分：" + after.point);
    }
    if (after.days !== null && after.days !== undefined) lines.push("连续打卡：" + after.days + " 天");
    pddNotify("拼多多打卡成功", lines.join("\n") || "打卡完成");

    st.lastRunDate = pddToday();
    st.lastResult = "signed";
    st.failStreak = 0;
    pddSave(st);
}

function pddToday() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

const pddIsRequest = typeof $request !== "undefined" && $request !== null;
const pddScriptName = (typeof $script !== "undefined" && $script && $script.name) || "";
if (!pddIsRequest && /凭证检查/.test(pddScriptName)) {
    const st = pddLoad();
    if (st.token) {
        const ageH = st.updatedAt ? Math.floor((Date.now() - st.updatedAt) / 3600000) : null;
        pddNotify("已捕获 CK ✅", "uid：" + (st.uid ? "有" : "缺失") + "\nanti-token：" + (st.antiToken ? "有" : "无") + "\nCK 更新：" + (ageH === null ? "未知" : ageH + " 小时前") + "\n上次打卡：" + (st.lastRunDate || "无") + (st.failStreak ? "\n连续失败：" + st.failStreak + " 次" : ""));
    } else {
        pddNotify("未捕获 CK", "请打开拼多多 → 百亿补贴会员打卡页一次");
    }
    if (typeof $done === "function") $done({});
} else

if (pddIsRequest) {
    try {
        pddCaptureRequest($request);
    } catch (e) {
        pddLog("hook 异常：" + pddError(e));
    }
    $done({});
} else {
    pddCron().catch(e => {
        pddLog("cron 异常：" + pddError(e));
        pddNotify("打卡异常", pddError(e));
    }).then(() => {
        if (typeof $done === "function") $done({});
    });
}
