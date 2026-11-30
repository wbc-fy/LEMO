-- 专用账号高于合成用户 id 上限 99999，避免复跑清理改动原始点赞关系。
USE lemo_lab;
INSERT INTO lab_users (id, handle, name) VALUES
  (100001, 'lab_bench_1', '实验压测账号 1'),
  (100002, 'lab_bench_2', '实验压测账号 2'),
  (100003, 'lab_bench_3', '实验压测账号 3'),
  (100004, 'lab_bench_4', '实验压测账号 4');
