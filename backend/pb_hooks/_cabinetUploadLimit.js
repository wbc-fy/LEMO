// 仅拦截异常密集或持续的请求；一次上传多张也只计一次。所有展柜入口共用账号计数。
module.exports = function (e, owner) {
  const prefix = "cabinet_upload:" + owner;
  require(__hooks + "/_ratecounters.js").enforce(e, [
    { bucket: prefix + ":burst", windowSeconds: 10, limitEnv: "LEMO_CABINET_UPLOAD_BURST", fallback: 30, message: "检测到密集上传，请稍后再试" },
    { bucket: prefix + ":sustained", windowSeconds: 60, limitEnv: "LEMO_CABINET_UPLOAD_MINUTE", fallback: 150, message: "检测到连续高频上传，请稍后再试" },
  ]);
};
