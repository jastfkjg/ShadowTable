(function (root, factory) {
  const value = factory(
    typeof module === "object" && module.exports ? require("../../badges") : root.shadowtableBadges,
  );
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.shadowtableMonthlyView = value;
})(typeof window === "object" ? window : this, function (badges) {
  const VISIBLE_PLAYERS = 3;
  const MONTHS_ZH = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
  const RATE_SUBTITLES = { overall: "总胜率", good: "好人阵营胜率", evil: "坏人阵营胜率", games: "本月出场局数" };
  const RATE_BADGES = new Map([["overall", "rate_overall"], ["good", "rate_good"], ["evil", "rate_evil"]]);
  const MAIN_ORDER = new Map([["overall", 0], ["good", 1], ["evil", 2], ["games", 3]]);
  const badgeById = new Map(badges.catalogue.map(badge => [badge.id, badge]));
  const clean = value => String(value ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();

  function parseMonth(month) {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month || "");
    return match ? { year: Number(match[1]), month: Number(match[2]) } : null;
  }
  function shiftMonth(month, delta) {
    const parsed = parseMonth(month);
    if (!parsed) return month;
    const total = parsed.year * 12 + (parsed.month - 1) + delta;
    const year = Math.floor(total / 12), value = (total % 12 + 12) % 12 + 1;
    return year + "-" + String(value).padStart(2, "0");
  }
  function formatMonthShort(month) {
    const parsed = parseMonth(month);
    return parsed ? parsed.year + "年" + parsed.month + "月" : month || "";
  }
  function formatMonthIssue(month) {
    const parsed = parseMonth(month);
    return parsed ? (MONTHS_ZH[parsed.month - 1] || parsed.month) + "月号" : "";
  }
  function monthControls(month, minMonth, maxMonth) {
    const prev = shiftMonth(month, -1), next = shiftMonth(month, 1);
    return {
      label: formatMonthShort(month),
      prevMonth: prev,
      nextMonth: next,
      canPrev: !!(parseMonth(month) && (!minMonth || month > minMonth)),
      canNext: !!(parseMonth(month) && (!maxMonth || month < maxMonth)),
    };
  }
  function rankText(rank) {
    return ["", "一", "二", "三"][rank] || String(rank);
  }
  function placeLabel(rank, tied) {
    const label = rankText(rank);
    return tied ? "并列第" + label : "第" + label + "名";
  }
  function boardBadge(id, assetUrl) {
    const badge = badgeById.get(RATE_BADGES.get(id) || id);
    return badge ? badges.badgeImageUrl(badge, assetUrl) : "";
  }
  function avatarUrlOf(row, assetUrl) {
    return /^\/api\/avatars\/[a-f0-9]{64}$/.test(row.avatarUrl || "") ? assetUrl(row.avatarUrl) : "";
  }
  function presentMember(row, board, assetUrl) {
    const name = clean(row.nickname) || "新朋友";
    const value = clean(row.value);
    return {
      publicId: row.publicId,
      name,
      initial: row.initial || Array.from(name)[0] || "友",
      avatar: avatarUrlOf(row, assetUrl),
      value,
      valueCompact: !!row.valueCompact || value.length > 6,
      secondary: board.id === "points" || board.unit === "%" ? clean(row.secondaryLabel) : "",
      scoredLabel: row.scoredGames ? row.scoredGames + " 局" : "",
      opportunitiesLabel: board.sort === "count" && row.opportunities > 0 ? row.count + " / " + row.opportunities + " 次机会" : "",
      rank: row.rank,
      tied: !!row.tied,
    };
  }
  function presentLanes(board, assetUrl) {
    const lanes = [];
    for (const row of board.rows) {
      if (lanes[lanes.length - 1]?.rank !== row.rank) lanes.push({ rank: row.rank, members: [] });
      lanes[lanes.length - 1].members.push(presentMember(row, board, assetUrl));
    }
    return lanes.map(lane => {
      const tied = lane.members.length > 1;
      const folded = lane.members.length > VISIBLE_PLAYERS;
      const first = lane.members[0];
      const numeric = Number(first.value);
      return {
        rank: lane.rank,
        medalClass: "m" + Math.min(3, lane.rank),
        place: placeLabel(lane.rank, tied),
        tieLabel: "并列第" + rankText(lane.rank),
        foldedLabel: lane.members.length + " 人" + placeLabel(lane.rank, true),
        tied,
        folded,
        members: lane.members,
        previewMembers: lane.members.slice(0, 3),
        value: first.value,
        valueCompact: first.valueCompact,
        unit: board.unit,
        ratePercent: board.unit === "%" && Number.isFinite(numeric) ? Math.max(0, Math.min(100, numeric)) : 0,
      };
    });
  }
  function presentPoints(board, assetUrl) {
    if (!board || !board.rows.length) return null;
    const lanes = presentLanes(board, assetUrl);
    const usePodium = lanes.every(lane => lane.members.length <= 2 && lane.rank >= 1 && lane.rank <= 3);
    const byRank = new Map(lanes.map(lane => [lane.rank, lane]));
    const slots = usePodium ? [2, 1, 3].map(rank => {
      const lane = byRank.get(rank) || null;
      return {
        rank,
        empty: !lane,
        slotClass: "l" + rank,
        ringClass: rank === 1 ? "g" : rank === 2 ? "s" : "b",
        isFirst: rank === 1,
        single: !!lane && lane.members.length === 1,
        tied: !!lane && lane.members.length > 1,
        tiedNames: lane ? lane.members.map(member => member.name).join(" · ") : "",
        metaLabel: lane && lane.members.length === 1 ? lane.members[0].scoredLabel : "",
        lane,
      };
    }) : [];
    return {
      id: "points",
      title: "本月积分榜",
      subtitle: "按总积分排名",
      badge: boardBadge("points", assetUrl),
      usePodium,
      slots,
      lanes,
    };
  }
  function presentRateBoard(board, assetUrl) {
    const id = board.metric || board.id;
    return {
      id,
      title: board.title,
      subtitle: RATE_SUBTITLES[id] || board.subtitle || "",
      badge: boardBadge(id, assetUrl),
      unit: board.unit,
      showBar: board.unit === "%",
      lanes: presentLanes(board, assetUrl),
    };
  }
  function presentHonorBoard(board, assetUrl, isFun) {
    const id = board.metric || board.id;
    const lanes = presentLanes(board, assetUrl);
    const subtitle = board.sort
      ? [board.roleLabel, board.label === board.title ? "" : board.label].filter(Boolean).join(" · ")
      : board.subtitle || "";
    const first = lanes[0];
    const soloNote = lanes.length === 1 && first && first.members.length === 1 ? first.members[0].opportunitiesLabel : "";
    return {
      id,
      title: board.title,
      subtitle,
      badge: boardBadge(id, assetUrl),
      unit: board.unit,
      isFun,
      lanes,
      firstLane: first || null,
      otherLanes: lanes.slice(1),
      soloNote,
      wide: false,
    };
  }
  function presentMonthlyView(report, assetUrl = value => value) {
    if (!report) return null;
    const pendingTitles = report.pendingTitles || [];
    const pendingAppearances = report.pendingAppearances || "";
    const pendingAppearanceList = pendingAppearances ? pendingAppearances.split("、").filter(Boolean) : [];
    const hasPending = !!(pendingTitles.length || pendingAppearanceList.length);
    const pendingCard = hasPending ? {
      title: pendingTitles.length ? "还有 " + pendingTitles.length + " 个称号" : "角色常驻王",
      subtitle: pendingTitles.length ? "本月待解锁" : "以下角色暂无出场",
      badge: pendingTitles[0]?.badge || "/assets/badges/merlin_hit.png",
      wide: false,
    } : null;

    const overview = report.overview || { games: 0, players: 0, activeDays: 0 };
    const stats = [
      { value: overview.games, label: "场对局" },
      { value: overview.players, label: "位玩家" },
      ...(overview.activeDays > 0 ? [{ value: overview.activeDays, label: "个开局日" }] : []),
    ];
    const isPreview = report.status === "preview";
    const hero = {
      kicker: "炉边来信 · " + formatMonthIssue(report.month),
      title: "本月牌桌战报",
      stats,
      isPreview,
    };

    const mainGroup = (report.groups || []).find(group => group.title === "综合榜单");
    const mainBoards = mainGroup ? mainGroup.boards : [];
    const pointsBoard = presentPoints(mainBoards.find(board => board.id === "points"), assetUrl);
    const rateBoards = mainBoards
      .filter(board => board.id !== "points")
      .slice()
      .sort((a, b) => (MAIN_ORDER.get(a.id) ?? 99) - (MAIN_ORDER.get(b.id) ?? 99))
      .map(board => presentRateBoard(board, assetUrl));

    const honorChapters = (report.groups || [])
      .filter(group => group.title !== "综合榜单")
      .map(group => {
        const isFun = group.title === "娱乐榜";
        const boards = group.boards.map(board => presentHonorBoard(board, assetUrl, isFun));
        const hasFolded = boards.some(board => board.lanes.some(lane => lane.folded));
        return {
          title: group.title,
          isFun,
          hint: hasFolded ? "点击查看完整名单" : "",
          boards,
          pendingCard: null,
        };
      });

    let standalonePending = null;
    if (pendingCard) {
      const target = honorChapters.find(chapter => chapter.title === "本月角色称号")
        || honorChapters.find(chapter => chapter.title === "趣味荣誉")
        || honorChapters.find(chapter => !chapter.isFun);
      if (target) target.pendingCard = { ...pendingCard };
      else standalonePending = { ...pendingCard, wide: true };
    }

    for (const chapter of honorChapters) {
      const total = chapter.boards.length + (chapter.pendingCard ? 1 : 0);
      if (total % 2 === 1) {
        if (chapter.pendingCard) chapter.pendingCard.wide = true;
        else if (chapter.boards.length) chapter.boards[chapter.boards.length - 1].wide = true;
      }
    }

    return {
      month: report.month,
      monthLabel: report.monthLabel,
      canShare: !!report.canShare,
      isPreview,
      hero,
      pointsBoard,
      rateBoards,
      honorChapters,
      standalonePending,
      hasPending,
      pendingTitles,
      pendingAppearances,
      pendingAppearanceList,
      rules: report.rules || [],
      footerTime: "数据截至 " + report.asOfLabel + (isPreview ? " · 本月进行中，结果会实时更新" : " · 完整月报"),
    };
  }

  return {
    VISIBLE_PLAYERS,
    shiftMonth,
    formatMonthShort,
    formatMonthIssue,
    monthControls,
    presentMonthlyView,
  };
});
