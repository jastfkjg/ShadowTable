const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { presentParty } = require("../miniprogram/pages/party/presentation");
const poster = require("../miniprogram/pages/party/poster");
const { wxmlToJs } = require("../scripts/miniprogram-compiler");

const root = path.resolve(__dirname, "../miniprogram");
const request = { code: "520816", day: "2026-12-12", instance: "1797073200000" };
const avatar = "/api/avatars/" + "a".repeat(64);
const assetUrl = (src) => "https://example.org" + src;
const tap = (dataset) => ({ currentTarget: { dataset } });

function sample() {
  const at = (s) => Date.parse("2026-12-" + s + "+08:00");
  const a = { name: "小鹿", avatarUrl: avatar },
    b = { name: "白石", avatarUrl: null };
  const games = ["19:08", "19:52", "20:39", "21:28", "22:12", "23:04", "23:56", "00:44", "01:31"].map((time, i) => ({
    startedAt: at((i < 7 ? "12T" : "13T") + time),
    winner: [0, 3, 6, 7, 8].includes(i) ? "good" : "evil",
    reason: "房主登记",
    mvp: [a],
    svp: [b],
    me: i
      ? {
          role: "梅林",
          faction: "good",
          outcome: i === 5 ? "loss" : "win",
          score: i === 5 ? 3 : null,
          svp: i === 5,
          replayId: "only/me-" + i,
        }
      : null,
  }));
  return {
    day: request.day,
    boardName: "阿瓦隆 · 十二骑士",
    players: 12,
    startedAt: games[0].startedAt,
    endedAt: at("13T02:16"),
    games,
    mvp: [{ ...a, count: 3 }],
    svp: [{ ...b, count: 2 }],
    points: [{ ...a, rank: 1, wins: 6, losses: 3, points: 65 }],
  };
}

function loadPage(file, api, wx, pages = [], renderImage) {
  const filename = path.join(root, "pages", file, file + ".js");
  const actual = createRequire(filename);
  let definition;
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    Page: (p) => {
      definition = p;
    },
    wx,
    getCurrentPages: () => pages,
    require: (name) =>
      name === "../../api"
        ? { login: async () => {}, assetUrl, ...api }
        : name === "../../share-image"
          ? { renderImage }
          : actual(name),
  });
  return {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) {
      Object.assign(this.data, structuredClone(patch));
    },
  };
}

test("C1 按北京时间展示逐局走势，选中逆转前最后一个平局，个人信息不进入长图", () => {
  const view = presentParty(sample(), assetUrl);
  assert.equal(view.title, "九局回望");
  assert.equal(view.dateLabel, "2026 / 12 / 12　周六");
  assert.equal(view.timeLabel, "19:08 — 次日 02:16");
  assert.equal(view.durationLabel, "7小时08分");
  assert.equal(view.games[7].timeLabel, "次日 00:44");
  assert.equal(view.focusNo, 8);
  assert.equal(view.streak, 3);
  assert.match(view.summary, /2 比 4.+3 局逆转/);
  assert.match(view.games[0].insight, /好人先下一城/);
  assert.match(view.games[6].insight, /扳回一局/);
  assert.match(view.games[7].insight, /追至 4 比 4 平/);
  assert.match(view.games[8].insight, /好人连赢 3 局，反超至 5 比 4/);
  assert.deepEqual(
    view.games.map((g) => [g.good, g.evil]),
    [
      [1, 0],
      [1, 1],
      [1, 2],
      [2, 2],
      [2, 3],
      [2, 4],
      [3, 4],
      [4, 4],
      [5, 4],
    ],
  );
  assert.equal(view.chart.columns[7].tie, true);
  assert.equal(view.chart.columns[5].mark, "2 : 4");
  assert.equal(view.games[5].me.label, "好人阵营 · 失利 · SVP");
  assert.equal(view.games[5].me.scoreLabel, "+3 分");
  assert.equal(view.games[7].me.scoreLabel, "未计分");
  assert.equal(view.mvp[0].avatarUrl, assetUrl(avatar));
  assert.equal(view.svp[0].initial, "白");
  assert.doesNotMatch(JSON.stringify(poster.cardFromView(view)), /only\/me|梅林|replayId|我的角色|520816/);
});

test("多阵营、多局滚动、平局、无计分及并列票选能正常展示", () => {
  const data = sample();
  data.games = data.games.slice(0, 2);
  data.points = [];
  data.mvp = [];
  data.svp = [];
  const tie = presentParty(data, assetUrl);
  assert.match(tie.summary, /战平/);
  assert.equal(tie.focusNo, 2);
  data.games[0].mvp.push(data.games[1].svp[0]);
  data.games[0].winner = "fourth";
  data.games = Array(6).fill(data.games).flat();
  const extended = presentParty(data, assetUrl);
  assert.equal(extended.third, 6);
  assert.equal(extended.games[0].winnerLabel, "捣蛋鬼胜");
  assert.equal(extended.games[0].mvp.length, 2);
  assert.equal(extended.chart.columns[0].points.length, 3);
  assert.ok(extended.chart.width > 622);
  assert.ok(extended.chart.gap >= 68);
  assert.equal(extended.chart.columns.at(-1).points[0].length, 0);
  assert.throws(() => presentParty({ ...data, games: [] }, assetUrl), /两局/);
});

test("真实模板绑定选局、详情与复盘，非参与局无本人数据，翻页不越界", async () => {
  const links = [];
  const p = loadPage(
    "party",
    {
      request: async (url) => {
        assert.equal(url, "/api/rooms/520816/party-report?instance=1797073200000&day=2026-12-12");
        return sample();
      },
    },
    { navigateTo: (o) => links.push(o.url) },
  );
  p.onLoad(request);
  await p.onShow();
  const context = vm.createContext({ window: {}, global: {}, console });
  const factory = vm.runInContext("(function(global){" + wxmlToJs(root) + "})(global)", context);
  const render = () => JSON.stringify(factory("pages/party/party.wxml")(p.data));
  assert.equal(p.data.selected, 7);
  assert.match(render(), /九局回望/);
  assert.doesNotMatch(render(), /我的角色/);
  p.chooseGame(tap({ index: 5 }));
  p.openDetail(tap({ index: p.data.selected }));
  assert.equal(p.data.detail.no, 6);
  const visible = render();
  assert.match(visible, /我的角色/);
  assert.match(visible, /查看本局复盘/);
  assert.match(visible, /小鹿/);
  p.viewReplay();
  assert.deepEqual(links, ["/pages/replay/replay?id=only%2Fme-5"]);
  p.moveRound(tap({ step: 1 }));
  assert.equal(p.data.detail.no, 7);
  p.openDetail(tap({ index: 0 }));
  p.moveRound(tap({ step: -1 }));
  assert.equal(p.data.selected, 0);
  assert.match(render(), /本局没有你的个人战绩/);
  assert.doesNotMatch(render(), /查看本局复盘/);
  p.viewReplay();
  assert.equal(links.length, 1);
  p.openDetail(tap({ index: 8 }));
  p.moveRound(tap({ step: 1 }));
  assert.equal(p.data.detail.no, 9);
  p.closeDetail();
  assert.equal(p.data.detail, null);
});

test("生成前重读有效数据，重复点击只准备一张，原生分享页仅消费一次公开图片数据", async () => {
  const links = [],
    sent = [],
    saved = [];
  let reads = 0;
  const p = loadPage(
    "party",
    {
      request: async () => {
        const data = sample();
        data.points[0].points = 65 + reads++;
        return data;
      },
    },
    {
      navigateTo(o) {
        links.push(o.url);
        p.onHide();
        o.complete();
      },
    },
  );
  p.onLoad(request);
  await p.onShow();
  await Promise.all([p.share(), p.share()]);
  assert.equal(reads, 2);
  assert.deepEqual(links, ["/pages/share/share?kind=party"]);
  const s = loadPage(
    "share",
    { request: assert.fail },
    {
      showShareImageMenu: (o) => {
        sent.push(o.path);
        o.complete();
      },
      saveImageToPhotosAlbum: (o) => {
        saved.push(o.filePath);
        o.complete();
      },
    },
    [p, {}],
    async (_, card, options) => {
      assert.equal(options.renderer, poster);
      assert.equal(card.points[0].points, 66);
      assert.ok(card.games.every((g) => !("me" in g)));
      return "wxfile://poster";
    },
  );
  s.onLoad({ kind: "party" });
  await s.onReady();
  assert.equal(p.takePartyPoster(), null);
  assert.equal(s.data.imagePath, "wxfile://poster");
  assert.equal(s.data.pageTitle, "分享聚会战报");
  s.send();
  s.save();
  assert.deepEqual(sent, ["wxfile://poster"]);
  assert.deepEqual(saved, sent);
  const expired = loadPage("share", { request: assert.fail }, {}, [p, {}]);
  expired.onLoad({ kind: "party" });
  assert.match(expired.data.error, /已过期/);
});

test("拒绝无效参数、隐藏页面的迟到响应与已撤销的查看权限", async () => {
  const pending = [],
    links = [];
  const p = loadPage(
    "party",
    { request: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) },
    { navigateTo: (o) => links.push(o) },
  );
  p.onLoad({ ...request, instance: "12&evil=1" });
  await p.onShow();
  assert.match(p.data.error, /牌桌信息不完整/);
  assert.equal(pending.length, 0);
  p.onLoad(request);
  const first = p.onShow();
  await new Promise(setImmediate);
  const second = p.load();
  await new Promise(setImmediate);
  pending[1].resolve(sample());
  await second;
  pending[0].reject(new Error("旧请求"));
  await first;
  assert.equal(p.data.error, "");
  const sharing = p.share();
  await new Promise(setImmediate);
  pending[2].reject(Object.assign(new Error("已无权限"), { status: 403 }));
  await sharing;
  assert.equal(p.data.view, null);
  assert.equal(p.data.sharing, false);
  const refresh = p.load();
  await new Promise(setImmediate);
  p.onHide();
  pending[3].resolve(sample());
  await refresh;
  assert.equal(p.data.view, null);
  assert.equal(links.length, 0);
});
