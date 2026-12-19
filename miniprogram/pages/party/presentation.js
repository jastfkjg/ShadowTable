const { factionNames, portrait } = require("../../role-portraits");

const DAY = 86400000;
const SHANGHAI_OFFSET = 8 * 3600000;
const pad = (n) => String(n).padStart(2, "0");
const signed = (n) => (n >= 0 ? "+" + n : String(n));
const nameOf = (side) => factionNames[side] || "其他阵营";

function localTime(ms, dayStart) {
  const date = new Date(ms + SHANGHAI_OFFSET);
  return (ms >= dayStart + DAY ? "次日 " : "") + pad(date.getUTCHours()) + ":" + pad(date.getUTCMinutes());
}

function duration(start, end) {
  const minutes = Math.floor((end - start) / 60000);
  if (minutes < 1) return "不足1分";
  return (minutes >= 60 ? Math.floor(minutes / 60) + "小时" + pad(minutes % 60) : minutes) + "分";
}

function presentMe(me, mvp, svp) {
  if (!me) return null;
  const role = me.role || "未记录角色";
  const info = portrait(role, me.faction);
  const outcome = me.outcome === "win" ? "获胜" : me.outcome === "loss" ? "失利" : "";
  return {
    role,
    portrait: info.portrait,
    replayId: me.replayId || "",
    label: [info.factionLabel, outcome, mvp ? "MVP" : svp ? "SVP" : ""].filter(Boolean).join(" · "),
    scoreLabel: Number.isFinite(me.score) ? signed(me.score) + " 分" : "未计分",
  };
}

function roundState(tally, side, streak, scoreLabel) {
  if (tally.third) return scoreLabel;
  const wins = tally[side],
    other = side === "good" ? tally.evil : tally.good;
  const name = nameOf(side);
  if (wins === other) return `追至 ${wins} 比 ${other} 平`;
  if (wins < other) return `${name}扳回一局，仍以 ${wins} 比 ${other} 落后`;
  if (wins === 1) return name + "先下一城";
  if (wins === other + 1 && streak > 1) return `${name}连赢 ${streak} 局，反超至 ${wins} 比 ${other}`;
  return `${name} ${wins} 比 ${other} 领先`;
}

function finish(games, streak) {
  const last = games[games.length - 1];
  const before = games[games.length - streak - 1];
  const won = last[last.winner],
    other = last.winner === "good" ? last.evil : last.good;
  let focusNo = last.no;
  let summary;
  if (last.third) {
    summary = `好人 ${last.good} 胜 · 坏人 ${last.evil} 胜 · 其他阵营 ${last.third} 胜`;
  } else if (before && won > other && won - streak < other) {
    focusNo = games.length - (won - other);
    summary = `${nameOf(last.winner)}从 ${won - streak} 比 ${other} 落后，连赢 ${streak} 局逆转。`;
  } else if (last.good === last.evil) {
    summary = "双方战平，各胜 " + last.good + " 局。";
  } else {
    summary = `${last.good > last.evil ? "好人" : "坏人"}以 ${Math.abs(last.good - last.evil)} 局优势获胜。`;
  }
  return { summary, streak, focusNo };
}

// All plot positions are rpx. For long parties retain a distinct hit target for
// each round and let the viewport scroll horizontally instead of squeezing labels.
function chartFor(games, focusNo, streak) {
  const last = games[games.length - 1];
  const sides = last.third ? ["good", "evil", "third"] : ["good", "evil"];
  const step = 170 / Math.max(...sides.map((side) => last[side]));
  const width = Math.max(622, games.length * 68);
  const gap = width / games.length;
  const y = (value) => 204 - value * step;
  const round = (n) => Math.round(n * 100) / 100;
  const columns = games.map((game, i) => {
    const next = games[i + 1];
    const points = sides.map((side) => {
      const dy = next ? y(next[side]) - y(game[side]) : 0;
      return {
        side,
        top: round(y(game[side])),
        length: next ? round(Math.hypot(gap, dy)) : 0,
        angle: round((Math.atan2(dy, gap) * 180) / Math.PI),
      };
    });
    const tie = game.good === game.evil && !last.third;
    const pivot = games.length - streak;
    const mark = !last.third && (game.no === focusNo || (game.no === pivot && focusNo - pivot >= 2));
    return {
      no: game.no,
      points,
      tie,
      mark: mark ? game.good + " : " + game.evil : "",
      markTop: round(y(Math.max(game.good, game.evil)) - 34),
      caption: `第 ${game.no} 局，${game.winnerLabel}，累计${game.scoreLabel}`,
    };
  });
  return { columns, width, gap, grid: [34, 76.5, 119, 161.5, 204] };
}

function presentParty(report, assetUrl) {
  if (!report?.games || report.games.length < 2) throw new Error("本次聚会还没有两局有效对局。");
  const day = report.day;
  const dayStart = Date.parse(day + "T00:00:00Z") - SHANGHAI_OFFSET;
  const dateLabel =
    day.replace(/-/g, " / ") + "　周" + "日一二三四五六"[new Date(dayStart + SHANGHAI_OFFSET).getUTCDay()];
  const format = (ms) => localTime(ms, dayStart);
  const player = (p, index) => {
    const name = p.name || "同桌玩家";
    return { index, name, initial: Array.from(name)[0], avatarUrl: p.avatarUrl ? assetUrl(p.avatarUrl) : "" };
  };
  const tally = { good: 0, evil: 0, third: 0 };
  let run = 0;
  const games = report.games.map((g, i) => {
    const tone = ["good", "evil"].includes(g.winner) ? g.winner : "third";
    run = i && report.games[i - 1].winner === g.winner ? run + 1 : 1;
    tally[tone]++;
    const { good, evil, third } = tally;
    const winnerLabel = g.winner === "third" && g.board === "camlann" ? "行者胜" : nameOf(g.winner) + "胜";
    const reason = g.reason || "未记录";
    const scoreLabel = `好人 ${good} 胜，坏人 ${evil} 胜` + (third ? `，其他 ${third} 胜` : "");
    const state = roundState(tally, tone, run, scoreLabel);
    return {
      no: i + 1,
      timeLabel: format(g.startedAt),
      boardName: g.boardName || report.boardName,
      winner: g.winner,
      winnerLabel,
      tone,
      reason,
      good,
      evil,
      third,
      scoreLabel,
      insight: (reason === "未记录" ? winnerLabel : reason) + "，" + state,
      mvp: g.mvp.map(player),
      svp: g.svp.map(player),
      me: presentMe(g.me, g.me?.mvp, g.me?.svp),
    };
  });
  const { summary, streak, focusNo } = finish(games, run);
  const leaders = (rows) => rows.map((p, index) => ({ ...player(p, index), count: p.count }));
  const mvp = leaders(report.mvp),
    svp = leaders(report.svp);
  const points = report.points.map((p, index) => ({
    ...player(p, index),
    rank: p.rank,
    wins: p.wins,
    losses: p.losses,
    points: p.points,
    scoreLabel: signed(p.points),
  }));
  const count = games.length;
  return {
    day,
    dateLabel,
    boardName: report.boardName,
    kicker: day.slice(5, 7) + " 月 " + day.slice(8) + " 日 · " + report.boardName.replace(/^阿瓦隆\s*·\s*/, ""),
    title: (count <= 10 ? "零一二三四五六七八九十"[count] : count) + "局回望",
    players: report.players,
    timeLabel: format(report.startedAt) + " — " + format(report.endedAt),
    durationLabel: duration(report.startedAt, report.endedAt),
    ...tally,
    games,
    mvp,
    svp,
    points,
    summary,
    streak,
    focusNo,
    chart: chartFor(games, focusNo, streak),
  };
}

module.exports = { presentParty };
