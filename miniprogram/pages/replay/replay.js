const api = require("../../api");
const { backToMe } = require("../../profile");
const { switchHomeTab } = require("../../tab-navigation");
const { presentReplay, trajectory } = require("./presentation");
Page({
  data: { loading: true, error: "", replay: null, view: "global", initialPlayers: [], finalPlayers: [],
    practice: false, completionOpen: false,
    rosterPreviewPlayers: [], initialPlayersExpanded: false, rounds: [], taskPips: [],
    selfTrajectory: null, playerDetail: null, playersExpanded: false, activeRoundId: "" },
  onLoad(options = {}) {
    this.alive = true;
    this.id = options.id || "";
    if (!this.id && options.practice === "1") {
      // The local lesson has no match ID. Only accept data from its opener.
      wx.hideShareMenu?.();
      const channel = this.getOpenerEventChannel?.();
      if (!channel?.once) return this.setData({ loading: false, error: "请从快速体验的结局页打开复盘" });
      channel.once("practiceReplay", replay => {
        if (!this.alive) return;
        this.rawReplay = replay;
        const passed = replay.events[0].approved;
        this.setData({ ...presentReplay(replay), loading: false, error: "", practice: true, practiceCoach: {
          title: passed ? "还记得第一轮吗？" : "你的一票拦下了刺客",
          text: passed ? "点任务 1，看看是谁出了失败牌。" : "点任务 1，回看换队前后的两次投票。",
        } });
      });
      return;
    }
    return this.load();
  },
  onUnload() { this.alive = false; this.rawReplay = null; },
  dismissCoach() { this.setData({ practiceCoach: null }); },
  openCompletion() {
    if (!this.data.practice || !this.data.replay || this.data.playerDetail) return;
    this.setData({ completionOpen: true });
  },
  closeCompletion() {
    if (!this.leavingPractice) this.setData({ completionOpen: false });
  },
  chooseCompletion(e) {
    const action = e.currentTarget.dataset.action;
    if (!this.data.practice || !this.data.completionOpen || this.leavingPractice ||
        !["create", "lobby", "restart"].includes(action)) return;
    this.leavingPractice = true;
    const fail = () => {
      this.leavingPractice = false;
      wx.showToast({ title: "跳转失败，请重试", icon: "none" });
    };
    if (action === "restart") {
      // Reset the existing tour on return, without adding another page to the stack.
      const channel = this.getOpenerEventChannel();
      channel.emit("restartPractice", true);
      wx.navigateBack({ delta: 1, fail: () => {
        channel.emit("restartPractice", false);
        fail();
      } });
      return;
    }
    switchHomeTab(0, {
      entry: action === "create" ? { mode: "create", board: "classic", capacity: 6 } : undefined,
      fail,
    });
  },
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
    if (this.data.practiceCoach) patch.practiceCoach = null;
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
  back() {
    if (this.data.completionOpen) return this.closeCompletion();
    if (this.data.playerDetail) return this.closePlayer();
    return backToMe();
  },
});
