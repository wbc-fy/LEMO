onRecordCreateRequest(e=>{
  if(!require(__hooks+"/_reviewprices.js").validate(e.record))
    throw new BadRequestError("请核对商品、店铺、版本和预订款项");
  e.next();
},"kit_quote_reviews");
