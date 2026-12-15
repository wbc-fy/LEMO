import { describe, expect, it } from "vitest";

import {
  FROZEN_CONFIG_SHA256,
  FROZEN_ENGINE,
  FROZEN_INDEX_VERSION,
  FROZEN_MODELS_INDEX_VERSION,
  resolveKnowledgeConfig,
  type KnowledgeConfig,
} from "../../src/lib/knowledge/config";
import {
  detectModelIntent,
  resolveKnowledgeRoute,
  selectKnowledgeLibrary,
} from "../../src/lib/knowledge/intent";

/**
 * 双知识库意图路由（纯函数、零网络）：
 * 型号信号 / 制作主题 → models；普通站内帮助 → help；都不像 → help；
 * 第二库未配置 → 永远 help（行为与单库版本一致）。
 */

const MODELS_URL = "http://kb-models.test";

function config(overrides: Partial<KnowledgeConfig> = {}): KnowledgeConfig {
  return {
    enabled: true,
    mode: "answer",
    baseUrl: "http://kb.test",
    timeoutMs: 1500,
    topK: 5,
    maxEvidenceTokens: 1500,
    expectation: {
      configSha256: FROZEN_CONFIG_SHA256,
      indexVersion: FROZEN_INDEX_VERSION,
      engine: FROZEN_ENGINE,
    },
    secondary: {
      baseUrl: MODELS_URL,
      expectations: {
        configSha256: FROZEN_CONFIG_SHA256,
        indexVersion: FROZEN_MODELS_INDEX_VERSION,
        engine: FROZEN_ENGINE,
      },
    },
    healthTtlMs: 60_000,
    ...overrides,
  };
}

describe("双知识库 · 型号信号 → models", () => {
  it("7 位品番", () => {
    expect(detectModelIntent("2587102 是哪个型号")).toBe(true);
    expect(selectKnowledgeLibrary("2587102 是哪个型号", config())).toBe("models");
  });

  it("HG/MG/RG/PG 等级信号", () => {
    for (const query of ["HG 独角兽怎么样", "mg 自由高达骨架", "RG-19 是什么意思", "PG 太大了"]) {
      expect(detectModelIntent(query), query).toBe(true);
      expect(selectKnowledgeLibrary(query, config()), query).toBe("models");
    }
  });

  it("比例与机体编号", () => {
    expect(selectKnowledgeLibrary("1/144 的尺寸是多少", config())).toBe("models");
    expect(selectKnowledgeLibrary("RX-78-2 有什么特点", config())).toBe("models");
  });

  it("日文假名与档案别名/英文名", () => {
    for (const query of ["ストライクフリーダムについて", "自由高达的骨架", "Freedom Gundam 怎么样"]) {
      expect(selectKnowledgeLibrary(query, config()), query).toBe("models");
    }
  });
});

describe("双知识库 · 制作主题 → models", () => {
  it("渗线/水贴/消光/无缝/打磨/补土/喷涂/旧化", () => {
    for (const query of [
      "这个零件渗线用什么颜色",
      "水贴贴不牢怎么办",
      "消光喷几层合适",
      "无缝怎么做",
      "打磨到什么程度",
      "补土开裂怎么办",
      "喷涂距离多少",
      "旧化粉怎么固定",
    ]) {
      expect(detectModelIntent(query), query).toBe(true);
      expect(selectKnowledgeLibrary(query, config()), query).toBe("models");
    }
  });
});

describe("双知识库 · 普通站内帮助 → help", () => {
  it("帮助/账号/功能问题不带型号信号", () => {
    for (const query of ["发布笔记最多几张图", "怎么修改账号资料", "草稿箱在哪里", "怎么举报用户"]) {
      expect(detectModelIntent(query), query).toBe(false);
      expect(selectKnowledgeLibrary(query, config()), query).toBe("help");
    }
  });

  it("都不像 → help", () => {
    for (const query of ["你好", "今天天气怎么样", "随便聊聊"]) {
      expect(selectKnowledgeLibrary(query, config()), query).toBe("help");
    }
  });

  it("两者都像 → 优先 models（但仍只发一次检索）", () => {
    const query = "发布笔记最多几张图，顺便问下 HG 独角兽的水贴怎么贴";
    expect(selectKnowledgeLibrary(query, config())).toBe("models");
  });
});

describe("双知识库 · 路由解析", () => {
  it("models 路由使用第二库地址与独立索引预期", () => {
    const route = resolveKnowledgeRoute("HG 独角兽 渗线", config());
    expect(route).toMatchObject({
      library: "models",
      baseUrl: MODELS_URL,
      target: "secondary",
      expectation: { indexVersion: FROZEN_MODELS_INDEX_VERSION },
    });
  });

  it("help 路由使用主库地址与 help 索引预期", () => {
    const route = resolveKnowledgeRoute("发布笔记最多几张图", config());
    expect(route).toMatchObject({
      library: "help",
      baseUrl: "http://kb.test",
      target: "primary",
      expectation: { indexVersion: FROZEN_INDEX_VERSION },
    });
  });

  it("第二库未配置 → 型号问题也只走 help", () => {
    const single = config({ secondary: null });
    expect(selectKnowledgeLibrary("HG 独角兽 渗线", single)).toBe("help");
    expect(resolveKnowledgeRoute("HG 独角兽 渗线", single)).toMatchObject({
      library: "help",
      baseUrl: "http://kb.test",
    });
  });

  it("off/未启用时不产生路由（零检索）", () => {
    expect(resolveKnowledgeRoute("HG 独角兽", config({ enabled: false, mode: "off", baseUrl: null }))).toBeNull();
  });

  it("resolveKnowledgeConfig：有 models URL 才暴露 secondary，空值/非法值都不启用", () => {
    const base = {
      LEMO_KNOWLEDGE_ENABLED: "true",
      LEMO_KNOWLEDGE_MODE: "answer",
      LEMO_KNOWLEDGE_URL: "http://kb.test",
    } satisfies Record<string, string>;

    const withoutModels = resolveKnowledgeConfig({ ...base });
    expect(withoutModels.secondary).toBeNull();

    const withModels = resolveKnowledgeConfig({ ...base, LEMO_KNOWLEDGE_MODELS_URL: `${MODELS_URL}/` });
    expect(withModels.secondary?.baseUrl).toBe(MODELS_URL);
    expect(withModels.secondary?.expectations.indexVersion).toBe(FROZEN_MODELS_INDEX_VERSION);

    const overridden = resolveKnowledgeConfig({
      ...base,
      LEMO_KNOWLEDGE_MODELS_URL: MODELS_URL,
      LEMO_KNOWLEDGE_MODELS_EXPECT_INDEX_VERSION: "idx-models-rebuilt",
      LEMO_KNOWLEDGE_MODELS_EXPECT_ENGINE: "",
      LEMO_KNOWLEDGE_MODELS_EXPECT_CONFIG_SHA256: "",
    });
    expect(overridden.secondary?.expectations).toEqual({
      configSha256: FROZEN_CONFIG_SHA256,
      indexVersion: "idx-models-rebuilt",
      engine: FROZEN_ENGINE,
    });

    const invalid = resolveKnowledgeConfig({ ...base, LEMO_KNOWLEDGE_MODELS_URL: "ftp://kb-models.test" });
    expect(invalid.secondary).toBeNull();
  });
});
