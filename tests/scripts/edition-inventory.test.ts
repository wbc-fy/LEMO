import { spawnSync } from "node:child_process";
import { linkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("../../scripts/edition-inventory.mjs", import.meta.url));
const revision = "a".repeat(64);
const consent = "CREATE TABLE lemo_community_consent(owner, subject, revision, accepted, revoked);";
function sample(sql: string, check: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "lemo-edition-"));
  try {
    const db = new DatabaseSync(join(root, "data.db"));
    try {
      db.exec("CREATE TABLE _collections(id,name); INSERT INTO _collections VALUES('pbc_42','posts');" +
        "CREATE TABLE posts(id,legacyId,authorId,status,photo,covers,excerpt);" +
        "CREATE TABLE users(id,handle); INSERT INTO users VALUES('secret_user','ordinary');" +
        "CREATE TABLE comments(legacyId,postId,postRecord,targetType,parentId,authorId);" +
        "INSERT INTO posts VALUES('physical','secret_link','secret_user','published'," +
        "CAST('[\"secret.jpg\",\"b.png\"]' AS BLOB),'[{\"photo\":\"b.png\"}]','secret_body');" +
        "INSERT INTO comments VALUES('first','secret_link','physical','','','secret_user')," +
        "('second','secret_link','physical','post','first','secret_user')," +
        "('other','other',NULL,'mod_part','','other_author');" + sql);
    } finally { db.close(); }
    const dir = join(root, "storage", "pbc_42", "physical");
    mkdirSync(dir, { recursive: true });
    for (const file of ["secret.jpg", "b.png"]) writeFileSync(join(dir, file), "fixture");
    check(root);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

function run(root: string, expected: number, ...args: string[]) {
  const path = join(root, "data.db");
  const original = readFileSync(path);
  const r = spawnSync(process.execPath, [cli, "--snapshot", root, ...args], {
    encoding: "utf8", timeout: 5000, windowsHide: true,
  });
  expect(r.status).toBe(expected);
  expect(readFileSync(path)).toEqual(original);
  expect(r.stdout + r.stderr).not.toContain("secret");
  expect(r.stdout + r.stderr).not.toContain(root);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

it("按物理目录和稳定链接分别核图与楼层，不把改件评论算入帖子", () => {
  sample(consent + "INSERT INTO lemo_community_consent VALUES('secret_user','" +
    "s".repeat(32) + "','" + revision + "',1,0);", root => {
    expect(run(root, 0, "--revision", revision)).toMatchObject({
      images: 2, postComments: 2, authors: 1, mappings: { matching: 1 }, issues: {},
    });
    expect(run(root, 1).mappings.unverified).toBe(1);
    expect(run(root, 1, "--revision", "b".repeat(64)).mappings.outdated).toBe(1);
    expect(run(root, 2, "--restored", root)).toBeNull();
  });
});

it("缺授权表时仍可盘点，不推定已获授权；兼容旧单图和空图草稿", () => {
  sample("UPDATE posts SET photo='secret.jpg',covers='[]';" +
    "INSERT INTO posts VALUES('draft','other','secret_user','draft','','[]','');", root => {
    expect(run(root, 1)).toMatchObject({ images: 1, consentTable: false, status: { draft: 1 },
      mappings: { unmapped: 1 }, issues: { authorReviewRequired: 1 } });
    expect(run(root, 2, "--write")).toBeNull();
    writeFileSync(join(root, "data.db-wal"), "active");
    expect(run(root, 2)).toBeNull();
  });
});

it("同版恢复对比检查同名同大小图片、正文及旧楼，报告不输出内容和指纹", () => {
  const seed = consent + "INSERT INTO lemo_community_consent VALUES('secret_user','" +
    "s".repeat(32) + "','" + revision + "',1,0);";
  sample(seed, source => sample(seed, copy => {
    const args = ["--revision", revision, "--restored", copy];
    expect(run(source, 0, ...args).changed).toEqual([]);
    writeFileSync(join(copy, "storage", "pbc_42", "physical", "b.png"), "changed");
    expect(run(source, 1, ...args).changed).toEqual(["images"]);
    const db = new DatabaseSync(join(copy, "data.db"));
    try {
      db.exec("UPDATE posts SET excerpt='secret_rewrite';DELETE FROM comments WHERE legacyId='second';");
    } finally { db.close(); }
    const report = run(source, 1, ...args);
    expect(report.changed).toEqual(["posts", "comments", "images"]);
    expect(JSON.stringify(report)).not.toMatch(/[a-f0-9]{64}/);
  }));
});

it("两库独立但原图为硬链接时拒绝恢复验收，单份清点仍可用", () => {
  const seed = consent + "INSERT INTO lemo_community_consent VALUES('secret_user','" +
    "s".repeat(32) + "','" + revision + "',1,0);";
  sample(seed, source => sample(seed, copy => {
    const image = (dir: string) => join(dir, "storage", "pbc_42", "physical", "b.png");
    rmSync(image(copy));
    linkSync(image(source), image(copy));
    expect(run(source, 0, "--revision", revision).issues).toEqual({});
    expect(run(source, 1, "--revision", revision, "--restored", copy)).toMatchObject({
      issues: { linkedImage: 1 }, restored: { issues: { linkedImage: 1 } },
    });
  }));
});

it("评论编号全局唯一，其他帖的父楼不可借用", () => {
  sample("INSERT INTO posts VALUES('otherRow','otherPost','secret_user','published','','[]','');" +
    "INSERT INTO comments VALUES('second','otherPost','otherRow','post','first','secret_user');" +
    "UPDATE comments SET legacyId='first' WHERE targetType='mod_part';", root => {
    expect(run(root, 1).issues).toMatchObject({ invalidCommentKey: 3, invalidParent: 1 });
  });
});

it("拒绝越界路径、缺图、错封面、断楼、重复键、撤回和未知状态", () => {
  sample(consent + "INSERT INTO lemo_community_consent VALUES('secret_user','x','old',1,1);" +
    "UPDATE posts SET photo='[\"../secret.jpg\",\"missing.png\"]';" +
    "INSERT INTO posts VALUES('x','secret_link','missing','other','[','[]','');" +
    "UPDATE comments SET parentId='second' WHERE legacyId='second';", root => {
    expect(run(root, 1)).toMatchObject({ mappings: { revoked: 1, missingUser: 1 },
      issues: { unsafePath: 1, missingImage: 1, staleCover: 1, invalidParent: 1,
        duplicatePostKey: 1, ambiguousPost: 2, invalidPhotoList: 1, unknownStatus: 1 } });
  });
});

it("演示样本须双标记，缺帖与错链分别计数，不从另一库补父帖", () => {
  sample("UPDATE users SET handle='castseed01';" +
    "INSERT INTO posts VALUES('sample','seedcast-001','secret_user','published','','[]','');" +
    "INSERT INTO posts VALUES('initial','p1','other','published','','[]','');" +
    "INSERT INTO posts VALUES('normal','seedcast-003','other','published','','[]','');" +
    "INSERT INTO comments VALUES('lost','p2','','post','','secret_user');" +
    "UPDATE comments SET postRecord='initial' WHERE legacyId='first';", root => {
    expect(run(root, 1)).toMatchObject({ status: { published: 4 }, sampleHints: { castPair: 1, initialKey: 1 },
      issues: { missingPost: 1, wrongPostReference: 1 } });
  });
});
