import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { Failure } from "../../international/archive/protocol.mjs";
import { readPublication } from "../../international/archive/publication-files.mjs";

const png = Buffer.from("89504e470d0a1a0a", "hex");
const images = [
  ["image/jpeg", Buffer.from("ffd8ffe0", "hex")],
  ["image/png", png],
  ["image/gif", Buffer.from("GIF89a")],
  ["image/webp", Buffer.from("RIFF....WEBP")],
  ["image/avif", Buffer.from("\0\0\0\x14ftypmif1\0\0\0\0avif")],
];

function form(metadata = "{}") {
  const data = new FormData();
  data.append("metadata", metadata);
  return data;
}

function photo(data, mime = "image/png", bytes = png) {
  data.append("photo", new Blob([bytes], { type: mime }), "../路径/照片.txt");
  return data;
}

async function encode(data) {
  const response = new Response(data);
  return { type: response.headers.get("content-type"), bytes: Buffer.from(await response.arrayBuffer()) };
}

function request(chunks, type, length) {
  const req = Readable.from(chunks);
  req.headers = { "content-type": type };
  if (length !== undefined) req.headers["content-length"] = String(length);
  return req;
}

async function read(data) {
  const { type, bytes } = await encode(data);
  return readPublication(request([bytes], type, bytes.length));
}

const rejected = (attempt, status) =>
  assert.rejects(attempt, error => error instanceof Failure && error.status === status);

test("使用原生 FormData，保留图片顺序，丢弃文件名，分块可跨任意字段边界", async () => {
  assert.deepEqual(await read(form()), { metadata: {}, files: [] });
  const data = new FormData();
  for (const [mime, bytes] of images) photo(data, mime, bytes);
  const metadata = { title: "九张图", coverIndex: 1 };
  data.append("metadata", JSON.stringify(metadata));
  const { type, bytes } = await encode(data);
  const chunks = Array.from(bytes, byte => Buffer.from([byte]));
  const quoted = type.replace(/boundary=(.+)/, 'boundary="$1"');
  const result = await readPublication(request(chunks, quoted));
  assert.deepEqual(result, { metadata, files: images.map(([mime, bytes]) => ({ mime, bytes })) });
});

test("元数据必须是唯一的 UTF-8 对象，拒绝多余字段及损坏的表单", async () => {
  for (const raw of ["null", "[]", "123", "{}", "{"]) {
    const data = form(raw);
    if (raw === "{}") data.append("metadata", "{}");
    await rejected(read(data), 400);
  }
  for (const key of ["role", "photo", "Metadata"]) {
    const data = form();
    data.append(key, "value");
    await rejected(read(data), 400);
  }
  await rejected(read(photo(new FormData())), 400);
  const { type, bytes } = await encode(form('{"text":"here"}'));
  await rejected(readPublication(request([bytes.subarray(0, -6)], type)), 400);
  await rejected(readPublication(request([bytes], "application/json")), 415);
  bytes[bytes.indexOf("here")] = 255;
  await rejected(readPublication(request([bytes], type)), 400);
  await read(form("{}".padEnd(16384)));
  await rejected(read(form(JSON.stringify({ text: "图".repeat(5500) }))), 413);
});

test("限制图片类型、特征、数量及单张大小", async () => {
  for (const [mime, bytes] of [
    ["image/gif", png], ["image/svg+xml", png], ["image/png", Buffer.alloc(0)],
    ["image/avif", Buffer.from("\0\0\0\x10ftypheicavif")], ["image/webp", Buffer.from("RIFF")],
  ]) await rejected(read(photo(form(), mime, bytes)), 415);
  const data = form();
  for (let i = 0; i < 9; i++) photo(data);
  assert.equal((await read(data)).files.length, 9);
  await rejected(read(photo(data)), 413);
  const large = Buffer.alloc(5 * 1024 * 1024 + 1);
  png.copy(large);
  await read(photo(form(), "image/png", large.subarray(0, -1)));
  await rejected(read(photo(form(), "image/png", large)), 413);
});

test("声明长度和分块实际长度分别限量，不接受截断或伪造长度", async () => {
  const { type, bytes } = await encode(form());
  await rejected(readPublication(request([], type, 46 * 1024 * 1024 + 1)), 413);
  await rejected(readPublication(request([bytes], type, bytes.length - 1)), 413);
  await rejected(readPublication(request([bytes], type, bytes.length + 1)), 400);
  const chunk = Buffer.alloc(1024 * 1024);
  await rejected(readPublication(request(Array(47).fill(chunk), type)), 413);
});

test("并发读取槽在中断和成功后均归还", async () => {
  const { type, bytes } = await encode(form());
  const first = request([], type);
  const second = request([], type);
  first.iterator = second.iterator = async function* () {
    await gate;
    throw new Error("模拟上传中断");
  };
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  const pending = [first, second].map(req => rejected(readPublication(req), 400));
  try {
    await rejected(read(form()), 503);
  } finally {
    resume();
    await Promise.all(pending);
  }
  await Promise.all([1, 2].map(() => readPublication(request([bytes], type))));
});

test("二次验票未完成时仍限两单，写库失败归还名额且不改写异常", async () => {
  const { type, bytes } = await encode(form());
  const submit = fn => readPublication(request([bytes], type), fn);
  const gate = Promise.withResolvers();
  const ready = Promise.withResolvers();
  let active = 0;
  const pending = [1, 2].map(() => submit(async () => {
    if (++active === 2) ready.resolve();
    await gate.promise;
    throw new Error("写库失败");
  }));
  try {
    await ready.promise;
    await rejected(read(form()), 503);
  } finally {
    gate.resolve();
    await Promise.all(pending.map(p => assert.rejects(p, /写库失败/)));
  }
  await Promise.all([read(form()), read(form())]);
});
