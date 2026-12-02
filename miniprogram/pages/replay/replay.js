const api = require("../../api");
const { backToMe } = require("../../profile");
const { presentReplay, trajectory } = require("./presentation");
Page({
  data: { loading: true, error: "", replay: null, view: "global", initialPlayers: [], finalPlayers: [],
    rosterPreviewPlayers: [], initialPlayersExpanded: false, rounds: [], taskPips: [],
    selfTrajectory: null, playerDetail: null, playersExpanded: false, activeRoundId: "" },
  onLoad(options = {}) { this.alive = true; this.id = options.id || ""; return this.load(); },
  onUnload() { this.alive = false; this.rawReplay = null; },
  async load() {
    if (this.fetching) return;
    if (!this.id) { this.setData({ loading: false, error: "对局记录不存在或已移除" }); return; }
    this.fetching = true; this.setData({ loading: true, error: "", playerDetail: null });
    try {
      await api.login();
      const result = await api.request("/api/me/matches/" + encodeURIComponent(this.id) + "/replay");
      if (this.alive) { this.rawReplay = result.replay; this.setData(presentReplay(this.rawReplay, this.data.view)); }
    } catch (error) { if (this.alive) this.setData({ error: error.message,
      ...(error.status && error.status < 500 && ![401,429].includes(error.status) ? { replay:null } : {}) }); }
    finally { this.fetching = false; if (this.alive) this.setData({ loading: false }); }
  },
  chooseView(e) {
    const view = e.currentTarget.dataset.view;
    if (!this.rawReplay || !["global", "mine"].includes(view) || view === this.data.view) return;
    this.setData(presentReplay(this.rawReplay, view, this.data.rounds.filter(r => r.expanded).map(r => r.id)));
  },
  toggleRound(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ activeRoundId: id, rounds: this.data.rounds.map(r => r.id === id ? { ...r, expanded: !r.expanded } : r) });
  },
  openPlayer(e) {
    if (!this.rawReplay) return;
    const detail = trajectory(this.rawReplay, Number(e.currentTarget.dataset.seat));
    if (detail) this.setData({ playerDetail: detail });
  },
  closePlayer() { this.setData({ playerDetail: null }); },
  blockScroll() {},
  toggleInitialPlayers() { this.setData({ initialPlayersExpanded: !this.data.initialPlayersExpanded }); },
  togglePlayers() { this.setData({ playersExpanded: !this.data.playersExpanded }); },
  jumpTo(e) {
    const id = e.currentTarget.dataset.id;
    if (!this.data.replay) return;
    const patch = { activeRoundId: id };
    if (id === "replay-initial") patch.initialPlayersExpanded = true;
    else if (id !== "replay-final") {
      if (!this.data.rounds.some(r => r.id === id)) return;
      patch.rounds = this.data.rounds.map(r => r.id === id ? { ...r, expanded: true } : r);
    }
    this.setData(patch, () => this.scrollTo(id));
  },
  scrollTo(id) {
    const query = wx.createSelectorQuery();
    query.select(".replay-nav").boundingClientRect();
    query.select("#" + id).boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec(([header, section, viewport]) => {
      if (!this.alive || !section || !viewport) return;
      const gap = id.startsWith("round-") ? 0 : 16;
      wx.pageScrollTo({ scrollTop: Math.max(0, viewport.scrollTop + section.top - (header?.height || 0) - gap), duration: 0 });
    });
  },
  back() { if (this.data.playerDetail) return this.closePlayer(); return backToMe(); },
});
