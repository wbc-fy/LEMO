/// <reference path="../pb_data/types.d.ts" />
migrate(app=>{
  const admin="@request.auth.isAdmin = true";
  const relation=(name,table)=>({name,type:"relation",collectionId:app.findCollectionByNameOrId(table).id,
    maxSelect:1,required:true,cascadeDelete:true});
  const one=(name,values)=>({name,type:"select",maxSelect:1,values,required:true});
  const reviews=new Collection({
    name:"kit_quote_reviews",type:"base",listRule:admin,viewRule:admin,updateRule:admin,deleteRule:admin,
    createRule:'@request.auth.id != "" && @request.auth.isBanned != true && ownerId = @request.auth.id && status = "pending"',
    fields:[
      relation("kit","kits"),relation("ownerId","users"),
      one("platform",["taobao","jd","pinduoduo"]),one("kind",["stock","deposit","balance","total"]),
      one("status",["pending","approved","rejected"]),
      {name:"tmall",type:"bool"},
      ...["item","sku"].map(name=>({name,type:"text",pattern:"^[1-9][0-9]{0,19}$",required:name==="item"})),
      {name:"title",type:"text",required:true,max:180},
      {name:"shop",type:"text",required:true,max:80},
      {name:"variant",type:"text",required:true,max:100},
      {name:"ship",type:"text",max:32},
      {name:"cents",type:"number",onlyInt:true,min:1,max:99999999,required:true},
      {name:"created",type:"autodate",onCreate:true,onUpdate:false},
    ],
  });
  reviews.addIndex("idx_quote_pending",true,"ownerId,platform,item,sku,variant,kind","status = 'pending'");
  reviews.addIndex("idx_quote_today",false,"status,created,kit","");
  app.save(reviews);
},app=>{
  const col=app.findCollectionByNameOrId("kit_quote_reviews");
  if(app.findRecordsByFilter(col,"id != ''","",1,0).length) throw new Error("请先归档报价审核记录");
  app.delete(col);
});
