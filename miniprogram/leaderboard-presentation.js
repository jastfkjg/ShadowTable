// Shared display metadata. Ranking and eligibility remain server-authoritative.
(function (root, factory) {
  const presentation = factory(typeof module === "object" && module.exports ? require("./fun-copy") : root.shadowtableFunCopy);
  if (typeof module === "object" && module.exports) module.exports = presentation;
  else root.shadowtableLeaderboard = presentation;
})(typeof window === "object" ? window : this, function (funCopy) {
  const categories = [{ id: "all", label: "全部" }, { id: "good", label: "好人" }, { id: "evil", label: "坏人" }, { id: "other", label: "其他" }];
  const periodLabels = { all: "全部", month: "本月", day: "今日", recent: "最近" };
  const periodsFor = metric => metric === "points" ? ["month", "recent"] : ["all", "month"];
  const normalizePeriod = (metric, period) => periodsFor(metric).includes(period) ? period : "month";
  function isCountOnly(key, definitions = []) {
    const id = key?.replace(/^fun_/, "");
    return !!((funCopy.roleRecords[id] || funCopy.honors[id])?.countOnly || definitions.some(item => item.key === key && item.countOnly));
  }
  function funOptions(definitions = [], { includeFinal = false } = {}) {
    return definitions.filter(item => includeFinal || item.key !== "fun_final_hit").map(funCopy.metric).map(item => {
      const title = item.honorTitle || item.title;
      const category = item.category || (/^fun_(good_shield|merlin_|percival_|defense_)/.test(item.key) ? "good"
        : /^fun_assassin_/.test(item.key) ? "evil" : "other");
      return { ...item, title, category, tabLabel: title + " · " + item.label,
        accessibilityLabel: [title, item.roleLabel, item.conditionLabel || item.label].filter(Boolean).join("，") };
    }).sort((a, b) => funCopy.compareDisplayIds(a.id || a.key.slice(4), b.id || b.key.slice(4)));
  }
  function markTies(rows = []) {
    const ranks = new Map();
    rows.forEach(row => ranks.set(row.rank, (ranks.get(row.rank) || 0) + 1));
    return rows.map(row => ({ ...row, tied: !!row.tied || ranks.get(row.rank) > 1 }));
  }
  const percent = n => Number.isFinite(n) ? n.toFixed(1).replace(/\.0$/, "") : "—";
  function eligibilityLabel(board) {
    const scope = { overall: "有效对局", good: "好人阵营有效对局", evil: "坏人阵营有效对局" }[board.metric];
    return scope ? "当前周期满 " + (board.threshold ?? 10) + " 场" + scope + "可上榜" : "";
  }
  function presentRules(board, selected, ruleLines) {
    const points = board.metric === "points", games = board.metric === "games";
    const summary = board.period === "recent"
      ? { title: "最近有计分对局的一天", lines: ["按北京时间计算，早上 6 点前结束的对局计入前一天。", "从早上 6 点起，第一场有效计分对局结束后切换榜单日期。"] }
      : points && board.period !== "day"
        ? { title: "每月 1 日 00:00 起算并清零", lines: ["每个月单独排名，上月积分不结转。"] }
        : board.period === "day"
          ? { title: "每日 00:00 起算", lines: ["统计当日零点至次日零点前的有效记录。"] }
          : board.period === "month"
            ? { title: "每月 1 日 00:00 起算", lines: ["仅统计本月的有效记录。"] }
            : { title: "统计全部历史有效记录", lines: [] };
    if (board.minPlayers) summary.lines.unshift(
      "排行榜只统计 " + board.minPlayers + " 人及以上的有效对局。",
      (board.minPlayers - 1) + " 人及以下的有效对局仍计入个人战绩。");
    const display = { id: "display", title: "展示范围", main: [{ text: "榜单最多展示前 " }, { text: (board.maxRows || 100) + " 位", emphasis: true }, { text: "公开玩家" }], lines: ["我的排名仍按全部上榜玩家计算。"] };
    const sections = board.fun || board.countOnly || selected?.countOnly
      ? [{ id: "calculation", title: "统计方式", main: [], lines: ruleLines.slice(1, -1).filter(Boolean) },
        { ...display, title: "上榜与展示", lines: ["仅展示已开启「在排行榜公开展示」的玩家。", ...display.lines] }]
      : [{ id: "calculation", title: points ? "积分怎么算" : games ? "局数怎么算" : "胜率怎么算",
          main: [{ text: points ? "按积分从高到低排名" : games ? "只统计已登记胜负的有效对局" : "按未舍入的胜率排序" }],
          lines: points ? ["计入有效计分局成绩及积分调整。", "积分相同，排名并列。"]
            : games ? ["有效局数相同，排名并列。"] : ["胜率相同时局数多者优先；两者相同则并列。"] },
        { id: "eligibility", title: "谁可以上榜", main: points || games ? [{ text: "至少有 " }, { text: "1 场", emphasis: true }, { text: points ? "有效计分局" : "当前统计范围内的有效对局" }] : [{ text: eligibilityLabel(board), emphasis: true }],
          lines: ["并开启「在排行榜公开展示」。"], note: "未登记胜负或已终止的对局不计入榜单。" }, display];
    return { ruleSummary: summary, ruleSections: sections.map((section, index) => ({ ...section, number: "0" + (index + 1) })) };
  }
  function presentBoard(board) {
    if (!board) return null;
    const options = funOptions(board.availableFunMetrics, { includeFinal: true }), selected = options.find(item => item.key === board.metric);
    const countOnly = !!(board.countOnly || selected?.countOnly);
    const roleRecord = funCopy.roleRecords[board.metric?.slice(4)];
    const voted = board.metric?.startsWith("fun_honor_");
    const games = board.metric === "games", points = board.metric === "points";
    const recent = board.period === "recent";
    const date = recent && Number.isFinite(board.periodStart) ? new Date(board.periodStart + 8 * 3600000) : null;
    const dateLabel = date ? `${date.getUTCFullYear()} 年 ${date.getUTCMonth() + 1} 月 ${date.getUTCDate()} 日` : "";
    const metricLabel = board.fun ? board.metricLabel : ({ points: "积分", games: "局数", overall: "总胜率", good: "好人胜率", evil: "坏人胜率" })[board.metric];
    const rateLabel = board.rateLabel || selected?.rateLabel || "成功率";
    const countUnit = selected?.unit || (board.unit === "%" ? "次" : board.unit) || "次";
    const rateThreshold = selected?.rateThreshold || (board.sort === "rate" ? board.threshold : 0);
    const describe = row => {
      const value = board.fun ? !row.knownGames ? "—" : board.sort === "count" ? String(row.count) : Number.isFinite(row.rate) ? row.rate.toFixed(1) : "—"
        : points ? String(row.points || 0) : games ? String(row.total || 0) : Number.isFinite(row.winRate) ? row.winRate.toFixed(1) : "—";
      const unit = value === "—" ? "" : board.fun ? board.sort === "count" ? countUnit : "%" : points ? "分" : games ? "局" : "%";
      let sampleLabel = "";
      if (countOnly && voted) sampleLabel = "玩家票选 · 获奖 " + row.count + " 次";
      else if (board.fun && !row.knownGames) sampleLabel = "暂无完整样本";
      else if (countOnly) sampleLabel = (roleRecord ? "" : "十二骑士 · ") + row.knownGames + " 局有记录";
      else if (board.fun) sampleLabel = (rateLabel === "发生率" ? "发生 " : "成功 ") + row.count + " " + countUnit + " · 共 " + row.opportunities + " 次机会";
      const listSampleLabel = board.fun && board.sort === "count" && row.knownGames
        ? voted ? "玩家票选" : countOnly ? sampleLabel : "共 " + row.opportunities + " 次机会"
        : sampleLabel;
      return { ...row, value, unit, sampleLabel, valueCompact: value.length > 6, secondaryLabel: board.fun ? listSampleLabel : points ? (row.total || 0) + " 场计分局"
        : games ? (row.wins || 0) + " 胜 · 胜率 " + percent(row.winRate) + (Number.isFinite(row.winRate) ? "%" : "") : (row.wins || 0) + " 胜 · " + (row.total || 0) + " 局" };
    };
    const me = describe(board.me || {});
    const statusLabel = me.rank ? "第 " + me.rank + " 名" : me.status === "hidden" ? "未公开" : me.status === "unsupported" ? "暂不参与排名"
      : me.status === "not_enough" ? "还差 " + me.remaining + (board.fun && board.sort === "rate" ? " 次机会" : board.fun ? " " + countUnit : " 局") + "上榜"
      : me.status === "no_records" ? "尚无完整记录" : me.status === "no_games" ? "暂无有效对局" : "未上榜";
    const periodLabel = points && board.period === "month" && board.month ? board.month.slice(0, 4) + "年" + Number(board.month.slice(5)) + "月" : periodLabels[board.period];
    const ruleLines = [recent ? "按北京时间选取最近有有效计分对局的一天，统计当日早上 6 点至次日早上 6 点前的积分。" : board.period === "day" ? "今日按北京时间统计，从当日零点起至次日零点前计算。" : board.period === "month" ? periodLabel + "按北京时间统计，从每月 1 日零点起计算。" : "全部榜统计历史有效记录。"];
    if (roleRecord) {
      ruleLines.push(roleRecord.description, "每局最多计一次，跨玩法累计。", "按达成次数从高到低排名，次数相同则并列。缺失过程不计入。", "至少达成一次且公开展示即可上榜。");
    } else if (countOnly && !voted) {
      ruleLines.push(board.description || selected?.description || "", "按实际发生次数累计，同局可计多次；次数相同并列，不提供比例榜。", "缺失过程不按零次计算。");
    } else if (countOnly) {
      ruleLines.push("按获奖局数统计，每局每项荣誉最多增加一次；票数不累加到排行榜。", "最高票同票并列获奖；累计获奖次数相同则并列排名。", "仅计入至少半数玩家完成投票的有效对局，不提供成功率榜。");
    } else if (board.fun) {
      if (board.description || selected?.description) ruleLines.push(board.description || selected.description);
      if (selected?.roleDetail) ruleLines.push("适用身份：" + selected.roleDetail + "。");
      ruleLines.push("次数榜按对应记录排名；" + rateLabel + "榜按有效机会统计。",
        "次数相同则并列；比例按未舍入值排序，相同比例时机会数多者优先，两者相同则并列。",
        board.metric?.startsWith("fun_defense_") ? "守卫按实际挡下伤害计数；魔术师换号使原攻击目标实际避开伤害时计一次，按该目标在技能发生时的阵营区分友方与对方。比例分母为实际保护总次数。" : board.metric?.startsWith("fun_kill_") ? "合并刀、枪、决斗造成的实际出局，按技能发生时实际承受者的阵营统计。缴械及未生效不计击杀，最终刺杀单独统计。" : board.metric === "fun_good_shield" ? "按终局时的身份、阵营和存活状态统计，非梅林好人包含派西维尔，一局最多一次。挡刀率 = 挡刀次数 / 面对最终非空刀的有效机会数。空刀不形成机会，缺失记录不按零次计算。" : "只统计已完整记录的对应机会；缺失记录不按零次计算。");
    } else {
      if (points && board.period === "month") ruleLines.push("积分仅当月有效，每月 1 日北京时间零点清零，上月积分不结转。历史对局仍保留在战绩和月报中。");
      ruleLines.push(points ? "积分包含有效计分局成绩和积分调整；至少有 1 场有效计分局才参与排名。积分相同则并列。"
        : games ? "只统计已登记胜负的有效对局；有效局数相同则并列。"
        : eligibilityLabel(board) + "。按未舍入胜率排序，胜率相同时局数多者优先，两者相同则并列。",
        "未登记胜负或已终止的对局不计入榜单。");
    }
    ruleLines.push("仅展示已开启公开展示的玩家。榜单最多展示前 " + (board.maxRows || 100) + " 位玩家，我的排名仍按全部上榜玩家计算。");
    const rows = markTies(board.rows).map(describe), count = board.eligibleCount ?? rows.length;
    const endLabel = count > rows.length ? "已展示前 " + rows.length + " 位 · 共 " + count + " 位玩家上榜" : "已展示全部 " + count + " 位上榜玩家";
    return { ...board, eligibilityLabel: eligibilityLabel(board), periodLabel, dateLabel, countOnly, rows, metricLabel, rateLabel, valueHeading: games ? "有效局数" : metricLabel,
      currentFunOption: selected || null, rateThreshold, ruleLines, ...presentRules(board, selected, ruleLines), endLabel,
      participantLabel: "共 " + count + " 人上榜", compactEndLabel: count > rows.length ? "已展示前 " + rows.length + " 位" : "已显示全部",
      emptyTitle: recent ? dateLabel ? "当天暂无公开排名" : "暂无计分对局" : board.fun ? "暂无记录" : "暂无公开排名",
      emptyHint: recent && !dateLabel ? "完成有效计分对局后，这里会显示当天的积分榜。" : board.fun ? (board.sort === "rate" ? "满足有效机会要求且已公开的玩家将出现在这里。" : "有对应记录且已公开的玩家将出现在这里。") : eligibilityLabel(board) || "完成有效对局并开启公开展示后，即可参与排名。",
      me: { ...me, statusLabel, placeLabel: me.rank ? "第 " + me.rank + " 名" : me.status === "hidden" ? "未公开" : "未上榜" } };
  }
  function filterFunOptions(options = [], category = "all") {
    return category === "all" ? options : options.filter(item => item.category === category);
  }
  return { categories, periodLabels, periodsFor, normalizePeriod, isCountOnly, funOptions, filterFunOptions, markTies, presentBoard };
});
