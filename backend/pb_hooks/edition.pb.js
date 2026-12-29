/// <reference path="../pb_data/types.d.ts" />

// 展品关系仅保存外键。读评论及互动时重新检查工具端公开范围和授权。
if ($os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy") {
  onRecordsListRequest(e => require(__hooks + "/_sharedOwned.js").guard(e), "comments", "comment_reactions");
  onRecordViewRequest(e => require(__hooks + "/_sharedOwned.js").guard(e), "comments", "comment_reactions");
}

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
