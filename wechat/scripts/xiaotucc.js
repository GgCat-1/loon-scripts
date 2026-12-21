// 小兔充充去广告：结构不符时原样放行
try {
  const url = ($request && $request.url) || "";
  let obj = JSON.parse($response.body);
  if (!obj || typeof obj !== "object" || !("data" in obj)) {
    $done({});
  } else if (url.indexOf("main_page/index/getActivity") !== -1) {
    if (obj.data && typeof obj.data === "object") delete obj.data.p3;
    $done({ body: JSON.stringify(obj) });
  } else if (url.indexOf("mall/main") !== -1) {
    delete obj.data;
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
