/// <reference path="../pb_data/types.d.ts" />
// 预拼装按修改版本判先后，允许步骤回退至零。并发请求可能都读到同一旧行，
// 在最终写入点拒绝迟到版本。无有效时间的历史行仍可升级。
migrate(app => {
  app.db().newQuery(`CREATE TRIGGER lemo_build_session_order BEFORE UPDATE ON build_sessions
    WHEN julianday(OLD.updatedAt) IS NOT NULL AND
      (julianday(NEW.updatedAt) IS NULL OR julianday(NEW.updatedAt) < julianday(OLD.updatedAt)
       OR (julianday(NEW.updatedAt) = julianday(OLD.updatedAt) AND
         (NEW.stepIndex IS NOT OLD.stepIndex OR NEW.speed IS NOT OLD.speed OR NEW.mode IS NOT OLD.mode
          OR NEW.stepOrder IS NOT OLD.stepOrder OR NEW.layout IS NOT OLD.layout
          OR NEW.completedAt IS NOT OLD.completedAt OR NEW.skippedStepIds IS NOT OLD.skippedStepIds)))
    BEGIN SELECT RAISE(ABORT, '存档已变化，请重新同步'); END`).execute();
}, app => {
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_build_session_order").execute();
});
