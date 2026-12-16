const dialog = require("../../dialog");
const about = require("../../about");
const api = require("../../api");
const { presentProfile, presentStats } = require("../../profile");
const { selectTab } = require("../../tab-navigation");
const { presentMonthlyReset } = require("../../monthly-reset");
const { currentRoom } = require("../../room-list");
const personalityCache = require("../../personality-storage");
const personalityStorage = () => personalityCache.create({ get:key=>wx.getStorageSync(key), set:(key,value)=>wx.setStorageSync(key,value), remove:key=>wx.removeStorageSync(key) });
module.exports = function createMePage() { return {
  data: { loading: true, error: "", profile: null, stats: null, currentRoom: null, monthlyReset: null, resetSaving: false, resetError: "", personality:{title:"我的阿瓦隆人格",entryLabel:"开始测试",caption:"探索你的牌桌决策风格",portrait:"/assets/roles/merlin.png"} },
  onLoad() { this.alive = true; },
  onShow() { this.foreground = true; selectTab(this, 1); return this.load(); },
  onHide() { this.foreground = false; this.updateChangedData({ monthlyReset: null }); },
  onUnload() { this.alive = false; },
  updateChangedData(values) {
    const changed = {};
    for (const key of Object.keys(values)) {
      if (JSON.stringify(this.data[key]) !== JSON.stringify(values[key])) changed[key] = values[key];
    }
    if (Object.keys(changed).length) this.setData(changed);
  },
  async load() {
    const sequence = this.sequence = (this.sequence || 0) + 1, resetEpoch = this.resetEpoch;
    this.matchesPreview = null;
    this.updateChangedData({ personality:personalityStorage().summary(wx.getStorageSync("session") || "") });
    this.updateChangedData({ loading: true, error: "" });
    try {
      await api.login();
      if (!this.alive || sequence !== this.sequence) return;
      // Warm the first records page without delaying profile/stats or surfacing
      // speculative request errors. The destination still refreshes on entry.
      this.prefetchMatches(sequence);
      this.loadCurrentRoom(sequence);
      this.loadPersonality(sequence);
      const errors = {};
      const read = async (key, present) => {
        try {
          const result = await api.request("/api/me/" + key);
          if (this.alive && sequence === this.sequence) {
            this.updateChangedData({ [key]: present(result) });
            if (key === "stats" && this.foreground && !this.data.resetSaving && resetEpoch === this.resetEpoch) this.updateChangedData({ monthlyReset: presentMonthlyReset(result.monthlyReset), resetError: "" });
          }
        } catch (e) {
          errors[key] = e.message;
          if (this.alive && sequence === this.sequence) this.updateChangedData({ error: [errors.profile, errors.stats].filter(Boolean).join("；") });
        }
      };
      // Each section becomes usable as soon as its own request finishes.
      await Promise.all([read("profile", presentProfile), read("stats", presentStats)]);
    } catch (e) { if (this.alive && sequence === this.sequence) this.updateChangedData({ error: e.message }); }
    finally { if (this.alive && sequence === this.sequence) this.updateChangedData({ loading: false }); }
  },
  async loadPersonality(sequence) {
    const credential=wx.getStorageSync("session") || "";
    try {
      const value=await api.request("/api/me/personality");
      if(!this.alive || sequence!==this.sequence || credential!==(wx.getStorageSync("session") || ""))return;
      const cache=personalityStorage();cache.bind(credential,value);
      this.updateChangedData({personality:cache.summary(credential)});
    } catch (_) { /* Local progress stays usable while account sync is unavailable. */ }
  },
  async prefetchMatches(sequence) {
    try {
      const result = await api.request("/api/me/matches?offset=0");
      if (this.alive && sequence === this.sequence) this.matchesPreview = result;
    } catch (_) { /* Navigation must work even when prefetch fails. */ }
  },
  async loadCurrentRoom(sequence) {
    try {
      const result = await api.request("/api/me/rooms");
      if (this.alive && sequence === this.sequence) this.updateChangedData({ currentRoom: currentRoom(result?.rooms || [], result?.serverTime) });
    } catch (error) {
      // Keep the last room during a transient refresh failure.
      if (this.alive && sequence === this.sequence && [401, 403].includes(error.status)) this.updateChangedData({ currentRoom: null });
    }
  },
  blockMonthlyResetScroll() {},
  async dismissMonthlyReset() {
    const month = this.data.monthlyReset?.month;
    if (!month || this.data.resetSaving) return;
    this.updateChangedData({ resetSaving: true, resetError: "" });
    try {
      await api.request("/api/me/monthly-reset", "POST", { month });
      this.resetEpoch = (this.resetEpoch || 0) + 1;
      if (this.alive && this.data.monthlyReset?.month === month) this.updateChangedData({ monthlyReset: null });
    } catch (error) {
      if (this.alive) this.updateChangedData({ resetError: error.message });
    } finally { if (this.alive) this.updateChangedData({ resetSaving: false }); }
  },
  about() { return dialog.show(about.present()); },
}; };
