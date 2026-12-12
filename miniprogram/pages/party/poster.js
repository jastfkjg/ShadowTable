const { WIDTH, clean, colors, painter, wrap } = require("../../poster-canvas");

const ART = "/assets/room-share-background.jpg";
const W = 390,
  SCALE = WIDTH / W,
  LEFT = 19,
  RIGHT = W - LEFT;
const SUMMARY_TOP = 460;
const ink = { ...colors, third: "#8ab8d9", silver: "#c9d4da", bronze: "#d2a27c" };

// The exported snapshot is public. Whitelist only the fields printed on the
// poster, not the room, player ids, or the viewer's private round details.
function player({ name, avatarUrl }) {
  const path = /^(?:https?:\/\/[^/?#]+)?(\/api\/avatars\/[a-f0-9]{64})$/.exec(avatarUrl || "");
  return { name: clean(name) || "新朋友", avatar: path ? path[1] : "" };
}
function cardFromView(view) {
  if (!view?.games || view.games.length < 2) throw new Error("至少完成两局才能生成聚会战报。");
  const votes = (rows) => (rows || []).map((row) => ({ ...player(row), count: row.count }));
  return {
    dateLabel: view.dateLabel,
    timeLabel: view.timeLabel,
    durationLabel: view.durationLabel,
    boardName: view.boardName,
    players: view.players,
    summary: view.summary,
    good: view.good,
    evil: view.evil,
    third: view.third || 0,
    streak: view.streak,
    focusNo: view.focusNo,
    games: view.games.map((g) => ({
      no: g.no,
      timeLabel: g.timeLabel,
      winnerLabel: g.winnerLabel,
      reason: g.reason,
      winner: ["good", "evil"].includes(g.winner) ? g.winner : "third",
      good: g.good,
      evil: g.evil,
      third: g.third || 0,
      mvp: (g.mvp || []).map(player),
      svp: (g.svp || []).map(player),
    })),
    mvp: votes(view.mvp),
    svp: votes(view.svp),
    points: (view.points || []).map((row) => ({
      ...player(row),
      points: row.points,
      wins: row.wins,
      losses: row.losses,
      rank: row.rank,
    })),
  };
}

function imagePaths(card) {
  const paths = new Set([ART]);
  for (const block of [card, ...card.games]) {
    for (const row of [...block.mvp, ...block.svp]) if (row.avatar) paths.add(row.avatar);
  }
  for (const row of card.points) if (row.avatar) paths.add(row.avatar);
  return [...paths];
}

// All vertical measurements use the same logical width as the preview. A tie
// can add players to either column without shifting the following row.
function playerStack(rows, compact) {
  let height = 0;
  const entries = rows.map((person) => {
    const lines = wrap(person.name, compact ? 13 : 15, compact ? 52 : 115);
    const h = compact ? Math.max(29, lines.length * 16 + 4) : Math.max(52, lines.length * 19 + 30);
    const center = height + h / 2;
    height += h;
    return { person, lines, center };
  });
  return { height, entries };
}
function layout(card) {
  const summary = wrap(card.summary, 13, RIGHT - LEFT);
  const roundsTop = SUMMARY_TOP + summary.length * 18 + 20;
  let y = roundsTop + 64;
  const rounds = card.games.map((game) => {
    const mvp = playerStack(game.mvp, true),
      svp = playerStack(game.svp, true);
    const reason = wrap(game.reason, 11.5, 85);
    const height = Math.max(57, 39 + reason.length * 16, 14 + mvp.height, 14 + svp.height);
    const top = y;
    y += height;
    return { game, top, height, reason, mvp, svp };
  });
  const mvp = playerStack(card.mvp, false),
    svp = playerStack(card.svp, false);
  const voteHeight = Math.max(mvp.height, svp.height);
  const votesTop = y + 20;
  if (voteHeight) y = votesTop + 40 + voteHeight;
  const pointsTop = y + 20;
  if (card.points.length) y = pointsTop + 40;
  const points = card.points.map((person) => {
    const name = wrap(person.name, 14, 130);
    const height = Math.max(48, 16 + name.length * 18);
    const top = y;
    y += height;
    return { person, name, top, height };
  });
  const footerTop = y + 18;
  return {
    summary,
    roundsTop,
    rounds,
    votesTop,
    mvp,
    svp,
    voteHeight,
    pointsTop,
    points,
    footerTop,
    height: footerTop + 54,
  };
}
function dimensions(card) {
  return { width: WIDTH, height: Math.ceil(layout(card).height * SCALE) };
}
function renderDimensions(card) {
  const { height } = dimensions(card);
  const scale = Math.min(1, 8192 / height);
  return { width: Math.ceil(WIDTH * scale), height: Math.min(8192, height), scale };
}

function hero(ctx, p, card, art) {
  const w = 288,
    h = 211;
  const shade = ctx.createLinearGradient?.(0, 0, W, 0);
  const fade = ctx.createLinearGradient?.(0, h - 30, 0, h);
  if (art?.width && art.height && shade?.addColorStop && fade?.addColorStop) {
    const scale = Math.max(w / art.width, h / art.height);
    const sw = w / scale,
      sh = h / scale;
    ctx.drawImage(art, (art.width - sw) * 0.7, (art.height - sh) * 0.34, sw, sh, W - w + 7, 0, w, h);
    shade.addColorStop(0.3, ink.bg);
    shade.addColorStop(0.72, "rgba(16,28,36,0)");
    p.rect(0, 0, W, h, shade);
    fade.addColorStop(0, "rgba(16,28,36,0)");
    fade.addColorStop(1, ink.bg);
    p.rect(0, h - 30, W, 30, fade);
  }
  p.text(card.dateLabel, LEFT, 28, 14, ink.gold, 184, "left", 600);
  p.text("聚会战报", LEFT, 53, 40, ink.text, 202, "left", 600, true);
  p.text(card.timeLabel, LEFT, 105, 13, ink.muted, 200);
  const metrics = [
    [card.games.length, "场对局"],
    [card.players, "位玩家"],
    [card.durationLabel, "聚会时长"],
  ];
  metrics.forEach(([value, label], i) => {
    const x = LEFT + i * 62;
    if (i) p.rect(x - 12, 143, 1, 39, ink.line);
    p.text(value, x, i === 2 ? 146 : 141, i === 2 ? 17 : 22, ink.text, i === 2 ? 99 : 46, "left", 600);
    p.text(label, x, 171, 12, ink.muted, 70);
  });
}

function heading(p, title, hint, top) {
  p.text(title, LEFT, top, 21, ink.gold, 100, "left", 600, true);
  p.line(117, top + 12, RIGHT - 82, "rgba(229,198,139,.27)");
  p.text(hint, RIGHT, top + 6, 12, ink.muted, 75, "right");
}
function trend(ctx, p, card, summary) {
  heading(p, "阵营走势", "累计胜场", 218);
  const keys = card.third ? ["good", "evil", "third"] : ["good", "evil"];
  const offset = card.third ? -43 : 0;
  p.icon("shield", 82 + offset, 265, 20, ink.good);
  p.text("好人", 106 + offset, 267, 15, ink.good, 35, "left", 600);
  p.text(card.good, 178 + offset, 257, 34, ink.good, 38, "right", 600);
  p.text(":", W / 2 + offset, 261, 23, ink.muted, 12, "center");
  p.text(card.evil, 212 + offset, 257, 34, ink.evil, 38, "left", 600);
  p.text("坏人", 253 + offset, 267, 15, ink.evil, 35, "left", 600);
  p.icon("swords", 288 + offset, 265, 20, ink.evil);
  if (card.third) p.text("其他 " + card.third + " 胜", RIGHT - 6, 268, 14, ink.third, 82, "right", 600);

  const n = card.games.length,
    step = (RIGHT - LEFT) / n;
  const peak = Math.max(card.good, card.evil, card.third, 1);
  const x = (i) => LEFT + step * (i + 0.5),
    y = (value) => 417 - (value / peak) * 99;
  if (card.streak > 1) p.round(RIGHT - step * card.streak, 302, step * card.streak, 148, 6, "rgba(229,198,139,.085)");
  const ticks = Math.min(5, peak);
  ctx.setLineDash?.([3, 3]);
  for (let i = 0; i <= ticks; i++) p.line(LEFT, y((peak * i) / ticks), RIGHT, "rgba(177,191,198,.13)");
  ctx.setLineDash?.([]);
  for (const key of keys) {
    ctx.beginPath();
    card.games.forEach((g, i) => (i ? ctx.lineTo(x(i), y(g[key])) : ctx.moveTo(x(i), y(g[key]))));
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = ink[key];
    ctx.stroke();
  }
  const stride = Math.ceil(n / 12);
  card.games.forEach((game, i) => {
    if (n <= 24 || game.no === card.focusNo || i === n - 1) {
      for (const key of keys) {
        ctx.beginPath();
        ctx.arc(x(i), y(game[key]), game.no === card.focusNo ? 4.5 : 3.6, 0, Math.PI * 2);
        ctx.fillStyle = !card.third && game.good === game.evil ? ink.gold : ink[key];
        ctx.fill();
        ctx.strokeStyle = ink.bg;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    if (i === n - 1 || (i % stride === 0 && n - 1 - i >= stride)) {
      p.text(game.no, Math.min(RIGHT - 8, Math.max(LEFT + 8, x(i))), 430, 12, ink.muted, 24, "center");
    }
  });
  if (!card.third) {
    const focus = card.games[card.focusNo - 1];
    const before = card.games[n - card.streak - 1];
    const label = (game, yPos) =>
      p.text(
        game.good + " : " + game.evil,
        Math.min(RIGHT - 24, Math.max(LEFT + 24, x(game.no - 1))),
        yPos,
        12,
        ink.gold,
        48,
        "center",
        600,
      );
    if (focus) label(focus, y(Math.max(focus.good, focus.evil)) - 18);
    if (before && card.focusNo - before.no >= 2 && card.streak > 1) {
      const below = y(Math.min(before.good, before.evil)) + 8;
      if (below <= 407) label(before, below);
    }
  }
  p.lines(summary, W / 2, SUMMARY_TOP, 13, ink.muted, RIGHT - LEFT, 18, 400, "center");
}

function drawPlayers(p, images, stack, x, center, award) {
  if (!stack.entries.length) p.text(award ? award + " —" : "—", x, center - 6, 12, ink.muted, 76);
  for (const entry of stack.entries) {
    const { lines, person } = entry,
      mid = center - stack.height / 2 + entry.center;
    const diameter = award ? 40 : 23;
    p.avatar(person, x, mid - diameter / 2, diameter, images);
    if (award) {
      const top = mid - (lines.length * 19 + 19) / 2;
      p.lines(lines, x + 50, top, 15, ink.text, 115, 19, 600);
      p.text(award + " " + person.count + " 次", x + 50, top + lines.length * 19 + 3, 12, ink.gold, 112);
    } else p.lines(lines, x + 28, mid - lines.length * 8 + 1, 13, ink.text, 52, 16, 500);
  }
}
function drawCard(ctx, card, avatar, images = new Map()) {
  const page = layout(card),
    p = painter(ctx);
  ctx.save();
  ctx.scale(SCALE, SCALE);
  p.rect(0, 0, W, page.height, ink.bg);
  hero(ctx, p, card, images.get(ART));
  trend(ctx, p, card, page.summary);
  heading(p, "逐局回顾", "按开局时间", page.roundsTop);
  const columns = [LEFT, 104, 205, 290];
  ["局次", "本局结果", "MVP", "SVP"].forEach((label, i) =>
    p.text(label, columns[i], page.roundsTop + 42, 12, ink.muted, 76),
  );
  for (const { game, top, height, reason, mvp, svp } of page.rounds) {
    const center = top + height / 2,
      color = ink[game.winner];
    const resultTop = center - (20 + reason.length * 16) / 2;
    p.line(LEFT, top, RIGHT);
    p.text("第 " + game.no + " 局", LEFT, center - 17, 13, ink.text, 65, "left", 500);
    p.text(game.timeLabel, LEFT, center + 4, 11.5, ink.muted, 67);
    p.round(columns[1] - 12, resultTop + 4, 6, 6, 3, color);
    p.text(game.winnerLabel, columns[1], resultTop, 14, color, 91, "left", 600);
    p.lines(reason, columns[1], resultTop + 21, 11.5, ink.muted, 85, 16);
    drawPlayers(p, images, mvp, columns[2], center);
    drawPlayers(p, images, svp, columns[3], center);
  }
  if (page.voteHeight) {
    heading(p, "玩家票选", "按获选次数", page.votesTop);
    const y = page.votesTop + 40,
      center = y + page.voteHeight / 2;
    p.rect(W / 2, y, 1, page.voteHeight, ink.line);
    drawPlayers(p, images, page.mvp, LEFT + 8, center, "MVP");
    drawPlayers(p, images, page.svp, W / 2 + 14, center, "SVP");
  }
  if (page.points.length) heading(p, "积分前三", "本次新增", page.pointsTop);
  for (const { person, top, height, name } of page.points) {
    const mid = top + height / 2;
    if (top > page.pointsTop + 40) p.line(LEFT, top, RIGHT);
    p.icon("crown", LEFT, mid - 10, 20, [null, ink.gold, ink.silver, ink.bronze][person.rank]);
    p.avatar(person, 52, mid - 14, 28, images);
    p.lines(name, 89, mid - name.length * 9 + 2, 14, ink.text, 130, 18, 500);
    p.text(person.wins + " 胜 " + person.losses + " 负", 226, mid - 6, 13, ink.muted, 78);
    p.text((person.points > 0 ? "+" : "") + person.points, RIGHT, mid - 9, 18, ink.gold, 60, "right", 600);
  }
  p.line(LEFT, page.footerTop, RIGHT);
  p.text("桌边助手 · ShadowTable", LEFT, page.footerTop + 19, 11.5, ink.muted, 153, "left", 600);
  p.text(card.boardName, RIGHT, page.footerTop + 19, 11.5, ink.muted, 185, "right");
  ctx.restore();
}

module.exports = { cardFromView, dimensions, renderDimensions, imagePaths, drawCard };
