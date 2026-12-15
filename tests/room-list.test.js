const { test } = require("node:test");
const assert = require("node:assert/strict");
const { present, currentRoom, activity } = require("../miniprogram/room-list");
const now = Date.parse("2026-10-17T12:00:00+08:00");
const room = (code, status, ago = 0, extra = {}) => ({ code, status, available: true, updatedAt: now - ago, ...extra });

const codes = rooms => rooms.map(r => r.code);
const day = 86400000;
test("本人参玩的牌桌保持首位，误点、旁观和房间访问不改变高亮", () => {
  const played = room("683521", "ended", 1000, { seat: 3, lastPlayedAt: now - 5000, tableActivityAt: now - 1000 });
  const created = room("320156", "lobby", 10, { isHost: true, seat: 1, lastEnteredAt: now, tableActivityAt: now - 10 });
  const spectator = room("111111", "playing", 0, { seat: null, lastActivityAt: now, tableActivityAt: now - 100 });
  const rooms = [created, spectator, played];
  const original = structuredClone(rooms);
  const result = present(rooms, "all", now);
  assert.deepEqual(codes(result.visibleMemberRooms), ["683521", "320156", "111111"]);
  assert.deepEqual(result.visibleMemberRooms.map(r => r.isPreferred), [true, false, false]);
  assert.deepEqual(result.visibleMemberRooms.map(r => r.entryLabel), ["返回牌桌", "进入房间", "进入房间"]);
  assert.equal(result.visibleMemberRooms[0].status, "ended");
  assert.equal(present(rooms, "lobby", now).visibleMemberRooms[0].isPreferred, false);
  assert.deepEqual(rooms, original);
  const started = { ...created, status: "playing", lastPlayedAt: now };
  assert.equal(present([played, started], "all", now).visibleMemberRooms[0].code, started.code);
  assert.equal(currentRoom([{ ...played, status: "playing", lastEnteredAt: now }, started], now).code, started.code);
});
test("进行中按全桌最后一次游戏操作满24小时折叠，访问和房间管理不唤醒，继续游戏后恢复", () => {
  const time = Date.parse("2026-10-17T20:00:00+08:00");
  const lastGameActivityAt = time - day;
  const playing = room("111111", "playing", 0, { seat: 1, lastPlayedAt: now - day, lastGameActivityAt,
    lastEnteredAt: time, lastActivityAt: time, tableActivityAt: time });
  const watching = { ...playing, code: "222222", seat: null, lastPlayedAt: 0 };
  const rooms = [playing, watching];
  assert.equal(activity(playing), lastGameActivityAt);
  assert.equal(present(rooms, "all", lastGameActivityAt + day / 2).currentRoomCount, 2);
  assert.equal(present(rooms, "all", time - 1).currentRoomCount, 2);
  const folded = present(rooms, "playing", time);
  assert.equal(folded.currentRoomCount, 0);
  assert.deepEqual(folded.historyRooms, rooms);
  assert.equal(currentRoom(rooms, time), null);
  assert.equal(present(rooms, "ended", time).showHistorySection, false);
  playing.lastGameActivityAt = time + 1;
  assert.equal(currentRoom(rooms, time + 1).code, playing.code);
  assert.deepEqual(codes(present(rooms, "all", time + 1).visibleMemberRooms), [playing.code]);
});
test("北京时间六点折叠昨天的闲置桌，跨日仍在玩的座位保留，访问不会唤醒旧桌", () => {
  const cutoff = Date.parse("2026-10-17T06:00:00+08:00");
  const rooms = [
    room("111111", "playing", day, { seat: 2, lastPlayedAt: now - day, lastGameActivityAt: cutoff - 1 }),
    room("222222", "lobby", 0, { tableActivityAt: cutoff - 1, lastActivityAt: now }),
    room("333333", "ended", 0, { tableActivityAt: cutoff - 2, lastEnteredAt: now }),
    room("444444", "lobby", 0, { tableActivityAt: cutoff }),
    room("555555", "playing", day, { seat: null, updatedAt: cutoff - day }),
    room("666666", "unavailable", 0, { available: false }),
  ];
  const result = present(rooms, "all", cutoff);
  assert.deepEqual(codes(result.visibleMemberRooms), ["111111", "444444"]);
  assert.deepEqual(codes(result.historyRooms), ["222222", "333333", "555555"]);
  assert.equal(result.availableRoomCount, 5);
  assert.deepEqual(codes(present(rooms, "lobby", cutoff).historyRooms), ["222222"]);
  assert.equal(present(rooms, "ended", cutoff - 1).visibleMemberRooms.length, 1);
  assert.equal(present(rooms, "ended", cutoff).historyRooms.length, 1);
});
test("同一天的结束桌不再限三桌，状态筛选同时作用于历史", () => {
  const rooms = [room("111111", "playing"), room("222222", "lobby", day), room("999999", "ended", day),
    ...Array.from({ length: 5 }, (_, i) => room(String(333330 + i), "ended"))];
  const ended = present(rooms, "ended", now);
  assert.equal(ended.visibleMemberRooms.length, 5);
  assert.deepEqual(codes(ended.historyRooms), ["999999"]);
  assert.ok(ended.visibleMemberRooms.every(r => !r.sectionLabel && !r.isPreferred));
  const playing = present(rooms, "playing", now);
  assert.deepEqual(codes(playing.visibleMemberRooms), ["111111"]);
  assert.equal(playing.showHistorySection, false);
});
test("失效标记的任一形式都会被隐藏，仅有失效记录时按空列表展示且不改写原记录", () => {
  const rooms = [room("111111", "ended", 0, { available: false }), room("222222", "unavailable"), room("333333", "playing", 0, { available: false })];
  const original = structuredClone(rooms);
  const result = present(rooms, "all", now);
  assert.equal(result.availableRoomCount, 0);
  assert.deepEqual(result.visibleMemberRooms, []);
  assert.deepEqual(result.historyRooms, []);
  assert.deepEqual(rooms, original);
});
test("旧服务时间字段降级、空列表和无时间旧记录均保留可访问入口", () => {
  const legacy = { code: "111111", status: "ended", createdAt: now };
  assert.equal(present([legacy], "all", now).visibleMemberRooms.length, 1);
  delete legacy.createdAt;
  assert.equal(present([legacy], "all", now).historyRooms.length, 1);
  assert.equal(present([], "all", now).currentRoomCount, 0);
});
