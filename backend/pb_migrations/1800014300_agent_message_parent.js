/// <reference path="../pb_data/types.d.ts" />
// 会话 ID 是文本。检查与写入在同一 SQL 语句内完成，避免删除会话后流式回答再落库。
// 仅约束新建与改绑，不改写历史行。删除仅作用于同一账号，直连集合和后台删除也生效。
migrate((app) => {
  for (const [name, operation] of [
    ["insert", "INSERT"],
    ["move", "UPDATE OF conversationId, ownerId"],
  ]) {
    app.db().newQuery(`
      CREATE TRIGGER IF NOT EXISTS lemo_agent_parent_${name}
      BEFORE ${operation} ON agent_messages
      WHEN NOT EXISTS (
        SELECT 1 FROM agent_conversations
        WHERE id = NEW.conversationId AND ownerId = NEW.ownerId
      )
      BEGIN SELECT RAISE(ABORT, 'invalid conversation'); END
    `).execute();
  }
  app.db().newQuery(`
    CREATE TRIGGER IF NOT EXISTS lemo_agent_conversation_delete
    AFTER DELETE ON agent_conversations
    BEGIN
      DELETE FROM agent_messages WHERE conversationId = OLD.id AND ownerId = OLD.ownerId;
    END
  `).execute();
}, (app) => {
  for (const name of ["lemo_agent_conversation_delete", "lemo_agent_parent_move", "lemo_agent_parent_insert"]) {
    app.db().newQuery("DROP TRIGGER IF EXISTS " + name).execute();
  }
});
