"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { Store } = require("../server/store");
const { newRoom, enter } = require("../server/engine");
const { createApp } = require("../server/app");
const { completed } = require("./helpers/replay-fixtures");
const party = require("../server/party-report");
const clearing = require("../server/record-clearing");

const at = (time) => Date.parse("2026-12-" + time + "+08:00");
const now = at("13T07:30");
const database = () => new Store(":memory:", { clock: () => now });
const host = "wx:1",
  viewer = "wx:2";
function table(store) {
  const room = newRoom("542871", host, "小鹿");
  for (const [i, name] of ["阿川", "白石", "子龙", "阿梨", "七七"].entries()) enter(room, "wx:" + (i + 2), name);
  enter(room, "wx:watch", "旁观");
  Object.assign(room, { phase: "ended", createdAt: at("12T05:00") });
  store.save(room);
  return room;
}
function archive(store, room, startedAt, extra = {}) {
  const players = room.players.map((p, i) => ({
    uid: p.uid,
    seat: p.seat,
    name: p.name,
    role: i < 4 ? "忠臣" : "刺客",
    faction: i < 4 ? "good" : "evil",
    outcome: i < 4 ? "win" : "loss",
    score: { status: "scored", total: [10, 8, 7, 7, 2, 1][i], breakdown: [] },
  }));
  const match = {
    id: randomUUID(),
    code: room.code,
    roomCreatedAt: room.createdAt,
    board: "classic",
    boardName: "阿瓦隆 · 经典基础",
    capacity: 6,
    startedAt,
    endedAt: startedAt + 60000,
    winner: "good",
    players,
    honorResult: { status: "settled", mvp: [{ seat: 1 }, { seat: 2 }], svp: [{ seat: 5 }] },
    ...extra,
  };
  store.archiveMatch(match);
  return match;
}
const params = (room, day = "2026-12-12") => new URLSearchParams({ day, instance: room.createdAt });
const read = (store, room, uid = viewer) => party.read(store, room, uid, params(room));
const listed = (store, uid = viewer) => store.personalRooms(uid)[0]?.partyReport;

test("聚会入口仅归属同一房间实例，按北京时间早六点和开局时间分组，跨午夜不拆分", () => {
  const store = database();
  try {
    const room = table(store);
    archive(store, room, at("12T04:59"), { roomCreatedAt: undefined }); // A recycled room code.
    archive(store, room, at("12T05:55"));
    archive(store, room, at("12T06:00"), { roomCreatedAt: undefined });
    archive(store, room, at("12T07:00"), { roomCreatedAt: room.createdAt - 1 });
    archive(store, room, at("12T08:00"), { code: "542872" });
    archive(store, room, at("12T09:00"), { recordPurpose: "test" });
    archive(store, room, at("12T10:00"), { excludedReason: "未登记胜负", winner: null });
    assert.equal(listed(store), undefined);
    const last = archive(store, room, at("13T05:59:59"), { boardName: "另一板子", winner: "fourth" });
    archive(store, room, at("13T00:00"), { startedAt: null, endedAt: at("13T00:00"), winner: "third" });
    assert.deepEqual(listed(store), { day: "2026-12-12", games: 3 });
    const report = read(store, room);
    assert.equal(report.boardName, "本桌多种板子");
    assert.equal(report.startedAt, at("12T06:00"));
    assert.equal(report.endedAt, last.endedAt);
    assert.deepEqual(
      report.games.map((g) => g.winner),
      ["good", "third", "fourth"],
    );
    archive(store, room, at("13T06:00"));
    assert.equal(listed(store), undefined);
    archive(store, room, at("13T06:10"));
    assert.deepEqual(listed(store), { day: "2026-12-13", games: 2 });
    assert.throws(
      () => read(store, room),
      (e) => e.status === 409,
    );
  } finally {
    store.close();
  }
});

test("聚会票选保留关闭排行榜展示的并列 SVP，获选次数较少者不递补", () => {
  const store = database();
  try {
    const room = table(store);
    const award = (time, seat) =>
      archive(store, room, at(time), {
        honorResult: { status: "settled", mvp: [{ seat: 1 }], svp: [{ seat }] },
      });
    const leaders = () => read(store, room).svp.map((p) => [p.name, p.count]);
    award("12T18:00", 5);
    award("12T19:00", 5);
    award("12T20:00", 6);
    const update = store.db.prepare("UPDATE profiles SET leaderboard_visible=0 WHERE uid=?").run("wx:5");
    assert.equal(update.changes, 1);
    assert.deepEqual(leaders(), [["阿梨", 2]]);
    award("12T21:00", 6);
    assert.deepEqual(leaders(), [
      ["阿梨", 2],
      ["七七", 2],
    ]);
  } finally {
    store.close();
  }
});

test("聚会票选和积分按玩家汇总保留并列，排行榜开关只影响积分前三", () => {
  const store = database();
  try {
    const room = table(store);
    const a = archive(store, room, at("12T18:00"));
    const b = archive(store, room, at("12T19:00"), { honorResult: { status: "invalidated", mvp: [{ seat: 3 }] } });
    archive(store, room, at("12T20:00"), {
      players: a.players.slice(2).map((p) => ({ ...p, score: undefined })),
      honorResult: null,
    });
    const report = read(store, room);
    assert.equal(report.players, 6);
    assert.deepEqual(
      report.points.map((p) => [p.name, p.points, p.rank, p.wins, p.losses]),
      [
        ["小鹿", 20, 1, 2, 0],
        ["阿川", 16, 2, 2, 0],
        ["白石", 14, 3, 3, 0],
        ["子龙", 14, 3, 3, 0],
      ],
    );
    assert.deepEqual(
      report.mvp.map((p) => [p.name, p.count]),
      [
        ["小鹿", 1],
        ["阿川", 1],
      ],
    );
    assert.deepEqual(
      report.svp.map((p) => [p.name, p.count]),
      [["阿梨", 1]],
    );
    assert.equal(report.games[1].mvp.length, 0);
    assert.equal(report.games[0].me.mvp, true);
    assert.equal(read(store, room, "wx:5").games[0].me.svp, true);
    assert.equal(report.games[2].me, null);
    assert.equal(read(store, room, "wx:3").games[2].me.score, null);
    assert.equal(report.games[1].me.score, 8);
    store.db.prepare("UPDATE profiles SET leaderboard_visible=0 WHERE uid=?").run(host);
    const hidden = read(store, room);
    assert.deepEqual(hidden.mvp, report.mvp);
    assert.ok(!hidden.points.some((p) => p.name === "小鹿"));
    store.transaction(() => store.manageMatches({ action: "exclude", matches: [{ id: b.id, revision: 0 }] }));
    assert.equal(listed(store).games, 2);
    assert.equal(read(store, room).points[0].points, 8);
    const { month, version } = clearing.preview(store, viewer, "2026-12");
    store.transaction(() => clearing.clear(store, viewer, { month, version }));
    assert.equal(listed(store), undefined);
    const after = read(store, room, host);
    assert.equal(after.players, 5);
    assert.doesNotMatch(JSON.stringify(after), /阿川/);
    store.transaction(() => store.manageMatches({ action: "delete", matches: [{ id: a.id, revision: 0 }] }));
    assert.equal(listed(store, host), undefined);
  } finally {
    store.close();
  }
});

test("逐局回顾按实际结果区分挡刀和躲刀，不传出盘刀目标和其他玩家身份", () => {
  const store = database();
  try {
    const room = table(store);
    const finish = (target) => ({ terminal: { reason: "assassination", hit: false, target, merlins: [host] } });
    archive(store, room, at("12T18:00"), { funFacts: finish(3) });
    archive(store, room, at("12T19:00"), { funFacts: finish(5) });
    const report = read(store, room);
    assert.deepEqual(
      report.games.map((g) => g.reason),
      ["好人挡刀", "梅林躲刀"],
    );
    assert.doesNotMatch(JSON.stringify(report), /target|merlins|actor|roleId|wx:1/);
  } finally {
    store.close();
  }
});

test("未完成、作废、缺少有效时间或只有陪测的场次不计；未入座房主没有个人详情", () => {
  const store = database();
  try {
    const room = table(store);
    room.phase = "terminated";
    room.host = "wx:watch";
    store.save(room);
    archive(store, room, at("12T16:00"), { winner: null, excludedReason: "对局终止" });
    archive(store, room, at("12T17:00"), { startedAt: null, endedAt: 0 });
    archive(store, room, at("12T17:15"), { players: [{ uid: "test:companion" }] });
    assert.equal(listed(store, room.host), undefined);
    room.phase = "ended";
    store.save(room);
    archive(store, room, at("12T18:00"), { boardName: undefined, honorResult: null });
    assert.equal(listed(store, room.host), undefined);
    archive(store, room, at("12T19:00"));
    assert.equal(listed(store, room.host).games, 2);
    const report = read(store, room, room.host);
    assert.ok(report.games.every((g) => g.me === null));
    assert.equal(report.games[0].boardName, "阿瓦隆 · 经典基础");
    assert.equal(report.games[0].reason, "未记录");
    room.phase = "identity";
    store.save(room);
    assert.equal(listed(store), undefined);
    assert.throws(
      () => read(store, room),
      (e) => e.status === 404,
    );
  } finally {
    store.close();
  }
});

test("聚会战报要求有效会话及同桌权限，只有本人可读取个人战绩和复盘入口", async () => {
  let clock = now;
  const app = createApp({ database: ":memory:", clock: () => clock });
  const { server, store } = app;
  try {
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const room = completed();
    assert.equal(room.matchRecord.roomCreatedAt, room.createdAt);
    const user = "wx:replay-5";
    const get = (url, uid = user) => {
      const token = createHash("sha256").update(randomUUID()).digest("hex");
      if (uid) store.addSession(createHash("sha256").update(token).digest("hex"), uid);
      return fetch("http://127.0.0.1:" + server.address().port + url, {
        headers: uid ? { Authorization: "Bearer " + token } : {},
      });
    };
    room.createdAt = room.matchRecord.roomCreatedAt = at("12T18:00");
    const first = { ...room.matchRecord, id: randomUUID(), startedAt: at("12T19:00"), endedAt: at("12T19:30") };
    store.archiveMatch(first);
    Object.assign(room.matchRecord, { startedAt: at("12T20:00"), endedAt: at("12T20:30") });
    store.save(room);
    const path = "/api/rooms/" + room.code + "/party-report";
    const url = path + "?" + params(room);
    assert.equal((await get(url, "")).status, 401);
    assert.equal((await get(path)).status, 400);
    assert.equal((await get(url + "&uid=other")).status, 400);
    assert.equal((await get(url + "&day=2026-12-12")).status, 400);
    assert.equal((await get(url.replace(String(room.createdAt), "1"))).status, 410);
    assert.equal((await get(url, "wx:intruder")).status, 404);
    assert.equal((await get(url, "spectator")).status, 404);
    assert.equal(listed(store, "spectator"), undefined);
    assert.equal((await get(url, room.host)).status, 200);
    const rooms = (await (await get("/api/me/rooms")).json()).rooms;
    assert.deepEqual(rooms[0].partyReport, { day: "2026-12-12", games: 2 });
    const result = await get(url);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const data = await result.json();
    assert.doesNotMatch(JSON.stringify(data), /wx:|roleId|initialRoles|ballots|scoringFacts|snapshot|test:/);
    assert.equal(data.games[0].reason, "刺中梅林");
    assert.equal(data.games[0].me.replayId, first.id);
    assert.equal((await get("/api/me/matches/" + first.id + "/replay")).status, 200);
    room.phase = "lobby";
    store.save(room);
    assert.equal((await get(url)).status, 404);
    assert.equal(listed(store), undefined);
    room.phase = "ended";
    store.save(room);
    clock += 7 * 86400000;
    assert.equal((await get(url)).status, 410);
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    store.close();
  }
});
