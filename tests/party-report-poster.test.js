const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const poster = require("../miniprogram/pages/party/poster");

const avatar = "/api/avatars/" + "a".repeat(64);
const art = "/assets/room-share-background.jpg";
function view() {
  const a = { name: "小鹿", avatarUrl: "https://example.org" + avatar, uid: "private-id" };
  const b = { name: "阿川", avatarUrl: "/api/private-photo" };
  return {
    code: "520816",
    dateLabel: "2026 / 12 / 12　周六",
    timeLabel: "23:08 — 次日 02:16",
    durationLabel: "3小时08分",
    boardName: "阿瓦隆 · 十二骑士",
    players: 12,
    good: 2,
    evil: 1,
    third: 0,
    focusNo: 2,
    streak: 2,
    summary: "好人连赢两局，逆转取胜。",
    games: [
      {
        no: 1,
        timeLabel: "23:08",
        winner: "evil",
        winnerLabel: "坏人胜",
        reason: "三次任务失败",
        good: 0,
        evil: 1,
        mvp: [b],
        svp: [a],
      },
      {
        no: 2,
        timeLabel: "次日 00:12",
        winner: "good",
        winnerLabel: "好人胜",
        reason: "好人挡刀",
        good: 1,
        evil: 1,
        mvp: [a],
        svp: [],
        me: { role: "刺客", score: 431, replayId: "private-replay" },
      },
      {
        no: 3,
        timeLabel: "次日 01:21",
        winner: "good",
        winnerLabel: "好人胜",
        reason: "空刀",
        good: 2,
        evil: 1,
        mvp: [a],
        svp: [b],
      },
    ],
    mvp: [{ ...a, count: 2 }],
    svp: [
      { ...b, count: 1 },
      { ...a, count: 1 },
    ],
    points: [
      { ...a, wins: 2, losses: 1, points: 21, rank: 1 },
      { ...b, wins: 1, losses: 2, points: 7, rank: 2 },
    ],
  };
}

function trace(card) {
  const text = [],
    images = [];
  const ctx = new Proxy(
    {
      fillText(value, x, y) {
        text.push({ value, x, y });
      },
      drawImage(image) {
        images.push(image.src);
      },
      createLinearGradient() {
        return { addColorStop() {} };
      },
    },
    { get: (target, key) => (key in target ? target[key] : () => {}) },
  );
  const loaded = new Map(poster.imagePaths(card).map((src) => [src, { width: 800, height: 640, src }]));
  poster.drawCard(ctx, card, null, loaded);
  const height = poster.dimensions(card).height / (1080 / 390);
  assert.ok(text.every((t) => t.x >= 0 && t.x < 390 && t.y >= 0 && t.y < height));
  return { text, images, all: text.map((t) => t.value).join("") };
}

test("聚会战报长图只投影公开内容，跨日时间、并列票选和积分保留，图片路径去重", () => {
  const card = poster.cardFromView(view());
  assert.doesNotMatch(JSON.stringify(card), /520816|private|刺客|431|replayId|uid/);
  assert.deepEqual(poster.imagePaths(card), [art, avatar]);
  const { text, images, all } = trace(card);
  assert.equal(images[0], art);
  assert.ok(images.includes(avatar));
  for (const value of [
    "聚会战报",
    "阵营走势",
    "1 : 1",
    "逐局回顾",
    "次日 00:12",
    "好人挡刀",
    "玩家票选",
    "MVP 2 次",
    "积分前三",
    "+21",
    "桌边助手",
  ]) {
    assert.ok(all.includes(value), value);
  }
  assert.equal(text.filter((t) => t.value === "SVP 1 次").length, 2);
  assert.throws(() => poster.cardFromView({ games: [{}] }), /至少完成两局/);
});

test("其他阵营、缺失票选和计分不引入虚构结果，长昵称与并列成员自动撑高且导出高度受限", () => {
  const input = view();
  input.mvp = input.svp = input.points = [];
  Object.assign(input, { third: 1, good: 1, streak: 1, summary: "三方各胜一局。" });
  Object.assign(input.games[2], { third: 1, good: 1, winner: "fourth", winnerLabel: "第四方胜" });
  const plain = poster.cardFromView(input);
  const { all } = trace(plain);
  assert.match(all, /其他 1 胜/);
  assert.match(all, /第四方胜/);
  assert.doesNotMatch(all, /玩家票选|积分前三/);
  const longName = "圆桌上的长昵称玩家和他的朋友";
  input.games[1].mvp = [{ name: longName }, { name: "次位" }];
  const taller = poster.cardFromView(input);
  assert.ok(poster.dimensions(taller).height > poster.dimensions(plain).height);
  const labels = trace(taller).all;
  assert.ok(labels.includes(longName) && labels.includes("次位"));
  input.games = Array.from({ length: 65 }, (_, i) => ({ ...input.games[i % 3], no: i + 1 }));
  const long = poster.cardFromView(input);
  assert.ok(trace(long).all.includes("第 65 局"));
  assert.equal(poster.renderDimensions(long).height, 8192);
  assert.ok(poster.renderDimensions(long).scale < 1);
});

test("聚会战报通过原生画布完整导出 PNG，远程头像失败时仍可生成", async () => {
  const urls = [],
    labels = [];
  const ctx = new Proxy({ fillText: (value) => labels.push(value) }, { get: (o, k) => o[k] || (() => {}) });
  const canvas = {
    getContext: () => ctx,
    createImage: () => ({
      set src(url) {
        urls.push(url);
        this.onerror();
      },
    }),
  };
  let output;
  const wx = {
    createSelectorQuery() {
      return {
        in() {
          return this;
        },
        select() {
          return this;
        },
        fields() {
          return this;
        },
        exec(done) {
          done([{ node: canvas }]);
        },
      };
    },
    canvasToTempFilePath(opts) {
      output = opts;
      opts.success({ tempFilePath: "wxfile://party.png" });
    },
  };
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../miniprogram/share-image.js"), "utf8"), {
    module: mod,
    wx,
    setTimeout,
    clearTimeout,
    require: (id) =>
      id === "./api" ? { assetUrl: (path) => "https://example.org" + path } : require("../miniprogram/" + id),
  });
  const card = poster.cardFromView(view());
  assert.equal(await mod.exports.renderImage({ alive: true }, card, { renderer: poster }), "wxfile://party.png");
  assert.deepEqual(urls, [art, "https://example.org" + avatar]);
  assert.ok(labels.includes("小鹿"));
  assert.equal(output.fileType, "png");
  assert.equal(output.destWidth, 1080);
  assert.equal(output.destHeight, poster.renderDimensions(card).height);
});
