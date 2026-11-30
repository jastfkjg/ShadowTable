(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("../../badges"));
  else root.shadowtableBadgeRanks = factory(root.shadowtableBadges);
})(typeof window === "object" ? window : this, function (badges) {
  const types = {
    honor: { label: "荣誉徽章", badgeId: "october_2026_crown", icon: "/assets/monthly-shield.svg", leaderTitle: "荣誉榜首" },
    fun: { label: "趣味徽章", badgeId: "good_shield", icon: "/assets/badge-category-mask.svg", leaderTitle: "趣味榜首" },
  };
  const scoreLabels = { "次": "达成次数", "局": "局数", "分": "积分" };
  function create(
    { request, update, assetUrl = (path) => path },
    kind = "honor",
    player = "",
    badgeId = "",
  ) {
    let sequence = 0;
    const lookup = kind === "lookup";
    let catalogue = [];
    const lookupBadge = id => {
      const badge = badges.presentPlayerBadge({ id }, assetUrl);
      if (!badge) return null;
      const { rate } = badge;
      const scope = badge.periodLabel || (badge.permanent ? "永久" : "本月");
      return {
        id, title: badge.title, imageUrl: badge.imageUrl, scope, achievement: !!badge.achievement,
        categoryLabel: (badge.permanent ? (scope === "永久" ? "" : scope + " · ") + "永久" : "月度") + badge.category,
        condition: rate ? rate.label + "胜率前三名可获章（含并列）" : badges.badgeCriteria(badge).detailCondition,
        ...(rate ? {
          sampleLabel: (rate.key === "overall" ? "计分" : rate.label) + "场次",
          valueLabel: rate.label + "胜率",
          entryRule: "本月计分 ≥ " + rate.minGames + " 场",
          sampleRule: rate.minSample > 1 ? rate.label + " ≥ " + rate.minSample + " 场" : "",
          note: rate.note,
        } : {}),
      };
    };
    const state = {
      lookup, badgeId, badge: lookup && badgeId ? lookupBadge(badgeId) : null, query: "", matches: [],
      countLabel: "当前持有",
      choices: Object.entries(types).map(([kind, type]) => ({ kind, title: type.label + "榜", icon: type.icon })),
    };
    function patch(values) {
      Object.assign(state, values);
      update({ ...state });
    }
    function start(category, id) {
      const type = types[category] || types.honor;
      patch({
        kind: category,
        player: id,
        label: type.label,
        leaderTitle: type.leaderTitle,
        leaderArt: badges.presentPlayerBadge({ id: type.badgeId }, assetUrl).imageUrl,
        board: null,
        detail: null,
        selectedBadge: null,
        error: "",
        loading: true,
        saving: false,
      });
    }
    function present(row) {
      const initial = Array.from(row.nickname || "友")[0];
      return {
        ...row,
        initial,
        ...(lookup && !row.avatarUrl ? { initialTone: initial.codePointAt(0) % 4 } : {}),
        avatarUrl: row.avatarUrl ? assetUrl(row.avatarUrl) : "",
      };
    }
    async function load(more = false) {
      const { kind, player, board } = state;
      if (more && (state.loading || !board || board.nextOffset === null))
        return;
      const token = ++sequence;
      patch({ loading: true, error: "", ...(player ? { detail: null, selectedBadge: null } : {}) });
      const endpoint = lookup ? "/api/leaderboard/badges" + (badgeId ? "/" + encodeURIComponent(badgeId) : "") : "/api/badge-ranks/" + kind;
      const suffix = player
        ? "/" + player
        : more
          ? "?offset=" + board.nextOffset + "&version=" + board.version
          : "";
      try {
        const value = await request(endpoint + suffix);
        if (token !== sequence) return;
        if (lookup && !badgeId) {
          catalogue = value.ids.map(lookupBadge).filter(Boolean).sort((a, b) => Number(b.achievement) - Number(a.achievement));
          search(state.query);
        } else if (player) {
          patch({
            detail: {
              ...value,
              player: present(value.player),
              badges: value.badges
                .map((item) => badges.presentPlayerBadge(item, assetUrl))
                .filter(Boolean),
            },
          });
        } else {
          // Count bars share the first public score across all pages. Rates always use 100%.
          const first = more ? board.rows[0] : value.rows[0];
          const unit = lookup && first?.unit;
          const countBars = unit === "次" || unit === "局";
          const barMax = countBars ? Number(first.value) : unit === "%" ? 100 : null;
          const pageRows = value.rows.map(row => {
            const item = present(row);
            if (barMax != null) item.barPercent = barMax > 0 ? 100 * Number(row.value) / barMax : 0;
            return item;
          });
          const rows = more ? board.rows.concat(pageRows) : pageRows;
          patch({
            board: {
              ...value,
              rows,
              ...(lookup ? {
                showRank: !value.holdersOnly || rows.some(row => row.rank != null),
                countBars,
                valueLabel: state.badge?.valueLabel || scoreLabels[unit] || "成绩",
              } : { soloLeader: rows[0]?.rank === 1 && rows[1]?.rank !== 1 }),
              ...(value.me ? { me: present(value.me) } : {}),
            },
          });
        }
      } catch (error) {
        if (token !== sequence) return;
        if (more && error.status === 409) return load();
        patch({ error: error.message });
      } finally {
        if (token === sequence) patch({ loading: false });
      }
    }
    async function visibility(visible) {
      if (!state.detail?.isSelf || state.saving) return;
      const token = sequence;
      patch({ saving: true, error: "" });
      try {
        const value = await request(
          "/api/badge-ranks/" + state.kind + "/self",
          "POST",
          { visible },
        );
        if (token === sequence)
          patch({ detail: { ...state.detail, visible: value.visible } });
      } catch (error) {
        if (token === sequence) {
          await load();
          if (sequence === token + 1)
            patch({ error: error.message, saving: false });
        }
      } finally {
        if (token === sequence) patch({ saving: false });
      }
    }
    function search(query) {
      const term = query.trim().toLowerCase();
      patch({ query, matches: catalogue.filter(b => (b.title + b.scope + b.id).toLowerCase().includes(term)) });
    }
    start(kind, player);
    return {
      state,
      load,
      visibility,
      search,
      openBadge(id) {
        const detail = state.detail;
        if (!detail || (!detail.visible && !detail.isSelf)) return;
        const item = detail.badges.find(b => b.id === id);
        if (item) patch({ selectedBadge: { ...item, ...badges.badgeCriteria(item) } });
      },
      closeBadge() { if (state.selectedBadge) patch({ selectedBadge: null }); },
      select(category) {
        if (!types[category] || state.kind === category) return;
        start(category, "");
        return load();
      },
      pause() {
        sequence++;
        patch({ loading: false, saving: false, selectedBadge: null });
      },
    };
  }
  return { create };
});
