// 微信外部链接解锁：解析拦截页 cgiData，提取原始链接并跳转/通知
(function () {
  try {
    var body = $response.body || "";
    var m = body.match(/var cgiData = ([\s\S]*?);\s*<\/script>/);
    if (!m) return $done({});
    var data = JSON.parse(m[1].replace(/\\/g, ""));
    var url = data.url || "";
    if (!url && data.btns && data.btns[0]) {
      var b = data.btns[0].url || "";
      var q = b.match(/[?&]url=([^&]+)/);
      url = q ? decodeURIComponent(q[1]) : b;
    }
    if (!url) return $done({});
    url = url.replace(/&amp;/g, "&");
    if (/alipay\.com/.test(url)) {
      var scheme = "alipays://platformapi/startapp?appId=20000067&url=" + encodeURIComponent(url);
      $notification.post("微信外部链接", "支付宝链接，点击跳转", url, { openUrl: scheme });
      return $done({});
    }
    $done({ status: 302, headers: { Location: url } });
  } catch (e) {
    console.log("wechat-unlock: " + e);
    $done({});
  }
})();
