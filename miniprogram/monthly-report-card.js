(function (root, factory) {
  const value = factory(
    typeof module === "object" && module.exports ? require("./monthly-report") : root.shadowtableMonthlyReport,
    typeof module === "object" && module.exports ? require("./poster-canvas") : root.shadowtablePosterCanvas,
    typeof module === "object" && module.exports ? require("./badges") : root.shadowtableBadges,
  );
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.shadowtableMonthlyCard = value;
})(typeof window === "object" ? window : this, function (presentation, canvas, badges) {
  const { WIDTH, clean, wrap, painter, colors } = canvas;
  const BACKGROUND_PATH = "/assets/room-share-background.jpg";
  const MONTHS_ZH = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
  const RATE_SUBTITLES = { overall: "总胜率", good: "好人阵营胜率", evil: "坏人阵营胜率", games: "本月出场局数" };
  const badgeArt = new Map(badges.catalogue.map(badge => [badge.id, badge.imageUrl]));
  const rateBadges = new Map([["overall", "rate_overall"], ["good", "rate_good"], ["evil", "rate_evil"]]);
  const titleBadge = id => badgeArt.get(rateBadges.get(id) || id);
  const VISIBLE_PLAYERS = 3, PREVIEW_LIMIT = 4;
  const COMPACT_AVATAR = 24, PLAYER_GAP = 6, TWO_PLAYERS = 2 * (COMPACT_AVATAR + PLAYER_GAP);
  const W = 480,
    SCALE = WIDTH / W,
    M = 18,
    INNER = W - 2 * M,
    GUTTER = 12,
    COL = (INNER - GUTTER) / 2,
    PAD_X = 14,
    PAD_Y = 14,
    CARD_GAP = 12,
    HERO_TOP = 16,
    HERO_H = 172,
    HERO = HERO_TOP + HERO_H + 14;
  const color = {
    ...colors,
    card: "#16252f",
    heroBg: "#13212a",
    border: "rgba(177,191,198,.13)",
    line: "rgba(177,191,198,.12)",
    dim: "#8a9aa3",
    silver: "#c9d4da",
    bronze: "#d2a27c",
  };
  const rowProjection = (row) => ({
    rank: row.rank,
    tied: row.tied,
    name: clean(row.nickname) || "新朋友",
    avatar: /^\/api\/avatars\/[a-f0-9]{64}$/.test(row.avatarUrl || "") ? row.avatarUrl : "",
    value: clean(row.value),
    secondary: clean(row.secondaryLabel),
  });
  function cardFromReport(report) {
    if (!report.canShare) throw new Error("这个月还没有有效对局，暂时无法生成月报图片。");
    const sections = report.groups.flatMap((group) =>
      group.boards.map((board) => ({
        id: board.metric || board.id,
        title: board.title,
        unit: board.unit,
        type: board.sort ? "honor" : "board",
        groupTitle: group.title,
        subtitle: board.sort ? [board.roleLabel, board.label === board.title ? "" : board.label].filter(Boolean).join(" · ") : board.subtitle,
        rows: board.rows.map(rowProjection),
      })),
    );
    const overview = {
      games: report.overview.games,
      players: report.overview.players,
      ...(report.overview.activeDays > 0 ? { activeDays: report.overview.activeDays } : {}),
    };
    return {
      kind: "monthly", title: "月度战报", month: report.monthTitle, asOf: report.asOfLabel,
      status: report.status === "preview" ? "实时更新" : "", range: report.rangeLabel,
      overview, sections,
    };
  }
  const cards = (response) => [cardFromReport(presentation.presentReport(response))];

  function issueLabel(monthTitle) {
    const num = Number(String(monthTitle || "").split(".")[1]);
    return num >= 1 && num <= 12 ? MONTHS_ZH[num - 1] + "月号" : "";
  }
  function rankGroups(rows) {
    const lanes = [];
    for (const [index, row] of rows.entries()) {
      if (lanes[lanes.length - 1]?.rank !== row.rank) lanes.push({ rank: row.rank, start: index, members: [] });
      lanes[lanes.length - 1].members.push(row);
    }
    for (const lane of lanes) lane.folded = lane.members.length > VISIBLE_PLAYERS;
    return lanes;
  }
  function place(lane) {
    const rank = ["", "一", "二", "三"][lane.rank] || lane.rank;
    return lane.members.length > 1 ? "并列第" + rank : "第" + rank + "名";
  }

  // Podium layout runs inside the points card's inner width (`width`).
  function podiumLayout(lanes, width) {
    const gap = 8;
    const side = (width - gap * 2) / 3.18, center = side * 1.18;
    let height = 0, sampleHeight = 0;
    for (const lane of lanes) {
      const winner = lane.rank === 1;
      lane.width = winner ? center : side;
      lane.x = winner ? side + gap : lane.rank === 2 ? 0 : side + center + gap * 2;
      lane.plinth = winner ? 92 : lane.rank === 2 ? 72 : 60;
      const cell = lane.width / lane.members.length;
      const diameter = Math.min(winner ? 62 : 48, Math.max(32, cell - 10));
      const tied = lane.members.length > 1;
      const nameSize = winner ? 16 : tied ? 13 : 14.5;
      const sampleSize = tied ? 9.5 : 11.5;
      lane.tiles = lane.members.map((row, i) => {
        const labelWidth = Math.max(24, cell - (tied ? 2 : 4));
        const nameLines = wrap(row.name, nameSize, labelWidth);
        const sampleLines = row.secondary ? wrap(row.secondary, sampleSize, labelWidth) : [];
        return { row, x: (i + 0.5) * cell - diameter / 2, diameter, labelWidth, nameSize, sampleSize, nameLines, sampleLines };
      });
      const crownSpace = winner ? 18 : 6;
      lane.nameHeight = Math.max(...lane.tiles.map(tile => tile.nameLines.length)) * (nameSize + 4);
      sampleHeight = Math.max(sampleHeight, (Math.max(...lane.tiles.map(tile => tile.sampleLines.length), 1) - 1) * 14);
      height = Math.max(height, crownSpace + diameter + 10 + lane.nameHeight + 10 + lane.plinth);
    }
    for (const lane of lanes) {
      lane.plinthTop = height - lane.plinth;
      lane.plinth += sampleHeight;
      for (const tile of lane.tiles) {
        tile.y = lane.plinthTop - 10 - lane.nameHeight - 8 - tile.diameter;
      }
    }
    return height + sampleHeight;
  }

  function playerTile(row, diameter, fontSize, available, sample = "", hasBar = false) {
    const labelWidth = Math.max(24, Math.min(available - diameter - 8,
      Math.max(canvas.width(row.name, fontSize), sample ? canvas.width(sample, 11.5) : 0, hasBar ? Math.min(130, available - diameter - 8) : 0)));
    const nameLines = wrap(row.name, fontSize, labelWidth);
    const sampleLines = sample ? wrap(sample, 11.5, labelWidth) : [];
    const barHeight = hasBar ? 9 : 0;
    const lineStep = fontSize + 4;
    const textHeight = nameLines.length * lineStep + barHeight + sampleLines.length * 15;
    return {
      row, diameter, labelWidth, nameLines, sampleLines, hasBar, lineStep,
      height: Math.max(diameter, textHeight),
      textTop: Math.max(0, (diameter - textHeight) / 2),
    };
  }

  function entriesLayout(lanes, section, contentWidth, compact) {
    const isRate = !compact && section.unit === "%";
    const medalSpace = compact ? 22 : 28;
    const diameter = compact ? COMPACT_AVATAR : 30;
    const fontSize = compact ? 13.5 : 15;
    let bottom = 0;
    for (const lane of lanes) {
      lane.width = contentWidth;
      lane.x = 0;
      lane.top = bottom;
      lane.tiles = [];
      lane.medalSpace = medalSpace;
      lane.isRate = isRate;
      const scoreSize = compact ? 18 : 21;
      lane.each = lane.members.length > 1 && section.unit !== "%";
      const valueWidth = canvas.width(lane.members[0].value, scoreSize) + canvas.width(section.unit, 11.5) + 6;
      lane.scoreWidth = Math.min(Math.max(40, valueWidth + (lane.each ? 14 : 0)), contentWidth * (compact ? 0.36 : 0.32));
      if (lane.folded) {
        const countLabel = lane.members.length + " 位玩家";
        lane.countWidth = Math.min(contentWidth - medalSpace - lane.scoreWidth - 4, canvas.width(countLabel, compact ? 13 : 14) + 16);
        lane.peopleX = medalSpace;
        lane.height = compact ? 38 : 46;
        lane.countHeight = lane.height;
        bottom = lane.top + lane.height;
        continue;
      }
      lane.peopleX = medalSpace;
      const available = Math.max(48, contentWidth - lane.peopleX - lane.scoreWidth - 6);
      let yOffset = 8;
      for (const row of lane.members) {
        const showSample = section.id === "points" || isRate;
        const sample = showSample ? row.secondary : "";
        const tile = playerTile(row, diameter, fontSize, available, sample, isRate && lane.members.length === 1);
        lane.tiles.push({ ...tile, x: lane.peopleX, y: lane.top + yOffset });
        yOffset += tile.height + PLAYER_GAP;
      }
      lane.height = Math.max(compact ? 40 : 48, yOffset - PLAYER_GAP + 8);
      bottom = lane.top + lane.height;
    }
    return bottom;
  }

  function sectionLayout(section, width = INNER, compact = width < INNER) {
    const points = section.id === "points";
    const lanes = rankGroups(section.rows);
    const podium = points && lanes.every(lane => lane.members.length <= 2 && lane.rank >= 1 && lane.rank <= 3);
    const badge = titleBadge(section.id);
    const contentWidth = width - PAD_X * 2;
    const isFun = section.groupTitle === "娱乐榜";
    const titleSize = compact ? 16 : 16.5;
    const badgeSize = compact ? 32 : 24;
    const rightSub = points ? "按总积分排名" : (!compact && section.type === "board" ? (RATE_SUBTITLES[section.id] || "") : "");
    const titleStartX = !compact && badge ? badgeSize + 8 : 0;
    const titleMaxWidth = contentWidth - titleStartX - (rightSub ? canvas.width(rightSub, 11.5) + 10 : 0);
    const title = wrap(points ? "本月积分榜" : section.title, titleSize, Math.max(60, titleMaxWidth));
    const subtitle = section.type === "honor" && section.subtitle ? wrap(section.subtitle, 12, contentWidth) : [];
    const headerTop = PAD_Y;
    let heading;
    if (compact) {
      const badgeBlock = badge ? badgeSize + 8 : 0;
      heading = headerTop + badgeBlock + title.length * 22 + subtitle.length * 16 + 10;
    } else {
      heading = headerTop + Math.max(badge ? badgeSize : 0, title.length * 22) + subtitle.length * 16 + 10;
    }
    const contentHeight = podium ? podiumLayout(lanes, contentWidth) : entriesLayout(lanes, section, contentWidth, compact);
    return {
      title, titleSize, titleStartX, titleMaxWidth, subtitle, rightSub, badge, badgeSize, isFun,
      heading, lanes, podium, compact, width, contentWidth,
      height: heading + contentHeight + (podium ? 0 : 8),
    };
  }

  function moveLane(lane, dx, dy) {
    lane.x += dx;
    lane.top += dy;
    for (const tile of lane.tiles) tile.y += dy;
  }

  function revealPlayers(lanes, spare) {
    if (spare <= 0) return 0;
    let used = 0;
    for (const lane of lanes) {
      moveLane(lane, 0, used);
      if (!lane.folded) continue;
      for (const row of lane.members.slice(0, PREVIEW_LIMIT)) {
        const tile = playerTile(row, COMPACT_AVATAR, 13.5, lane.width - lane.peopleX);
        const step = tile.height + PLAYER_GAP;
        if (used + step > spare) break;
        lane.tiles.push({ ...tile, x: lane.peopleX, y: lane.top + lane.height });
        lane.height += step;
        used += step;
      }
    }
    return used;
  }

  function balanceColumns(left, right) {
    const heightOf = lanes => lanes.reduce((sum, lane) => sum + lane.height, 0);
    const a = heightOf(left), b = heightOf(right);
    const bothSummaries = left.length === 1 && right.length === 1 && left[0].folded && right[0].folded;
    const height = Math.max(a, b) + (bothSummaries ? TWO_PLAYERS : 0);
    return Math.max(a + revealPlayers(left, height - a), b + revealPlayers(right, height - b));
  }

  // Full-width trailing honor card: 2-column split inside one rounded card.
  function wideHonorBox(section) {
    const innerCol = (INNER - PAD_X * 2 - 20) / 2;
    const lanes = rankGroups(section.rows);
    const badge = titleBadge(section.id);
    const isFun = section.groupTitle === "娱乐榜";
    const badgeSize = 32;
    const titleSize = 16;
    const contentWidth = INNER - PAD_X * 2;

    if (lanes.length === 1) {
      const titleStartX = badge ? badgeSize + 10 : 0;
      const title = wrap(section.title, titleSize, Math.max(60, innerCol - titleStartX));
      const subtitle = section.subtitle ? wrap(section.subtitle, 12, Math.max(60, innerCol - titleStartX)) : [];
      const headerHeight = PAD_Y + Math.max(badge ? badgeSize : 0, title.length * 22 + subtitle.length * 16) + PAD_Y;
      entriesLayout(lanes, section, innerCol, true);
      const lane = lanes[0];
      if (lane.folded) revealPlayers(lanes, Math.max(TWO_PLAYERS, headerHeight - PAD_Y * 2 - lane.height));
      moveLane(lane, innerCol + 20, PAD_Y - 4);
      return {
        title, titleSize, titleStartX, titleMaxWidth: innerCol - titleStartX, subtitle, rightSub: "",
        badge, badgeSize, isFun, heading: 0, lanes, podium: false, compact: true, wide: true,
        sideBySide: true, divider: true, dividerX: PAD_X + innerCol + 10,
        width: INNER, contentWidth,
        height: Math.max(headerHeight, lane.top + lane.height + PAD_Y),
      };
    }

    const titleStartX = badge ? badgeSize + 10 : 0;
    const title = wrap(section.title, titleSize, Math.max(60, contentWidth - titleStartX));
    const subtitle = section.subtitle ? wrap(section.subtitle, 12, Math.max(60, contentWidth - titleStartX)) : [];
    const heading = PAD_Y + Math.max(badge ? badgeSize : 0, title.length * 22 + subtitle.length * 16) + 10;
    entriesLayout(lanes, section, innerCol, true);
    const total = lanes.reduce((sum, lane) => sum + lane.height, 0);
    let split = 1;
    for (let i = 2; i < lanes.length; i++) {
      if (Math.abs(total / 2 - lanes[i].top) < Math.abs(total / 2 - lanes[split].top)) split = i;
    }
    const left = lanes.slice(0, split), right = lanes.slice(split);
    const offset = right[0].top;
    for (const lane of right) moveLane(lane, innerCol + 20, -offset);
    return {
      title, titleSize, titleStartX, titleMaxWidth: contentWidth - titleStartX, subtitle, rightSub: "",
      badge, badgeSize, isFun, heading, lanes, podium: false, compact: true, wide: true,
      divider: true, dividerX: PAD_X + innerCol + 10,
      width: INNER, contentWidth,
      height: heading + balanceColumns(left, right) + 10,
    };
  }

  function chapterOf(section) {
    if (section.groupTitle === "综合榜单") return section.id === "points" ? "" : "胜率与场次";
    return section.groupTitle;
  }

  function layout(card) {
    let y = HERO, previous = "";
    const sections = [];
    for (let index = 0; index < card.sections.length; index++) {
      const section = card.sections[index];
      const title = chapterOf(section);
      const chapter = title && title !== previous ? title : "";
      const groupTop = y;
      if (chapter) y += 34;

      if (section.type === "board") {
        const box = sectionLayout(section, INNER, false);
        sections.push({ section, box, x: M, top: y, groupTop, chapter, caption: chapter });
        y += box.height + CARD_GAP;
        previous = title;
        continue;
      }

      // Honor / Fun sections pair ONLY within the same chapter.
      const neighbor = card.sections[index + 1];
      const sameChapter = neighbor && neighbor.type === "honor" && chapterOf(neighbor) === title;
      if (sameChapter) {
        const left = sectionLayout(section, COL, true);
        const right = sectionLayout(neighbor, COL, true);
        const heading = Math.max(left.heading, right.heading);
        const height = heading + balanceColumns(left.lanes, right.lanes) + 8;
        for (const box of [left, right]) { box.heading = heading; box.height = height; }
        sections.push(
          { section, box: left, x: M, top: y, groupTop, chapter, caption: chapter },
          { section: neighbor, box: right, x: M + COL + GUTTER, top: y, groupTop, chapter: "", caption: "", rightPanel: true },
        );
        y += height + CARD_GAP;
        index++;
      } else {
        const box = wideHonorBox(section);
        sections.push({ section, box, x: M, top: y, groupTop, chapter, caption: chapter });
        y += box.height + CARD_GAP;
      }
      previous = title;
    }
    return { sections, footerTop: y + 6, width: WIDTH, height: Math.ceil((y + 48) * SCALE) };
  }

  const dimensions = (card) => ({ width: WIDTH, height: layout(card).height });
  function renderDimensions(card) {
    const size = dimensions(card),
      scale = Math.min(1, 8192 / size.height);
    return { width: Math.ceil(WIDTH * scale), height: Math.ceil(size.height * scale), scale };
  }

  function playerTargets(card, report) {
    const page = layout(card), boards = report.groups.flatMap(group => group.boards), targets = [];
    const percent = (value, total) => Number((100 * value / total).toFixed(5));
    const bounds = (x, y, width, height) => ({
      x: percent(x, W), y: percent(y * SCALE, page.height),
      width: percent(width, W), height: percent(height * SCALE, page.height),
    });
    for (const [index, { section, box, x, top }] of page.sections.entries()) {
      for (const lane of box.lanes) {
        const left = x + PAD_X + lane.x, y = top + box.heading;
        if (lane.folded) {
          targets.push({
            key: section.id + "/tie/" + lane.rank, boardId: section.id, rank: lane.rank,
            label: section.title + "，" + place(lane) + "，查看全部 " + lane.members.length + " 位玩家",
            ...bounds(left + lane.peopleX, y + lane.top, lane.countWidth, lane.countHeight),
          });
        }
        for (const [offset, tile] of lane.tiles.entries()) {
          const row = tile.row, publicId = boards[index].rows[lane.start + offset].publicId;
          targets.push({
            key: section.id + "/" + publicId, publicId,
            label: section.title + "，" + (row.tied ? "并列" : "") + "第" + row.rank + "名，" + row.name + "，" + row.value + section.unit + "，查看玩家战绩",
            ...bounds(left + tile.x, y + tile.y, tile.diameter, tile.diameter),
          });
        }
      }
    }
    return targets;
  }

  function rosterFor(report, boardId, rank) {
    const board = report?.groups.flatMap(group => group.boards).find(b => (b.metric || b.id) === boardId);
    const members = board?.rows.filter(row => row.rank === Number(rank));
    if (!members || members.length <= VISIBLE_PLAYERS) return null;
    return {
      title: board.title, place: place({ rank: Number(rank), members }), result: "各 " + members[0].value + " " + board.unit,
      members: members.map(row => {
        const { name, avatar, secondary } = rowProjection(row);
        return { publicId: row.publicId, name, avatar, sample: boardId === "points" ? secondary : "" };
      }),
    };
  }

  function imagePaths(card) {
    const paths = new Set([BACKGROUND_PATH]);
    for (const { box } of layout(card).sections) {
      if (box.badge) paths.add(box.badge);
      for (const lane of box.lanes) {
        for (const { row } of lane.tiles) if (row.avatar) paths.add(row.avatar);
      }
    }
    return [...paths];
  }

  function describe(card) {
    return [card.month + " 月度战报", "完整长图", ...layout(card).sections.flatMap(({ section, box }) => [section.title,
      ...box.lanes.flatMap(lane => lane.folded
        ? [place(lane) + "，" + lane.members.length + " 位玩家，各 " + lane.members[0].value + section.unit, ...lane.tiles.map(tile => tile.row.name)]
        : lane.members.map(row => place(lane) + " " + row.name + " " + row.value + section.unit))])].join("，");
  }

  function roundPath(ctx, x, y, w, h, r, topOnly = false) {
    const br = topOnly ? 0 : r;
    ctx.beginPath();
    if (typeof ctx.quadraticCurveTo !== "function") {
      ctx.rect?.(x, y, w, h);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - br);
    if (br) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    ctx.lineTo(x + br, y + h);
    if (br) ctx.quadraticCurveTo(x, y + h, x, y + h - br);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function fillRound(ctx, x, y, w, h, r, fill, topOnly = false) {
    ctx.fillStyle = fill;
    roundPath(ctx, x, y, w, h, r, topOnly);
    ctx.fill();
  }
  function strokeRound(ctx, x, y, w, h, r, stroke, lineWidth = 1) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    roundPath(ctx, x, y, w, h, r);
    ctx.stroke();
  }
  function circle(ctx, x, y, radius, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  function gradient(ctx, x, y, endX, endY, stops) {
    const fill = ctx.createLinearGradient?.(x, y, endX, endY);
    if (!fill?.addColorStop) return stops[0][1];
    for (const [position, stopColor] of stops) fill.addColorStop(position, stopColor);
    return fill;
  }
  function drawGlow(ctx, cx, cy, radius, innerRgba, outerRgba) {
    const fill = ctx.createRadialGradient?.(cx, cy, 0, cx, cy, radius);
    if (!fill?.addColorStop) return;
    fill.addColorStop(0, innerRgba);
    fill.addColorStop(1, outerRgba);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  function drawCrown(ctx, cx, bottomY) {
    const pts = [[-10, 0], [-12, -10], [-5, -5], [0, -13], [5, -5], [12, -10], [10, 0]];
    ctx.fillStyle = color.gold;
    ctx.beginPath();
    pts.forEach(([dx, dy], i) => i ? ctx.lineTo(cx + dx, bottomY + dy) : ctx.moveTo(cx + dx, bottomY + dy));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = color.gold;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 9, bottomY + 3);
    ctx.lineTo(cx + 9, bottomY + 3);
    ctx.stroke();
  }
  function drawMedal(ctx, p, rank, cx, cy, radius = 9.5) {
    const fill = rank === 1 ? color.gold : rank === 2 ? color.silver : color.bronze;
    circle(ctx, cx, cy, radius, fill);
    ctx.font = "700 " + Math.round(radius * 1.15) + "px 'DIN Alternate', 'Helvetica Neue', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color.bg;
    ctx.fillText(String(rank), cx, cy + 0.5);
    ctx.textBaseline = "top";
  }
  function avatar(ctx, p, row, x, y, size, images) {
    const art = images.get(row.avatar);
    ctx.save();
    circle(ctx, x + size / 2, y + size / 2, size / 2, "#2a3a45");
    if (art?.width && art.height) {
      ctx.clip();
      const side = Math.min(art.width, art.height);
      ctx.drawImage(art, (art.width - side) / 2, (art.height - side) / 2, side, side, x, y, size, size);
    } else {
      const initial = Array.from(clean(row.name) || "友")[0];
      p.font(Math.max(10, Math.round(size * 0.44)), 600);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = color.muted;
      ctx.fillText(initial, x + size / 2, y + size / 2 + 0.5, size * 0.85);
      ctx.textBaseline = "top";
    }
    ctx.restore();
  }
  function numberFont(ctx, size) {
    ctx.font = "600 " + size + "px 'DIN Alternate', 'Helvetica Neue', sans-serif";
  }
  function measured(ctx, value, size) {
    return ctx.measureText?.(value)?.width || canvas.width(value, size);
  }
  function score(ctx, p, row, unit, x, y, size, limit, align = "left", each = false, inkOverride = "") {
    const ink = inkOverride || (row.rank === 1 ? color.gold : color.text);
    const unitSize = 11.5;
    numberFont(ctx, size);
    const unitWidth = canvas.width(unit, unitSize), gap = unit === "%" ? 1 : 2.5;
    const numberWidth = Math.min(measured(ctx, row.value, size), Math.max(16, limit - unitWidth - gap - (each ? 14 : 0)));
    const total = numberWidth + unitWidth + gap;
    const left = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
    ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillStyle = ink;
    ctx.fillText(row.value, left, y, numberWidth);
    if (each) p.text("各", left - 14, y + (size - unitSize) * 0.82, unitSize, color.muted, 13);
    p.text(unit, left + numberWidth + gap, y + (size - unitSize) * 0.82, unitSize,
      color.muted, unitWidth + 2);
  }

  function drawPodium(ctx, p, section, lane, x, y, images) {
    const winner = lane.rank === 1, second = lane.rank === 2;
    const top = y + lane.plinthTop;
    const accent = winner ? color.gold : second ? "#9fb0b9" : "#b8876a";
    const fill = gradient(ctx, x, top, x, top + lane.plinth, winner
      ? [[0, "rgba(229,198,139,.22)"], [1, "rgba(229,198,139,.04)"]]
      : second
        ? [[0, "rgba(201,212,218,.14)"], [1, "rgba(201,212,218,.02)"]]
        : [[0, "rgba(210,162,124,.14)"], [1, "rgba(210,162,124,.02)"]]);
    fillRound(ctx, x, top, lane.width, lane.plinth, 10, fill, true);
    ctx.save();
    roundPath(ctx, x, top, lane.width, lane.plinth, 10, true);
    ctx.clip?.();
    p.rect(x, top, lane.width, 2, accent);
    ctx.restore();
    score(ctx, p, lane.members[0], section.unit, x + lane.width / 2, top + (winner ? 12 : 8),
      winner ? 34 : 26, lane.width - 10, "center");
    for (const tile of lane.tiles) {
      const ax = x + tile.x, ay = y + tile.y, d = tile.diameter, cx = ax + d / 2, cy = ay + d / 2;
      circle(ctx, cx, cy, d / 2 + 3.5, accent);
      circle(ctx, cx, cy, d / 2 + 1.5, color.card);
      if (winner) drawCrown(ctx, cx, ay - 6);
      avatar(ctx, p, tile.row, ax, ay, d, images);
      p.lines(tile.nameLines, cx, ay + d + 8, tile.nameSize, color.text, tile.labelWidth, tile.nameSize + 4, 600, "center");
      p.lines(tile.sampleLines, cx, top + (winner ? 52 : 39), tile.sampleSize, color.muted, tile.labelWidth, 14, 400, "center");
    }
  }

  function drawPeople(ctx, p, lane, x, y, images, fontSize) {
    for (const tile of lane.tiles) {
      const ax = x + tile.x, ay = y + tile.y, tx = ax + tile.diameter + 8;
      avatar(ctx, p, tile.row, ax, ay, tile.diameter, images);
      p.lines(tile.nameLines, tx, ay + tile.textTop, fontSize, color.text, tile.labelWidth, tile.lineStep, 600);
      let nextY = ay + tile.textTop + tile.nameLines.length * tile.lineStep;
      if (tile.hasBar) {
        const barW = Math.min(130, tile.labelWidth);
        const pct = Math.max(0, Math.min(100, Number(tile.row.value) || 0)) / 100;
        fillRound(ctx, tx, nextY + 2, barW, 4, 2, "rgba(177,191,198,.12)");
        if (pct > 0) {
          const barFill = tile.row.rank === 1
            ? gradient(ctx, tx, nextY, tx + barW, nextY, [[0, "#b8955a"], [1, color.gold]])
            : "#6f8794";
          fillRound(ctx, tx, nextY + 2, Math.max(4, barW * pct), 4, 2, barFill);
        }
        nextY += 9;
      }
      if (tile.sampleLines?.length) {
        p.lines(tile.sampleLines, tx, nextY, 11.5, color.dim, tile.labelWidth, 15);
      }
    }
  }

  function drawEntry(ctx, p, section, box, lane, x, y, images) {
    const compact = box.compact, top = y + lane.top, right = x + lane.width;
    const mid = top + (lane.folded ? lane.countHeight : lane.height) / 2;
    if (!compact && lane.top > 0) p.line(x, top, right, color.line);
    drawMedal(ctx, p, lane.rank, x + (compact ? 8 : 10), mid, compact ? 8 : 9.5);
    const inkOverride = box.isFun && lane.rank === 1 ? color.evil : "";
    const scoreSize = compact ? 18 : 21;
    score(ctx, p, lane.members[0], section.unit, right, mid - scoreSize / 2,
      scoreSize, lane.scoreWidth, "right", lane.each, inkOverride);
    if (lane.folded) {
      p.text(lane.members.length + " 位玩家", x + lane.peopleX, mid - 7, compact ? 13 : 14, color.text, lane.countWidth - 10, "left", 600);
    }
    drawPeople(ctx, p, lane, x, y, images, compact ? 13.5 : 15);
  }

  function drawCard(ctx, card, images = new Map()) {
    const page = layout(card), p = painter(ctx);
    ctx.save();
    ctx.scale(SCALE, SCALE);
    p.rect(0, 0, W, page.height / SCALE, color.bg);

    // Hero card
    ctx.save();
    roundPath(ctx, M, HERO_TOP, INNER, HERO_H, 16);
    ctx.fillStyle = color.heroBg;
    ctx.fill();
    ctx.clip?.();
    const art = images.get(BACKGROUND_PATH);
    if (art?.width && art.height) {
      const artW = 260, artH = HERO_H;
      const scale = Math.max(artW / art.width, artH / art.height), cropW = artW / scale, cropH = artH / scale;
      ctx.drawImage(art, (art.width - cropW) * 0.65, (art.height - cropH) * 0.32, cropW, cropH, M + INNER - artW + 18, HERO_TOP, artW, artH);
      p.rect(M, HERO_TOP, INNER, HERO_H, gradient(ctx, M, HERO_TOP, M + INNER, HERO_TOP, [
        [0, "#13212a"], [0.42, "rgba(19,33,42,.92)"], [0.78, "rgba(19,33,42,.18)"], [1, "rgba(19,33,42,0)"],
      ]));
    }
    ctx.restore();
    strokeRound(ctx, M, HERO_TOP, INNER, HERO_H, 16, color.border, 1);

    const hx = M + 18;
    const monthStr = card.month.replace(".", " / ");
    p.text(monthStr, hx, HERO_TOP + 18, 13.5, color.gold, 95, "left", 600);
    const issue = issueLabel(card.month);
    let badgeX = hx + Math.min(95, measured(ctx, monthStr, 13.5)) + 8;
    if (issue) {
      const issueText = "· " + issue;
      p.text(issueText, badgeX, HERO_TOP + 18, 13, color.gold, 70, "left", 600);
      badgeX += Math.min(70, measured(ctx, issueText, 13)) + 10;
    }
    if (card.status) {
      const pillW = Math.min(78, canvas.width(card.status, 11) + 20);
      fillRound(ctx, badgeX, HERO_TOP + 15.5, pillW, 19, 9.5, "rgba(163,223,190,.14)");
      circle(ctx, badgeX + 9, HERO_TOP + 25, 2.5, color.good);
      p.text(card.status, badgeX + 16, HERO_TOP + 19, 11, color.good, pillW - 20, "left", 500);
    }
    p.text("炉边来信", hx, HERO_TOP + 46, 36, color.text, INNER - 180, "left", 600, true);

    const metrics = [
      [card.overview.games, "场对局"],
      [card.overview.players, "位玩家"],
      ...(card.overview.activeDays > 0 ? [[card.overview.activeDays, "个开局日"]] : []),
    ];
    let statX = hx;
    for (const [index, [value, label]] of metrics.entries()) {
      if (index > 0) { p.rect(statX, HERO_TOP + 114, 1, 34, "rgba(177,191,198,.2)"); statX += 16; }
      const count = String(value);
      numberFont(ctx, 23);
      const numW = Math.max(46, Math.min(90, measured(ctx, count, 23)));
      ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillStyle = color.text;
      ctx.fillText(count, statX, HERO_TOP + 110, 90);
      p.text(label, statX, HERO_TOP + 139, 11.5, color.muted, 64);
      statX += Math.max(numW, canvas.width(label, 11.5)) + 16;
    }

    // Sections
    for (const { section, box, x, top, caption, groupTop } of page.sections) {
      if (caption) {
        p.text(caption, M, groupTop + 9, 13.5, color.gold, INNER, "left", 600);
        const start = M + measured(ctx, caption, 13.5) + 10;
        if (start < M + INNER) {
          p.line(start, groupTop + 16, M + INNER, gradient(ctx, start, groupTop + 16, M + INNER, groupTop + 16, [
            [0, "rgba(229,198,139,.35)"], [1, "rgba(229,198,139,0)"],
          ]));
        }
      }

      // Card surface
      ctx.save();
      roundPath(ctx, x, top, box.width, box.height, 14);
      ctx.fillStyle = color.card;
      ctx.fill();
      ctx.clip?.();
      if (section.type === "honor") {
        drawGlow(ctx, x + box.width - 10, top + 6, 75,
          box.isFun ? "rgba(242,182,174,.13)" : "rgba(229,198,139,.13)",
          box.isFun ? "rgba(242,182,174,0)" : "rgba(229,198,139,0)");
      }
      ctx.restore();
      strokeRound(ctx, x, top, box.width, box.height, 14, color.border, 1);

      // Card header
      const cx = x + PAD_X, badge = box.badge && images.get(box.badge);
      if (box.compact && !box.wide) {
        let cursorY = top + PAD_Y;
        if (box.badge) {
          if (badge?.width && badge.height) ctx.drawImage(badge, cx, cursorY, box.badgeSize, box.badgeSize);
          cursorY += box.badgeSize + 8;
        }
        box.title.forEach((line, i) => p.text(line, cx, cursorY + i * 22, box.titleSize, color.text, box.titleMaxWidth, "left", 600));
        cursorY += box.title.length * 22;
        if (box.subtitle.length) p.lines(box.subtitle, cx, cursorY + 1, 12, color.dim, box.contentWidth, 16);
        p.line(cx, top + box.heading - 2, x + box.width - PAD_X, color.line);
      } else {
        if (badge?.width && badge.height) {
          ctx.drawImage(badge, cx, top + PAD_Y - 1, box.badgeSize, box.badgeSize);
        }
        const tx = cx + box.titleStartX;
        box.title.forEach((line, i) => p.text(line, tx, top + PAD_Y + (box.badge && box.title.length === 1 && !box.subtitle.length ? 3 : 0) + i * 22,
          box.titleSize, color.text, box.titleMaxWidth, "left", 600));
        if (box.subtitle.length) {
          p.lines(box.subtitle, tx, top + PAD_Y + box.title.length * 22 + 2, 12, color.dim, box.titleMaxWidth, 16);
        }
        if (box.rightSub) {
          p.text(box.rightSub, x + box.width - PAD_X, top + PAD_Y + 5, 11.5, color.dim, 120, "right");
        }
        if (box.wide && !box.sideBySide) {
          p.line(cx, top + box.heading - 2, x + box.width - PAD_X, color.line);
        }
      }

      if (box.divider) {
        const divTop = box.sideBySide ? top + PAD_Y : top + box.heading + 4;
        p.rect(x + box.dividerX, divTop, 1, box.height - (divTop - top) - PAD_Y, color.line);
      }

      for (const lane of box.lanes) {
        const lx = x + PAD_X + lane.x, ly = top + box.heading;
        if (box.podium) drawPodium(ctx, p, section, lane, lx, ly, images);
        else drawEntry(ctx, p, section, box, lane, lx, ly, images);
      }
    }

    // Footer
    p.line(M, page.footerTop, W - M, color.line);
    p.text("桌边助手 · ShadowTable", M, page.footerTop + 12, 11.5, color.muted, 160, "left", 600);
    p.text(
      (card.status ? card.status + " · " : "") + "截至 " + card.asOf,
      W - M,
      page.footerTop + 12,
      11,
      color.dim,
      270,
      "right",
    );
    ctx.restore();
  }

  return {
    cards, cardFromReport, dimensions, renderDimensions, describe, drawCard,
    imagePaths, BACKGROUND_PATH, sectionLayout, layout, playerTargets, rosterFor,
  };
});
