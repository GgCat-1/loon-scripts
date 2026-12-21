// M Stand 去广告：结构不符时原样放行
try {
  let obj = JSON.parse($response.body);
  if (obj && obj.data && typeof obj.data === "object") {
    if (obj.data.homeNewsAdv && typeof obj.data.homeNewsAdv === "object") delete obj.data.homeNewsAdv.jumpValue;
    ["homeDineInAdv","homePickupAdv","nearbyShopInfo","homeEventThemesAdv","eventThemes","homeRootAdv","homeTopAdv","homeDialogAdv","homeBannerAdv","homeCouponAdv","homeCompanyAdv","homeDeliveryAdv"]
      .forEach(k => delete obj.data[k]);
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
