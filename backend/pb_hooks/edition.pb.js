/// <reference path="../pb_data/types.d.ts" />

// 停用私信后仍允许隐藏旧记录、举报和经审计的举报上下文查询。
onRecordsListRequest((e) => {
  require(__hooks + "/_edition.js").guardMessages();
  e.next();
}, "private_messages");

onRecordViewRequest((e) => {
  require(__hooks + "/_edition.js").guardMessages();
  e.next();
}, "private_messages");

// PB 客户端会将多个主题一起提交。只移除私信，保留通知和账号状态订阅。
onRealtimeSubscribeRequest((e) => {
  if (require(__hooks + "/_edition.js").domestic()) {
    const id = e.app.findCollectionByNameOrId("private_messages").id;
    e.subscriptions = e.subscriptions.filter(topic => {
      const collection = topic.split(/[/?]/, 1)[0];
      return collection !== "private_messages" && collection !== id;
    });
  }
  e.next();
});
