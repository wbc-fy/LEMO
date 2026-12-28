// 每天北京时间 09:00 汇总。邮件默认禁用，不包含案件内容或双方身份。
cronAdd("lemo_copyright_reminders", "0 1 * * *", () => {
  const lib = require(__hooks + "/_rightsCases.js");
  const stats = lib.counts($app);
  if (!stats.pending) return;
  const now = Date.now(),
    day = new Date(now).toISOString().slice(0, 10);
  const result = lib.run($app, "INSERT OR IGNORE INTO lemo_rights_digest VALUES({:day},{:now})", { day, now });
  if (!result.rowsAffected()) return;
  const text =
    "待处理版权案件 " + stats.pending + " 件，其中逾期 " + stats.overdue + " 件。请登录乐模版权中心核验。";
  lib.notice($app, "@staff", "", text);
  const to = $os.getenv("LEMO_COPYRIGHT_EMAIL");
  if ($os.getenv("LEMO_COPYRIGHT_MAIL_ENABLED") !== "1" || !to || !$app.settings().smtp.enabled) return;
  const meta = $app.settings().meta;
  try {
    $app
      .newMailClient()
      .send(
        new MailerMessage({
          from: { address: meta.senderAddress, name: meta.senderName },
          to: [{ address: to }],
          subject: "乐模版权值守提醒",
          text,
        }),
      );
  } catch {
    console.log("版权摘要邮件发送失败，请检查 SMTP 配置");
  }
});
