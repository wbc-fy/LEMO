onRecordCreateRequest(e=>{
  if (require(__hooks + "/_edition.js").pairedSite())
    require(__hooks+"/_siteCatalog.js").check(e.app,"kit:"+e.record.getString("kit"));
  if(!require(__hooks+"/_reviewprices.js").validate(e.record))
    throw new BadRequestError("请核对商品、店铺、版本和预订款项");
  e.next();
},"kit_quote_reviews");

// 审核时按实际关系重新检查，已下架仍可驳回。
onRecordUpdateRequest(e=>{
  if (require(__hooks + "/_edition.js").pairedSite() &&
      e.record.getString("status") === "approved")
    require(__hooks+"/_siteCatalog.js").check(e.app,"kit:"+e.record.getString("kit"));
  e.next();
},"kit_quote_reviews");
