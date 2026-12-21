// 全家微会员去广告：结构不符时原样放行，不中断其他规则
try {
  let obj = JSON.parse($response.body);
  if (obj && obj.data && typeof obj.data === "object") {
    delete obj.data.topBanner;
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
