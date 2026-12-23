// Amap.js —— vendored 到 IU19930516YPF/Loon-AdBlock
// 来源：ishowshu/qx script/amap-new.js（main 分支 2026-12-08 拉取）
// 并入本仓库：2026-12-08；与拉取时原版一致，未做修改。MD5: 8626e7371b1a85babf25ae08daab5f0d
//  2026-09-19
// 2026-12-24 本仓库修改：搜索列表新结构 list_data 过滤（明确广告标记才删）
//  树先生
//  当前文件内容仅供个人学习和研究使用，若使用过程中发生任何问题概不负责

const url = $request.url;
let body = $response.body;

try {
  let obj = JSON.parse(body);

  // ==================== 1. 打车 content_info ====================
  if (url.includes("/car/order/content_info")) {
    if (obj?.data?.lubanData) {
      // 清空营销皮肤
      if (obj.data.lubanData.skin?.dataList) {
        obj.data.lubanData.skin.dataList = [];
      }

      // 过滤金刚位工具箱（只保留指定4个）
      if (obj.data.lubanData.kingToolBox?.dataList) {
        const keep = [
          "dache_toolbox_taxi_overseas_channel",
          "dache_toolbox_hitch",
          "dache_toolbox_GDIntercity",
          "dache_toolbox_chauffeur"
        ];

        obj.data.lubanData.kingToolBox.dataList =
          obj.data.lubanData.kingToolBox.dataList.filter(item => {
            return item?.biz?.id && keep.includes(item.biz.id);
          });
      }
      
      // 清除弹窗
      if (obj.data.lubanData.popup?.dataList) {
        obj.data.lubanData.popup.dataList = [];
      }
      
      // 清除右上角分享地址图标
      if (obj.data.lubanData?.toolMapBar) {
        obj.data.lubanData.toolMapBar = {};
      }
      
      // 清除底部banner
      if (obj.data.lubanData.banner?.dataList) {
        obj.data.lubanData.banner.dataList = [];
      }
      
    }

    if (obj?.data?.matrixData?.c3DiversionCard?.dataList?.length > 0) {
      // 附近景点推荐列表
      obj.data.matrixData.c3DiversionCard.dataList = [];
    }
    
  }

  // ==================== 2. POI 详情页去广告 ====================
  else if (url.includes("/shield/search/poi/detail")) {
    if (obj?.data) {
      const adModules = [
        "CouponBanner",
        "CouponWidget",
        "CouponMiddleBanner",
        "CouponDetailMiddleBanner",
        "CouponFooterStickBanner",
        "CouponPopup",
        "MarketingGoods",
        "poiDetailNewBeltV2",
        "adStoreBigBannerModule",
        "shopStructGift",
        "quickFlashSaleGoodsShelf",
        "poiDetailHotSaleShelf",
        "group_buying_shelf",
        //"commonGoodsShelf",
        "kaProductMixServiceShelf",
        "packageShelf",
        "dayTripList",
        "scenic_ticket",
        "movie_info",
        "ktvBookingShelf",
        "carRentGroupBuy",
        "carRentNorm",
        "carRentalKaNorm",
        "standardGasPriceShelf",
        "housesShelf",
        "mallNews",
        "brand_shop_bar",
        "enhanceCustomerServicePoiModule",
        "imBottomGuide",
        "image_banner",
        "nearbyRecommendModule",
        "poiDetailWaterFeed",
        "poiDetailWaterFeedTitle",
        "similarShelfRecommend",
        "yellowPageAdRecommendModule",
        "similarShopRecommend",
        //"combineReviews",
        "poiDetailNote",
        "commonHkfMiniPortal",
        "activityRecommendation",
        "waterFallFeedTitle",
        "cityCardFeed",
        "hotelList",
        "CouponPush"
      ];

      // 删除广告模块
      if (obj.data.modules) {
        adModules.forEach(key => {
          if (obj.data.modules[key]) {
            delete obj.data.modules[key];
          }
        });
      }

      // 清理 regions 引用
      if (obj.data.regions) {
        for (let region in obj.data.regions) {
          if (Array.isArray(obj.data.regions[region])) {
            obj.data.regions[region] =
              obj.data.regions[region].filter(
                item => !adModules.includes(item)
              );
          }
        }
      }

      // 清理优惠券刷新列表
      if (obj.data.meta?.vo_meta_info?.couponRefreshModules) {
        obj.data.meta.vo_meta_info.couponRefreshModules = [];
      }

      // 清理 half_hidden_modules
      if (obj.data.meta?.half_hidden_modules) {
        obj.data.meta.half_hidden_modules =
          obj.data.meta.half_hidden_modules.filter(
            item => !adModules.includes(item)
          );
      }

      // 处理地图 main_point
      if (obj.data.modules?.poiMapModule?.data?.map?.main_point) {
        const mainPoint =
          obj.data.modules.poiMapModule.data.map.main_point;

        // 删除营销纹理
        if (mainPoint.dynamic_texture) {
          delete mainPoint.dynamic_texture;
        }

        // 修改 card_id
        mainPoint.card_id = "normal_lottie";

        // 清空 logo
        mainPoint.logo = "";
      }
    }
  }

  // ==================== 3. 搜索列表页去广告 ====================
  else if (url.includes("/shield/search_poi/search/sp")) {
    if (obj?.data) {
      const searchAdModules = [
        "BrandBannerCard",
        "CustomerServiceAdEntrances",
        "PrecisionEntrances",
        "CouponBanner",
        "HeaderTipInfo",
        "HeaderTipSection"
      ];

      // 删除顶部广告模块
      if (obj.data.modules) {
        searchAdModules.forEach(key => {
          if (obj.data.modules[key]) {
            delete obj.data.modules[key];
          }
        });
      }

      // 清理 regions.listManage
      if (obj.data.regions?.listManage) {
        obj.data.regions.listManage =
          obj.data.regions.listManage.filter(
            item => !searchAdModules.includes(item)
          );
      }

      if (Array.isArray(obj?.data?.modules?.listResult?.data?.list) &&
        obj.data.modules.listResult.data.list.length > 0) {
        obj.data.modules.listResult.data.list = obj.data.modules.listResult.data.list.filter(
          item => item?.card_id === "PoiCardUniversal"
        );
      }
            // 新结构（2026-12-23 fixture）：data.list_data.{header,content} + data.modules 字符串数组
      // 只删明确广告标记条目（已知广告模块名或 item_type=ad/ads），其余保留防误伤
      const adMark = /BrandBannerCard|CustomerServiceAdEntrances|PrecisionEntrances|CouponBanner|HeaderTipInfo|HeaderTipSection/i;
      const isAdItem = (it) => {
        if (!it || typeof it !== "object") return false;
        if (/^(ad|ads)$/i.test(String(it.item_type || ""))) return true;
        return adMark.test([it.item_sub_type, it.card?.card_id].filter(Boolean).join(" "));
      };
      if (Array.isArray(obj.data.list_data?.content)) {
        obj.data.list_data.content = obj.data.list_data.content.filter(it => !isAdItem(it));
      }
      if (Array.isArray(obj.data.list_data?.header)) {
        obj.data.list_data.header = obj.data.list_data.header.filter(it => !isAdItem(it));
      }
      if (Array.isArray(obj.data.modules)) {
        obj.data.modules = obj.data.modules.filter(m => typeof m !== "string" || !adMark.test(m));
      }

    }
  }


  // ==================== 4. 酒店页面广告 ====================
  else if (url.includes("/ws/info_bff/tradeUnionPortal")) {

    if (obj.data.template === "hotelUnionPortal") {
      if (obj.data.regions?.content && obj.data.regions.content.length > 0) {
        obj.data.regions.content = ["user_filter_card","filter_tab","hotel_list"];
      }
      if (obj.data.regions?.other && obj.data.regions.other.length > 0) {
        obj.data.regions.other = [];
      }
      if (obj.data.regions?.widget && obj.data.regions.widget.length > 0) {
        obj.data.regions.widget = ["operation_widget", "hotel_booking"];
      }
  
      //  酒店搜索框底部关键词提示
      if (obj?.data?.modules?.user_filter_card?.data) {
        delete obj.data.modules.user_filter_card.data.sug_items_data;
        obj.data.modules.user_filter_card.data.banner = {};
      }
  
      //  酒店页面的弹窗广告
      if (obj?.data?.modules?.CouponPopup) delete obj.data.modules.CouponPopup;
      
    }

  }

  // ==================== 首页卡片（探索本地等）====================
  if (url.includes("/faas/amap-navigation/main-page") || url.includes("/faas/amap-navigation/api-config") || url.includes("/shield/frogserver/aocs/updatable") || url.includes("/msgbox/pull")) {
    // 深度过滤含「探索本地」的卡片项
    const deep = (o) => {
      if (Array.isArray(o)) return o.filter(i => !/探索本地/.test(JSON.stringify(i || {}))).map(deep);
      if (o && typeof o === "object") { for (const k in o) o[k] = deep(o[k]); }
      return o;
    };
    obj = deep(obj);
    // 首页金刚区精简：只保留驾车/公交/打车/更多工具
    const keepTools = ["驾车", "公交", "打车", "更多工具"];
    const dropTools = ["租车", "订酒店", "火车票机票", "顺风车", "高德扫街榜", "景点游玩", "代驾", "超划算", "旅游度假", "通行费助手", "收藏夹"];
    const slim = (o) => {
      if (Array.isArray(o)) {
        const strs = o.map(i => JSON.stringify(i || {}));
        if (strs.some(s => dropTools.some(d => s.includes(d)))) {
          o = o.filter((i, idx) => keepTools.some(k => strs[idx].includes(k)) && !dropTools.some(d => strs[idx].includes(d)));
        }
        return o.map(slim);
      }
      if (o && typeof o === "object") { for (const k in o) o[k] = slim(o[k]); }
      return o;
    };
    obj = slim(obj);
    if (obj?.data?.cardList) {
      const list = Array.isArray(obj.data.cardList) ? obj.data.cardList : Object.values(obj.data.cardList);
      obj.data.cardList = list.filter(c => {
        const s = JSON.stringify(c || {});
        return !/探索本地|LocalExplore|explore/i.test(s) && (c.dataType === "FrequentLocation" || c.dataKey === "FrequentLocation" || /FrequentLocation/.test(s));
      });
    }
    if (obj?.data?.pull3?.msgs) obj.data.pull3.msgs = [];
  }

  body = JSON.stringify(obj);
} catch (e) {
  console.log("脚本错误: " + e);
}

$done({ body });
