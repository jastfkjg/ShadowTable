"use strict";

const RuleError = require("./rule-error");
const { BOARDS } = require("./engine");

// Shanghai 06:00 is 22:00 UTC on the preceding day. A game belongs to the
// party when it started, including a final game that ends after the cutoff.
const partyDay = (start) => new Date(start + 2 * 3600000).toISOString().slice(0, 10);

function currentParty(store, room, uid) {
  if (uid.startsWith("test:") || !["ended", "terminated"].includes(room.phase)) return null;
  const host = room.host === uid;
  if (!host && ![...room.players, ...(room.spectators || [])].some((p) => p.uid === uid)) return null;

  // Use the matches_party index in newest-first order. Legacy snapshots lack
  // roomCreatedAt, so only trust starts within a known room lifetime.
  const created = room.createdAt || 0;
  const records = store.db
    .prepare(
      `
    SELECT m.id, coalesce(json_extract(m.snapshot,'$.startedAt'),json_extract(m.snapshot,'$.endedAt')) AS start,
      json_extract(m.snapshot,'$.endedAt') AS finish,
      EXISTS (SELECT 1 FROM visible_match_players p WHERE p.match_id=m.id AND p.uid=? AND p.outcome IN ('win','loss')) AS played
    FROM matches m
    WHERE json_extract(m.snapshot,'$.code')=? AND start>=?
      AND (json_extract(m.snapshot,'$.roomCreatedAt')=? OR (? > 0 AND json_extract(m.snapshot,'$.roomCreatedAt') IS NULL))
      AND json_extract(m.snapshot,'$.recordPurpose') IS NOT 'test'
      AND json_extract(m.snapshot,'$.excludedReason') IS NULL
      AND json_extract(m.snapshot,'$.winner') IN ('good','evil','third','fourth','blueTraitor','redTraitor')
      AND EXISTS (SELECT 1 FROM visible_match_players p WHERE p.match_id=m.id AND p.outcome IN ('win','loss'))
    ORDER BY start DESC`,
    )
    .iterate(uid, room.code, created, created, created);
  const ids = [];
  let day,
    played = false;
  for (const record of records) {
    if (
      !Number.isSafeInteger(record.start) ||
      !Number.isSafeInteger(record.finish) ||
      record.start <= 0 ||
      record.start > record.finish ||
      record.finish >= Date.UTC(10000, 0)
    )
      continue;
    const date = partyDay(record.start);
    if (day && date !== day) break;
    day = date;
    ids.push(record.id);
    if (record.played) played = true;
  }
  return ids.length >= 2 && (host || played) ? { day, ids } : null;
}

function summary(store, room, uid) {
  const party = currentParty(store, room, uid);
  return party && { day: party.day, games: party.ids.length };
}

function reason(game, players) {
  const last = game.funFacts?.terminal;
  const code = last?.reason || game.scoringFacts?.reason;
  if (code === "wayfarer_alternating") return "红蓝红蓝，行者在第四车";
  if (code === "wayfarer_fifth") return "行者在第五车";
  if (code === "quest_fail") return "三次任务失败";
  if (code === "five_rejections") return "组队五连拒";
  if (code === "early_assassination") return "提前盘刀";
  if (code === "assassination" || code === "final_action") {
    if (last?.hit) return "刺中梅林";
    if (last?.target === 0) return "空刀";
    if (
      last?.hit === false &&
      game.winner === "good" &&
      players.some((p) => p.seat === last.target && p.faction === "good" && p.alive !== 0 && p.roleId !== "merlin")
    )
      return "好人挡刀";
    if (last?.hit === false && game.winner === "good" && last.merlins?.length) return "梅林躲刀";
    return "最终盘刀";
  }
  return game.source === "manual" ? "房主登记" : "未记录";
}

const person = (player) => ({ name: player.name, avatarUrl: player.avatarUrl });

function awardLeaders(players, key) {
  const leaders = players.filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key]);
  return leaders.filter((p) => p[key] === leaders[0][key]).map((p) => ({ ...person(p), count: p[key] }));
}

function topPoints(players) {
  const rows = players.filter((p) => p.visible && p.points !== null).sort((a, b) => b.points - a.points);
  const top = [];
  let rank = 0;
  for (const [index, p] of rows.entries()) {
    if (!index || p.points !== rows[index - 1].points) rank = index + 1;
    if (rank > 3) break;
    top.push({ ...person(p), points: p.points, wins: p.wins, losses: p.losses, rank });
  }
  return top;
}

function read(store, room, uid, params) {
  const day = params.get("day");
  if (params.size !== 2 || !params.has("instance") || !/^\d{4}-\d\d-\d\d$/.test(day))
    throw new RuleError("聚会战报参数无效");
  if (params.get("instance") !== String(room.createdAt || 0)) throw new RuleError("原牌桌已失效", 410);
  const party = currentParty(store, room, uid);
  if (!party) throw new RuleError("本桌暂无可查看的聚会战报", 404);
  if (party.day !== day) throw new RuleError("本桌聚会已更新，请刷新牌桌列表", 409);

  const ids = JSON.stringify(party.ids);
  // Restrict scores to the same visible, valid participant keys. Left joining
  // the active_match_scores view here would materialize the entire score ledger.
  const rows = store.db
    .prepare(
      `
    SELECT p.match_id,p.uid,p.faction,p.outcome,json_extract(p.snapshot,'$.seat') AS seat,
      json_extract(p.snapshot,'$.name') AS name,json_extract(p.snapshot,'$.role') AS role,
      json_extract(p.snapshot,'$.alive') AS alive,json_extract(p.snapshot,'$.roleId') AS roleId,
      f.avatar_hash,f.leaderboard_visible,s.points
    FROM visible_match_players p LEFT JOIN profiles f ON f.uid=p.uid
      LEFT JOIN match_scores s ON s.match_id=p.match_id AND s.uid=p.uid AND s.status='scored'
    WHERE p.match_id IN (SELECT value FROM json_each(?)) AND p.outcome IN ('win','loss')
    ORDER BY p.match_id,seat`,
    )
    .all(ids);
  const byMatch = Map.groupBy(rows, (row) => row.match_id);
  const totals = new Map();
  const games = store.db
    .prepare("SELECT snapshot FROM matches WHERE id IN (SELECT value FROM json_each(?))")
    .all(ids)
    .map((row) => JSON.parse(row.snapshot))
    .sort((a, b) => (a.startedAt ?? a.endedAt) - (b.startedAt ?? b.endedAt) || a.endedAt - b.endedAt || a.game - b.game)
    .map((game) => {
      const players = byMatch.get(game.id);
      const board = BOARDS.find((b) => b.id === game.board);
      const match = {
        startedAt: game.startedAt ?? game.endedAt,
        endedAt: game.endedAt,
        boardName: game.boardName || board?.namesByCapacity?.[game.capacity] || board?.name || "阿瓦隆",
        ...(game.board === "camlann" ? { board: game.board } : {}),
        winner: game.winner,
        reason: reason(game, players),
        mvp: [],
        svp: [],
        me: null,
      };
      for (const p of players) {
        const total = totals.get(p.uid) || {
          wins: 0,
          losses: 0,
          points: null,
          mvp: 0,
          svp: 0,
          visible: !!p.leaderboard_visible,
        };
        totals.set(p.uid, total);
        total.name = p.name || "玩家";
        total.avatarUrl = p.avatar_hash ? "/api/avatars/" + p.avatar_hash : null;
        if (p.outcome === "win") total.wins++;
        else total.losses++;
        if (p.points !== null) total.points = (total.points ?? 0) + p.points;
        if (p.uid === uid)
          match.me = {
            role: p.role || "未知角色",
            faction: p.faction,
            outcome: p.outcome,
            score: p.points,
            replayId: game.id,
          };
        if (game.honorResult?.status === "settled")
          for (const key of ["mvp", "svp"]) {
            if (!game.honorResult[key]?.some((w) => w.seat === p.seat)) continue;
            total[key]++;
            if (p.uid === uid) match.me[key] = true;
            match[key].push(person(total));
          }
      }
      return match;
    });
  const participants = [...totals.values()];
  return {
    day,
    startedAt: games[0].startedAt,
    endedAt: games.at(-1).endedAt,
    players: participants.length,
    boardName: games.every((g) => g.boardName === games[0].boardName) ? games[0].boardName : "本桌多种板子",
    games,
    mvp: awardLeaders(participants, "mvp"),
    svp: awardLeaders(participants, "svp"),
    points: topPoints(participants),
  };
}

module.exports = { summary, read };
