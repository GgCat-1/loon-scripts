// 特来电广告定位：打印每个接口 SID 与顶层字段名，不打印值
try {
  const url = ($request && $request.url) || "";
  const m = url.match(/SID=([^&]+)/);
  const obj = JSON.parse($response.body || "{}");
  const d = obj.data;
  const dk = Array.isArray(d) ? "array" + d.length : (d && typeof d === "object" ? Object.keys(d).slice(0, 20).join(",") : typeof d);
  console.log("[teld] SID=" + (m ? m[1] : "?") + " data=" + dk);
} catch (e) {
  console.log("[teld] parse fail: " + e.message);
}
$done({});
