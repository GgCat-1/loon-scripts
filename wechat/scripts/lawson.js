// 罗森点点去广告：结构不符时原样放行
try {
  let obj = JSON.parse($response.body);
  if (obj && obj.data && typeof obj.data === "object") {
    delete obj.data.homeButtonList;
    delete obj.data.dysmorphismPictureList;
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
