/**
 * 编排器写出的夹具状态（临时 PB 每次运行都是新库，ID/密码随机）。
 * 规格只从这里取账号与标题，避免"以为固定 ID 其实是上次库"的假通过。
 */
import fs from "node:fs";

export interface E2EAccount {
  id: string;
  handle: string;
  name: string;
  password: string;
}

export interface E2EPost {
  id: string;
  title: string;
}

export interface E2EPart {
  id: string;
  title: string;
}

export interface E2EState {
  runId: string;
  accounts: {
    alice: E2EAccount;
    bob: E2EAccount;
    raceOld: E2EAccount;
    raceNew: E2EAccount;
  };
  newUser: { handle: string; name: string; password: string };
  posts: { alice: E2EPost; bob: E2EPost; search: E2EPost };
  parts: {
    search: E2EPart;
    raceOld: E2EPart;
    raceNew: E2EPart;
    /** Batch 02C：可预览 3D（两张图）/ 加工中 / 多图图文 / 加工完成但保留 ticket 路径 */
    previewable3d: E2EPart;
    processing3d: E2EPart;
    photoMulti: E2EPart;
    processed3d: E2EPart;
  };
  /** Batch 02A：公开作品总数（排序分页用例的跨页基准） */
  partsTotal: number;
  designers: { total: number; pageSize: number; keyword: string; keywordTotal: number };
  /** Batch 03A：认证创作者 / 超长昵称与简介的创作者 */
  creators: {
    certified: { id: string; name: string; handle: string };
    long: { id: string; name: string; handle: string; bio: string };
  };
  /** P2-E：爱丽丝的引用历史会话（手机/桌面引用展示用例） */
  agent: {
    conversationId: string;
    title: string;
    question: string;
    answer: string;
  };
}

const file = process.env.E2E_STATE_FILE;
if (!file) throw new Error("E2E_STATE_FILE 未设置：请通过 npm run test:e2e 启动（会先起临时 PB 并写夹具）");

export const state: E2EState = JSON.parse(fs.readFileSync(file, "utf8")) as E2EState;
