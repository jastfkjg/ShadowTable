"use strict";

// Both clients use the server's cutoffs, including when the room poll is delayed.
function createNightSession(show, readReceipt) {
  let active, timer;
  function stop() {
    if (!active) return;
    clearInterval(timer);
    active = null;
    show(null);
  }
  function tick() {
    const session = active;
    if (!session) return;
    const now = Date.now() + session.offset;
    if (now >= session.endsAt) return stop();
    const reveal = now >= session.chooseUntil;
    const phase = reveal ? "receipt" : session.confirmed ? "waiting" : "choose";
    const seconds = Math.ceil(((reveal ? session.endsAt : session.chooseUntil) - now) / 1000);
    const view = {
      stage: session.stage, phase, seconds, conversion: session.conversion, options: session.options,
      title: reveal ? "你的夜晚回执" : session.confirmed ? "选择已确认" : session.conversion ? "选择一名初始兰斯" : "选择一个座位",
      event: session.conversion ? "本轮阵营转换" : "本次任务成功",
      hint: reveal ? "请自行阅读，倒计时结束后一起收屏。" : session.confirmed ? "请保持此页打开，所有人将同时查看回执。" : "所有人都要选择并确认。跳过或超时会保留查验次数。",
      choice: session.choice, detail: session.detail, receiptError: session.receiptError,
      selectedLabel: session.choice === "pass" ? "本轮跳过" : session.options.find(option => option.value === session.choice)?.label || "",
    };
    const key = [phase, seconds, view.choice, view.receiptError, view.detail].join("|");
    if (session.key !== key) {
      session.key = key;
      show(view);
    }
    if (reveal && !session.detail && !session.fetching && now >= session.retryAt) {
      session.fetching = true;
      Promise.resolve().then(() => readReceipt(session.code, session.stage)).then(result => {
        if (active === session) {
          session.detail = result.detail;
          session.receiptError = false;
        }
      }).catch(() => { session.receiptError = true; }).finally(() => {
        session.fetching = false;
        session.retryAt = Date.now() + session.offset + 1000;
        if (active === session) tick();
      });
    }
  }
  function sync(room, requestStart) {
    const night = room?.queenNight;
    if (!night || room.me.seat == null) return stop();
    const now = Date.now();
    if (active?.stage !== room.stage) {
      stop();
      const conversion = night.kind === "conversion";
      const options = conversion ? [
        { value: "redLancelot", label: "初始红兰斯" }, { value: "blueLancelot", label: "初始蓝兰斯" },
      ] : room.players.map(player => ({ value: String(player.seat), label: player.seat + " 号", name: player.name }));
      active = { code: room.code, stage: room.stage, options, conversion, choice: "", detail: "", retryAt: 0 };
      timer = setInterval(tick, 200);
    }
    Object.assign(active, night, { offset: night.serverTime - (now + requestStart) / 2 });
    tick();
  }
  function select(value) {
    if (!active || active.confirmed || Date.now() + active.offset >= active.chooseUntil) return;
    if (value !== "pass" && !active.options.some(option => option.value === value)) return;
    active.choice = value;
    tick();
  }
  return { sync, select, stop };
}

if (typeof module !== "undefined") module.exports = { createNightSession };
if (typeof window !== "undefined") window.shadowtableQueenNight = { createNightSession };
