(function () {
  "use strict";
  const funCopy = window.shadowtableFunCopy;
  const badgePresentation = window.shadowtableBadges;
  const honorPresentation = window.shadowtableHonors;
  const honorAvatarFailures = new Set();
  const rankPresentation = window.shadowtableLeaderboard;
  const monthlyPresentation = window.shadowtableMonthlyReport;
  const monthlyCard = window.shadowtableMonthlyCard;
  const recordClearing = window.shadowtableRecordClearing;
  const resultRegistration = window.shadowtableResultRegistration;
  const resultFlow = resultRegistration.flow;
  const publicHistory = window.shadowtablePublicHistory;
  const roomSwipe = window.shadowtableRoomSwipe;
  const roomList = window.shadowtableRoomList;
  const roomConfirmation = window.shadowtableRoomConfirmation;
  const aboutPresentation = window.shadowtableAbout;
  const boardDetailPresentation = window.shadowtableBoardDetail;
  const avoidancePresentation = window.shadowtableAvoidance;
  const identityVision = window.shadowtableIdentityVision;
  const rolePortraits = window.shadowtableRolePortraits;
  const roomSheets = window.shadowtableRoomSheets;

  // ===== DOM =====
  var app = document.getElementById("app");
  var toastEl = document.getElementById("toast");
  var modal = document.getElementById("modal");
  var modalTitle = document.getElementById("modal-title");
  var modalMessage = document.getElementById("modal-message");
  var modalOk = document.getElementById("modal-ok");
  var modalCancel = document.getElementById("modal-cancel");

  // ===== Constants / pure helpers (mirror of the mini-program) =====
  var CHOICES = {
    confirm: "确认",
    approve: "赞成",
    reject: "反对",
    success: "任务成功",
    fail: "任务失败",
    magic: "魔法（反转结果）",
    thiefFail: "盗贼失败",
    pass: "不使用技能 / 确认",
  };
  // Derive private skill controls only from the server's allowed choices.
  function skillView(room, choices, hunterModes, hunterMode, swapOptions, unavailableHint = "", swordHint = "") {
    const fairyAction = room.phase === "fairy";
    const finalAction = !!room.knights && ["assassination", "reverseStrike"].includes(room.phase) && choices.some(c => /^target:\d+$/.test(c.value));
    const skillAction = fairyAction || finalAction || ["skillPrepare", "skillTurn", "paladinTurn", "hunterTurn"].includes(room.phase);
    const targets = choices.filter(c => /^(target|inspect|detonate|passive):\d+$/.test(c.value) && Number(c.value.split(":")[1]) > 0).map(c => {
      const seat = Number(c.value.split(":")[1]);
      const player = (room.players || []).find(p => p.seat === seat);
      return { ...c, seat, name: player ? player.name : "" };
    });
    const label = targets[0]?.label || "";
    const mode = fairyAction ? "fairy" : finalAction ? "final" : swapOptions.length ? "swap"
      : hunterModes ? hunterMode
      : targets[0]?.value.startsWith("inspect:") ? "inspect"
      : label.includes("使用刀 / 决斗") ? (swordHint ? "sword" : "attack")
      : label.includes("开刀") ? "sword" : label.includes("决斗") ? "duel"
      : label.includes("指定替死者") ? "substitute" : label.includes("秘密守护") ? "guard"
      : label.includes("复活") ? "revive" : label.includes("开枪") ? "gun"
      : targets.length ? "target" : "";
    const copy = skillTargetCopy(mode);
    const players = (room.players?.length ? room.players : targets).slice().sort((a, b) => a.seat - b.seat);
    const swapSeats = new Set(swapOptions.flatMap(v => v.split(":").slice(1).map(Number)));
    function unavailable(player, allowed) {
      if (allowed) return "";
      if (fairyAction && player.seat === room.fairyHolder) return "你 · 当前持有者";
      if (player.alive === false) return "已出局";
      if (player.seat === room.me?.seat) return "你 · 不可选择";
      return fairyAction ? "曾持有仙女" : mode === "detonate" ? "仅相邻玩家可选" : "不可选择";
    }
    const skillTargets = mode && mode !== "swap" ? players.map(player => {
      const choice = targets.find(c => c.seat === player.seat);
      return { value: "disabled:" + player.seat, label: player.seat + "号", ...choice,
        seat: player.seat, name: player.name, disabledReason: unavailable(player, !!choice) };
    }) : targets;
    const round = room.knights?.round || room.round;
    const swapPlayers = mode === "swap" ? players.map(player => ({ seat: player.seat, name: player.name,
      selected: false, disabledReason: unavailable(player, swapSeats.has(player.seat)) })) : [];
    const skillPassLabel = copy?.pass && choices.some(c => c.value === "pass") ? copy.pass : "";
    const count = mode === "swap" ? swapSeats.size : targets.length;
    return {
      skillAction, skillTargetMode: mode, skillTitle: copy?.title || (hunterModes ? "使用技能 · 猎人" : "使用技能"),
      skillHint: copy ? copy.hint || "" : hunterModes ? "第 1 步：选择主动技能、被动技能，或本轮不开枪" : unavailableHint || "本阶段没有可选目标，请确认本轮选择",
      skillTargets,
      ...(mode === "swap" ? { swapPlayers } : {}),
      skillTargetMeta: mode && !fairyAction ? (round ? "第 " + round + " 轮 · " : "") +
        (finalAction ? "最终盘刀" : "技能准备") : "",
      skillTargetCaption: copy?.privateResult ? "结果仅你可见" : "可选目标 " + count + " 人",
      skillSwordHint: swordHint, skillHelpExpanded: false, skillPassLabel,
      skillPickLabel: skillPassLabel ? copy.pick || "选择目标" + copy.verb : "",
      skillBodyHeight: mode ? Math.ceil((mode === "swap" ? swapPlayers.length : skillTargets.length) / 3) * 77 + 84 + (mode === "swap" ? 30 : 0) : Math.ceil(targets.length / 3) * 164,
      skillOtherChoices: choices.filter(c => !(skillPassLabel && c.value === "pass") && !targets.some(t => t.value === c.value)).map(c => ({ ...c,
        label: c.value === "target:0" && finalAction ? "本次空刀" : c.value === "pass"
          ? copy?.pass || (hunterModes ? "本轮不开枪" : c.label === "确认" ? "本轮确认" : "本轮不使用技能") : c.label,
      })),
      ...skillSelectionView("", mode),
    };
  }
  function skillTargetCopy(mode) {
    return {
      fairy: { title: "仙女查验", verb: "查验", privateResult: true },
      sword: { title: "选择本轮行动", verb: "开刀", pass: "本轮不开刀" },
      duel: { title: "骑士决斗", verb: "决斗", pass: "本轮不决斗", consequence: "决斗失败时，你将出局 · 确认后不可更改" },
      inspect: { title: "石像鬼查验", hint: "查验目标是否拥有主动击杀能力。", verb: "查验", pass: "本轮不查验", privateResult: true },
      guard: { title: "秘密守护", verb: "守护", pass: "本轮不守护" },
      substitute: { pick: "选择替死者", title: "指定替死者", verb: "指定替死", pass: "本轮不指定替死者" },
      detonate: { title: "猎人主动自爆", verb: "自爆开枪", consequence: "你将自爆出局 · 确认后不可更改" },
      passive: { title: "猎人被动开枪", verb: "被动开枪", consequence: "出局时向目标开枪，替女巫出局时不触发 · 确认后不可更改" },
      gun: { title: "选择开枪目标", verb: "开枪", pass: "本轮不开枪" },
      attack: { pick: "选择技能目标", title: "选择技能目标", hint: "按当前身份使用刀或决斗。", verb: "使用技能", pass: "本轮不使用技能" },
      revive: { title: "选择复活目标", verb: "复活", pass: "本轮不复活" },
      swap: { pick: "选择座位换号", title: "魔术师秘密换号", hint: "再次点击已选座位可取消。", verb: "换号", pass: "本轮不换号" },
      final: { title: "选择最终盘刀目标", hint: "录入线下多数决议的梅林目标。", verb: "最终盘刀" },
      target: { pick: "选择技能目标", title: "选择技能目标", verb: "使用技能", pass: "本轮不使用技能" },
    }[mode];
  }
  function skillSelectionView(value, mode, swapSeats = []) {
    if (!mode) return { skillConsequence: "", skillConfirmLabel: "" };
    const copy = skillTargetCopy(mode);
    const seat = /^(target|inspect|detonate|passive):\d+$/.test(value) ? Number(value.split(":")[1]) : null;
    let confirm = "请先选择目标";
    let consequence = "确认提交后不可更改";
    if (mode === "fairy") consequence = "查验后，仙女将传给" + (seat === null ? "所选玩家" : " " + seat + " 号") + "。";
    else if (value !== "pass" && copy.consequence) consequence = copy.consequence;
    if (value === "pass") {
      confirm = "确认" + copy.pass;
    } else if (mode === "final" && seat === 0) {
      confirm = "确认本次空刀";
    } else if (seat !== null) {
      confirm = mode === "fairy" || mode === "inspect" ? "确认查验 " + seat + " 号" : "确认对 " + seat + " 号" + copy.verb;
    } else if (mode === "swap") {
      const seats = value.startsWith("swap:") ? value.split(":").slice(1).map(Number) : swapSeats;
      confirm = seats.length === 2 && value ? "确认交换 " + seats.join(" 号与 ") + " 号" : seats.length ? "请再选择一个座位" : "请选择两个座位";
    }
    return { skillConsequence: consequence, skillConfirmLabel: confirm };
  }
  function skillDraftLabel(choice, hunterModes, mode) {
    const copy = skillTargetCopy(mode);
    if (choice.value === "pass") return copy?.pass || (hunterModes ? "本轮不开枪" : choice.label === "确认" ? "本轮确认" : "不使用技能");
    if (choice.value.startsWith("inspect:") || mode === "fairy") return "查验 " + choice.value.split(":")[1] + " 号";
    return choice.label;
  }
  function factionTone(faction) {
    if (!faction) return "";
    if (faction.indexOf("好人") !== -1) return "good";
    if (faction.indexOf("坏人") !== -1) return "evil";
    if (faction.includes("盗贼") || faction.includes("第三方")) return "third";
    return "";
  }
  function esc(v) {
    if (v === null || v === undefined) return "";
    return String(v).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
  function toolHistory(h, key) {
    if (["skillDetail", "skillResult", "toolCutoff"].indexOf(h.kind) !== -1)
      return { key: key, text: h.text, detail: h.detail || "" };
    if (h.kind === "variant") return { key: key, text: h.text, detail: "", inspectionLabel: publicHistory.inspectionLabel(h) };
    if (h.kind === "toolVote" || h.kind === "team") return publicHistory.voteRecord(h, key);
    if (h.kind === "toolQuest")
      return {
        key: key,
        text: h.success ? "任务成功" : "任务失败",
        questResult: h.success ? "success" : "failure",
        teamLabel: h.team.join("、") + " 号",
        cards: Object.entries(
          h.counts || { success: h.team.length - h.fails, fail: h.fails },
        )
          .filter(function (entry) {
            return entry[1] > 0;
          })
          .map(function (entry) {
            var kind = entry[0];
            return {
              label:
                {
                  success: "成功",
                  fail: "失败",
                  thiefFail: "盗贼失败",
                  magic: "魔法",
                }[kind] || kind,
              count: entry[1],
              tone: kind === "success" ? "success" : ["fail", "thiefFail"].includes(kind) ? "failure" : "",
            };
          }),
        detail: h.counts
          ? h.team.join("、") +
            "号 · 成功" +
            h.counts.success +
            " / 失败" +
            h.counts.fail +
            " / 盗贼失败" +
            h.counts.thiefFail +
            " / 魔法" +
            h.counts.magic
          : h.team.join("、") + "号 · " + h.fails + "张失败票",
      };
    if (h.kind === "toolKnife")
      return {
        key: key,
        text: "刀梅林",
        detail:
          (h.target === 0 ? "空刀" : h.target + "号") +
          " · " +
          (h.hit
            ? h.target === 0
              ? "空刀命中"
              : "命中梅林"
            : h.target === 0
              ? "空刀未命中"
              : "未命中梅林"),
      };
    if (h.kind === "toolReverse")
      return {
        key: key,
        text: "刀逆仆已结算",
        detail: "结果仅向相关玩家展示，可继续发起其他操作",
      };
    if (h.kind === "toolOffline")
      return { key: key, text: "线下刀人已完成", detail: "以线下结算为准" };
    if (h.kind === "toolCanceled")
      return {
        key: key,
        text: h.text || "未结算的操作已作废",
        detail: h.detail || "未公开或计入本次提交",
      };
    return null;
  }

  // ===== storage =====
  var storage = {
    get: function (k) {
      try {
        return localStorage.getItem(k);
      } catch (e) {
        return null;
      }
    },
    set: function (k, v) {
      try {
        localStorage.setItem(k, v);
      } catch (e) {}
    },
    remove: function (k) {
      try {
        localStorage.removeItem(k);
      } catch (e) {}
    },
  };
  function safeParse(s) {
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch (e) {
      return null;
    }
  }

  // ===== mini-program confirmation for this browser =====
  var webLoginTimer = 0, webLoginSequence = 0, webLoginPolling = false;
  async function accountRequest(path, method = 'GET', guest = false) {
    const headers = { 'Content-Type': 'application/json' };
    if (webSessionTag) headers['X-Web-Session'] = webSessionTag;
    if (guest && !webAccountExpired && storage.get('session')) headers.Authorization = 'Bearer ' + storage.get('session');
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 25000) : null;
    try {
      const response = await fetch('/api/web-auth/' + path, {
        method, headers, credentials: 'same-origin', ...(controller ? { signal: controller.signal } : {}),
        ...(method === 'POST' ? { body: '{}' } : {}),
      });
      const data = await response.json();
      if (!response.ok && response.status >= 400) throw Object.assign(new Error(data.error || '登录请求失败'), { status: response.status });
      return data;
    } catch (e) {
      if (e.status) throw e;
      throw new Error('登录请求未确认，请检查网络后重试');
    } finally { if (timeout !== null) clearTimeout(timeout); }
  }
  async function initializeWebAccount() {
    const result = await accountRequest('session');
    state.serverConnected = true;
    webAuthEnabled = result.enabled;
    webSessionTag = result.authenticated ? result.sessionTag : '';
    webAccountExpired = !result.authenticated && !!storage.get('webAccount');
    if (result.authenticated) {
      // A claim response may have been lost after the browser accepted its
      // cookie. Never resume an old guest command under that cookie identity.
      if (storage.get('webAccount') !== 'wechat' || storage.get('session')) forgetAccountDrafts();
      if (storage.get('session')) storage.set('guestSession', storage.get('session'));
      storage.remove('session'); storage.set('webAccount', 'wechat');
    }
  }
  function forgetAccountDrafts() {
    for (const key of ['pendingEntry', 'roomCode', 'nickname']) storage.remove(key);
  }
  function reloadAccount() {
    // A full reload discards all private views, pending actions, drafts and old
    // async callbacks together. Other tabs receive only a change notification.
    forgetAccountDrafts();
    storage.set('accountRevision', requestId());
    window.location.replace('/#/me');
    window.location.reload();
  }
  async function startWebLogin() {
    if (state.webLoginBusy) return;
    clearTimeout(webLoginTimer);
    const sequence = ++webLoginSequence;
    setState({ webLogin: null, webLoginBusy: true, webLoginError: '', webLoginStatus: 'creating' });
    try {
      const result = await accountRequest('requests', 'POST', true);
      if (sequence !== webLoginSequence || state.page !== 'login') return;
      setState({ webLogin: result, webLoginStatus: 'pending' });
    } catch (e) {
      if (sequence !== webLoginSequence) return;
      if (e.status === 409) {
        const session = await accountRequest('session').catch(() => null);
        if (session?.authenticated && sequence === webLoginSequence) { reloadAccount(); return; }
      }
      if (e.status === 401 && !webAccountExpired) storage.remove('session');
      setState({ webLoginError: e.message, webLoginStatus: 'error' });
    } finally {
      if (sequence === webLoginSequence) {
        setState({ webLoginBusy: false });
        if (state.webLogin) pollWebLogin();
      }
    }
  }
  async function pollWebLogin() {
    clearTimeout(webLoginTimer);
    if (webLoginPolling || !foreground || state.page !== 'login' || !state.webLogin || state.webLoginBusy || ['expired', 'cancelled', 'error'].includes(state.webLoginStatus)) return;
    const sequence = webLoginSequence, item = state.webLogin;
    if (Date.now() >= item.expiresAt) { setState({ webLoginStatus: 'expired', webLoginError: '' }); return; }
    webLoginPolling = true;
    let delay = 2000;
    try {
      const result = await accountRequest('requests/' + item.id);
      if (sequence !== webLoginSequence || state.page !== 'login') return;
      setState({ webLoginStatus: result.status, webLoginError: '' });
      if (['confirmed', 'consumed'].includes(result.status)) {
        setState({ webLoginBusy: true });
        const claimed = await accountRequest('requests/' + item.id + '/claim', 'POST');
        if (sequence !== webLoginSequence) return;
        if (storage.get('session')) storage.set('guestSession', storage.get('session'));
        storage.remove('session'); storage.set('webAccount', 'wechat');
        webSessionTag = claimed.sessionTag; webAccountExpired = false;
        reloadAccount(); return;
      }
    } catch (e) {
      if (sequence !== webLoginSequence) return;
      delay = e.status === 429 ? 60000 : 4000;
      setState({ webLoginError: e.message, ...(e.status === 410 ? { webLoginStatus: 'expired' } : e.status && e.status < 500 && e.status !== 429 ? { webLoginStatus: 'error' } : {}) });
    } finally {
      webLoginPolling = false;
      if (sequence === webLoginSequence) {
        setState({ webLoginBusy: false });
        if (foreground && state.page === 'login' && !['expired', 'cancelled', 'error'].includes(state.webLoginStatus))
          webLoginTimer = setTimeout(pollWebLogin, delay);
      } else if (foreground && state.page === 'login' && state.webLogin && !state.webLoginBusy)
        webLoginTimer = setTimeout(pollWebLogin, 0);
    }
  }
  async function cancelWebLogin() {
    if (state.webLoginBusy) return false;
    const item = state.webLogin;
    ++webLoginSequence; clearTimeout(webLoginTimer);
    if (item && !['expired', 'cancelled'].includes(state.webLoginStatus)) {
      try { await accountRequest('requests/' + item.id + '/cancel', 'POST'); }
      catch (e) {
        if (e.status !== 410) {
          // A claim can win the race with cancel; reflect the actual cookie state.
          const session = await accountRequest('session').catch(() => null);
          if (session?.authenticated) { reloadAccount(); return false; }
          setState({ webLoginError: e.message }); return false;
        }
      }
    }
    setState({ webLogin: null, webLoginStatus: '', webLoginError: '' }); return true;
  }
  async function continueAsGuest() {
    if (state.webLoginBusy || !(await mayNavigate())) return;
    if (webSessionTag && !await confirm('退出当前网页登录？', '只退出此浏览器，小程序保持登录。将返回原游客身份；游客记录不会合并。')) return;
    ++webLoginSequence; clearTimeout(webLoginTimer);
    setState({ webLoginBusy: true, webLoginError: '' });
    try {
      await accountRequest('logout', 'POST');
      webSessionTag = ''; webAccountExpired = false; storage.remove('webAccount');
      const guest = storage.get('guestSession');
      if (guest) { storage.set('session', guest); storage.remove('guestSession'); }
      // Only a still-valid guest credential can recover its previous records.
      if (storage.get('session')) {
        try { await request('/api/me/profile'); }
        catch (e) { /* Expired guest tokens are removed by request; network errors retry after reload. */ }
      }
      reloadAccount();
    } catch (e) { setState({ webLoginError: e.message }); }
    finally { setState({ webLoginBusy: false }); }
  }
  function viewWebLogin() {
    const item = state.webLogin, status = state.webLoginStatus;
    let html = '<section class="web-login-page">' + personalTitle('使用小程序账号登录', '', false);
    html += '<p class="muted">' + (webAccountExpired ? '网页登录已过期。重新扫码即可恢复账号、资料与战绩。' : '用微信扫一扫，在桌边助手小程序中确认。') + '</p>';
    if (!webAuthEnabled) html += '<p class="notice">小程序扫码登录暂未开放，你仍可使用游客身份。</p>';
    else {
      const message = { creating: '正在生成小程序码…', pending: '等待微信扫码', scanned: '已扫码，请在小程序中确认', confirmed: '已确认，正在登录…', consumed: '正在恢复登录…', cancelled: '登录已取消', expired: '小程序码已过期', error: '暂时无法登录' }[status] || '点击下方按钮生成小程序码';
      html += '<div class="web-login-code">' + (item && ['pending', 'scanned'].includes(status) ? '<img src="' + esc(item.qrCode) + '" width="256" height="256" alt="使用微信扫描，进入小程序确认网页登录" />' : '<div class="web-login-placeholder">' + esc(message) + '</div>') + '</div>';
      html += '<p class="web-login-status" role="status" aria-live="polite">' + esc(message) + '</p><p class="small muted">小程序码两分钟内有效。请仅确认你自己发起的登录。</p>';
      html += btn('primary', 'startWebLogin', item ? '刷新小程序码' : '生成小程序码', null, state.webLoginBusy);
    }
    if (state.webLoginError) html += '<div class="inline-error" role="alert">' + esc(state.webLoginError) + '</div>';
    html += '<p class="small muted web-login-note">登录后显示小程序账号的数据。原游客记录暂不合并；退出网页登录可返回原游客身份，原凭证失效后无法恢复。</p>';
    html += btn('secondary', 'continueAsGuest', webAccountExpired ? '继续以游客身份访问' : '返回游客访问', null, state.webLoginBusy) + '</section>';
    return html;
  }

  // ===== API =====
  var webSessionTag = '', webAuthEnabled = false, webAccountExpired = false;
  var retryAt = 0, cacheEpoch = 0;
  const roomCache = new Map();
  const copyResponse = value => JSON.parse(JSON.stringify(value));
  function request(path, method, data, id) {
    if (Date.now() < retryAt)
      return Promise.reject(
        Object.assign(new Error("请求冷却中，请稍后重试"), {
          status: 429,
          retryAfterMs: retryAt - Date.now(),
        }),
      );
    const tag = webSessionTag, token = tag ? '' : storage.get("session") || "", cacheKey = (tag || token) + path;
    const cacheable = (!method || method === "GET") && /^\/api\/rooms\/\d{6}$/.test(path);
    if (method && method !== "GET") { roomCache.clear(); cacheEpoch++; }
    const cached = cacheable && roomCache.get(cacheKey), epoch = cacheEpoch;
    var headers = { "Content-Type": "application/json", Authorization: "Bearer " + token };
    if (tag) headers['X-Web-Session'] = tag;
    if (cached) headers["If-None-Match"] = cached.etag;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 10000) : null;
    if (id) headers["Idempotency-Key"] = id;
    return fetch(path, {
      method: method || "GET",
      ...(controller ? { signal: controller.signal } : {}),
      headers: headers,
      body: data !== undefined ? JSON.stringify(data) : undefined,
    })
      .then(function (response) {
        if (tag !== webSessionTag) throw Object.assign(new Error('浏览器账号已变化，请刷新页面'), { status: 409 });
        if (response.status === 304 && cached) return funCopy.response(copyResponse(cached.data));
        if (response.status >= 200 && response.status < 300) return response.json().then(payload => {
          const etag = response.headers?.get("ETag");
          if (cacheable && etag && epoch === cacheEpoch && (tag || token) === (webSessionTag || storage.get("session") || "")) {
            roomCache.set(cacheKey, { etag, data: copyResponse(payload) });
            if (roomCache.size > 4) roomCache.delete(roomCache.keys().next().value);
          }
          return funCopy.response(payload);
        });
        return response
          .json()
          .catch(function () {
            return {};
          })
          .then(function (payload) {
            var err = new Error(payload.error || "请求失败");
            err.status = response.status;
            if (err.status === 429) {
              const value = response.headers.get("Retry-After"), seconds = value == null ? NaN : Number(value);
              const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
              err.retryAfterMs = Math.max(1000, Number.isFinite(wait) ? wait : 60000);
              retryAt = Date.now() + err.retryAfterMs;
            }
            if (err.status === 401 && tag) {
              webAccountExpired = true; webSessionTag = ''; storage.set('webAccount', 'expired');
              roomCache.clear(); cacheEpoch++;
            } else if (err.status === 401 && token === (storage.get("session") || "")) { storage.remove("session"); roomCache.clear(); cacheEpoch++; }
            throw err;
          });
      })
      .catch(function (e) {
        if (e && e.status) throw e;
        throw new Error(e?.name === "AbortError" ? "请求超时，结果尚未确认，正在重试原请求" : "网络未确认，请检查连接后重试原请求");
      }).finally(() => { if (timeout !== null) clearTimeout(timeout); });
  }
  var loginPromise;
  function login() {
    if (webSessionTag) return Promise.resolve();
    if (webAccountExpired) return Promise.reject(Object.assign(new Error('网页登录已过期，请重新扫码，或选择游客访问'), { status: 401 }));
    if (storage.get("session")) return Promise.resolve();
    if (loginPromise) return loginPromise;
    loginPromise = request("/api/guest-login", "POST", {}).then(function (data) {
      storage.set("session", data.token);
    }).finally(() => { loginPromise = null; });
    return loginPromise;
  }
  function requestId() {
    return (
      "v1_" + Date.now().toString(36) +
      "_" +
      Math.random().toString(36).slice(2) +
      Math.random().toString(36).slice(2)
    );
  }

  // ===== runtime state (mirror of the mini-program instance + data) =====
  var generation = 0,
    actionGeneration = 0;
  var alive = true;
  var foreground = !document.hidden;
  var roomCode = null;
  var inviteCode = null;
  var pending = null;
  var timer = 0;
  var refreshSequence = 0;
  var rateLimitUntil = 0, reconnectAttempts = 0, recovering = false, unchangedPolls = 0, lastRoomSnapshot = "";
  var promptedActionStage = null;
  var actionDraftStage = null;
  var toolStage = null;
  var resultStage = null, resultConfirming = false;
  var settingsOriginal = null;
  var settingsKickPending = null;
  var settingsSavePending = null;

  var state = {
    webLogin: null, webLoginBusy: false, webLoginError: '', webLoginStatus: '',
    page: "lobby", profile: null, profileDraft: null, profileLoading: false, profileSaving: false, profileError: "", profileDirty: false, profileConflict: false, nameEdited: false, profileEditingNickname: false, profileNicknameError: "",
    loading: true,
    roomsRefreshing: false,
    busy: false,
    error: "",
    recoverableError: false,
    reconnecting: false,
    hasPendingRequest: false,
    notice: "",
    room: null,
    badgeFilter: 'all', badgeCategory: undefined, badgePicker: '', badgePickerChoice: null, badgePlaced: null, selectedBadgeId: '', badgeCollection: null, badgeManagerLoading: false, badgeManagerSaving: false, badgeManagerError: "",
    playerCard: null, playerCardStats: null, playerCardLoading: false, playerCardError: "", playerCardStatus: "", playerCardBadge: null,
    boards: [],
    availableBoards: [],
    entryMode: "join",
    entrySheet: false,
    entryError: "",
    homeWordmarkFailed: false,
    homeSubtitleFailed: false,
    showRoomRules: false,
    showBoardDetails: false,
    boardDetail: null,
    actionDialog: false,
    actionSecret: null,
    dealtIdentityDialog: false,
    dealtIdentitySecret: null,
    identityHintVisible: false,
    actionLoading: false,
    actionLabel: "",
    actionChoices: [],
    voteSkills: [],
    voteSkillIndex: 0,
    hunterModes: false,
    hunterMode: "",
    hunterChoices: [],
    actionTargets: [],
    draftChoice: "",
    draftLabel: "",
    stagedChoice: false,
    skillAction: false, skillTitle: "", skillHint: "", skillTargets: [], skillOtherChoices: [], skillBodyHeight: 0,
    skillTargetMode: "", skillTargetMeta: "", skillTargetCaption: "", skillSwordHint: "", skillConsequence: "", skillConfirmLabel: "",
    swapOptions: [],
    swapSeats: [],
    swapPlayers: [],
    toolType: "",
    toolTitle: "",
    toolDescription: "",
    toolSeats: [],
    toolPlayers: [],
    toolThreshold: 1,
    showRoomSettings: false,
    showTransfer: false,
    statsOpen: false, stats: null, statsTab: "records", funFilter: "all", statsLoading: false, statsError: "",
    monthlyReset: null, resetSaving: false, resetError: '',
    clearingMonths: [], clearingMonth: '', clearingPreview: null, clearingLoading: false, clearingSaving: false, clearingConfirming: false, clearingConfirmation: null, clearingRulesExpanded: false, clearingError: '', clearingNotice: '',
    rankMineExpanded: false, rankRulesExpanded: false, rankMetricsExpanded: false, rankPickerView: null, rankMetric: 'points', rankFunMode: 'all', rankFunSort: 'count', rankFunRole: '', rankFunMetrics: [], rankPointsAvailable: true, rankPeriod: 'month', rankBoard: null, rankLoading: false, rankMoreLoading: false, rankError: '', rankMoreError: false, rankNotice: '', rankVisible: false, rankVisibilitySaving: false, rankVisibilityError: '',
    resultDialog: false, resultChoice: "", resultBoardChoices: {}, resultReason: "", resultTarget: null, resultReverseTarget: null, resultActor: null, resultRequiresTarget: false,
    monthlyMonth: '', monthlyReport: null, monthlyRoster: null, monthlyLoading: false, monthlyError: '', monthlyPoster: null,
    matches: [], matchesTotal: 0, matchesMore: false, matchesLoading: false, matchesError: "", matchScored: false, matchFun: null, scoringRules: null, scoringError: "",
    memberRooms: [],
    roomListFilter: "all",
    historyExpanded: false,
    roomSwipeCode: "",
    roomSwipeOffset: 0,
    roomSwipeDragging: false,
    roomMenu: null,
    noteRoom: null,
    roomNoteDraft: "",
    boardId: "classic",
    boardName: "阿瓦隆 · 经典基础",
    boardRoleConfiguration: [],
    name: "",
    code: "",
    capacity: 6,
    capacities: [5, 6, 7, 8, 9, 10, 11, 12, 13],
    selected: [],
    revealed: false,
    secret: null,
    identityHelpExpanded: false,
    identityRoleHelpOpen: false,
    identityHistoryOpen: false,
    identityHistoryExpandedId: null,
    fairyResult: null,
    fairyResultRevealed: false,
    identityChange: null,
    identityChangeRevealed: false,
    network: true,
    serverConnected: false,
    needsLogin: false,
    seats: [],
    history: [],
    latestResult: null,
    seatsExpanded: true,
    seatOccupiedCount: 0,
    seatReadyCount: 0,
    operationProgressExpanded: false,
    ...publicHistory.initialData(),
    canStart: false,
    startHint: "",
    canSettle: false,
    settleHint: "",
    questSummary: { total: 0, success: 0, failure: 0 },
    teamText: "",
    settings: null,
  };

  function setState(patch) {
    const hadHonorDialog = state.honorDialog;
    var previousMenu = state.roomMenu || state.noteRoom;
    for (var k in patch) state[k] = patch[k];
    render();
    if (typeof app.querySelector === "function") {
      if (!hadHonorDialog && state.honorDialog) app.querySelector('.honor-sheet button:not(:disabled)')?.focus({preventScroll:true});
      if (patch.roomMenu || patch.noteRoom) {
        var first = app.querySelector('.room-list-dialog input, .room-list-dialog button:not(:disabled)');
        if (first) first.focus({ preventScroll: true });
      } else if (previousMenu && !state.roomMenu && !state.noteRoom) {
        var origin = app.querySelector('[data-action="openRoomMenu"][data-code="' + previousMenu.code + '"]');
        if (origin) origin.focus({ preventScroll: true });
      }
    }
  }
  function setSettings(patch) {
    if (!state.settings) return;
    for (var k in patch) state.settings[k] = patch[k];
    render();
  }

  // Personal destinations use hash URLs so refresh, browser back and shared room links remain meaningful.
  var routeSequence = 0, currentRoute = '#/lobby', profileSequence = 0, profilePending = null;
  var monthlySequence = 0;
  var statsSequence = 0, statsRequestRoute = -1;
  var seatAvatarFailures = new Set();
  function routeInfo(hash) {
    var table = /^#\/table\/(\d{6})$/.exec(hash || '');
    if (table) return { page: 'table', code: table[1] };
    const parts = (hash || '').split('?'), query = new URLSearchParams(parts[1] || '');
    if (parts[0] === '#/matches') return { page: 'matches', scored: query.get('scored') === '1', fun: query.get('fun') ? { metric: query.get('fun'), mode: query.get('mode') || 'classic', role: query.get('role') || '' } : null };
    if (parts[0] === '#/help') return { page: 'help', fromLobby: query.get('from') === 'lobby' };
    if (parts[0] === '#/stats') return { page: 'stats', tab: query.get('tab') === 'fun' ? 'fun' : 'records' };
    if (parts[0] === '#/monthly') return { page: 'monthly', month: query.get('month') || monthlyPresentation.monthAt() };
    const collection = /^#\/player-badges\/(leaderboard|\d{6})\/([a-f0-9-]+)$/.exec(hash || '');
    if (collection && badgePresentation.playerCollectionPath(collection[1], collection[2]))
      return { page: 'player-badges', path: badgePresentation.playerCollectionPath(collection[1], collection[2]), scope: collection[1] };
    const lookup = /^#\/badge-ranks\/lookup(?:\/([a-z0-9_-]+))?$/.exec(hash || '');
    if (lookup) return { page: 'badge-ranks', kind: 'lookup', badgeId: lookup[1] || '' };
    const badgeRank = /^#\/badge-ranks(?:\/(honor|fun)(?:\/(self|[a-f0-9]{32}))?)?$/.exec(hash || '');
    if (badgeRank) return { page:'badge-ranks', kind:badgeRank[1] || 'honor', player:badgeRank[2] || '' };
    var name = (hash || '').replace(/^#\//, '');
    return { page: ['lobby', 'me', 'profile', 'stats', 'leaderboard', 'badges', 'help', 'login', 'data-management'].includes(name) ? name : 'lobby' };
  }
  async function mayNavigate() {
    if (pending || state.busy || state.profileSaving || state.webLoginBusy || state.clearingSaving || state.clearingConfirming) {
      toast('请先完成或重试当前操作'); return false;
    }
    if (state.page === 'profile' && (state.profileDirty || profilePending))
      return confirm('离开编辑资料？', profilePending ? '保存结果尚未确认，建议先重试保存。仍要离开吗？' : '未保存的修改将丢弃。');
    return true;
  }
  async function navigate(page, code, replace = false) {
    if (!(await mayNavigate())) return;
    const hash = '#/' + page + (code ? '/' + code : '');
    const entry = page === 'player-badges' ? { collectionOrigin } : page.startsWith('badge-ranks') ? {
      badgeParent:replace ? window.history.state?.badgeParent : currentRoute,
    } : {};
    window.history[replace ? 'replaceState' : 'pushState'](entry, '', hash);
    await applyRoute(hash);
  }
  async function applyRoute(hash) {
    closeFunInfo?.();
    if (state.page === 'login' && routeInfo(hash).page !== 'login' && !await cancelWebLogin()) return;
    const restore = state.page === 'player-badges' && collectionOrigin?.hash === hash ? collectionOrigin : null;
    const sequence = ++routeSequence, route = routeInfo(hash);
    const restorePicker = route.page === 'leaderboard' && currentRoute === rankPickerDetailHash && !!rankPicker;
    rankPickerDetailHash = state.page === 'leaderboard' && state.rankMetricsExpanded && route.kind === 'lookup' && route.badgeId ? hash : '';
    if (!restorePicker && !rankPickerDetailHash) rankPicker = null;
    collectionOrigin = route.page === 'player-badges' ? window.history.state?.collectionOrigin || null : null;
    if (restore && route.page === 'monthly') route.month = restore.month;
    ++monthlySequence;
    ++badgeManagerSequence;
    clearTimeout(badgePlacedTimer);
    if (badgeRankController) { badgeRankController.pause(); badgeRankController = null; }
    currentRoute = ['badge-ranks', 'player-badges'].includes(route.page) ? hash : '#/' + route.page + (route.code ? '/' + route.code : '');
    clearTimeout(timer); refreshSequence++; mask();
    roomCode = null; profilePending = null;
    if(route.page==='matches'){scoreAdjustmentRecords=[];scoreAdjustmentTotal=0;scoreAdjustmentMore=false;scoreAdjustmentError='';}
    setState({ page: route.page, monthlyRoster: null, playerCollection: null, collectionError: '', badgeRankView:null, helpFromLobby: route.fromLobby, clearingConfirming: false, clearingConfirmation: null, monthlyReset: null, resetError: '', room: route.page === 'table' && state.room?.code === route.code ? state.room : null,
      ...(route.code ? { code: route.code } : {}), error: '', notice: '', entrySheet: false, entryError: '', showRoomSettings: false, showRoomRules: false,
      settings: null, roomMenu: null, noteRoom: null, toolType: '', resultDialog: false, showBoardDetails: false,
      badgeFilter: 'all', badgeCategory: undefined, badgePicker: '', badgePickerChoice: null, badgePlaced: null, selectedBadgeId: '', badgeCollection: null, badgeManagerLoading: false, badgeManagerSaving: false, badgeManagerError: '',
      profileDirty: false, profileDraft: route.page === 'profile' && state.profile ? profileDraft(state.profile) : null,
      ...(route.page === 'monthly' ? { monthlyMonth: route.month, monthlyReport: null, monthlyPoster: null, monthlyLoading: true, monthlyError: '' } : {}),
      monthlyReset: null, resetSaving: false, resetError: '',
    rankMineExpanded: false, rankRulesExpanded: false, rankMetricsExpanded: restorePicker, profileLoading: route.page === 'profile', profileError: '', profileConflict: false, profileEditingNickname: false, profileNicknameError: '', statsOpen: route.page === 'stats', ...(route.page === 'stats' ? { statsTab: route.tab || 'records' } : {}), ...(route.page === 'matches' ? { matchScored: !!route.scored, matchFun: route.fun || null, matches: [], matchesTotal: 0, matchesMore: false } : {}) });
    window.scrollTo(0, 0);
    const heading = app.querySelector('[data-page-heading]');
    if (heading) heading.focus({ preventScroll: true });
    try {
      if (route.page === 'login') {
        if (webSessionTag) { await navigate('me', null, true); return; }
        if (webAuthEnabled && !state.webLogin) await startWebLogin();
        return;
      }
      await login();
      if (sequence !== routeSequence) return;
      if (route.page === 'table') {
        roomCode = route.code; state.code = route.code;
        storage.set('roomCode', route.code);
        await refresh(); schedule();
      } else if (route.page === 'lobby') {
        await Promise.all([loadRooms(), loadProfile()]);
        if (!state.nameEdited) setState({ name: (!needsNicknameSetup() ? state.profile?.nickname : '') || storage.get('nickname') || '' });
      } else if (route.page === 'me') await Promise.all([loadProfile(), loadStats(), loadRooms().catch(() => {}), loadPersonalitySummary()]);
      else if (route.page === 'profile') await loadProfile(true);
      else if (route.page === 'stats') await loadStats();
      else if (route.page === 'leaderboard' && restorePicker) {
        app.querySelector('.rank-metrics-sheet .rank-confirm')?.focus({ preventScroll: true });
        app.querySelector('.fun-metric-options .selected')?.scrollIntoView({ block: 'nearest' });
      } else if (route.page === 'leaderboard' && !(restore && state.rankBoard)) await loadLeaderboard();
      else if (route.page === 'player-badges') await loadPlayerCollection(route);
      else if (route.page === 'badge-ranks') {
        badgeRankController = window.shadowtableBadgeRanks.create({ request, update:view => {
          if (alive && sequence === routeSequence) setState({ badgeRankView: { ...view, fromLeaderboard: window.history.state?.badgeParent === '#/leaderboard' } });
        } },route.kind,route.player,route.badgeId);
        await badgeRankController.load();
      }
      else if (route.page === 'badges') await loadBadgeManager();
      else if (route.page === 'data-management') await loadRecordClearing();
      else if (route.page === 'monthly') await loadMonthlyReport(route.month);
      else if (route.page === 'matches') await loadMatches();
      else if (route.page === 'help') await loadScoreRules();
      if (restore && sequence === routeSequence) {
        if (route.page === 'leaderboard') await openRankPlayerCard(restore.id);
        else if (route.page === 'monthly') await openMonthlyPlayer(restore.id);
        else if (state.room?.players.some(p => p.statsId === restore.id && p.seat === restore.seat)) await openPlayerCard(restore.seat);
      }
    } catch (e) { if (sequence === routeSequence) handleError(e); }
  }
  function profileDraft(profile) {
    return { nickname: profile.nickname, avatarPreview: profile.avatarUrl, version: profile.version, avatarStyle: profilePreset(profile.avatarUrl)?.style || 'classic' };
  }
  function needsNicknameSetup() {
    return !(state.profile?.nicknameConfirmed ?? !!(state.profile?.nickname && state.profile.nickname !== '新朋友'));
  }
  function entryNicknameData() {
    return needsNicknameSetup() ? { confirmNickname: true, profileVersion: state.profile?.version || 0 } : {};
  }
  async function loadProfile(edit = false) {
    const sequence = ++profileSequence, route = routeSequence;
    const initialAvatarStyle = state.profileDraft?.avatarStyle;
    setState({ profileLoading: true, profileError: '', profileConflict: false });
    try {
      const profile = await request('/api/me/profile');
      if (sequence !== profileSequence || route !== routeSequence) return;
      // Refreshing a preview must not replace edits or their original version.
      if (edit && (state.profileDirty || state.profileEditingNickname || profilePending)) return;
      const draft = profileDraft(profile);
      if (edit && initialAvatarStyle && state.profileDraft?.avatarStyle !== initialAvatarStyle)
        draft.avatarStyle = state.profileDraft.avatarStyle;
      setState({ profile, serverConnected: true, ...(edit && state.page === 'profile' ? {
        profileDraft: draft, profileDirty: false, profileEditingNickname: false, profileNicknameError: '',
      } : {}) });
    } catch (e) {
      if (sequence !== profileSequence || route !== routeSequence) return;
      setState({ profileError: e.message });
      if (e.status === 401) handleError(e);
    } finally { if (sequence === profileSequence && route === routeSequence) setState({ profileLoading: false }); }
  }
  function profileDirty() {
    setState({ profileDirty: !!state.profileDraft && (state.profileDraft.nickname.trim() !== (state.profile?.nickname || '') || state.profileDraft.avatar !== undefined) });
  }
  const builtinAvatars = window.shadowtableBuiltinAvatars || [];
  const avatarStyles = window.shadowtableAvatarStyles || [];
  function profilePreset(url) {
    return builtinAvatars.find(item => url === item.path || url?.endsWith('/api/avatars/' + item.hash));
  }
  function chooseProfileAvatarStyle(el) {
    if (!state.profileDraft || state.profileSaving || profilePending) return;
    const style = el.dataset.style;
    if (!avatarStyles.some(item => item.id === style)) return;
    state.profileDraft.avatarStyle = style;
    setState({});
  }
  function chooseBuiltinProfileAvatar(el) {
    if (!state.profileDraft || state.profileSaving || profilePending) return;
    const preset = builtinAvatars.find(item => item.id === el.dataset.id);
    if (!preset) return;
    if (profilePreset(state.profile?.avatarUrl)?.id === preset.id) delete state.profileDraft.avatar;
    else state.profileDraft.avatar = 'builtin:' + preset.id;
    state.profileDraft.avatarPreview = preset.path;
    state.profileDraft.avatarStyle = preset.style;
    state.profileError = '';
    profileDirty();
  }
  function editProfileNickname() {
    if (!state.profileDraft || state.profileSaving || profilePending) return;
    setState({ profileEditingNickname: true, profileNicknameError: '' });
    app.querySelector('#profile-nickname')?.focus();
  }
  function finishProfileNickname() {
    // Removing the focused input also fires focusout during DOM reconciliation.
    if (!state.profileEditingNickname || !state.profileDraft || state.profileSaving || profilePending) return;
    const nickname = state.profileDraft.nickname.trim();
    if (!nickname || nickname.length > 16)
      return setState({ profileNicknameError: '请输入1–16个字符的昵称' });
    state.profileDraft.nickname = nickname;
    state.profileEditingNickname = false;
    state.profileNicknameError = '';
    profileDirty();
  }
  async function saveProfile() {
    if (state.profileSaving || state.profileLoading || state.profileConflict || !state.profileDraft) return;
    if (!profilePending) {
      const nickname = state.profileDraft.nickname.trim();
      if (!nickname || nickname.length > 16) {
        editProfileNickname();
        setState({ profileNicknameError: '请输入1–16个字符的昵称' });
        app.querySelector('#profile-nickname')?.focus();
        return;
      }
      profilePending = { id: requestId(), data: { nickname, version: state.profileDraft.version,
        ...(state.profileDraft.avatar !== undefined ? { avatar: state.profileDraft.avatar } : {}) } };
    }
    setState({ profileSaving: true, profileError: '', profileEditingNickname: false, profileNicknameError: '' });
    try {
      await login();
      const profile = await request('/api/me/profile', 'POST', profilePending.data, profilePending.id);
      profilePending = null;
      setState({ profile, profileDirty: false, profileSaving: false, nameEdited: false });
      toast('资料已保存'); await navigate('me', null, true);
    } catch (e) {
      if (e.status && e.status < 500 && ![401,429].includes(e.status)) profilePending = null;
      setState({ profileError: e.message, profileConflict: e.status === 409 });
    } finally { setState({ profileSaving: false }); }
  }
  function viewNavigation() {
    if (!['lobby','me'].includes(state.page) || state.entrySheet) return '';
    return '<nav class="bottom-navigation" aria-label="主导航">' + [['lobby','对局','table'],['me','我的','me']].map(([page, label, icon]) => {
      const active = state.page === page;
      return `<button type="button" data-action="navigate" data-page="${page}" class="nav-destination${active ? ' active' : ''}"${active ? ' aria-current="page"' : ''}><img class="nav-icon" src="/assets/tab-${icon}${active ? '-active' : ''}.png" alt="" /><span>${label}</span></button>`;
    }).join('') + '</nav>';
  }
  function avatarView(url, nickname, large = false) {
    return url ? '<img class="profile-avatar' + (large ? ' large' : '') + '" src="' + esc(url) + '" alt="我的头像" />'
      : '<span class="profile-avatar avatar-fallback' + (large ? ' large' : '') + '" aria-hidden="true">' + esc((nickname || '友').slice(0,1)) + '</span>';
  }
  function personalTitle(title, eyebrow, back = true) {
    return (back ? btn('text-button page-back','navigate','‹ 返回我的',{page:'me'},state.profileSaving) : '') + '<div class="personal-heading">' + (eyebrow ? '<span class="eyebrow">' + eyebrow + '</span>' : '') + '<h1 class="page-title" tabindex="-1" data-page-heading>' + title + '</h1></div>';
  }
  function viewProfileError() {
    return state.profileError ? '<div class="inline-error" role="alert">' + esc(state.profileError) + (state.page === 'profile' || state.profileConflict || !state.profile ? btn('secondary','reloadProfile','重新载入资料',null,state.profileLoading) : '') + '</div>' : '';
  }
  function viewMonthlyReset() {
    const notice = state.monthlyReset;
    if (state.page !== "me" || !notice) return "";
    const row = notice.previous, label = notice.previousMonth.replace("-", " 年 ") + " 月";
    return '<div class="monthly-reset-backdrop"><section class="monthly-reset-dialog" role="dialog" aria-modal="true" aria-labelledby="monthly-reset-title"><div class="monthly-reset-eyebrow">' + Number(notice.month.slice(5)) + ' 月 · 新的开始</div><h2 class="monthly-reset-title" id="monthly-reset-title">新的一月，从零出发</h2><p class="monthly-reset-copy">上月积分已清零，本月重新累计。一起把新的故事留在牌桌上。</p><div class="monthly-reset-report"><div class="monthly-reset-period">' + esc(label) + ' · 我的战绩</div><div class="monthly-reset-stats">' + [[row.total,"对局"],[row.winRate == null ? "—" : row.winRate + "%","胜率"],[row.points,"积分"]].map(([value,title])=>'<div><span class="monthly-reset-value">'+esc(value)+'</span><span class="monthly-reset-label">'+title+'</span></div>').join("") + '</div><div class="monthly-reset-result">' + (row.total ? row.wins + " 胜 · " + row.losses + " 负" : "上月暂无有效对局") + '</div></div><p class="monthly-reset-footnote">积分每月 1 日清零，历史战绩继续保留</p>' + (state.resetError ? '<p class="monthly-reset-error" role="alert">'+esc(state.resetError)+'</p>' : "") + btn("monthly-reset-confirm","monthlyResetDismiss",state.resetSaving ? "正在确认…" : state.resetError ? "重试并开启新一月" : "开启新一月",null,state.resetSaving) + "</section></div>";
  }
  async function dismissMonthlyReset() {
    const month = state.monthlyReset?.month;
    if (!month || state.resetSaving) return;
    const route = routeSequence;
    setState({ resetSaving: true, resetError: "" });
    try {
      await request("/api/me/monthly-reset", "POST", { month });
      state.resetEpoch = (state.resetEpoch || 0) + 1;
      if (route === routeSequence && state.monthlyReset?.month === month) {
        setState({ monthlyReset: null });
        app.querySelector("[data-page-heading]")?.focus();
      }
    } catch (e) { if (route === routeSequence) setState({ resetError: e.message }); }
    finally { setState({ resetSaving: false }); }
  }
  function viewMe() {
    const profile = state.profile, stats = state.stats;
    let html = viewProfileError();
    if (!profile) return html + (state.profileLoading ? '<div class="status" role="status">正在读取个人资料…</div>' : '');
    html += `<button type="button" class="me-profile" data-action="navigate" data-page="profile" aria-label="编辑资料，头像和昵称"><span class="me-profile-main">${avatarView(profile.avatarUrl, profile.nickname)}<span class="profile-identity"><span class="profile-name">${esc(profile.nickname || '新朋友')}</span><span class="me-profile-caption">编辑资料<span class="me-chevron" aria-hidden="true"></span></span></span></span></button>`;
    if (profile.identityType === 'guest') html += '<div class="account-note small muted">当前为游客身份。清除缓存或登录过期后，无法自动找回资料与战绩。</div>';
    const metric = (value, label, compact = false) => `<span class="me-metric"><span class="metric-value${compact ? ' me-value-compact' : ''}">${esc(value ?? '—')}</span><span class="small muted">${label}</span></span>`;
    const chevron = '<span class="me-chevron" aria-hidden="true"></span>';
    const points = stats?.score?.total;
    html += `<div class="me-overview">
      <div class="me-overview-heading"><div class="me-overview-title"><span class="me-icon me-icon-stats" aria-hidden="true"></span>我的战绩</div><button type="button" class="me-results-detail" data-action="navigate" data-page="stats"><span class="me-overview-action">查看战绩${chevron}</span></button></div>
      <div class="me-overview-metrics">
        <button type="button" class="me-results" data-action="navigate" data-page="stats" aria-label="查看详细战绩统计"><span class="personal-metrics">${metric(stats?.total, '总局数', stats?.total >= 10000)}${metric(stats?.winRate == null ? '—' : stats.winRate + '%', '胜率')}</span></button>
        <div class="me-points"><button type="button" class="me-points-link" data-action="scoreRecords" aria-label="查看积分明细">${metric(points, '积分', points >= 10000 || points <= -1000)}</button></div>
      </div>
      <div class="me-overview-note"><span>${state.statsError ? '战绩暂未载入' : stats ? esc(stats.wins + ' 胜 · ' + (stats.losses ?? stats.total - stats.wins) + ' 负') : '战绩读取中…'}</span><button type="button" class="me-score-detail" data-action="scoreRecords">积分明细${chevron}</button></div>
    </div>`;
    if (state.statsError) html += '<div class="inline-error" role="alert">' + esc(state.statsError) + btn('text-button','loadStats','重试') + '</div>';

    const current = roomList.currentRoom(state.memberRooms, state.roomsServerTime || Date.now());
    if (current) {
      html += `<button type="button" class="me-current-room" data-action="openRoom" data-code="${esc(current.code)}" aria-label="${esc('返回牌桌，房间' + current.code + '，' + current.statusLabel + '，' + current.relationLabel)}"${state.busy || pending ? ' disabled' : ''}><span class="me-room-icon" aria-hidden="true"></span><span class="me-room-copy"><span class="me-room-title">当前牌桌<span class="me-room-state ${esc(current.status)}">${esc(current.statusLabel)}</span></span><span class="me-room-caption">${esc(current.boardLabel + ' · ' + current.capacity + '人 · ' + current.relationLabel)}</span></span><span class="me-room-return">返回${chevron}</span></button>`;
    }
    const group = (title, links) => `<section class="personal-links me-links${title ? '' : ' me-links-secondary'}">${title ? `<h2 class="me-section-label">${title}</h2>` : ''}<div class="me-link-group">${links.map(([page, label, note, icon, tone]) => `<button class="personal-link" type="button" ${page ? `data-action="navigate" data-page="${page}"` : 'data-action="about"'}><span class="me-icon-well me-well-${tone}"><span class="me-icon me-icon-${icon}" aria-hidden="true"></span></span><span class="me-link-copy"><span class="me-link-title">${label}</span>${note ? `<span class="me-link-caption">${note}</span>` : ''}</span>${chevron}</button>`).join('')}</div></section>`;
    const persona = personalityCache()?.summary(webSessionTag || storage.get('session')) || {title:'我的阿瓦隆人格',caption:'探索你的牌桌决策风格',portrait:'/assets/roles/merlin.png'};
    html += '<a class="me-personality" href="/personality"><img class="me-personality-art" src="'+esc(persona.portrait)+'" alt=""><span class="me-personality-copy"><span class="me-personality-label">AVALON · 16 PERSONALITIES</span><span class="me-personality-title">'+esc(persona.title)+'</span><span class="me-personality-caption">'+esc(persona.caption)+'</span></span>'+chevron+'</a>';
    html += group('我的记录', [
      ['matches', '对局记录', '回看身份、胜负与对局过程', 'history', 'blue'],
      ['stats?tab=fun', '趣味记录', '刀法、挡刀，还有那些名场面', 'spark', 'purple'],
      ['badges', '徽章收藏', '查看荣誉与趣味徽章，选择名片佩戴', 'medal', 'gold'],
    ]) + group('一起看看', [
      ['leaderboard', '排行榜', '看看同桌朋友的表现', 'rank', 'green'],
      ['monthly', '月度战报', '回顾这个月一起打过的局', 'calendar', 'orange'],
    ]) + group('', [
      ['data-management', '数据管理', '按月清除个人战绩', 'database', 'rose'],
      ['help', '帮助与规则', '流程、角色与板子说明', 'book', 'slate'],
      ['', '关于桌边助手', '', 'info', 'slate'],
    ]);
    html += '<div class="web-account-row"><span class="small muted">' + (profile.identityType === 'wx' ? '小程序账号 · 资料与战绩共用' : '游客账号') + '</span>' + (webSessionTag ? btn('text-button', 'continueAsGuest', storage.get('guestSession') ? '退出并返回原游客' : '退出网页登录', null, state.webLoginBusy) : webAuthEnabled ? btn('text-button', 'navigate', '使用小程序账号登录', { page: 'login' }) : '') + '</div>';
    if (state.webLoginError) html += '<div class="inline-error" role="alert">' + esc(state.webLoginError) + '</div>';
    return html;
  }
  function personalityCache() {
    return window.shadowtablePersonalityStorage?.create({get:key=>safeParse(storage.get(key)),set:(key,value)=>localStorage.setItem(key,JSON.stringify(value)),remove:key=>localStorage.removeItem(key)});
  }
  async function loadPersonalitySummary() {
    const route=routeSequence,account=webSessionTag || storage.get('session');
    try {
      const value=await request('/api/me/personality');
      if(route!==routeSequence || account!==(webSessionTag || storage.get('session')))return;
      personalityCache()?.bind(account,value);render();
    }catch(_) { /* The cached draft entry remains available offline. */ }
  }
  let clearingSequence = 0, clearingPending = null, clearingConfirmationRoute = -1, clearingConfirmationAccount = null;
  const clearingAccount = () => webSessionTag || storage.get('session');
  async function loadRecordClearing() {
    if (state.clearingSaving || state.clearingConfirming) return;
    if (clearingPending?.account !== clearingAccount()) clearingPending = null;
    if (clearingPending) return;
    const sequence = ++clearingSequence, route = routeSequence, account = clearingAccount();
    const active = () => sequence === clearingSequence && route === routeSequence && account === clearingAccount() && state.page === 'data-management';
    setState({ clearingLoading: true, clearingPreview: null, clearingError: '' });
    try {
      const result = await request('/api/me/record-clearing');
      if (!active()) return;
      const month = result.months.includes(state.clearingMonth) ? state.clearingMonth : result.months[0] || '';
      setState({ clearingMonths: result.months, clearingMonth: month, clearingCurrentMonth: result.currentMonth });
      if (month) {
        const preview = await request('/api/me/record-clearing?month=' + month);
        if (active()) setState({ clearingPreview: recordClearing.present(preview, result.currentMonth) });
      }
    } catch (e) { if (active()) setState({ clearingError: e.message }); }
    finally { if (active()) setState({ clearingLoading: false }); }
  }
  function clearPersonalRecords() {
    if (state.clearingLoading || state.clearingSaving || state.clearingConfirming || state.page !== 'data-management') return;
    const preview = clearingPending?.preview || state.clearingPreview;
    if (!preview?.canClear) return;
    clearingConfirmationRoute = routeSequence;
    clearingConfirmationAccount = clearingAccount();
    setState({ clearingConfirming: true, clearingConfirmation: preview });
    app.querySelector('.data-confirm-cancel')?.focus({ preventScroll: true });
  }
  function closeRecordClearingConfirmation() {
    if (state.clearingSaving) return;
    setState({ clearingConfirming: false, clearingConfirmation: null });
    app.querySelector('[data-action="clearPersonalRecords"]')?.focus({ preventScroll: true });
  }
  async function confirmPersonalRecordClearing() {
    if (!state.clearingConfirming || state.clearingLoading || state.clearingSaving || state.page !== 'data-management') return;
    const route = routeSequence, account = clearingAccount();
    if (route !== clearingConfirmationRoute || account !== clearingConfirmationAccount) { closeRecordClearingConfirmation(); return; }
    if (!clearingPending) {
      const preview = state.clearingConfirmation;
      if (!preview?.canClear || preview !== state.clearingPreview) { closeRecordClearingConfirmation(); return; }
      clearingPending = { id: requestId(), body: { month: preview.month, version: preview.version }, account, preview };
    }
    const submission = clearingPending;
    if (submission.account !== account) { clearingPending = null; closeRecordClearingConfirmation(); await loadRecordClearing(); return; }
    setState({ clearingSaving: true, clearingError: '', clearingNotice: '' });
    try {
      await request('/api/me/record-clearing', 'POST', submission.body, submission.id);
      clearingPending = null;
      if (account !== clearingAccount()) return;
      ++statsSequence; statsRequestRoute = -1; ++monthlySequence; ++badgeManagerSequence;
      setState({ stats: null, statsLoading: false, matches: [], rankBoard: null, monthlyReport: null, monthlyPoster: null, monthlyRoster: null, badgeCollection: null, playerCard: null,
        clearingPreview: null, clearingConfirming: false, clearingConfirmation: null, clearingNotice: recordClearing.monthLabel(submission.body.month) + ' 的个人战绩已清除' });
    } catch (e) {
      if (e.status && e.status < 500 && ![401, 429].includes(e.status)) clearingPending = null;
      if (account === clearingAccount()) setState({ clearingError: e.message, ...(clearingPending ? {} : { clearingPreview: null, clearingConfirming: false, clearingConfirmation: null }) });
    } finally { setState({ clearingSaving: false }); }
    if (!clearingPending && route === routeSequence && state.page === 'data-management') {
      const error = state.clearingError;
      await loadRecordClearing();
      if (error) { setState({ clearingError: error }); app.querySelector('[data-action="clearPersonalRecords"]')?.focus(); }
      else app.querySelector('.data-success')?.focus();
    }
  }
  const clearingIcon = name => '<img class="data-icon" src="/assets/record-' + name + '.svg" alt="" />';
  function viewClearingMetrics(preview) {
    return '<div class="data-metrics">' + preview.metrics.map(row => '<div class="data-metric' + (row.accent ? ' is-accent' : '') + (row.negative ? ' is-negative' : '') + (row.compact ? ' is-compact' : '') + '"><div class="data-metric-value">' + esc(row.value) + (row.unit ? '<span class="data-metric-unit">' + esc(row.unit) + '</span>' : '') + '</div><span class="data-metric-label">' + esc(row.label) + '</span></div>').join('') + '</div><div class="data-card-caption">' + esc(preview.caption) + '</div>';
  }
  function viewClearingRetained() {
    return '<div class="data-retained"><img class="data-retained-icon" src="/assets/record-shield.svg" alt="" /><div><div class="data-retained-title">同桌记录与已发放权益保留</div><div class="data-retained-copy">共享对局、永久徽章和两种用卡不受影响</div></div></div>';
  }
  const clearingWarning = '<span class="data-warning-icon" aria-hidden="true">!</span><span>清除后无法自行恢复</span>';
  function viewRecordClearing() {
    const preview = state.clearingPreview, locked = state.clearingLoading || state.clearingSaving || state.clearingConfirming;
    let html = '<header class="data-web-header"><button type="button" class="data-web-back" data-action="navigate" data-page="me" aria-label="返回我的"><img src="/assets/chevron-left.svg" alt="" /></button><h1 tabindex="-1" data-page-heading>数据管理</h1></header><section class="data-management-page"><div class="data-intro"><h2 class="data-title">按月清理战绩</h2><p class="data-subtitle">选择一个月份，管理你的个人记录</p></div>';
    if (state.clearingNotice) html += '<div class="data-success" role="status" tabindex="-1">' + esc(state.clearingNotice) + '</div>';
    if (state.clearingError && !clearingPending) html += '<div class="inline-error" role="alert">' + esc(state.clearingError) + btn('secondary', 'reloadRecordClearing', '重新预览', null, locked) + '</div>';
    if (state.clearingMonths.length) {
      html += '<section class="data-month-card"><label class="data-month-select">' + clearingIcon('calendar') + '<span class="data-month-title">' + esc(recordClearing.monthLabel(state.clearingMonth)) + '</span>' + (state.clearingMonth === state.clearingCurrentMonth ? '<span class="data-month-tag">本月</span>' : '') + '<span class="data-chevron is-down" aria-hidden="true"></span><select class="data-month-input" aria-label="选择清理月份" data-change="clearingMonth"' + (locked || clearingPending ? ' disabled' : '') + '>' + state.clearingMonths.map(month => '<option value="' + esc(month) + '"' + (month === state.clearingMonth ? ' selected' : '') + '>' + esc(recordClearing.monthLabel(month)) + (month === state.clearingCurrentMonth ? '（本月）' : '') + '</option>').join('') + '</select></label>';
      if (preview) html += viewClearingMetrics(preview);
      else if (state.clearingLoading) html += '<div class="data-status" role="status">正在读取清理范围…</div>';
      html += '</section>';
    } else if (state.clearingLoading) html += '<div class="data-status" role="status">正在读取清理范围…</div>';
    else if (!state.clearingError) html += '<div class="data-empty">' + clearingIcon('calendar') + '<div>暂无可清除的个人战绩</div><p class="data-subtitle">之后的新对局继续正常累计</p></div>';
    if (preview) html += '<div class="data-section-heading"><h3>清理后将同步更新</h3><span class="data-section-caption">仅影响本人</span></div><div class="data-impact-group">' + recordClearing.impacts.map(row => '<div class="data-impact-row"><span class="data-icon-well is-' + row.tone + '"><img class="data-icon" src="' + row.icon + '" alt="" /></span><div class="data-impact-copy"><div class="data-impact-title">' + row.title + '</div><p class="data-impact-description">' + row.description + '</p></div></div>').join('') + '</div>';
    html += viewClearingRetained() + '<button type="button" class="data-rules-toggle" data-action="clearingRules" aria-expanded="' + !!state.clearingRulesExpanded + '" aria-controls="clearing-rules"><span>清理规则与保留内容</span><span class="data-chevron ' + (state.clearingRulesExpanded ? 'is-up' : 'is-down') + '" aria-hidden="true"></span></button>' + (state.clearingRulesExpanded ? '<div id="clearing-rules" class="data-rules-copy">' + esc(recordClearing.rules) + '</div>' : '');
    if (clearingPending) html += '<p class="data-pending" role="status">' + esc(state.clearingSaving ? '正在清除，请稍候…' : state.clearingError || '清理结果尚未确认，请重试原请求以核对结果。') + '</p>';
    html += '</section>';
    if (preview || clearingPending) html += '<footer class="data-page-footer"><div class="data-footer-note">' + clearingWarning + '</div>' + btn('data-clear', 'clearPersonalRecords', state.clearingSaving ? '正在清除…' : clearingPending ? '重试并核对清理结果' : '清理 ' + preview.shortLabel + '战绩', null, locked || !clearingPending && !preview.canClear) + '</footer>';
    return html;
  }
  function viewRecordClearingConfirmation() {
    const preview = state.clearingConfirmation;
    if (state.page !== 'data-management' || !state.clearingConfirming || !preview) return '';
    return '<div class="data-confirm-backdrop" data-action="closeRecordClearingConfirmation"><section class="data-confirm-sheet" role="dialog" aria-modal="true" aria-labelledby="clearing-confirm-title" aria-describedby="clearing-confirm-month clearing-confirm-warning" data-action="clearingSheetContent"><div class="data-confirm-top"><div class="data-sheet-handle" aria-hidden="true"></div><div class="data-confirm-heading"><h2 class="data-confirm-title" id="clearing-confirm-title">核对清理范围</h2><button type="button" class="data-confirm-close" data-action="closeRecordClearingConfirmation" aria-label="关闭确认面板"' + (state.clearingSaving ? ' disabled' : '') + '>×</button></div><div class="data-confirm-month" id="clearing-confirm-month">' + clearingIcon('calendar') + '<span>' + esc(preview.label) + '</span>' + (preview.isCurrent ? '<span class="data-month-tag">本月</span>' : '') + '</div></div><div class="data-confirm-body"><div class="data-confirm-content"><div class="data-confirm-overview">' + viewClearingMetrics(preview) + '</div><section class="data-confirm-scope"><h3 class="data-confirm-scope-title">这些数据将一并清理</h3>' + recordClearing.sheetLines.map(row => '<div class="data-scope-line"><img class="data-icon" src="' + row.icon + '" alt="" /><span>' + row.text + '</span></div>').join('') + '</section>' + viewClearingRetained() + (state.clearingError ? '<p class="data-confirm-error" role="alert">' + esc(state.clearingError) + '</p>' : '') + (clearingPending && !state.clearingSaving ? '<p class="data-confirm-pending" role="status">结果尚未确认，请重试原请求。重试不会清除后来新增的对局。</p>' : '') + '</div></div><footer class="data-confirm-footer"><div class="data-footer-note is-danger" id="clearing-confirm-warning">' + clearingWarning + '</div><div class="data-confirm-actions">' + btn('data-confirm-cancel', 'closeRecordClearingConfirmation', '暂不清理', null, state.clearingSaving) + btn('data-confirm-submit', 'confirmPersonalRecordClearing', state.clearingSaving ? '正在清除…' : clearingPending ? '重试并核对结果' : '确认清除', null, state.clearingSaving) + '</div></footer></section></div>';
  }
  let badgeRankController = null;
  let badgeManagerSequence = 0;
  let badgePlacedTimer;
  async function loadBadgeManager() {
    if (state.badgeManagerSaving) return;
    const sequence = ++badgeManagerSequence, route = routeSequence;
    const active = () => alive && state.page === 'badges' && sequence === badgeManagerSequence && route === routeSequence;
    clearTimeout(badgePlacedTimer);
    setState({ badgeManagerLoading: true, badgeManagerError: '', selectedBadgeId: '', badgePicker: '', badgePickerChoice: null, badgePlaced: null });
    try {
      const value = await request('/api/me/badges');
      if (active()) setState({ badgeCollection: value });
    } catch (e) { if (active()) setState({ badgeManagerError: e.message }); }
    finally { if (active()) setState({ badgeManagerLoading: false }); }
  }
  async function toggleOwnedBadge(id, replaceId, slotIndex) {
    if (state.badgeManagerSaving || state.badgeManagerLoading) return;
    const collection = state.badgeCollection, badge = collection?.badges.find(b => b.id === id);
    if (!badge) return;
    if (!badge.equipped && collection.badges.filter(b => b.equipped).length >= 3 && !replaceId) {
      setState({ badgeManagerError: '最多佩戴3枚徽章，请先摘下一枚' });
      return;
    }
    const sequence = badgeManagerSequence, route = routeSequence;
    const active = () => alive && state.page === 'badges' && sequence === badgeManagerSequence && route === routeSequence;
    clearTimeout(badgePlacedTimer);
    setState({ badgeManagerSaving: true, badgeManagerError: '', badgePlaced: null });
    try {
      const value = await request('/api/me/badges', 'POST', { id, equipped: !badge.equipped, version: collection.version, periodStart: collection.periodStart, ...(replaceId ? { replaceId } : {}), ...(Number.isInteger(slotIndex) ? { slotIndex } : {}) }, requestId());
      if (active()) {
        const badgePlaced = !badge.equipped
          ? badgePresentation.presentCollection(value).slots.find(slot => slot.id === id) || null : null;
        setState({ badgeCollection: value, badgePlaced });
        if (badgePlaced) badgePlacedTimer = setTimeout(() => setState({ badgePlaced: null }), badgePresentation.PLACEMENT_NOTICE_MS);
        closeBadgeDetail();
      }
    } catch (e) {
      if (active()) setState({ badgeCollection: null, selectedBadgeId: '', badgePicker: '', badgePickerChoice: null, badgeManagerError: e.message + '，请刷新徽章后重试。' });
    } finally { if (active()) setState({ badgeManagerSaving: false }); }
  }
  function closeBadgeDetail() {
    const id = state.selectedBadgeId, slot = state.badgePickerSlot;
    setState({ selectedBadgeId: '', badgePicker: '', badgePickerSlot: null, badgePickerChoice: null });
    if (state.page === 'player-badges') {
      if (id) app.querySelector('[data-action="showCollectionBadge"][data-id="' + id + '"]')?.focus({ preventScroll: true });
      return;
    }
    if (Number.isInteger(slot)) app.querySelector('.badge-slot-open[data-slot="' + slot + '"]')?.focus({ preventScroll: true });
    else if (id) (app.querySelector('.badge-tile[data-id="' + id + '"]') || app.querySelector('.badge-slot-open[data-id="' + id + '"]'))?.focus({ preventScroll: true });
  }
  function closeBadgePicker() {
    if (state.badgeManagerSaving) return;
    if (state.badgePicker === 'add') { closeBadgeDetail(); return; }
    setState({ badgePicker: '', badgePickerChoice: null });
    app.querySelector('[data-action="openBadgeReplacement"]')?.focus({ preventScroll: true });
  }
  function badgeArt(badge, className = '') {
    return '<img' + (className ? ' class="' + className + '"' : '') + ' style="' + esc(badge.artStyle || '') + '" src="' + esc(badge.imageUrl) + '" alt="" />';
  }
  function viewBadgeManager() {
    const c = state.badgeCollection ? badgePresentation.presentCollection(state.badgeCollection, state.badgeFilter, undefined, state.badgeCategory) : null;
    const busy = state.badgeManagerLoading || state.badgeManagerSaving;
    let html = '<div class="badge-page"' + (state.selectedBadgeId || state.badgePicker ? ' inert' : '') + '>' +
      '<header class="badge-web-header"><button type="button" class="badge-web-back" data-action="navigate" data-page="me" aria-label="返回我的">‹</button><h1 tabindex="-1" data-page-heading>徽章收藏</h1><span></span></header>' +
      '<div class="badge-period-row"><span class="badge-period">' + (c ? esc(c.monthLabel) : '本月荣誉') + '</span>' +
      '<button type="button" class="badge-rules" data-action="badgeRules" aria-label="徽章规则"><img class="badge-info-icon" src="/assets/record-info.svg" alt="" /></button></div>' +
      '<div class="badge-title-row"><div class="badge-title">我的徽章</div><button class="badge-rank-link" data-action="navigate" data-page="badge-ranks" aria-label="查看徽章榜"><span class="badge-rank-pill"><img src="/assets/record-cup.svg" alt="">徽章榜<span class="badge-chevron" aria-hidden="true"></span></span></button></div>';
    if (state.badgeManagerLoading) html += '<div class="status" role="status">正在读取徽章…</div>';
    if (state.badgeManagerError) html += '<div class="inline-error" role="alert">' + esc(state.badgeManagerError) + btn('secondary','loadBadgeManager','刷新徽章',null,busy) + '</div>';
    if (!c) return html + '</div>';
    const updated = state.badgePlaced;
    html += '<section class="badge-equipment" aria-label="名片佩戴"><div class="badge-section-heading"><span>名片佩戴</span><span class="badge-equipped-count">' + c.equippedCount + ' / ' + c.maxEquipped + '</span></div><div class="badge-slots">';
    for (const b of c.slots) html += '<div class="badge-slot' + (b.id === updated?.id ? ' is-updated' : '') + '">' + (b.empty
      ? '<button type="button" class="badge-slot-open badge-slot-empty" data-action="openBadgePicker" data-slot="' + b.slotIndex + '" aria-label="选择徽章佩戴到第' + (b.slotIndex + 1) + '个位置"><span class="badge-empty-ring" aria-hidden="true">＋</span><span class="badge-slot-title">待佩戴</span></button>'
      : '<button type="button" class="badge-slot-open" data-action="showBadgeDetail" data-slot="' + b.slotIndex + '" data-id="' + esc(b.id) + '" aria-label="查看' + esc(b.title) + '"><span class="badge-slot-medallion">' + badgeArt(b, 'badge-slot-image') + '</span><span class="badge-slot-title">' + esc(b.title) + '</span></button>') + '</div>';
    html += '</div>' + (updated
      ? '<div class="badge-caption badge-equipment-note is-updated" role="status"><span class="badge-check" aria-hidden="true"></span><span>' + esc(updated.title) + '已佩戴到名片位置 ' + (updated.slotIndex + 1) + '</span></div>'
      : '<div class="badge-caption badge-equipment-note">' + esc(c.equipmentNote) + '</div>') +
      '</section><div class="badge-collection-heading"><h2 class="badge-collection-title">徽章收藏</h2><span class="badge-collection-total">已拥有 ' + c.ownedCount + ' / ' + c.totalCount + '</span></div>' +
      '<div class="badge-categories" role="group" aria-label="徽章分类">';
    for (const category of c.categories) {
      const selected = c.category === category;
      html += '<button type="button" class="' + (selected ? 'selected' : '') + '" data-action="badgeCategory" data-category="' + esc(category) + '" aria-pressed="' + selected + '">' +
        '<img class="badge-category-icon" src="' + esc(c.categoryIcons[category]) + '" alt=""><span>' + esc(category) + '</span></button>';
    }
    html += '</div><div class="badge-filters" role="group" aria-label="拥有状态">';
    for (const { id, title, count } of c.ownershipFilters) html += '<button type="button" class="' + (state.badgeFilter === id ? 'selected' : '') + '" data-action="badgeFilter" data-id="' + id + '" aria-pressed="' + (state.badgeFilter === id) + '">' + title + '<span>' + count + '</span></button>';
    html += '</div>';
    if (!c.visibleBadges.length) html += '<div class="badge-empty-message">' + esc(c.emptyMessage) + '</div>';
    html += '<div class="badge-grid">';
    for (const b of c.visibleBadges) html += '<button type="button" class="badge-tile ' + (b.owned ? 'is-owned' : 'is-locked') + '" data-action="showBadgeDetail" data-id="' + esc(b.id) + '" aria-label="' + esc(b.title + '，' + b.kindLabel + ' · ' + b.category + '，' + b.status + '，查看详情') + '">' +
      '<span class="badge-tile-meta"><span>' + esc(b.kindLabel + ' · ' + b.category) + '</span><span class="badge-tile-status">' + (!b.owned ? '<span class="badge-lock" aria-hidden="true"></span>' : b.equipped ? '<span class="badge-check" aria-hidden="true"></span>' : '') + esc(b.status) + '</span></span>' +
      badgeArt(b, 'badge-tile-image') + '<span class="badge-tile-copy"><span class="badge-tile-title">' + esc(b.title) + '</span><span class="badge-caption">' + esc(b.condition) + '</span></span></button>';
    html += '</div><div class="badge-caption badge-footer">点击徽章，查看详情与获取条件</div></div>';
    const badge = c.items.find(b => b.id === state.selectedBadgeId);
    if (state.badgePicker) html += viewBadgePicker(c, badge, busy);
    else if (badge) html += viewBadgeDetail(c, badge, busy);
    return html;
  }
  function viewBadgeDetail(collection, badge, busy, closeAction = 'closeBadgeDetail') {
    const readOnly = !collection;
    const full = !readOnly && badge.owned && !badge.equipped && collection.equippedCount >= collection.maxEquipped;
    const metadata = [badge.periodLabel || collection?.monthLabel, badge.kindLabel, badge.category].filter(Boolean).join(' · ');
    const status = readOnly ? '' : '<span class="badge-detail-status' + (badge.owned ? ' is-owned' : '') + '">' + esc(badge.status) + '</span>';
    let action = '';
    if (!readOnly) {
      if (badge.equipped) {
        action = '<div class="badge-detail-actions">' +
          btn('secondary badge-detail-action', 'toggleOwnedBadge', state.badgeManagerSaving ? '正在保存…' : '摘下徽章', { id: badge.id }, busy) +
          (collection.availableBadges.length ? btn('primary badge-detail-action', 'openBadgeReplacement', '替换徽章', null, busy) : '') + '</div>';
      } else if (badge.owned) {
        action = btn('primary badge-detail-action', full ? 'openBadgeReplacement' : 'toggleOwnedBadge', state.badgeManagerSaving ? '正在保存…' : full ? '替换佩戴' : '佩戴徽章', { id: badge.id }, busy);
      } else action = btn('secondary badge-detail-action', 'closeBadgeDetail', '知道了');
    }
    return '<div class="badge-backdrop"' + (readOnly ? ' data-rank-dismiss="' + closeAction + '"' : '') + '><section class="badge-detail" role="dialog" aria-modal="true" aria-labelledby="badge-detail-title"><div class="badge-detail-content badge-detail-compact">' +
      '<div class="badge-detail-handle" aria-hidden="true"></div><button type="button" class="badge-detail-close" data-action="' + closeAction + '" aria-label="关闭徽章详情"' + (state.badgeManagerSaving ? ' disabled' : '') + '><span aria-hidden="true">×</span></button>' +
      '<div class="badge-detail-art">' + badgeArt(badge, readOnly || badge.owned ? 'badge-detail-image' : 'badge-detail-image is-locked') + '</div>' +
      '<h2 class="badge-detail-title" id="badge-detail-title">' + esc(badge.title) + '</h2>' +
      '<div class="badge-detail-meta"><span>' + esc(metadata) + '</span>' + status + '</div>' +
      '<div class="badge-detail-criteria"><div class="badge-caption">获取条件</div><div class="badge-detail-condition">' + esc(badge.detailCondition) + '</div>' +
      (badge.detailNote ? '<div class="badge-caption">' + esc(badge.detailNote) + '</div>' : '') +
      '<div class="badge-caption">' + esc(badge.holdingRule) + '</div></div>' +
      action +
      '</div></section></div>';
  }
  function viewBadgePicker(collection, badge, busy) {
    const adding = state.badgePicker === 'add', picked = state.badgePickerChoice;
    const { title, hint, outgoing, incoming, confirmLabel } = badgePresentation.badgePickerDetails(state.badgePicker, badge, picked);
    const choosingOutgoing = state.badgePicker === 'replace';
    const choices = choosingOutgoing ? collection.slots.filter(slot => !slot.empty) : collection.availableBadges;
    const disabled = busy ? ' disabled' : '';
    let html = '<div class="badge-backdrop"><section class="badge-detail badge-picker-sheet" role="dialog" aria-modal="true" aria-labelledby="badge-picker-heading">' +
      '<header class="badge-picker-header"><div class="badge-detail-handle" aria-hidden="true"></div>' +
      (adding ? '<div class="badge-picker-position">名片位置 ' + (state.badgePickerSlot + 1) + '</div>' :
        '<button type="button" class="badge-detail-back" data-action="closeBadgePicker" aria-label="返回徽章详情"' + disabled + '><span class="badge-chevron" aria-hidden="true"></span>详情</button>') +
      '<button type="button" class="badge-detail-close" data-action="closeBadgeDetail" aria-label="关闭"' + disabled + '><span aria-hidden="true">×</span></button>' +
      '<h2 class="badge-picker-heading" id="badge-picker-heading">' + title + '</h2>' +
      (hint ? '<div class="badge-picker-hint">' + esc(hint) + '</div>' : '') +
      '</header><div class="badge-picker-body"><div class="badge-picker-content">';
    if (!choices.length) {
      html += '<div class="badge-empty-message">暂无可佩戴的徽章</div>';
    } else {
      html += '<div class="badge-picker-grid" role="group" aria-label="' + (choosingOutgoing ? '已佩戴的徽章' : '可佩戴的徽章') + '">';
      for (const choice of choices) {
        const selected = picked?.id === choice.id;
        const label = choosingOutgoing ? (selected ? '将换下' : '已佩戴') : choice.kindLabel;
        html += '<button type="button" class="badge-picker-item' + (selected ? ' is-selected' : '') + '" data-action="chooseBadgePickerItem" data-id="' + esc(choice.id) + '" aria-pressed="' + selected + '"' + disabled + '>' +
          (choosingOutgoing ? '<span class="badge-picker-slot">位置 ' + (choice.slotIndex + 1) + '</span>' : '') +
          (selected ? '<span class="badge-picker-mark" aria-hidden="true"><span class="badge-check"></span></span>' : '') +
          badgeArt(choice, 'badge-picker-art') + '<span class="badge-picker-title">' + esc(choice.title) + '</span><span class="badge-picker-label">' + label + '</span></button>';
      }
      html += '</div>';
    }
    if (!adding) {
      html += '<div class="badge-swap" role="status"><div class="badge-swap-item">' +
        (outgoing ? badgeArt(outgoing) : '<span class="badge-swap-empty" aria-hidden="true"></span>') +
        '<span class="badge-swap-copy"><span class="badge-caption">换下</span><span class="badge-swap-name">' + (outgoing ? esc(outgoing.title) : '待选择') + '</span></span></div>' +
        '<span class="badge-swap-arrow" aria-hidden="true"><img class="badge-swap-chevron" src="/assets/chevron-left.svg" alt="" /></span><div class="badge-swap-item badge-swap-incoming">' +
        (incoming ? badgeArt(incoming) : '<span class="badge-swap-empty" aria-hidden="true"></span>') +
        '<span class="badge-swap-copy"><span class="badge-caption">换上</span><span class="badge-swap-name">' + (incoming ? esc(incoming.title) : '待选择') + '</span></span></div></div>';
    }
    return html + '</div></div><footer class="badge-picker-footer">' +
      (choices.length ? btn('primary badge-detail-action', 'confirmBadgePicker', state.badgeManagerSaving ? '正在保存…' : confirmLabel, null, busy || !picked) : '') +
      '</footer></section></div>';
  }
  var collectionOrigin = null, collectionSequence = 0;
  function openPlayerCollection() {
    const card = state.playerCard;
    if (!card?.ownedBadgeCount) return;
    const scope = card.scope === 'leaderboard' ? 'leaderboard' : state.room?.code;
    if (!badgePresentation.playerCollectionPath(scope, card.id)) return;
    collectionOrigin = { hash: location.hash || currentRoute, id: card.id, seat: card.seat, month: state.monthlyMonth };
    return navigate('player-badges', scope + '/' + card.id);
  }
  async function loadPlayerCollection(route) {
    const sequence = ++collectionSequence, activeRoute = routeSequence;
    const active = () => sequence === collectionSequence && activeRoute === routeSequence && foreground;
    setState({ playerCollection: null, collectionError: '', selectedBadgeId: '' });
    try {
      const value = await request(route.path);
      if (active()) setState({ playerCollection: badgePresentation.presentPlayerCollection(value) });
    } catch (error) {
      if (active()) setState({ collectionError: error.message || '徽章读取失败，请重试' });
    }
  }
  function viewPlayerCollection() {
    const c = state.playerCollection;
    const header = '<header class="badge-web-header"><button type="button" class="badge-web-back" data-action="backPlayerCollection" aria-label="返回">‹</button><h1 tabindex="-1" data-page-heading>玩家徽章</h1><span></span></header>';
    let body;
    if (state.collectionError) body = '<div role="alert">' + esc(state.collectionError) + btn('text-button','retryPlayerCollection','重试') + '</div>';
    else if (!c) body = '<p role="status">正在读取徽章…</p>';
    else {
      const avatar = c.avatarUrl ? '<img src="' + esc(c.avatarUrl) + '" alt="" data-collection-avatar>' : esc(c.initial);
      body = '<div class="owned-summary"><span class="owned-avatar">'+ avatar +'</span><div class="owned-name"><div>'+esc(c.name)+'的徽章</div><span>'+(c.limited?'已公开的徽章':'已拥有的徽章')+'</span></div><div class="owned-count"><span>'+c.count+'</span> 枚</div></div>';
      for (const group of c.groups) {
        body += '<section><h2 class="owned-heading"><span>'+group.title+'</span><span>'+group.items.length+' 枚</span></h2><div class="owned-grid">' +
          group.items.map(b => '<button type="button" class="owned-row" data-action="showCollectionBadge" data-id="'+esc(b.id)+'" aria-haspopup="dialog" aria-label="查看'+esc(b.title)+'的徽章详情">'+badgeArt(b)+'<div>'+esc(b.title)+'<span class="'+(b.equipped?'worn':'')+'">'+esc(b.label)+'</span></div></button>').join('')+'</div></section>';
      }
      if (!c.count) body += '<p class="muted">'+(c.limited?'暂无公开的徽章':'暂无已拥有的徽章')+'</p>';
    }
    const selected = state.selectedBadgeId && c?.groups.flatMap(group => group.items).find(b => b.id === state.selectedBadgeId);
    return '<div class="badge-page"' + (selected ? ' inert' : '') + '>'+header+'<div class="owned-page">'+body+'</div></div>' +
      (selected ? viewBadgeDetail(null, selected) : '');
  }
  function viewPlayerBadges(card) {
    const { badges = [], ownedBadgeCount } = card;
    if (!badges.length && !ownedBadgeCount) return '';
    const icons = badges.slice(0, 3).map(badge => '<button type="button" class="player-badge-button" data-action="showPlayerCardBadge" data-id="' + esc(badge.id) + '" aria-label="查看' + esc(badge.title) + '徽章" aria-expanded="' + (state.playerCardBadge?.id === badge.id) + '">' + badgeArt(badge) + '</button>').join('');
    const countLink = ownedBadgeCount ? '<button type="button" class="player-collection-link" data-action="openPlayerCollection" aria-label="查看' + esc(card.name) + (card.badgesLimited ? '公开的' : '的全部') + ownedBadgeCount + '枚徽章">' + (card.badgesLimited ? '公开 ' : '共 ') + ownedBadgeCount + '<i class="player-collection-chevron" aria-hidden="true"></i></button>' : '';
    return '<div class="player-card-collection">' + icons + countLink + '</div>';
  }
  function viewPlayerBadgeDetail() {
    const badge = state.playerCardBadge;
    if (!badge) return '';
    return '<section class="player-badge-detail" aria-label="徽章介绍"><div class="player-badge-detail-heading">' + badgeArt(badge) + '<span>' + esc(badge.title) + '</span><button type="button" class="player-badge-detail-close" data-action="closePlayerCardBadge" aria-label="关闭徽章介绍">×</button></div><p>' + esc(badge.description) + '</p></section>';
  }
  function showPlayerCardBadge(id) {
    const badge = state.playerCard?.badges?.find(b => b.id === id);
    if (!badge) return;
    if (state.playerCardBadge?.id === id) return closePlayerCardBadge();
    setState({ playerCardBadge: badge });
    app.querySelector('.player-badge-detail-close')?.focus({ preventScroll: true });
    app.querySelector('.player-badge-detail')?.scrollIntoView({ block: 'nearest' });
  }
  function closePlayerCardBadge() {
    const id = state.playerCardBadge?.id;
    setState({ playerCardBadge: null });
    if (id) app.querySelector('[data-action="showPlayerCardBadge"][data-id="' + id + '"]')?.focus({ preventScroll: true });
  }
  function viewProfileEditor() {
    const draft = state.profileDraft, locked = state.profileSaving || !!profilePending;
    let html = viewProfileError();
    if (!draft) return html + (state.profileLoading ? '<div class="status">正在读取资料…</div>' : '');
    html += '<form class="profile-form" data-form="profile" aria-busy="' + state.profileLoading + '"><div class="avatar-editor"><div class="avatar-preview">' + avatarView(draft.avatarPreview,draft.nickname.trim(),true) + '</div><div class="nickname-editor">';
    if (state.profileEditingNickname) {
      html += '<div class="nickname-input-row"><input id="profile-nickname" name="nickname" class="input nickname-input' + (state.profileNicknameError ? ' is-invalid' : '') + '" maxlength="16" autocomplete="nickname" enterkeyhint="done" data-input="profileName" value="' + esc(draft.nickname) + '" placeholder="输入1–16个字符" aria-label="个人昵称，1至16个字符"' + (state.profileNicknameError ? ' aria-invalid="true" aria-describedby="profile-nickname-error"' : '') + (locked ? ' disabled' : '') + ' />' + btn('nickname-done','finishProfileNickname','完成',null,locked) + '</div>';
    } else {
      html += '<button type="button" class="nickname-display" data-action="editProfileNickname" aria-label="修改个人昵称，当前昵称：' + esc(draft.nickname || '新朋友') + '"' + (locked ? ' disabled' : '') + '><span class="nickname-text">' + esc(draft.nickname || '新朋友') + '</span><svg class="nickname-edit-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5 4 4M4 20l4.5-1L20 7.5a2.8 2.8 0 0 0-4-4L4.5 15Z"/></svg></button>';
    }
    if (state.profileNicknameError) html += '<div id="profile-nickname-error" class="nickname-error" role="alert">' + esc(state.profileNicknameError) + '</div>';
    html += '</div></div>';
    const selected = profilePreset(draft.avatarPreview)?.id;
    const style = draft.avatarStyle || 'classic';
    const visibleAvatars = builtinAvatars.filter(item => item.style === style);
    html += '<section class="avatar-library" aria-labelledby="avatar-library-title"><h2 id="avatar-library-title" class="field-title">选择头像</h2><div class="avatar-styles" role="group" aria-label="头像风格">' + avatarStyles.map(item => '<button type="button" class="avatar-style' + (style === item.id ? ' is-active' : '') + '" data-action="chooseProfileAvatarStyle" data-style="' + esc(item.id) + '" aria-label="' + esc(item.label + '，' + item.count + '款头像') + '" aria-pressed="' + (style === item.id) + '"' + (locked ? ' disabled' : '') + '>' + esc(item.shortLabel) + '</button>').join('') + '</div><div class="avatar-grid">' + visibleAvatars.map(item => {
      const chosen = selected === item.id;
      return '<button type="button" class="avatar-option' + (chosen ? ' is-selected' : '') + '" data-action="chooseBuiltinProfileAvatar" data-id="' + esc(item.id) + '" aria-label="' + esc(item.label + (chosen ? '，已选择' : '')) + '" aria-pressed="' + chosen + '"' + (locked ? ' disabled' : '') + '><img class="avatar-option-image" src="' + esc(item.path) + '" width="52" height="52" loading="lazy" alt="" />' + (chosen ? '<span class="avatar-option-selected" aria-hidden="true">✓</span>' : '') + '</button>';
    }).join('') + '</div></section>';
    html += '<div class="profile-save-bar"><div class="profile-save-content">' + (profilePending && !state.profileSaving ? '<div class="profile-save-hint small muted">保存结果尚未确认，请重试保存。</div>' : '') + btn('primary profile-save','saveProfile',state.profileSaving ? '正在保存…' : profilePending ? '重试保存' : state.profileLoading ? '正在同步…' : '保存资料',null,state.profileSaving || state.profileLoading || state.profileConflict) + '</div></div></form>';
    return html;
  }
  function viewProfileHeader() {
    return '<header class="profile-navigation"><div class="profile-navigation-content"><button type="button" class="profile-back" data-action="navigate" data-page="me" aria-label="返回我的"' + (state.profileSaving ? ' disabled' : '') + '>‹</button><h1 class="profile-title" tabindex="-1" data-page-heading>编辑资料</h1></div></header>';
  }
  const rankGroups = [['points','积分'],['games','局数'],['overall','胜率'],['fun','趣味']];
  const rankMetrics = [['points','积分'],['games','局数'],['overall','总胜率'],['good','好人胜率'],['evil','坏人胜率']];
  var rankPicker, rankPickerDetailHash = '';
  var rankSequence = 0, rankFailedSelection = null, rankVisibilityPending = null, rankVisibilityTarget = false;
  async function loadLeaderboard(more = false, selection = {}) {
    if (more && (state.rankLoading || state.rankMoreLoading || !state.rankBoard?.hasMore)) return;
    closePlayerCard(false);
    const sequence = ++rankSequence, route = routeSequence;
    let metric = selection.rankMetric || state.rankMetric;
    const board = state.rankBoard;
    let period = rankPresentation.normalizePeriod(metric, selection.rankPeriod || state.rankPeriod);
    const countOnly = rankPresentation.isCountOnly(metric, state.rankFunMetrics);
    const funMode = countOnly ? "all" : selection.rankFunMode || state.rankFunMode, funSort = countOnly ? "count" : selection.rankFunSort || state.rankFunSort, funRole = countOnly ? "" : selection.rankFunRole ?? state.rankFunRole;
    let append = more, pointsUnavailable = false, funUnavailable = false;
    rankFailedSelection = null;
    setState({ ...selection, rankPeriod: period, rankRulesExpanded: false, rankMetricsExpanded: false, rankLoading: !more, rankMoreLoading: more, rankError: '', rankMoreError: more, rankNotice: '' });
    try {
      await login();
      let result;
      try { result = await request('/api/leaderboard?metric=' + metric + '&period=' + period + (metric.startsWith('fun_') ? '&mode=' + funMode + '&sort=' + funSort + (funRole ? '&role=' + funRole : '') : '') + (more ? '&offset=' + board.nextOffset + '&version=' + board.version : '')); }
      catch (e) {
        if (metric !== 'points' && !metric.startsWith('fun_') || e.status !== 400 || !/^排行榜参数无效/.test(e.message)) throw e;
        if (sequence !== rankSequence || route !== routeSequence) return;
        pointsUnavailable = metric === 'points'; funUnavailable = metric.startsWith('fun_');
        metric = 'games'; append = false;
        period = rankPresentation.normalizePeriod(metric, period);
        result = await request('/api/leaderboard?metric=games&period=' + period);
      }
      if (sequence !== rankSequence || route !== routeSequence) return;
      if (append) result.rows = board.rows.concat(result.rows);
      const rankPointsAvailable = Array.isArray(result.availableMetrics) ? result.availableMetrics.includes('points') : !pointsUnavailable && state.rankPointsAvailable;
      setState({ rankMetric: result.metric, rankFunMetrics: funUnavailable ? [] : rankPresentation.funOptions(result.availableFunMetrics, {includeFinal:true}), rankFunMode: result.mode || funMode, rankFunSort: result.sort || funSort, rankFunRole: result.role || '', rankPointsAvailable, rankPeriod: result.period, rankBoard: result, serverConnected: true, rankLoading: false, rankMoreLoading: false,
        rankNotice: funUnavailable ? '当前服务尚未开放趣味榜，已显示局数榜。' : rankPointsAvailable ? '' : pointsUnavailable ? '当前服务尚未开放积分榜，已显示局数榜。' : '当前服务尚未开放积分榜。',
        ...(!rankVisibilityPending ? { rankVisible: !['hidden','unsupported'].includes(result.me.status) } : {}) });
    } catch (e) {
      if (sequence !== rankSequence || route !== routeSequence) return;
      if (append && e.status === 409) {
        await loadLeaderboard();
        if (sequence + 1 === rankSequence && route === routeSequence && !state.rankError)
          setState({ rankNotice: '榜单已更新，已重新加载。' });
      } else {
        rankFailedSelection = { rankMetric: metric, rankPeriod: period, rankFunMode: funMode, rankFunSort: funSort, rankFunRole: funRole };
        setState({ rankError: e.message, rankLoading: false, rankMoreLoading: false, rankMoreError: append,
          ...(pointsUnavailable ? { rankPointsAvailable: false, rankNotice: '当前服务尚未开放积分榜。' } : {}),
          ...(!more && board ? { rankMetric: board.metric, rankPeriod: board.period, rankFunMode: board.mode || funMode, rankFunSort: board.sort || funSort, rankFunRole: board.role || '' } : {}) });
      }
    }
  }
  async function changeRankVisibility(visible) {
    if (state.rankVisibilitySaving || !state.rankBoard || state.rankBoard.me.status === 'unsupported') return;
    const route = routeSequence;
    rankVisibilityTarget = rankVisibilityPending ? rankVisibilityPending.data.leaderboardVisible : visible;
    rankVisibilityPending ||= { id: requestId(), data: { leaderboardVisible: rankVisibilityTarget } };
    setState({ rankVisible: rankVisibilityTarget, rankVisibilitySaving: true, rankVisibilityError: '' });
    try {
      await request('/api/me/leaderboard-visibility', 'POST', rankVisibilityPending.data, rankVisibilityPending.id);
      rankVisibilityPending = null;
      if (route === routeSequence) await loadLeaderboard();
    } catch (e) {
      if (e.status && e.status < 500 && ![401,429].includes(e.status)) rankVisibilityPending = null;
      if (route === routeSequence) setState({ rankVisible: !['hidden','unsupported'].includes(state.rankBoard.me.status), rankVisibilityError: e.message, rankMineExpanded: true });
    } finally { setState({ rankVisibilitySaving: false }); }
  }
  function toggleRankSheet(key, opener) {
    closePlayerCard(false);
    const open = !state[key];
    setState({rankMineExpanded:false,rankRulesExpanded:false,rankMetricsExpanded:false,[key]:open});
    app.querySelector(open ? '.rank-sheet button' : opener)?.focus({preventScroll:true});
  }
  function rankAvatar(row) {
    return row.avatarUrl && !row.avatarFailed ? '<img class="rank-avatar" src="' + esc(row.avatarUrl) + '" alt="" data-rank-avatar-id="' + esc(row.publicId) + '" />' : '<span class="rank-avatar rank-avatar-fallback" aria-hidden="true">' + esc(Array.from(row.nickname || '友')[0]) + '</span>';
  }
  function rankSheetStart(kind, title, action, label = title) {
    const close = kind === 'rank-details-dialog' || kind === 'rank-rules-sheet' ? '<button type="button" class="rank-sheet-close ' + (kind === 'rank-details-dialog' ? 'rank-details-close' : 'rank-rules-close') + '" data-action="' + action + '" aria-label="关闭' + title + '"><span class="rank-close-icon" aria-hidden="true"></span></button>' : btn('rank-sheet-close', action, '关闭');
    return '<div class="dialog-backdrop rank-sheet-backdrop" data-rank-dismiss="' + action + '"><section class="rank-sheet ' + kind + '" role="dialog" aria-modal="true" aria-label="' + label + '"><div class="rank-sheet-handle" aria-hidden="true"></div><div class="rank-sheet-header"><h2 class="rank-sheet-title">' + title + '</h2>' + close + '</div>';
  }
  function viewRankMetricSheet() {
    const v = state.rankPickerView, pending = v.pendingFunOption, badgeMode = v.pickerMode === 'badges';
    function choices(items, active, action, cls = 'rank-picker-category') {
      return items.map(({ id, label }) => `<button type="button" class="${cls} ${id === active ? 'selected' : ''}" data-action="${action}" data-value="${id}" aria-pressed="${id === active}">${label}</button>`).join('');
    }
    const rows = v.filteredFunOptions.map(item => {
      const selected = item.key === v.pendingFunMetric;
      return `<button type="button" class="fun-metric-option ${selected ? 'selected' : ''}" data-action="funRankPreview" data-value="${esc(item.key)}" aria-label="${esc(item.accessibilityLabel)}" aria-pressed="${selected}">
        ${item.imageUrl ? '<img class="rank-picker-art" src="' + esc(item.imageUrl) + '" alt="" loading="lazy">' : ''}
        <span class="fun-option-copy"><span class="fun-option-heading"><span class="fun-option-title">${esc(item.title)}</span>${item.roleLabel ? '<span class="fun-identity">' + esc(item.roleLabel) + '</span>' : ''}</span>
        <span class="fun-option-label">${esc(item.conditionLabel || item.label)}</span></span><span class="fun-option-radio" aria-hidden="true">${selected ? '<span class="fun-option-check"></span>' : ''}</span></button>`;
    }).join('');
    const message = v.pickerLoading ? '正在读取徽章…' : v.pickerError || (badgeMode ? '没有找到匹配的徽章' : '没有找到匹配的趣味指标');
    return `<div class="dialog-backdrop rank-sheet-backdrop" data-rank-dismiss="rankToggleMetrics"><section class="rank-sheet rank-metrics-sheet" role="dialog" aria-modal="true" aria-label="选择趣味指标或徽章">
      <div class="rank-sheet-handle" aria-hidden="true"></div><div class="rank-sheet-header">
      <div class="rank-picker-modes" role="group" aria-label="查询模式">${choices(v.pickerModes, v.pickerMode, 'rankPickerMode', 'rank-picker-mode')}</div>${btn('rank-sheet-close', 'rankToggleMetrics', '关闭')}</div>
      <label class="rank-picker-search"><img class="rank-picker-search-icon" src="/assets/board-search.svg" alt=""><input class="rank-picker-input" type="search" maxlength="100" data-input="rankPickerSearch" placeholder="${v.pickerPlaceholder}" aria-label="${v.pickerPlaceholder}" value="${esc(v.pickerQuery)}"></label>
      <div class="fun-categories" role="group" aria-label="分类">${choices(v.funCategories, v.funCategory, 'funRankCategory')}</div>
      <div class="fun-options-count" role="status">${v.pickerLoading || v.pickerError ? '' : v.pickerCount}</div>
      <div class="fun-metric-options">${rows || '<div class="small muted rank-category-empty" role="status">' + esc(message) + (v.pickerError ? btn('secondary', 'rankPickerRetry', '重试') : '') + '</div>'}</div>
      <div class="fun-scroll-hint"><span data-fun-scroll-hint hidden>下滑查看更多</span></div><div class="rank-sheet-footer">
      ${pending ? '<div class="rank-sheet-note">已选　<strong class="rank-picker-selected">' + esc(pending.title) + '</strong>' + (pending.roleLabel ? ' · ' + esc(pending.roleLabel) + (badgeMode ? '徽章' : '') : '') + '</div>' : ''}
      ${btn('rank-confirm','funRankConfirm',v.pickerAction,null,!pending || state.rankLoading)}</div></section></div>`;
  }
  function updateFunOptionsScrollHint() {
    const list = app.querySelector('.fun-metric-options'), hint = app.querySelector('[data-fun-scroll-hint]');
    if (!list || !hint) return;
    hint.hidden = list.scrollHeight - list.scrollTop - list.clientHeight <= 2;
    if (!list.funScrollBound) {
      list.addEventListener('scroll', updateFunOptionsScrollHint, {passive:true});
      list.funScrollBound = true;
    }
  }
  function viewRankRulesSheet(board) {
    let html = rankSheetStart('rank-rules-sheet', '榜单规则', 'rankToggleRules');
    html += '<div class="rank-rules-scope"><div class="rank-rules-metric">' + esc(board.valueHeading) + ' · ' + esc(board.periodLabel) + '</div><span class="rank-rules-timezone">北京时间</span></div><div class="rank-rules-body"><div class="rank-rules-period"><img class="rank-rules-calendar" src="/assets/record-calendar.svg" alt="" /><div class="rank-rules-period-copy"><div class="rank-rules-period-title">' + esc(board.ruleSummary.title) + '</div>' + board.ruleSummary.lines.map(line => '<div class="rank-rules-period-line">' + esc(line) + '</div>').join('') + '</div></div>';
    html += board.ruleSections.map(section => '<section class="rank-rule-section"><div class="rank-rule-heading"><span class="rank-rule-number" aria-hidden="true">' + section.number + '</span><h3 class="rank-rule-title">' + esc(section.title) + '</h3></div>' + (section.main.length ? '<div class="rank-rule-main">' + section.main.map(part => '<span' + (part.emphasis ? ' class="rank-rule-emphasis"' : '') + '>' + esc(part.text) + '</span>').join('') + '</div>' : '') + section.lines.map(line => '<div class="rank-rule-line">' + esc(line) + '</div>').join('') + (section.note ? '<div class="rank-rule-note"><img src="/assets/record-info.svg" alt="" /><span>' + esc(section.note) + '</span></div>' : '') + '</section>').join('');
    return html + '</div><div class="rank-rules-footer">' + btn('rank-confirm', 'rankToggleRules', '我知道了') + '</div></section></div>';
  }
  function viewLeaderboard() {
    const board = rankPresentation.presentBoard(state.rankBoard), metric = state.rankMetric;
    const locked = state.rankLoading || state.rankMoreLoading || state.rankVisibilitySaving;
    const overlay = state.rankMineExpanded || state.rankRulesExpanded || state.rankMetricsExpanded;
    let html = personalTitle('排行榜', '') + '<section class="leaderboard-page' + (board?.fun ? ' fun-leaderboard' : '') + '" aria-label="排行榜"><div class="rank-workspace"' + (overlay ? ' inert' : '') + '>';
    const periods = rankPresentation.periodsFor(metric).map(id => [id, rankPresentation.periodLabels[id]]);
    html += '<div class="rank-toolbar"><div class="rank-period" role="group" aria-label="统计周期">' + periods.map(item => '<button type="button" class="' + (state.rankPeriod === item[0] ? 'selected' : '') + '" data-action="rankPeriod" data-value="' + item[0] + '" aria-pressed="' + (state.rankPeriod === item[0]) + '">' + item[1] + '</button>').join('') + '</div><div class="rank-tools"><button type="button" class="rank-tool rank-rules-tool" data-action="rankToggleRules" aria-expanded="' + !!state.rankRulesExpanded + '" aria-label="榜单规则"' + (!board ? ' disabled' : '') + '><img class="rank-tool-icon" src="/assets/home-help.svg" alt="" /></button>' + btn('rank-tool','rankRefresh','刷新',null,locked) + '</div></div>';
    html += '<div class="rank-metrics" role="group" aria-label="排行指标">' + rankGroups.map(item => {
      const selected = metric === item[0] || item[0] === 'fun' && metric.startsWith('fun_') || item[0] === 'overall' && ['overall','good','evil'].includes(metric);
      return '<button type="button" class="rank-metric ' + item[0] + (selected ? ' selected' : '') + '" data-action="rankMetric" data-value="' + item[0] + '" aria-pressed="' + selected + '"' + (item[0] === 'points' && !state.rankPointsAvailable || item[0] === 'fun' && !state.rankFunMetrics.length ? ' disabled' : '') + '><span class="rank-metric-label">' + item[1] + '<span class="rank-metric-indicator" aria-hidden="true"></span></span></button>';
    }).join('') + '</div>';
    if (['overall','good','evil'].includes(metric)) html += '<div class="rank-rates" role="group" aria-label="胜率阵营">' + rankMetrics.filter(item => ['overall','good','evil'].includes(item[0])).map(item => '<button type="button" class="' + (metric === item[0] ? 'selected' : '') + '" data-action="rankMetric" data-value="' + item[0] + '" aria-pressed="' + (metric === item[0]) + '">' + item[1] + '</button>').join('') + '</div>';
    if (board?.eligibilityLabel && metric === board.metric) html += '<div class="small muted">' + esc(board.eligibilityLabel) + '</div>';
    if (metric.startsWith('fun_')) html += viewFunRankFilters(board);
    if (state.rankLoading && !board) html += '<div class="rank-share-status small muted" role="status">正在读取榜单…</div>';
    if (state.rankNotice) html += '<div role="status" class="rank-notice small muted">' + esc(state.rankNotice) + '</div>';
    if (state.rankError) html += '<div class="inline-error" role="alert">' + esc(state.rankError) + btn('secondary','rankRetry','重试',null,locked) + '</div>';
    if (!board) return html + '</div></section>';
    const value = row => esc(row.value) + '<span class="rank-unit">' + esc(row.unit) + '</span>';
    if (board.dateLabel) html += '<div class="rank-date">' + esc(board.dateLabel) + ' · 单日积分 · 次日早上 6 点换日</div>';
    html += '<div aria-live="polite" aria-atomic="true" class="sr-only">' + (board.dateLabel ? esc(board.dateLabel) + '，' : '') + esc(board.valueHeading) + '，' + (board.eligibleCount ?? board.rows.length) + '人上榜</div><div class="rank-list-heading"><span>排名 / 玩家</span><span>' + esc(board.valueHeading) + '</span></div>';
    if (board.rows.length) {
      html += '<ol class="rank-list" aria-label="榜单玩家">' + board.rows.map(row => '<li id="rank-' + esc(row.publicId) + '"><button type="button" class="rank-row' + (row.isSelf ? ' is-self' : '') + '" data-action="rankPlayerCard" data-id="' + esc(row.publicId) + '" aria-label="' + esc((row.tied ? '并列' : '') + '第' + row.rank + '名，' + row.nickname + '，' + row.value + row.unit + '，查看玩家战绩') + '"' + (locked ? ' disabled' : '') + '><span class="rank-number rank-place-' + row.rank + '" aria-hidden="true">' + (row.rank === 1 ? '<svg class="rank-crown" viewBox="0 0 32 24"><path d="M4 18 2 5l8 5 6-9 6 9 8-5-2 13ZM5 21h22v3H5z" fill="currentColor"/></svg>' : '') + '<span>' + row.rank + '</span>' + (row.tied ? '<span class="rank-tie">并列</span>' : '') + '</span>' + rankAvatar(row) + '<span class="rank-identity"><span class="rank-name"><span class="rank-nickname">' + esc(row.nickname) + '</span>' + (row.isSelf ? '<span class="rank-self-label">我</span>' : '') + '</span><span class="rank-secondary">' + esc(row.secondaryLabel) + '</span></span><span class="rank-value' + (row.valueCompact ? ' is-compact' : '') + '">' + value(row) + '</span></button></li>').join('') + '</ol>';
    } else html += '<div class="rank-empty"><div class="rank-empty-title">' + esc(board.emptyTitle) + '</div><p class="small muted">' + esc(board.emptyHint) + '</p></div>';
    if (board.hasMore) html += btn('rank-more','rankMore',state.rankMoreLoading ? '正在加载…' : '加载更多',null,locked);
    else if (board.rows.length && !state.rankLoading) html += '<div class="rank-list-end' + (board.eligibleCount === 1 ? ' is-sparse' : '') + '">' + (board.eligibleCount === 1 ? '当前仅 1 位玩家满足上榜条件<div class="rank-end-hint">有新的有效记录后，榜单会同步更新</div>' : esc(board.endLabel)) + '</div>';
    const me = board.me;
    html += '<aside class="rank-mine" aria-label="我的排名"><button class="rank-mine-toggle" data-action="rankToggleMine" aria-expanded="' + !!state.rankMineExpanded + '" aria-label="我的排名，详情与公开设置"><span class="rank-mine-stats"><span class="rank-mine-brief"><span class="rank-mine-label">我的排名</span><span class="rank-mine-place">' + esc(me.placeLabel) + '</span></span><span class="rank-mine-brief"><span class="rank-mine-label">' + esc(board.valueHeading) + '</span><span class="rank-mine-value">' + value(me) + '</span></span></span><span class="rank-mine-entry">我的榜单<span class="rank-chevron" aria-hidden="true"></span></span></button></aside></div>';
    if (state.rankMetricsExpanded) html += viewRankMetricSheet();
    if (state.rankRulesExpanded) html += viewRankRulesSheet(board);
    if (state.rankMineExpanded) {
      html += rankSheetStart('rank-details-dialog','我的榜单','rankToggleMine','我的排名与公开设置') + '<div class="rank-details-body"><div class="rank-summary' + (me.valueCompact || me.rank > 9999 ? ' rank-summary-wide' : '') + '"><div class="rank-summary-column"><div class="rank-summary-label">我的排名</div>';
      html += me.rank ? '<div class="rank-summary-place' + (me.rank > 99 ? ' rank-summary-compact' : '') + '" aria-label="' + esc((me.tied ? '并列' : '') + '第' + me.rank + '名') + '">' + '<span class="rank-summary-unit">第</span><span class="rank-summary-number">' + esc(me.rank) + '</span><span class="rank-summary-unit">名</span></div>' + (me.tied ? '<div class="rank-summary-tied">并列</div>' : '') : '<div class="rank-summary-status">' + esc(me.placeLabel) + '</div>';
      html += '</div><div class="rank-summary-column rank-summary-metric"><div class="rank-summary-label">' + esc(board.period === 'recent' ? '单日积分' : board.metric === 'points' ? '当前积分' : board.valueHeading) + '</div><div class="rank-summary-value' + (me.valueCompact ? ' rank-summary-compact' : '') + '"><span class="rank-summary-number">' + esc(me.value) + '</span><span class="rank-summary-unit">' + esc(me.unit) + '</span></div></div></div>';
      if (!me.rank) html += '<div class="rank-status-label">' + esc(me.statusLabel) + '</div>';
      if (board.fun) html += '<div class="small muted fun-mine-sample">' + esc(me.sampleLabel) + (me.unknownGames ? ' · ' + me.unknownGames + ' 局未记录' : '') + '</div>';
      if (me.status !== 'unsupported') {
        html += '<div class="rank-display-settings"><label class="rank-visibility"><span class="rank-visibility-copy"><span class="rank-visibility-title">' + (state.rankVisibilitySaving ? '正在保存…' : '在排行榜公开展示') + '</span><span class="rank-visibility-hint">仅影响榜单展示，战绩仍可查看</span></span><input type="checkbox" role="switch" aria-label="在排行榜公开展示" data-change="rankVisibility"' + (state.rankVisible ? ' checked' : '') + (state.rankVisibilitySaving ? ' disabled' : '') + ' /></label>';
        if (state.rankVisibilityError) html += '<div class="rank-visibility-error" role="alert">' + esc(state.rankVisibilityError) + btn('text-button','rankVisibilityRetry','重试',null,state.rankVisibilitySaving) + '</div>';
        html += '</div>';
      }
      html += '</div></section></div>';
    }
    return html + '</section>';
  }
  async function renderMonthlyPoster(report) {
    const card = monthlyCard.cardFromReport(report);
    const images = new Map(await Promise.all(monthlyCard.imagePaths(card).map(path => new Promise(resolve => {
      const image = new Image(), done = value => { clearTimeout(timer); image.onload = image.onerror = null; resolve([path, value]); };
      const timer = setTimeout(() => done(null), 3000);
      image.onload = () => done(image.width && image.height ? image : null);
      image.onerror = () => done(null);
      image.src = path;
    }))));
    const canvas = document.createElement('canvas');
    const { width, height, scale } = monthlyCard.renderDimensions(card);
    Object.assign(canvas, { width, height });
    const context = canvas.getContext('2d');
    context.save();
    try { if (scale !== 1) context.scale(scale, scale); monthlyCard.drawCard(context, card, images); }
    finally { context.restore(); }
    const src = canvas.toDataURL('image/png');
    if (!src.startsWith('data:image/png')) throw new Error('图片生成失败，请重试。');
    return { src, width, height, asOf: card.asOf, description: monthlyCard.describe(card), targets: monthlyCard.playerTargets(card, report) };
  }
  async function loadMonthlyReport(month = state.monthlyMonth || monthlyPresentation.monthAt(), forShare = false) {
    const sequence = ++monthlySequence, route = routeSequence;
    const active = () => sequence === monthlySequence && route === routeSequence && state.page === 'monthly' && foreground;
    const previous = state.monthlyReport?.month === month ? state.monthlyReport : null;
    setState({ monthlyMonth: month, monthlyRoster: null, monthlyLoading: true, monthlyError: '', ...(previous ? {} : { monthlyReport: null, monthlyPoster: null }) });
    try {
      const response = await request('/api/monthly-report?month=' + encodeURIComponent(month));
      if (!active()) return;
      const report = monthlyPresentation.presentReport(response);
      let poster = null;
      if (report.canShare) {
        if (state.monthlyPoster && previous?.version === report.version && (forShare || state.monthlyPoster.asOf === report.asOfLabel)) {
          poster = state.monthlyPoster;
        } else {
          setState({ monthlyReport: report, monthlyPoster: null });
          poster = await renderMonthlyPoster(report);
        }
      }
      if (!active()) return;
      setState({ monthlyReport: report, monthlyPoster: poster, monthlyLoading: false });
      return poster;
    } catch (error) {
      if (active()) setState({ monthlyLoading: false, monthlyError: error.status === 404 ? '当前服务尚未开放月度战报，请更新服务端后重试。' : error.message,
        ...(error.status && error.status < 500 && error.status !== 429 ? { monthlyReport: null, monthlyPoster: null } : {}) });
    }
  }
  function openMonthlyRoster(el) {
    if (!state.monthlyPoster || state.monthlyLoading || state.monthlyError || !foreground) return;
    const { board, rank } = el.dataset;
    const roster = monthlyCard.rosterFor(state.monthlyReport, board, rank);
    if (!roster) return;
    setState({ monthlyRoster: { ...roster, board, rank } });
    app.querySelector('.monthly-roster-close')?.focus({ preventScroll: true });
  }
  function closeMonthlyRoster() {
    const roster = state.monthlyRoster;
    if (!roster) return;
    setState({ monthlyRoster: null });
    Array.from(app.querySelectorAll('[data-action="monthlyRoster"]')).find(el =>
      el.dataset.board === roster.board && el.dataset.rank === roster.rank)?.focus({ preventScroll: true });
  }
  function viewMonthlyRoster(roster) {
    const members = roster.members.map(row => '<button type="button" class="monthly-roster-person" data-action="monthlyPlayer" data-id="' + esc(row.publicId) + '" aria-label="查看' + esc(row.name) + '的战绩"><span class="monthly-roster-avatar">' +
      (row.avatar ? '<img class="monthly-roster-image" loading="lazy" src="' + esc(row.avatar) + '" alt="">' : '') + '</span><span>' + esc(row.name) +
      (row.sample ? '<small class="monthly-roster-sample">' + esc(row.sample) + '</small>' : '') + '</span></button>').join('');
    return '<div class="monthly-roster-backdrop" data-rank-dismiss="monthlyRosterClose"><section class="monthly-roster-sheet" role="dialog" aria-modal="true" aria-label="' + esc(roster.title + '，' + roster.place) + '">' +
      '<div class="monthly-roster-grip" aria-hidden="true"></div><button type="button" class="monthly-roster-close" data-action="monthlyRosterClose" aria-label="关闭名单">×</button>' +
      '<div class="monthly-roster-title">' + esc(roster.title) + '</div><div class="monthly-roster-heading"><span class="monthly-roster-place">' + esc(roster.place) + '</span>' + esc(roster.result) +
      '</div><div class="monthly-roster-total">' + roster.members.length + ' 位玩家</div><div class="monthly-roster-scroll"><div class="monthly-roster-grid">' + members + '</div></div></section></div>';
  }
  function monthlyRoleIndex(report) {
    const titles = report?.pendingTitles || [], others = report?.pendingAppearances;
    if (!titles.length && !others) return '';
    let html = '<section class="monthly-role-index"><h2 class="monthly-role-index-title">待达成角色称号</h2>';
    if (titles.length) html += '<div class="monthly-role-grid">' + titles.map(t =>
      '<div class="monthly-role-entry"><span class="monthly-role-label">' + esc(t.role) + '</span><div class="monthly-role-name">' +
      esc(t.title) + (t.badge ? '<img class="monthly-role-badge" src="' + esc(t.badge) + '" alt="">' : '') +
      '</div><span class="monthly-role-note">' + esc(t.condition) + '</span></div>').join('') + '</div>';
    if (others) html += '<div class="monthly-role-other"><div class="monthly-role-name">角色常驻王</div><span class="monthly-role-note">以下角色本月暂无公开出场记录。' + esc(others) + '</span></div>';
    return html + '</section>';
  }
  function viewMonthlyReport() {
    const report = state.monthlyReport, poster = state.monthlyPoster, month = state.monthlyMonth || monthlyPresentation.monthAt();
    let html = '<header class="monthly-web-header"><button type="button" class="monthly-web-back" data-action="navigate" data-page="me" aria-label="返回我的"><img src="/assets/chevron-left.svg" alt=""></button><h1 tabindex="-1" data-page-heading>月度战报</h1></header><section class="monthly-page">';
    if (state.monthlyError) html += '<div class="inline-error" role="alert">' + esc(state.monthlyError) + btn('secondary', 'monthlyRetry', '重试', null, state.monthlyLoading) + '</div>';
    html += '<div class="monthly-stage"><div class="monthly-tools' + (poster ? ' monthly-cover-tools' : '') + '"><label class="monthly-picker monthly-month-control">' + (poster ? '' : esc(month)) + '<span class="monthly-arrow" aria-hidden="true"></span><input type="month" aria-label="选择月报月份" value="' + esc(month) + '" max="' + monthlyPresentation.monthAt() + '" min="' + esc(report && report.firstMonth < month ? report.firstMonth : month) + '" data-change="monthlyMonth"></label>' +
      (report ? '<button type="button" class="monthly-rules-link" data-action="monthlyRules" aria-label="统计口径">' + (poster ? '<span class="monthly-info">i</span>' : '统计口径') + '</button>' : '') + '</div>';
    if (state.monthlyLoading && !poster) html += '<div class="monthly-message" role="status">正在生成月度战报…</div>';
    if (poster) {
      const targets = poster.targets.map(item => {
        const action = item.boardId ? 'data-action="monthlyRoster" data-board="' + esc(item.boardId) + '" data-rank="' + esc(item.rank) + '"' :
          'data-action="monthlyPlayer" data-id="' + esc(item.publicId) + '"';
        return '<foreignObject x="' + item.x + '%" y="' + item.y + '%" width="' + item.width + '%" height="' + item.height + '%"><button xmlns="http://www.w3.org/1999/xhtml" type="button" class="monthly-player" ' +
          action + ' aria-label="' + esc(item.label) + '">' + (item.boardId ? '<span class="monthly-count-arrow" aria-hidden="true"></span>' : '') + '</button></foreignObject>';
      }).join('');
      html += '<div class="monthly-poster"><img class="monthly-poster-image" src="' + poster.src + '" width="' + poster.width + '" height="' + poster.height + '" alt="' + esc(poster.description) + '"><svg class="monthly-targets" xmlns="http://www.w3.org/2000/svg" aria-label="查看上榜玩家战绩">' + targets + '</svg></div>';
      html += monthlyRoleIndex(report);
      html += '<div class="monthly-share-bar">' + btn('monthly-share', 'monthlyShare', '生成分享图', null, !!(state.monthlyLoading || state.monthlyError)) + '</div>';
    } else if (report && !report.canShare && !state.monthlyLoading && !state.monthlyError) html += '<div class="monthly-message">这个月还没有有效对局</div>';
    html += '</div></section>';
    return state.monthlyRoster ? '<div inert>' + html + '</div>' + viewMonthlyRoster(state.monthlyRoster) : html;
  }
  async function shareMonthlyReport() {
    if (!state.monthlyPoster || state.monthlyLoading || state.monthlyError) return;
    const month = state.monthlyMonth;
    const poster = await loadMonthlyReport(month, true);
    if (!poster || poster !== state.monthlyPoster || state.page !== 'monthly' || !foreground) return;
    const link = document.createElement('a');
    link.href = poster.src;
    link.download = '桌边助手-月度战报-' + month + '.png';
    document.body.appendChild(link); link.click(); link.remove();
  }
  function openMonthlyPlayer(id) {
    const row = (state.monthlyReport?.groups || []).flatMap(group => group.boards).flatMap(board => board.rows).find(row => row.publicId === id);
    if (!row || state.page !== 'monthly' || state.monthlyLoading || !foreground) return;
    if (state.monthlyRoster) closeMonthlyRoster();
    const route = routeSequence, sequence = monthlySequence;
    return loadPlayerCard({ scope: 'leaderboard', id, name: row.nickname, avatarUrl: row.avatarUrl || '', initial: row.initial }, '/api/leaderboard/players/' + encodeURIComponent(id) + '/stats', () => route === routeSequence && sequence === monthlySequence && state.page === 'monthly');
  }
  function viewHelp() {
    return (state.helpFromLobby ? btn('text-button page-back', 'navigate', '‹ 返回对局', { page: 'lobby' }) : '') + personalTitle('帮助与规则', '', !state.helpFromLobby) + '<div class="personal-section"><h2 class="page-subtitle">从一张牌桌开始</h2><p>在「对局」创建房间，或输入朋友分享的6位房间码。全员入座并准备后，由房主开始发牌。</p><h2 class="page-subtitle">秘密只给自己看</h2><p>主动查看身份与视野；离开牌桌或切到后台后会遮盖。返回对局列表不会退出座位。</p><h2 class="page-subtitle">跟随现场节奏</h2><p>房主按需发起投票、任务和技能。操作收齐后自动结算，板子具体玩法可在创建页或牌桌的配置说明中查看。</p><h2 class="page-subtitle">记下每一局</h2><p>结束时由房主登记胜方。终止局和未登记胜负的局不计入胜率；陪测完成并登记胜负的对局正常计入；战绩按最终阵营归属。重开或解散牌桌不会删除已归档的战绩。</p><h2 class="page-subtitle">趣味记录与荣誉榜</h2><p>从「我的」进入趣味记录，点次数可回查对应对局。关闭积分也会记录；结束时请房主登记实际原因和刺杀目标，场上没有刺客时还需登记实际带刀人。好人挡刀会记录次数及成功率，比例按终局面对最终非空刀的有效机会计算。缺失过程保留未知。趣味排行跨板子汇总，可切换三炸车、被刺、歪刀、刀客刀中友方和骑士决斗友方等指标；次数与比例均可排名，反向指标的比例显示发生率；比例榜有有效机会即可参与，沿用公开展示开关。</p></div>' + viewScoreRules();
  }

  // ===== modal / toast =====
  var toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove("show");
    }, 1600);
  }
  let closeFunInfo = null;
  function showFunRecord(record) {
    if (!modal.hidden) return Promise.resolve(false);
    const host=document.getElementById('modal-fun-record'),box=modal.querySelector('.error-dialog');
    const info=record.info,opener=document.activeElement,overflow=document.body.style?.overflow;
    host.innerHTML='<button type="button" class="fun-info-close" aria-label="关闭记录说明">×</button><header class="fun-info-hero"><div class="fun-info-category">'+esc(info.category)+'</div><img class="fun-info-icon" src="'+esc(record.contextIcon)+'" alt="" /><div class="fun-info-title" id="fun-info-title">'+esc(record.title)+'</div><div class="fun-info-count">'+esc(record.contextLabel)+' <span>'+esc(record.contextValue)+'</span></div></header><div class="fun-info-scroll" tabindex="0" aria-label="记录含义"><div class="fun-info-content"><div class="fun-info-description">'+esc(info.description)+'</div>'+(info.rules.length?'<div class="fun-info-rules">'+info.rules.map(row=>'<div class="fun-info-rule"><span class="fun-info-label">'+esc(row.label)+'</span><span>'+esc(row.value)+'</span></div>').join('')+'</div>':'')+'<div class="fun-info-identity">适用身份 · '+esc(info.identity)+'</div></div></div>';
    box.hidden=true;host.hidden=false;modal.hidden=false;
    if(document.body.style) document.body.style.overflow='hidden';
    const close=host.querySelector('.fun-info-close');close.focus();
    return new Promise(resolve=>{
      let closed=false;
      function done(){
        if(closed)return;closed=true;modal.hidden=true;host.hidden=true;box.hidden=false;host.innerHTML='';
        modal.removeEventListener('keydown',onKey);close.onclick=null;closeFunInfo=null;
        if(document.body.style)document.body.style.overflow=overflow;
        if(opener?.isConnected)opener.focus();resolve(false);
      }
      function onKey(e){
        if(e.key==='Escape'){e.preventDefault();done();}
        if(e.key==='Tab'){
          e.preventDefault();const controls=Array.from(host.querySelectorAll('button,[tabindex="0"]')),index=controls.indexOf(document.activeElement);
          controls[(index+(e.shiftKey?-1:1)+controls.length)%controls.length]?.focus();
        }
      }
      close.onclick=done;closeFunInfo=done;modal.addEventListener('keydown',onKey);
    });
  }
  function confirm(title, content, showCancel, confirmLabel, receipt, roomContext, danger = false, info = null) {
    const about = info?.variant === 'about' ? info : null;
    const deal = info?.variant === "deal-confirm" ? info.deal : null;
    const password = info?.variant === 'room-password' ? document.getElementById('modal-password') : null;
    const helpToggle = password && document.getElementById("modal-password-help-toggle");
    const helpDialog = password && document.getElementById("modal-password-help");
    if (info && !about && !password && !deal) return showFunRecord(info);
    if (!modal.hidden) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var opener = document.activeElement;
      modalTitle.textContent = title;
      const box = modal.querySelector('.error-dialog'), grantContext = document.getElementById('modal-grant-context');
      const aboutEmblem = document.getElementById('modal-about-emblem'), aboutSubtitle = document.getElementById('modal-about-subtitle'), aboutDivider = document.getElementById('modal-about-divider');
      aboutEmblem.hidden = aboutSubtitle.hidden = aboutDivider.hidden = !about;
      aboutSubtitle.textContent = about?.subtitle || '';
      if (about) box?.classList.add('is-about');
      if (deal) box?.classList.add('confirm-deal');
      const context = document.getElementById('modal-room-context');
      context.hidden = !roomContext;
      if (roomContext) {
        box?.classList.add('is-room-confirm');
        modal.classList.add('is-room-confirm-backdrop');
        document.getElementById('modal-room-code').textContent = roomContext.contextValue;
        const status = document.getElementById('modal-room-status');
        status.textContent = roomContext.contextMeta;
        status.hidden = !roomContext.contextMeta;
      }
      if (danger || roomContext?.danger) modalOk.classList.add('is-danger');
      grantContext.hidden = !receipt;
      if (receipt) {
        box?.classList.add('is-avoidance-grant');
        document.getElementById('modal-grant-amount').textContent = '+' + receipt.amount + ' 张';
        modalMessage.innerHTML = (receipt.lead ? '<div class="dialog-grant-lead">' + esc(receipt.lead) + '</div>' : '')
          + '<div class="dialog-grant-hint' + (receipt.lead ? ' has-lead' : '') + '">' + esc(content) + '</div>';
      } else if (deal) {
        modalMessage.innerHTML = '<div class="deal-board">' + esc(deal.subtitle) + '</div><div class="deal-facts">' +
          deal.facts.map(fact => '<div class="deal-fact"><span class="fact-name"><img alt="" src="/assets/' + esc(fact.icon) +
            '.svg">' + esc(fact.label) + '</span><span class="fact-state ' + (fact.enabled ? 'on">已开启' : 'off">未开启') +
            '</span></div>').join('') + '</div><div class="deal-hint">' + esc(deal.hint) + '</div>';
      } else {
        box?.classList.remove('is-avoidance-grant');
        const emphasis = roomContext?.emphasis || about?.emphasis;
        const emphasisAt = emphasis ? content.indexOf(emphasis) : -1;
        if (emphasisAt >= 0) modalMessage.innerHTML = esc(content.slice(0, emphasisAt)) + '<span class="' + (about ? 'app-about-emphasis' : 'dialog-emphasis') + '">' + esc(emphasis) + '</span>' + esc(content.slice(emphasisAt + emphasis.length));
        else modalMessage.textContent = content;
      }
      modalOk.textContent = confirmLabel || "确定";
      modalCancel.hidden = showCancel === false;
      modalCancel.textContent = deal ? "返回调整" : "取消";
      modal.hidden = false;
      if (password) {
        helpToggle.hidden = false;
        helpToggle.onclick = () => helpDialog.showModal();
        password.value = "";
        password.hidden = false;
        helpToggle.focus();
      }
      else (showCancel === false ? modalOk : modalCancel).focus();
      function onKey(event) {
        if (event.key === "Escape" && (showCancel !== false || about)) { event.preventDefault(); done(false); }
        else if (password && event.key === "Enter" && document.activeElement === password) { event.preventDefault(); done(true); }
        else if (password && event.key === "Tab") {
          event.preventDefault();
          const controls = [helpToggle, password, modalCancel, modalOk], index = controls.indexOf(document.activeElement);
          controls[(index + controls.length + (event.shiftKey ? -1 : 1)) % controls.length].focus();
        }
        else if (event.key === "Tab") { event.preventDefault(); (showCancel === false || document.activeElement === modalCancel ? modalOk : modalCancel).focus(); }
      }
      modal.addEventListener("keydown", onKey);
      function done(val) {
        if (password) {
          if (val && !password.reportValidity()) return;
          if (val) val = password.value;
          password.value = "";
          password.hidden = true;
          if (helpDialog.open) helpDialog.close();
          helpToggle.hidden = true;
          helpToggle.onclick = null;
        }
        modal.hidden = true;
        modal.removeEventListener("keydown", onKey);
        if (opener && opener.isConnected) opener.focus();
        modalOk.onclick = null; modalCancel.onclick = null;
        box?.classList.remove('is-avoidance-grant'); box?.classList.remove('is-room-confirm');
        box?.classList.remove('is-about');
        box?.classList.remove('confirm-deal');
        modalCancel.textContent = "取消";
        aboutEmblem.hidden = aboutSubtitle.hidden = aboutDivider.hidden = true;
        modal.classList.remove('is-room-confirm-backdrop'); modalOk.classList.remove('is-danger');
        context.hidden = true; grantContext.hidden = true; resolve(val);
      }
      modalOk.onclick = () => done(true); modalCancel.onclick = () => done(deal ? "adjustDeal" : false);
    });
  }
  function confirmRoomAction(kind, room) {
    const value = roomConfirmation.present(kind, room);
    return confirm(value.title, value.content, true, value.confirmText, null, value);
  }

  let grantNoticeOpen = false;
  let badgeNoticeCancel = null;
  const badgeNoticeHost = document.createElement('div');
  badgeNoticeHost.className = 'dialog-backdrop';
  badgeNoticeHost.hidden = true;
  document.body.appendChild(badgeNoticeHost);
  const badgeNotifier = window.shadowtableBadgeAwards.createNotifier({
    setTimeout, clearTimeout,
    account: () => webSessionTag || storage.get('session'),
    read: () => request('/api/me/badges/notice'),
    ack: through => request('/api/me/badges/notice', 'POST', { through }),
    canShow() {
      if (!alive || !foreground || !state.network || !modal.hidden || !badgeNoticeHost.hidden || pending || grantNoticeOpen || !['lobby','me','badges'].includes(state.page)) return false;
      return !['loading','busy','error','reconnecting','profileLoading','statsLoading','badgeManagerLoading','entrySheet','invitation','roomMenu','noteRoom','monthlyReset','resetSaving','playerCard','selectedBadgeId','showBoardDetails'].some(k => state[k]);
    },
    show(value) {
      return new Promise(resolve => {
        let detail = null, closed = false;
        const previousFocus = document.activeElement;
        const renderNotice = () => {
          badgeNoticeHost.innerHTML = window.shadowtableBadgeAwardMarkup(value, esc, detail);
          badgeNoticeHost.querySelector(detail ? '[data-award-back]' : '[data-award-confirm]')?.focus({preventScroll:true});
        };
        const done = confirmed => {
          if (closed) return;
          closed = true;
          badgeNoticeHost.hidden = true;
          badgeNoticeHost.innerHTML = '';
          badgeNoticeHost.onclick = null;
          badgeNoticeHost.onkeydown = null;
          badgeNoticeCancel = null;
          app.inert = false;
          previousFocus?.focus?.({preventScroll:true});
          resolve(confirmed);
        };
        badgeNoticeCancel = () => done(false);
        badgeNoticeHost.onclick = event => {
          const button = event.target.closest('button');
          if (!button) return;
          if (button.hasAttribute('data-award-detail')) { detail = value.badges.find(b => b.id === button.dataset.awardDetail); renderNotice(); }
          else if (button.hasAttribute('data-award-back')) { detail = null; renderNotice(); }
          else if (button.hasAttribute('data-award-collection')) { done(true); navigate('badges'); }
          else if (button.hasAttribute('data-award-confirm')) done(true);
        };
        badgeNoticeHost.onkeydown = event => {
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (detail) { detail = null; renderNotice(); } else done(true); }
          if (event.key === 'Tab') {
            const buttons = [...badgeNoticeHost.querySelectorAll('button')], i = buttons.indexOf(document.activeElement);
            event.preventDefault(); buttons[(i + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
          }
        };
        app.inert = true;
        badgeNoticeHost.hidden = false;
        renderNotice();
      });
    },
  });
  const grantNotifier = avoidancePresentation.createGrantNotifier({
    setTimeout, clearTimeout,
    account: () => storage.get('session'),
    read: () => request('/api/me/cards/notice'),
    ack: through => request('/api/me/cards/notice', 'POST', { through }),
    canShow() {
      if (!alive || !foreground || !state.network || !modal.hidden || !badgeNoticeHost.hidden || pending || grantNoticeOpen || state.page !== 'table') return false;
      if (state.room?.phase !== 'lobby') return false;
      return !['loading', 'busy', 'error', 'reconnecting', 'profileLoading', 'entrySheet', 'invitation', 'roomMenu', 'noteRoom', 'monthlyReset', 'resetSaving', 'avoidanceOpen', 'actionDialog', 'actionLoading', 'identityChange', 'fairyResult', 'identityHistoryOpen', 'historyOpen', 'toolType', 'showRoomRules', 'showRoomSettings', 'showBoardDetails', 'dealtIdentityDialog', 'honorDialog', 'resultDialog', 'revealed', 'playerCard', 'statsOpen', 'showTransfer'].some(key => state[key]);
    },
    update(value) {
      const patch = {};
      if (state.profile?.avoidance && state.profile.avoidance.balance !== value.balance) patch.profile = { ...state.profile, avoidance: { ...state.profile.avoidance, balance: value.balance } };
      const card = state.room?.me?.avoidance;
      if (card && value.totalBalance != null && (card.balance !== value.balance || card.totalBalance !== value.totalBalance))
        patch.room = { ...state.room, me: { ...state.room.me, avoidance: { ...card, balance: value.balance, totalBalance: value.totalBalance } } };
      if (Object.keys(patch).length) setState(patch);
    },
    async show(value) {
      grantNoticeOpen = true;
      try { return await confirm(value.title, value.content, false, '知道了', { amount: value.amount, lead: value.lead }); }
      finally { grantNoticeOpen = false; }
    },
  });

  // ===== lifecycle helpers =====
  function buzz(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (e) {}
  }
  let nightSession;
  function mask() {
    nightSession?.stop();
    if (state.page === 'player-badges') state.selectedBadgeId = '';
    badgeNoticeCancel?.();
    if (grantNoticeOpen) modalCancel.onclick?.();
    closeRoomSwipe();
    state.historyOpen = false;
    closePlayerCard(false);
    generation++;
    actionGeneration++;
    setState({
      avoidanceOpen: false, avoidance: null, avoidanceDraft: "", avoidanceDraftName: "",
      dealtIdentityDialog: false,
      dealtIdentitySecret: null,
      identityHintVisible: false,
      fairyResult: null,
      fairyResultRevealed: false,
      identityChange: null,
      identityChangeRevealed: false,
      actionDialog: false,
      actionSecret: null,
      actionLoading: false,
      actionLabel: "",
      actionChoices: [],
      voteSkills: [],
      voteSkillIndex: 0,
      hunterModes: false,
      hunterMode: "",
      hunterChoices: [],
      actionTargets: [],
      draftChoice: "",
      draftLabel: "",
      stagedChoice: false,
      skillAction: false, skillTitle: "", skillHint: "", skillTargets: [], skillOtherChoices: [], skillBodyHeight: 0,
      skillTargetMode: "", skillTargetMeta: "", skillTargetCaption: "", skillSwordHint: "", skillConsequence: "", skillConfirmLabel: "",
      swapOptions: [],
      swapSeats: [],
      swapPlayers: [],
      revealed: false,
      secret: null,
      identityHelpExpanded: false,
      identityRoleHelpOpen: false,
      identityHistoryOpen: false,
      identityHistoryExpandedId: null,
    });
  }
  function handleError(e) {
    mask();
    if (e.status === 401 && webAccountExpired) {
      pending = null; storage.remove('pendingEntry');
      setState({ profile: null, stats: null, matches: [], memberRooms: [], error: '', hasPendingRequest: false, needsLogin: true, reconnecting: false });
      window.history.replaceState({}, '', '#/login');
      applyRoute('#/login'); return;
    }
    if (e.status === 403 && e.message === "你已被房主移出房间") {
      pending = null;
      clearRoom();
      setState({ notice: e.message, hasPendingRequest: false });
      loadRooms().catch(handleError);
      return;
    }
    if ((!e.status || e.status >= 500 || e.status === 429) && e.retryable !== false) {
      reconnectAttempts++;
      if (e.status === 429) rateLimitUntil = Date.now() + (e.retryAfterMs || 60000);
      setState({ reconnecting: true, error: "", recoverableError: false, serverConnected: false, hasPendingRequest: !!pending,
        notice: e.status === 429 && !pending ? "请求较多，冷却后会自动刷新" : "" });
      schedule(); return;
    }
    setState({ reconnecting: false });
    setState({
      error: e.message,
      serverConnected: !!e.status && e.status < 500 && e.status !== 401,
      needsLogin: e.status === 401,
      recoverableError:
        !e.status || e.status === 401 || e.status === 429 || e.status >= 500,
      hasPendingRequest: !!pending,
    });
  }
  function connectionRecovered() {
    reconnectAttempts = 0;
    if (state.reconnecting || !state.serverConnected || !state.network || state.needsLogin)
      setState({ reconnecting: false, serverConnected: true, network: true, needsLogin: false });
  }
  async function recoverConnection() {
    if (!alive || !foreground || recovering || state.busy || state.loading || state.needsLogin || !state.network) return;
    if (Date.now() < rateLimitUntil) { schedule(); return; }
    recovering = true;
    try { await retry(); } finally { recovering = false; schedule(); }
  }
  function schedule() {
    clearTimeout(timer);
    if (!foreground || !alive || (!roomCode && !state.reconnecting)) return;
    const idle = ["lobby", "ended", "terminated"].includes(state.room?.phase);
    const delay = state.reconnecting
      ? Math.min(15000, 1000 * 2 ** Math.min(4, Math.max(0, reconnectAttempts - 1))) * (.8 + Math.random() * .2)
      : state.room?.honors?.status === "open" ? 2500 : idle ? Math.min(10000, 2500 * (1 + Math.floor(unchangedPolls / 4))) : 2500;
    timer = setTimeout(async function () {
      try {
        if (state.reconnecting) await recoverConnection();
        else if (roomCode && !state.busy && !pending && !state.error && !recovering && state.network) await refresh();
      } catch (e) { handleError(e); }
      finally { schedule(); }
    }, Math.max(delay, rateLimitUntil - Date.now()));
  }
  function clearRoom() {
    state.honorDialog = false; state.honors = null;
    clearTimeout(timer);
    seatAvatarFailures.clear();
    refreshSequence++;
    mask();
    roomCode = null;
    storage.remove("roomCode");
    state.page = 'lobby'; currentRoute = '#/lobby';
    window.history.replaceState({}, '', currentRoute);
    setState({
      room: null,
      resultDialog: false, statsOpen: false, stats: null,
      toolType: "",
      toolTitle: "",
      toolDescription: "",
      toolSeats: [],
      toolPlayers: [],
      seats: [],
      seatOccupiedCount: 0,
      seatReadyCount: 0,
      history: [],
      latestResult: null,
      selected: [],
      code: "",
      error: "",
      entryMode: "join",
      entrySheet: false,
      entryError: "",
      showRoomRules: false,
      showBoardDetails: false,
      boardDetail: null,
      showRoomSettings: false,
      showTransfer: false,
      settings: null,
    });
  }

  // ===== data bootstrap =====
  function selectCapacity(capacity) {
    var availableBoards = state.boards.filter(function (b) {
      return b.available && b.counts.indexOf(capacity) !== -1;
    });
    var b =
      availableBoards.filter(function (x) {
        return x.id === state.boardId;
      })[0] || availableBoards[0];
    if (!b) return;
    setState({
      capacity: capacity,
      availableBoards: availableBoards,
      boardId: b.id,
      boardName: (b.namesByCapacity || {})[capacity] || b.name,
      boardRoleConfiguration: (b.roleConfigurations || {})[capacity] || [],
    });
  }
  function pickBoard(boardId) {
    if (state.busy) return;
    var b = state.availableBoards.filter(function (x) {
      return x.id === boardId;
    })[0];
    if (!b) return;
    setState({
      boardId: b.id,
      boardName: (b.namesByCapacity || {})[state.capacity] || b.name,
      boardRoleConfiguration:
        (b.roleConfigurations || {})[state.capacity] || [],
    });
  }
function roomListItems(rooms) {
  return rooms.map(r => {
    const time = roomList.activity(r) ? new Date(roomList.activity(r)) : null;
    return { ...r,
      statusLabel: ({ lobby: "待开局", playing: "进行中", ended: "已结束", unavailable: "已失效" })[r.status] || r.phaseName || "待开局",
      peopleLabel: r.status === "lobby" ? `${r.occupied || 0}/${r.capacity} 人已入座` : `${r.capacity} 人`,
      relationLabel: r.available === false ? r.phaseName : `${r.isHost ? "我是房主" : r.relation === "旁观者" ? "旁观者" : "玩家"}${r.seat != null ? " · 我在" + r.seat + "号" : ""}`,
      compactRelation: r.available === false ? r.phaseName : [r.isHost ? "我是房主" : r.hostName ? "房主：" + r.hostName : "", r.seat != null ? (r.isHost ? "" : "我在") + r.seat + "号" : r.relation === "旁观者" ? "旁观者" : "未入座"].filter(Boolean).join(" · "),
      entryLabel: r.available === false ? "已失效" : r.status === "ended" ? "查看结果" : "返回牌桌",
      activityLabel: time ? `${time.getMonth()+1}/${time.getDate()} ${String(time.getHours()).padStart(2,"0")}:${String(time.getMinutes()).padStart(2,"0")}` : "暂无活动时间",
    };
  });
}
  var roomsReadSequence = 0;
  async function loadRooms() {
    var sequence = ++roomsReadSequence;
    var data = await request("/api/me/rooms");
    if (alive && sequence === roomsReadSequence) { closeRoomSwipe(); connectionRecovered(); setState({ memberRooms: roomListItems(roomList.availableRooms(data.rooms)), roomsServerTime: data.serverTime || Date.now(), serverConnected: true }); }
  }
  function nicknameValue() {
    var el = document.getElementById("nickname");
    return el ? el.value.trim() : (state.name || "").trim();
  }
  function codeValue() {
    var el = document.getElementById("code");
    return el ? el.value.trim() : (state.code || "").trim();
  }

  async function bootstrap() {
    setState({ loading: true, error: "" });
    try {
      await initializeWebAccount();
      if (!webAccountExpired) await login();
      var boards = (await request("/api/boards")).boards;
      var capacities = [
        ...new Set(
          boards
            .filter(function (b) {
              return b.available;
            })
            .flatMap(function (b) {
              return b.counts;
            }),
        ),
      ].sort(function (a, b) {
        return a - b;
      });
      setState({ boards: boards, capacities: capacities, needsLogin: false });
      selectCapacity(state.capacity);
      var entry = !webAccountExpired && safeParse(storage.get("pendingEntry"));
      if (entry) {
        pending = entry;
        await executePending();
        return;
      }
      var hash = webAccountExpired ? '#/login' : location.hash || (inviteCode ? '#/table/' + inviteCode : '#/lobby');
      window.history.replaceState(routeInfo(hash).page === 'player-badges' ? window.history.state : {}, '', hash);
      await applyRoute(hash);
    } catch (e) {
      handleError(e);
    } finally {
      setState({ loading: false });
      schedule();
    }
  }

  // ===== polling / refresh =====
  async function refresh() {
    const requestStart = Date.now();
    if (!roomCode) return;
    var code = roomCode;
    refreshSequence++;
    var sequence = refreshSequence;
    var room;
    try {
      room = await request("/api/rooms/" + code);
      if (avoidancePresentation.needsCardTotal(room)) room = await avoidancePresentation.roomWithCardTotal(room, request);
    } catch (e) {
      if (!alive || code !== roomCode || sequence !== refreshSequence) return;
      if (e.status === 404 || e.status === 403 || e.status === 410) {
        clearRoom();
        setState({
          notice: e.status === 404 ? "牌桌已删除或不存在" : e.status === 410 ? "房间已失效，已从列表隐藏" : e.message === "你已被房主移出房间" ? e.message : "你已离开这张牌桌",
        });
        if (e.status === 403 && e.message !== '你已被房主移出房间') {
          openJoinInvitation(code);
          await Promise.all([loadRooms(), loadProfile()]);
          if (state.page === "lobby" && state.entrySheet && state.code === code && !state.nameEdited)
            setState({ name: (!needsNicknameSetup() ? state.profile?.nickname : '') || storage.get('nickname') || '' });
        } else await loadRooms();
        return;
      }
      throw e;
    }
    if (!alive || code !== roomCode || sequence !== refreshSequence) return;
    if (room.phase !== 'lobby' && grantNoticeOpen) modalCancel.onclick?.();
    connectionRecovered();
    const snapshot = JSON.stringify(room);
    unchangedPolls = snapshot === lastRoomSnapshot ? unchangedPolls + 1 : 0;
    lastRoomSnapshot = snapshot;
    var stageChanged = state.room && state.room.stage !== room.stage;
    var privacyChanged = stageChanged || (state.room && state.room.me.identityRevision !== room.me.identityRevision);
    if (state.playerCard) {
      const target = room.players.find(p => p.statsId === state.playerCard.id);
      if (privacyChanged || room.code !== state.room?.code || !target || target.seat !== state.playerCard.seat || target.name !== state.playerCard.name || target.avatarUrl !== state.playerCard.sourceAvatarUrl) closePlayerCard(false);
    }
    if (stageChanged)
      buzz(room.needsSubmission && !room.me.submitted ? [50, 40, 50] : [25]);
    var selected = stageChanged ? [] : state.selected;
    const honors = honorPresentation.present(room.honors, undefined, honorAvatarFailures);
    var patch = {
      honors, ...honorPresentation.sync(state, honors, state.historyOpen || state.playerCard || state.resultDialog || !foreground || !modal.hidden),
      notice:
        state.notice === "请求较多，冷却后会自动刷新" ? "" : state.notice,
      room: room,
      error: "",
      network: true,
      serverConnected: true,
      needsLogin: false,
      selected: selected,
    };
    if (stageChanged) patch.resultDialog = false;
    if (privacyChanged) {
      generation++;
      actionGeneration++;
      patch.fairyResult = null;
      patch.fairyResultRevealed = false;
      patch.identityChange = null;
      patch.identityChangeRevealed = false;
      patch.dealtIdentityDialog = false;
      patch.avoidanceOpen = false;
      patch.avoidance = null;
      patch.avoidanceDraft = "";
      patch.avoidanceDraftName = "";
      patch.dealtIdentitySecret = null;
      patch.identityHintVisible = false;
      patch.revealed = false;
      patch.secret = null;
      patch.identityHelpExpanded = false;
      patch.identityRoleHelpOpen = false;
      patch.identityHistoryOpen = false;
      patch.identityHistoryExpandedId = null;
      patch.actionDialog = false;
      patch.actionSecret = null;
      patch.actionLoading = false;
      patch.actionLabel = "";
      patch.actionChoices = [];
      patch.voteSkills = [];
      patch.voteSkillIndex = 0;
      patch.hunterModes = false;
      patch.hunterMode = "";
      patch.hunterChoices = [];
      patch.actionTargets = [];
      patch.draftChoice = "";
      patch.draftLabel = "";
      patch.stagedChoice = false;
      patch.skillAction = false;
      patch.skillTitle = "";
      patch.skillHint = "";
      patch.skillTargets = [];
      patch.skillBodyHeight = 0;
      patch.skillOtherChoices = [];
      Object.assign(patch, { skillTargetMode: "", skillTargetMeta: "", skillTargetCaption: "", skillSwordHint: "", skillConsequence: "", skillConfirmLabel: "" });
      patch.swapOptions = [];
      patch.swapSeats = [];
      patch.swapPlayers = [];
    }
    if (state.room?.code !== room.code) seatAvatarFailures.clear();
    var currentAvatarUrls = new Set((room.players || []).map(p => p.avatarUrl).filter(Boolean));
    for (const url of seatAvatarFailures) if (!currentAvatarUrls.has(url)) seatAvatarFailures.delete(url);
    var seats = Array.from({ length: room.capacity }, function (_, i) {
      var seat = i + 1;
      var p =
        (room.players || []).filter(function (pl) {
          return pl.seat === seat;
        })[0] || null;
      return {
        seat: seat,
        name: p ? p.name : "空位",
        avatarUrl: p?.avatarUrl || "",
        avatarInitial: p ? Array.from(p.name || "友")[0] : "+",
        avatarFailed: seatAvatarFailures.has(p?.avatarUrl || ""),
        occupied: !!p,
        alive: p ? p.alive !== false : true,
        ready: p ? !!p.ready : false,
        mine: seat === room.me.seat,
        host: p ? !!p.isHost : false,
        inTeam: room.team.indexOf(seat) !== -1,
        selected: selected.indexOf(seat) !== -1,
      };
    });
    patch.seats = seats;
    patch.seatOccupiedCount = seats.filter(s => s.occupied).length;
    patch.seatReadyCount = seats.filter(s => s.occupied && s.ready).length;
    var history = room.history.map(function (h, i) {
      return (
        toolHistory(h, i) || {
          key: i,
          questResult:
            h.kind === "quest" ? (h.success ? "success" : "failure") : "",
          text: h.kind === "quest" ? "任务结算" : "最终行动",
          detail: h.kind === "quest"
            ? `第${h.round}轮 · ${h.success ? "任务成功" : "任务失败"} · ${h.fails}张失败`
            : `最终目标 ${h.target}号 · ${h.hit ? "命中梅林" : "未命中梅林"}`,
        }
      );
    });
    history.forEach(function (entry, i) {
      var source = room.history[i];
      entry.category = publicHistory.category(source, room);
      entry.thresholdLabel = publicHistory.questThresholdLabel(room, source);
      var time = source.startedAt ? new Date(source.startedAt) : null;
      entry.timeLabel = time && !Number.isNaN(time.getTime()) ? String(time.getHours()).padStart(2, "0") + ":" + String(time.getMinutes()).padStart(2, "0") : "";
      entry.resultTone = entry.questResult || (["toolVote", "team"].includes(source.kind) ? (source.approved ? "success" : "failure") : "");
      if (source.kind === "skillResult" && Array.isArray(source.eliminated) && Array.isArray(source.redrawn) && Array.isArray(source.restored) && Array.isArray(source.out)) {
        entry.historyText = "技能结算";
        entry.historyNote = source.text.includes("提前截止") ? "提前截止" : "";
        entry.resultRows = [["最终仍出局", source.out], ["本轮出局", source.eliminated], ["抽牌复活", source.redrawn], ["原牌复活", source.restored]]
          .filter(function (row, index) { return (index !== 0 && index !== 3) || row[1].length > 0; })
          .map(function (row) { return { label: row[0], value: row[1].length ? row[1].join("、") + " 号" : "无", final: row[0] === "最终仍出局" }; });
        entry.detail = entry.resultRows.map(function (row) { return row.label + "：" + row.value; }).join("；");
      }
      entry.latestDetail = entry.inspectionLabel || entry.latestDetail || entry.detail;
    });
    patch.seatsExpanded = room.phase !== "lobby" && state.room?.code === room.code ? state.seatsExpanded : true;
    patch.operationProgressExpanded = !!room.canUseTools && !!room.operationProgress && state.room?.code === room.code && state.room?.stage === room.stage && state.operationProgressExpanded;
    history = history.filter(entry => !(room.history[entry.key].kind === "variant" && /^进入第\d+轮$/.test(entry.text)));
    Object.assign(patch, publicHistory.sync(state, history, room));
    patch.history = history;
    patch.latestResult = history.filter(function (entry) {
      var h = room.history[entry.key];
      return ["toolVote", "toolQuest", "skillResult", "toolReverse", "toolKnife", "toolOffline", "toolCanceled", "team", "quest", "assassination"].indexOf(h.kind) !== -1 || (h.kind === "variant" && (h.number || ["conversion", "queenNight"].includes(h.resultType) || /^本轮(?:阵营转换|不转换)$/.test(h.text)));
    }).pop() || null;
    patch.canStart =
      room.players.length === room.capacity &&
      room.players.every(function (p) {
        return p.ready;
      });
    patch.startHint =
      room.players.length < room.capacity
        ? "还差 " +
          (room.capacity - room.players.length) +
          " 人入座 · " +
          room.players.filter(function (p) {
            return !p.ready;
          }).length +
          " 人未准备"
        : room.players.some(function (p) {
              return !p.ready;
            })
          ? "还差 " +
            room.players.filter(function (p) {
              return !p.ready;
            }).length +
            " 人准备"
          : "全员已准备，可以发放身份";
    patch.canSettle =
      !!room.operationProgress &&
      room.operationProgress.total > 0 &&
      room.operationProgress.completed === room.operationProgress.total;
    patch.settleHint = room.operationProgress
      ? room.operationProgress.completed < room.operationProgress.total
        ? "还差 " +
          (room.operationProgress.total - room.operationProgress.completed) +
          " 人提交"
        : room.flexible ? "提交已收齐，正在同步结果" : "参与者已全部提交，可以结算"
      : "正在确认操作进度";
    patch.questSummary = {
      total: history.filter(function (h) {
        return h.questResult;
      }).length,
      success: history.filter(function (h) {
        return h.questResult === "success";
      }).length,
      failure: history.filter(function (h) {
        return h.questResult === "failure";
      }).length,
    };
    patch.teamText = room.team.join("、") || "尚未选择";
    if (!room.me.isHost || stageChanged || (state.toolFromVote && !roomSheets.reusableQuestTeam(room).length)) {
      patch.toolType = "";
      patch.toolFromVote = false;
    }
    if (state.settings && state.settings.authorized && state.settings.room?.code === room.code)
      state.settings.room = room;
    if (state.settings && !room.me.isHost) {
      state.settings.authorized = false;
      state.settings.error = "房主已变更，你不再拥有管理权限。";
    }
    setState(patch);
    if (foreground && state.page === "table" && (room.queenNight || nightSession)) {
      nightSession ||= window.shadowtableQueenNight.createNightSession(
        night => setState({ night }), (code, stage) => request("/api/rooms/" + code + "/night-receipt?stage=" + encodeURIComponent(stage))
      );
      nightSession.sync(room, requestStart);
    }
    if (room.queenNight) return;
    if (
      (!room.needsSubmission || room.me.submitted) &&
      (state.actionDialog || state.actionLoading)
    )
      closeAction();
    if (
      room.me.identityChanged &&
      !state.showRoomSettings &&
      foreground &&
      !state.identityChange
    )
      await showIdentityChange();
    if (
      room.me.fairyResultPending &&
      !room.me.identityChanged &&
      foreground &&
      !state.fairyResult
    )
      await showFairyResult();
    if (showDealtIdentity()) return;
    if (
      !room.me.identityChanged &&
      !room.me.fairyResultPending &&
      room.needsSubmission &&
      !room.me.submitted &&
      foreground &&
      promptedActionStage !== room.stage &&
      !state.actionLoading &&
      !state.toolType &&
      !state.showRoomRules &&
      !state.showRoomSettings &&
      !state.showBoardDetails
    )
      await openAction();
  }

  // ===== write path (idempotent) =====
  async function mutate(path, data, after) {
    if (state.busy) return;
    if (pending) {
      setState({ error: "上次请求尚未确认，请先重试原请求" });
      return;
    }
    refreshSequence++;
    pending = { path: path, data: data, id: requestId(), after: after };
    if (after === "enter") storage.set("pendingEntry", JSON.stringify(pending));
    await executePending();
  }
  async function executePending() {
    var p = pending;
    if (!p || state.busy) return;
    setState({ busy: true, error: "", notice: "" });
    try {
      await login();
      var result = await request(p.path, "POST", p.data, p.id);
      pending = null;
      connectionRecovered();
      setState({
        serverConnected: true,
        hasPendingRequest: false,
        recoverableError: false,
      });
      if (p.after === "enter") storage.remove("pendingEntry");
      if (p.data.type !== "confirmQueenNight") mask();
      if (p.after === "enter" || p.after === "entryVisit") {
        if (result.profile) { profileSequence++; state.profile = result.profile; state.profileLoading = false; }
        roomCode = result.code;
        storage.set("roomCode", result.code);
        storage.set("nickname", p.data.name || state.name);
        state.nameEdited = false;
        state.entrySheet = false;
        state.page = 'table'; currentRoute = '#/table/' + result.code;
        window.history.pushState({}, '', currentRoute);
        window.scrollTo(0, 0);
      }
      if (["entryHide", "entryRestore", "entryNote", "entryCleanup"].includes(p.after)) {
        setState({ roomMenu: null, noteRoom: null,
          notice: p.after === "entryCleanup" ? roomList.cleanupNotice(result.removed) : p.after === "entryHide" ? "已从列表移除" : p.after === "entryNote" ? "个人备注已保存" : "已恢复牌桌记录" });
        await loadRooms();
      } else if (p.after === "leave" || p.after === "delete") {
        clearRoom();
        setState({
          notice: p.after === "delete" ? "房间已解散" : "已离开房间",
        });
        await loadRooms();
      } else {
        setState({ notice: "" });
        await refresh();
        if (p.data.type === 'avoidance') toast(p.data.role === null ? '已取消本局用卡' : '本局选择已保存，生效后才扣卡');
      }
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401 && e.status !== 429) {
        pending = null;
        if (p.after === "enter") storage.remove("pendingEntry");
      }
      setState({ notice: "" });
      if (p.after === "enter" && state.entrySheet && !pending)
        setState({ entryError: e.message });
      else handleError(e);
      if (e.status === 409 && p.after === 'enter') await loadProfile();
    } finally {
      setState({ busy: false });
      schedule();
    }
  }
  function cmd(type, extra, after) {
    var r = state.room;
    if (!r) return;
    var body = { type: type, stage: r.stage };
    if (extra) for (var k in extra) body[k] = extra[k];
    return mutate("/api/rooms/" + r.code + "/commands", body, after);
  }
  async function confirmCommand(title, content, type, extra) {
    var stage = state.room && state.room.stage;
    if (!(await confirm(title, content))) return;
    if (!foreground || !state.room || state.room.stage !== stage) {
      setState({ error: "阶段已变化，请查看当前阶段后重新操作" });
      return;
    }
    cmd(type, extra || {});
  }
  function updateResult(patch) {
    const previousStep = state.resultStep, previousMode = state.resultOther;
    const focused = document.activeElement?.closest?.('.result-dialog') && document.activeElement.dataset;
    setState({ ...patch, ...resultFlow({ ...state, ...patch }) });
    if (state.resultStep !== previousStep || state.resultOther !== previousMode) app.querySelector('.score-step-label')?.focus();
    else if (focused) Array.from(app.querySelectorAll('.result-dialog button')).find(button =>
      button.dataset.action === focused.action && button.dataset.id === focused.id && button.dataset.value === focused.value && button.dataset.seat === focused.seat)?.focus({ preventScroll: true });
  }
  function closeResult() {
    setState({ resultDialog: false });
    var opener = app.querySelector('[data-action="finishTools"]');
    if (opener) opener.focus();
  }
  async function saveResult() {
    var room = state.room, choice = state.resultChoice;
    const scoring = !!room?.scoreSettlement?.length;
    const reason = (scoring ? room.scoreSettlement : room?.funSettlement)?.find(item => item.id === state.resultReason);
    if (!state.resultDialog || state.resultStep !== "review" || !resultFlow(state).resultReady || (!choice && !reason) || state.busy || pending || resultConfirming) return;
    if (reason?.requiresTarget && !Number.isInteger(state.resultTarget)) return;
    if (reason?.requiresTarget && (room.settlementRequiresActor ?? (room.knights && room.funSettlement)) && !Number.isInteger(state.resultActor)) return;
    if (!room || room.stage !== resultStage) {
      setState({ resultDialog: false, error: "阶段已变化，请重新登记胜负" }); return;
    }
    var option = (room.winnerOptions || []).find(o => o.value === choice);
    if (!reason && choice !== "none" && !option) return;
    const target = state.resultTarget;
    const details = reason ? { [scoring ? "scoreReason" : "funReason"]: reason.id, ...(reason.boardFields?.length ? { boardChoices:state.resultBoardChoices } : {}), ...(reason.requiresTarget ? { [scoring ? "scoreTarget" : "funTarget"]: target, ...(reason.requiresReverseTarget ? {reverseTarget:state.resultReverseTarget} : {}), ...((room.settlementRequiresActor ?? (room.knights && room.funSettlement)) ? {funActor:state.resultActor} : {}) } : {}) } : { winner: choice === "none" ? null : choice };
    const flow = resultFlow(state), stage = room.stage;
    resultConfirming = true;
    try {
      const confirmed = await confirm("确认结束本局？", flow.resultSummary.map(row => row.label + "：" + row.value).join("\n") + "\n" + flow.resultNotice + "\n胜负确认后将归档，不能直接修改。" + (room.hasActiveOperation ? "当前未结算的操作将作废。" : ""));
      if (!confirmed) return;
      if (!foreground || state.room?.stage !== stage || state.busy || pending) { setState({ resultDialog: false, error: "阶段已变化，请重新登记胜负" }); return; }
      closeResult();
      return cmd("finishTools", { replace: true, ...details });
    } finally { resultConfirming = false; }
  }

  async function loadStats() {
    if (state.statsLoading && statsRequestRoute === routeSequence) return;
    const sequence = ++statsSequence, route = statsRequestRoute = routeSequence, resetEpoch = state.resetEpoch;
    setState({ statsLoading: true, statsError: "" });
    try {
      const stats = await request("/api/me/stats");
      if (sequence === statsSequence && route === routeSequence) {
        setState({ stats, serverConnected: true, ...(state.page === "me" && !state.resetSaving && resetEpoch === state.resetEpoch ? { monthlyReset: stats.monthlyReset || null } : {}) });
        if (state.page === "me" && state.monthlyReset) app.querySelector("[data-action=monthlyResetDismiss]")?.focus();
      }
    }
    catch (e) {
      if (sequence !== statsSequence || route !== routeSequence) return;
      setState({ statsError: e.message });
      if (e.status === 401) handleError(e);
    } finally { if (sequence === statsSequence && route === routeSequence) setState({ statsLoading: false }); }
  }
  function viewResultDialog() {
    const room = state.room;
    if (!state.resultDialog || !room?.canUseTools || state.error) return "";
    const flow = resultFlow(state), step = flow.resultStep;
    const reasons = flow.resultReasonOptions;
    const mark = '<span class="score-choice-mark" aria-hidden="true"></span>';
    const excluded = '<button type="button" class="secondary score-choice score-excluded '+(state.resultChoice==='none'?'is-selected':'')+'" data-action="pickResult" data-value="none" aria-pressed="'+(state.resultChoice==='none')+'">'+mark+'<span class="score-choice-title">不计战绩</span></button>';
    const otherEntry = step === 'reason' && !flow.resultOther ? '<button type="button" class="score-other-entry" data-action="toggleResultOther"><strong>仅登记胜方</strong><span class="score-chevron" aria-hidden="true"></span></button>' : '';
    const modeBack = step === 'reason' && flow.resultOther && reasons.length;
    const progress = flow.resultSteps.map((item, index) => (index ? '<li class="score-step-connector" aria-hidden="true"></li>' : '') +
      '<li class="score-step '+(index===flow.resultStepIndex?'is-current':index<flow.resultStepIndex?'is-complete':'')+'"'+(index===flow.resultStepIndex?' aria-current="step"':'')+'><span class="score-step-number">'+(index+1)+'</span><span>'+esc(item.shortLabel)+'</span></li>').join('');
    let html = '<div class="dialog-backdrop score-backdrop"><div class="error-dialog result-dialog score-dialog" role="dialog" aria-modal="true" aria-labelledby="result-dialog-title"><div class="score-header"><div class="dialog-title" id="result-dialog-title">登记本局结果</div><div class="score-step-label" tabindex="-1" role="group" aria-label="第'+(flow.resultStepIndex+1)+'步：'+esc(flow.resultStepTitle)+'"><ol class="score-steps '+(flow.resultSteps.length>3?'has-extra-step':'')+'">'+progress+'</ol></div></div><div class="score-body '+(step==='reason'?'score-registration-body':'')+'">';
    if (step === 'reason') {
      if (!flow.resultOther) {
        html += '<div class="score-reasons" role="group" aria-label="登记方式">' + reasons.map(reason => '<button type="button" class="secondary score-choice '+(state.resultReason===reason.id?'is-selected':'')+'" data-action="pickScoreReason" data-id="'+esc(reason.id)+'" aria-pressed="'+(state.resultReason===reason.id)+'">'+mark+'<span class="score-choice-title">'+esc(reason.label)+'</span></button>').join('')+excluded+'</div>';
      } else {
        html += '<div class="score-option-heading"><strong>仅登记胜方</strong><span>不计积分</span></div><div class="score-winners" role="group" aria-label="仅登记胜方">'+(room.winnerOptions || []).map(option => '<button type="button" class="secondary score-choice '+(state.resultChoice===option.value?'is-selected':'')+'" data-action="pickResult" data-value="'+esc(option.value)+'" aria-pressed="'+(state.resultChoice===option.value)+'">'+mark+'<span class="score-choice-title">'+esc(option.label)+'</span></button>').join('')+'</div>'+(reasons.length?'':excluded);
      }
    } else if (step === 'board') {
      for (const field of flow.resultBoardFields) {
        html += '<div class="score-board-field"><h3 class="score-section-title">'+esc(field.label)+'</h3><div class="score-reasons">'+field.options.map(option => {
          const selected = field.selected?.value === option.value;
          return '<button class="secondary score-choice '+(selected?'is-selected':'')+'" data-action="pickBoardChoice" data-field="'+esc(field.id)+'" data-value="'+esc(option.value)+'" aria-pressed="'+selected+'">'+mark+'<span class="score-choice-title">'+esc(option.label)+'</span></button>';
        }).join('')+'</div></div>';
      }
    } else if (step === 'actor' || step === 'reverse' || step === 'target') {
      const reverse = step === 'reverse', actor = step === 'actor';
      const selected = actor ? state.resultActor : reverse ? state.resultReverseTarget : state.resultTarget;
      const action = actor ? 'pickFunActor' : reverse ? 'pickReverseTarget' : 'pickScoreTarget';
      const title = actor ? '选择带刀人' : reverse ? '选择逆仆刀目标' : flow.resultNeedsReverse ? '选择梅林刀目标' : '选择刺杀目标';
      html += '<h3 class="score-section-title">'+title+'</h3>'+(reverse ? '<p class="score-helper">录入线下决定的第一刀目标。两刀确认后统一结算，其他玩家无需确认。</p>' : step==='target'?'<p class="score-helper">未指定目标可选空刀。</p>':'')+'<div class="score-targets">' + flow.resultPlayers.map(player => '<button class="secondary ' + (selected === player.seat ? 'is-selected' : '') + '" data-action="' + action + '"' + (step === 'target' && flow.resultNeedsActor && state.resultActor === player.seat ? ' disabled' : '') + ' data-seat="' + player.seat + '" aria-pressed="' + (selected === player.seat) + '"><span>' + player.seat + '号</span><span class="score-player-name">' + esc(player.name) + '</span></button>').join('') + (step === 'target' ? '<button class="secondary score-empty-target '+(state.resultTarget===0?'is-selected':'')+'" data-action="pickScoreTarget" data-seat="0" aria-pressed="'+(state.resultTarget===0)+'">空刀</button>' : '') + '</div>';
    } else {
      html += '<div class="result-review">' + flow.resultSummary.map(row => '<div class="result-review-row"><span class="small muted">'+esc(row.label)+'</span><span>'+esc(row.value)+'</span></div>').join('') + '</div><p class="result-review-note">'+esc(flow.resultNotice)+'</p>' + (room.hasActiveOperation ? '<p class="result-warning">当前未结算的操作将作废。</p>' : '');
    }
    return html + '</div><div class="score-footer '+(otherEntry?'has-other-entry':'')+'">'+otherEntry+(flow.resultNextHint?'<p class="score-next-hint" role="status" aria-live="polite">'+esc(flow.resultNextHint)+'</p>':'')+'<div class="dialog-actions">' + btn('secondary score-back-button',modeBack?'toggleResultOther':'backResult',modeBack?'返回':step==='reason'?'取消':'上一步',null,state.busy || !!pending) + (step==='review' ? btn('primary','saveResult','确认并结束',null,!flow.resultReady || state.busy || !!pending) : '<button type="button" class="primary" data-action="nextResult"'+(!flow.resultNextEnabled || state.busy || pending?' disabled':'')+'>下一步<span class="score-forward" aria-hidden="true"></span></button>') + '</div></div></div></div>';
  }

  function viewScoreBreakdown(score, expanded = false) {
    if (!score || score.status !== 'scored') return '<div class="small muted">' + esc(score?.reason || '积分功能启用前的记录') + '</div>';
    if (expanded) return '<div class="score-breakdown"><div class="match-detail-row score-total"><span>本局积分</span><span class="match-score-value">' + (score.total >= 0 ? '+' : '') + score.total + '<span class="match-score-unit">分</span></span></div>' + (score.breakdown || []).map(award => '<div class="match-detail-row"><span>' + esc(award.label) + '</span><span>' + (award.points >= 0 ? '+' : '') + award.points + '分</span></div>').join('') + (score.manualOverride ? '<div class="match-detail-row"><span>管理员调整原因</span><span>' + esc(score.manualOverride.reason) + '</span></div>' : '') + '</div>';
    return '<details class="score-breakdown"><summary class="accent">本局 ' + (score.total >= 0 ? '+' : '') + score.total + ' 分 · 查看明细</summary>' + score.breakdown.map(award => '<div class="score-award"><span>' + esc(award.label) + '</span><span>' + (award.points >= 0 ? '+' : '') + award.points + '分</span></div>').join('') + (score.manualOverride ? '<p class="small muted">管理员调整原因：'+esc(score.manualOverride.reason)+'</p>' : '') + '</details>';
  }
  var matchSequence = 0;
  var scoreAdjustmentRecords=[],scoreAdjustmentTotal=0,scoreAdjustmentMore=false,scoreAdjustmentLoading=false,scoreAdjustmentError='';
  async function loadMatches(more = false) {
    if (more && (state.matchesLoading || !state.matchesMore)) return;
    const sequence = ++matchSequence, route = routeSequence;
    setState({ matchesLoading: true, matchesError: '' });
    try {
      const result = await request('/api/me/matches?offset=' + (more ? state.matches.length : 0) + (state.matchScored ? '&scored=1' : '') + (state.matchFun ? '&fun=' + encodeURIComponent(state.matchFun.metric) + '&mode=' + encodeURIComponent(state.matchFun.mode) + (state.matchFun.role ? '&role=' + encodeURIComponent(state.matchFun.role) : '') : ''));
      if (sequence === matchSequence && route === routeSequence) {
        if(!more){scoreAdjustmentRecords=result.adjustments?.records || [];scoreAdjustmentTotal=result.adjustments?.total || 0;scoreAdjustmentMore=!!result.adjustments?.hasMore;scoreAdjustmentError='';}
        setState({ matches: more ? state.matches.concat(result.records) : result.records, matchesTotal: result.total, matchesMore: result.hasMore });
      }
    } catch (e) { if (sequence === matchSequence && route === routeSequence) setState({ matchesError: e.message }); }
    finally { if (sequence === matchSequence && route === routeSequence) setState({ matchesLoading: false }); }
  }
  function viewFunStory(record, matchRole = null) {
    if (!record) return '';
    const isMatch = matchRole !== null;
    record = isMatch ? record : funCopy.story(record);
    const events = record.events || [];
    let notes = '';
    if (record.initialRole && record.initialRole !== matchRole) notes += '<div class="match-note muted">初始身份：' + esc(record.initialRole) + '</div>';
    if (record.reason) notes += '<div class="match-note muted">' + esc(record.reason) + '</div>';
    if (isMatch && !record.eventCount) return notes;
    let html = '<section class="match-fun"><div class="match-story-heading"><span class="match-section-label">我的趣味记录</span><span class="match-story-count">' + (isMatch ? record.eventCount : events.length) + ' 条</span></div>' + notes;
    html += '<div class="match-timeline">';
    for (const group of record.eventGroups) {
      html += '<div class="match-round' + (group.compact ? ' match-round-compact' : '') + '">';
      if (!group.compact) html += '<div class="match-round-marker">' + esc(group.marker) + '</div>';
      html += '<div class="match-round-body">';
      if (!group.compact) html += '<div class="match-round-heading"><span>' + esc(group.label) + '</span>' + (group.role ? '<span class="match-round-role">' + esc(group.role) + '</span>' : '') + '</div>';
      for (const event of group.events) {
        const showRole = event.role && (group.showEventRoles || (group.compact && event.role !== matchRole));
        const label = '<div class="match-event-label"><span>' + esc(event.label) + '</span>' + (showRole ? '<span class="match-event-role">' + esc(event.role) + '</span>' : '') + '</div>';
        const detail = event.detail ? '<span class="match-event-detail">' + esc(event.detail) + '</span>' : '';
        html += '<div class="fun-event"><img class="match-event-icon" src="' + esc(event.icon) + '" alt="" />'
          + (isMatch ? '<div class="match-event-copy">' + label + detail + '</div>' : label + detail)
          + (group.compact ? '<span class="match-event-stage">终局</span>' : '') + '</div>';
      }
      html += '</div></div>';
    }
    if (!events.length && !record.reason) html += '<div class="small muted">本局没有适用的趣味事件。</div>';
    return html + '</div></section>';
  }
  function viewMatchDetails(record) {
    const winner = record.winner === "third" && record.board === "camlann" ? "行者" : rolePortraits.factionNames[record.winner];
    let html = '<div class="match-details"><div class="match-result"><span>' + (winner ? winner + '获胜' : '胜方未登记') + '</span><span class="match-source muted">' + ({manual:'房主登记',system:'系统判定'}[record.source] || '未判定') + '</span></div>';
    for (const [label, value] of [['不计入原因',record.excludedReason],['结束原因',record.scoreEndReason]]) if (value) html += '<div class="match-detail-row"><span>' + label + '</span><span>' + esc(value) + '</span></div>';
    html += viewScoreBreakdown(record.score, true) + viewFunStory(record.fun, record.role || '') + viewHonors(honorPresentation.present(record.honorResult, undefined, honorAvatarFailures), true);
    if (record.members?.length) {
      const members = record.members.map(member => {
        const isSelf = member.seat === record.seat;
        const name = esc(member.name) + (isSelf ? '<span class="match-self">（我）</span>' : '');
        const role = member.role ? '<span class="match-member-role">' + esc(member.role) + '</span>' : '';
        return '<div class="match-member' + (isSelf ? ' is-self' : '') + '"><span class="match-seat">' + esc(member.seat) + '号</span>'
          + '<div class="match-member-info"><span class="match-member-name">' + name + '</span>' + role + '</div></div>';
      }).join('');
      html += '<details class="match-members-section"><summary class="match-members-toggle"><img class="match-members-icon" src="/assets/record-users.svg" alt="" /><span>同桌成员 <span class="match-member-count">' + record.members.length + '人</span></span></summary><div class="match-members">' + members + '</div></details>';
    }
    return html + '</div>';
  }
  function honorAvatar(player) {
    return player.avatarUrl ? '<img class="honor-avatar" src="' + esc(player.avatarUrl) + '" alt="" data-honor-avatar />'
      : '<span class="honor-avatar honor-initial" aria-hidden="true">' + esc(player.initial) + '</span>';
  }
  function viewHonors(h, compactTitles = false) {
    if (!h) return '';
    let html = '<section class="honor-result' + (h.status === 'settled' ? ' is-settled' : '') + '" aria-label="本场最佳票选">';
    if (h.status === 'not_started') html += '<div class="honor-heading">谁是本场最佳？</div>' + (h.canStart ? btn('primary honor-primary','startHonors','发起 MVP / SVP 投票',null,state.busy || !!pending) : '<div class="honor-help">等待房主发起票选</div>');
    else if (h.status === 'open') html += '<div class="honor-heading">本场最佳 · 投票中</div><div class="honor-progress"><span>' + h.completed + ' / ' + h.total + ' 人已投票</span></div>' + (h.canClose && h.pendingLabel ? '<div class="honor-help honor-pending">未投票：' + esc(h.pendingLabel) + '</div>' : '') + (h.canVote ? btn('primary honor-primary','openHonors',h.ballot ? '已提交 · 修改投票' : '投出我的 MVP / SVP',null,state.busy || !!pending) : '') + '<div class="honor-footnote">至少 ' + h.required + ' 人完成投票才颁奖 · 匿名票选</div>' + (h.canClose ? btn('text-button honor-close-poll','closeHonors','结束投票并结算',null,state.busy || !!pending) : '');
    else if (h.status === 'settled') {
      html += '<div class="honor-result-heading"><div class="honor-heading">本场最佳</div><div class="honor-help">' + h.completed + ' / ' + h.total + ' 人票选</div></div><div class="honor-awards">';
      for (const award of h.awards) html += '<div class="honor-award ' + award.key + '"><div class="honor-award-heading"><span>' + (compactTitles ? award.key.toUpperCase() : award.title) + '</span>' + (award.tied ? '<span class="honor-tied" aria-label="并列获奖">并列</span>' : '') + '</div><div class="honor-winners">' + award.players.map(player => '<div class="honor-winner">' + honorAvatar(player) + '<div class="honor-player-copy"><div class="honor-player-name">' + esc(player.name) + '</div><div class="honor-player-meta">' + player.seat + ' 号 · <span class="honor-votes">' + player.votes + ' 票</span></div></div></div>').join('') + '</div>' + (award.players.length ? '' : '<div class="honor-help">暂无有效选票</div>') + '</div>';
      html += '</div>';
    } else html += '<div class="honor-help">' + esc(h.resultNote) + '</div>';
    return html + '</section>';
  }
  function viewHonorBallot() {
    if (!state.honorDialog || state.page !== 'table' || state.error || state.honors?.status !== 'open') return '';
    const disabled = state.busy || !!pending || !state.network;
    return '<div class="dialog-backdrop honor-backdrop"><section class="honor-sheet" role="dialog" aria-modal="true" aria-labelledby="honor-title"><div class="honor-handle" aria-hidden="true"></div><div class="honor-sheet-header"><div class="honor-heading" id="honor-title">本场最佳 · 请投票</div>' + btn('honor-later','dismissHonors','稍后',null,disabled) + '</div><div class="honor-sheet-intro honor-help">胜方、败方各选 1 人，不可投自己</div><div class="honor-sheet-body">' + state.honorGroups.map(group => '<div class="honor-ballot-group ' + group.key + '"><div class="honor-award-heading"><span>' + group.title + '</span><span class="honor-tag">' + group.side + '</span></div><div class="honor-help">' + (group.key === 'mvp' ? '选出带领队伍获胜的玩家' : '选出虽败犹荣的玩家') + '</div><div class="honor-candidates">' + group.players.map(player => '<button type="button" class="honor-candidate' + (player.selected ? ' selected' : '') + '" data-action="chooseHonor" data-key="' + group.key + '" data-seat="' + player.seat + '" aria-pressed="' + player.selected + '"' + (disabled || player.disabled ? ' disabled' : '') + '>' + honorAvatar(player) + '<span class="honor-player-copy"><span class="honor-help">' + player.seat + ' 号</span><span class="honor-player-name">' + esc(player.name) + '</span>' + (player.disabled ? '<span class="honor-footnote">我 · 不可选</span>' : '') + '</span><span class="honor-radio" aria-hidden="true">' + (player.selected ? '✓' : '') + '</span></button>').join('') + '</div>' + (group.skip ? '<div class="honor-help">本项无可选玩家，自动跳过</div>' : '') + '</div>').join('') + '</div><div class="honor-sheet-footer"><div class="honor-help">已选 ' + state.honorSelected + ' / ' + state.honorRequired + ' · 匿名投票</div>' + btn('primary honor-primary','submitHonors',state.honors.ballot ? '保存修改' : '提交投票',null,disabled || !state.honorReady) + '</div></section></div>';
  }
  function dismissHonors() {
    if (state.busy || pending) return;
    setState({ honorDialog: false, honorDismissed: state.honors?.matchId || '' });
    app.querySelector('[data-action="openHonors"]')?.focus({preventScroll:true});
  }
  function openHonors() {
    const h = state.honors;
    if (!h?.canVote || h.status !== 'open' || state.busy || pending) return;
    const draft = h.ballot || { mvp:null, svp:null };
    setState({ honorDialog:true, honorMatchId:h.matchId, honorDraft:draft, ...honorPresentation.selection(h,draft) });
  }

  function viewFunStats(data) {
    if (!data) return '<p class="muted">趣味记录将在服务更新后开放。</p>';
    const records = funCopy.records(data, { includeCatalogue: true });
    if (!records.totalCount) return '<p class="fun-empty muted">暂无趣味记录</p>';
    const tiles = state.funFilter === 'counted' ? records.recordedTiles : records.tiles;
    let html = '<div class="fun-content">';
    html += '<div class="fun-records-filters" role="group" aria-label="趣味记录筛选">' + [['all','全部',records.totalCount],['counted','有次数',records.recordedCount]].map(([id,label,count]) => '<button type="button" data-action="filterFun" data-filter="' + id + '" class="' + (state.funFilter === id ? 'selected' : '') + '" aria-pressed="' + (state.funFilter === id) + '">' + label + ' ' + count + '</button>').join('') + '</div>';
    if (!tiles.length) html += '<div class="fun-records-empty">还没有累计次数的记录<button type="button" data-action="filterFun" data-filter="all">查看全部记录 ›</button></div>';
    html += '<div class="fun-records-grid">';
    for (const tile of tiles) {
      const matchLink = tile.url ? '<button type="button" class="fun-record-link" data-action="funRecords" data-metric="' + esc(tile.id) + '" data-mode="' + esc(tile.mode) + '" aria-label="查看' + esc(tile.title) + '相关对局">›</button>' : '';
      html += '<article class="fun-record' + (tile.hasCount ? '' : ' is-quiet') + '"><div class="fun-record-main' + (tile.rateLabel ? ' has-rate' : '') + '"><button type="button" class="fun-record-entry" data-action="funDetails" data-key="' + esc(tile.key) + '" aria-haspopup="dialog" aria-label="' + esc(tile.accessibilityLabel) + '"><span class="fun-record-identity"><img class="fun-record-icon' + (tile.iconTone === 'portrait' ? ' is-portrait' : '') + '" src="' + esc(tile.icon) + '" alt="" /><span>' + esc(tile.roleLabel) + '</span></span><span class="fun-record-title">' + esc(tile.title) + '</span><span class="fun-record-bottom"><span class="fun-record-value ' + tile.color + '"><span>' + esc(tile.valueLabel) + '</span>' + (tile.unit ? '<span class="fun-record-unit">' + esc(tile.unit) + '</span>' : '') + '</span></span><span class="fun-record-caption">' + esc(tile.rateLabel || tile.stateLabel) + (tile.sampleLabel ? '<span class="fun-record-sample">' + esc(tile.sampleLabel) + '</span>' : '') + '</span></button>' + matchLink + '</div>';
      if (tile.roles.length) html += '<details><summary class="fun-record-role-toggle">按角色查看</summary><div class="fun-record-roles">' + tile.roles.map(role => '<div class="fun-record-role-wrap"><button type="button" class="fun-record-role" data-action="funDetails" data-key="' + esc(tile.key) + '" aria-haspopup="dialog"><span>' + esc(role.label) + '</span><span class="fun-record-role-count">' + esc(role.countLabel) + (role.value == null ? '' : ' ' + esc(tile.unit)) + '</span></button><button type="button" class="fun-record-link is-role" data-action="funRecords" data-metric="' + esc(tile.id) + '" data-mode="' + esc(tile.mode) + '" data-role="' + esc(role.role) + '" aria-label="查看' + esc(role.label) + '的' + esc(tile.title) + '相关对局">›</button></div>').join('') + '</div></details>';
      html += '</article>';
    }
    return html + '</div></div>';
  }
  function viewFunRankFilters(board) {
    const option = rankPresentation.funOptions(state.rankFunMetrics, {includeFinal:true}).find(item => item.key === state.rankMetric);
    const rateLabel = option?.rateLabel || board?.rateLabel || '成功率';
    const identity = board?.roleOptions?.find(item => item.id === state.rankFunRole)?.label || option?.roleLabel;
    let html = '<div class="fun-rank-filters"><button type="button" class="fun-metric-toggle" data-action="rankToggleMetrics" aria-expanded="' + !!state.rankMetricsExpanded + '" aria-label="选择趣味指标或徽章"><span class="fun-metric-current"><span class="fun-option-heading"><span class="fun-metric-name">' + esc(option?.title || '选择指标') + '</span>' + (identity ? '<span class="fun-identity">' + esc(identity) + '</span>' : '') + '</span><span class="fun-metric-description">' + esc(option?.conditionLabel || option?.label || '') + '</span></span><span class="fun-filter-chevron" aria-hidden="true"></span></button><div class="fun-sort-row"><div class="fun-sort" role="group" aria-label="排序方式">' + (board?.countOnly ? ['count'] : ['count','rate']).map(sort => '<button type="button" class="' + (sort === state.rankFunSort ? 'selected' : '') + '" data-action="funRankSort" data-value="' + sort + '" aria-pressed="' + (sort === state.rankFunSort) + '">按' + (sort === 'count' ? board?.metric?.startsWith('fun_honor_') ? '获奖次数' : '次数' : esc(rateLabel)) + '</button>').join('') + '</div><span class="fun-sort-direction">由高到低</span></div>';
    if (board?.roleOptions?.length) html += '<label class="fun-role-filter"><span class="fun-filter-label">技能身份</span><select class="fun-picker" data-change="funRankRole" aria-label="技能身份">' + [{ id: '', label: '全部身份' }, ...board.roleOptions].map(item => '<option value="' + esc(item.id) + '"' + (item.id === state.rankFunRole ? ' selected' : '') + '>' + esc(item.label) + '</option>').join('') + '</select></label>';
    return html + '</div>';
  }
  function viewMatches() {
    let html = personalTitle('对局记录','') + '<div class="matches-filters" role="group" aria-label="对局筛选">' + [['0','全部对局'],['1','计分局']].map(item => '<button type="button" data-action="filterMatches" data-scored="' + item[0] + '" aria-pressed="' + (state.matchScored === (item[0] === '1')) + '">' + item[1] + '</button>').join('') + '</div>';
    if (state.matchFun) html += '<div class="fun-filter"><span>相关趣味记录</span>' + btn('text-button','navigate','查看全部 ›',{page:'matches'}) + '</div>';
    if (state.matchesError) html += '<div class="inline-error" role="alert">' + esc(state.matchesError) + btn('secondary','loadMatches','重试') + '</div>';
    if (!state.matches.length) html += '<div class="muted" role="status">' + (state.matchesLoading ? '正在读取对局…' : '暂无对局记录') + '</div>';
    else html += '<div class="small muted">共 ' + state.matchesTotal + ' 场对局</div>';
    state.matches.forEach(match => {
      const record = { ...match, fun: funCopy.matchStory(match.fun) };
      const highlights = record.fun?.matchHighlights || [];
      html += '<details class="stats-match"><summary><div class="stats-row"><span>' + esc(record.boardName) + ' · ' + record.capacity + '人</span><span class="stats-outcome ' + esc(record.outcome) + '">' + ({win:'胜利',loss:'失利',excluded:'不计入战绩'})[record.outcome] + '</span></div><div class="small muted">' + esc(new Date(record.endedAt).toLocaleString('zh-CN',{hour12:false})) + ' · 我的身份：' + esc(record.role) + '</div><div class="' + (record.score?.status === 'scored' ? 'accent' : 'muted') + '">' + (record.score?.status === 'scored' ? (record.score.total >= 0 ? '+' : '') + record.score.total + ' 分' : record.score?.status === 'excluded' ? '不计积分' : '积分未启用') + '</div>' + (highlights.length ? '<div class="match-fun-label">' + highlights.slice(0,2).map(item=>esc(item.label)+(item.count>1 ? ' ×'+item.count : '')).join(' · ') + '</div>' : '') + '</summary>' + viewMatchDetails(record) + '</details>';
    });
    if (state.matchesMore) html += btn('secondary','moreMatches',state.matchesLoading ? '正在加载…' : '加载更多',null,state.matchesLoading);
    if(scoreAdjustmentRecords.length && !state.matchFun) {
      html+='<section class="personal-section"><h2 class="page-subtitle">管理员积分调整 · '+scoreAdjustmentTotal+' 条</h2>';
      for(const record of scoreAdjustmentRecords) html+='<div class="stats-match"><div class="stats-row"><span class="small muted">'+esc(new Date(record.created).toLocaleString('zh-CN',{hour12:false}))+'</span><span class="accent">'+(record.delta>=0?'+':'')+record.delta+' 分</span></div><p>'+esc(record.reason)+'</p><div class="small muted">积分 '+record.beforePoints+' → '+record.afterPoints+'</div></div>';
      if(scoreAdjustmentError)html+='<p role="alert">'+esc(scoreAdjustmentError)+'</p>';
      if(scoreAdjustmentMore)html+=btn('secondary','moreScoreAdjustments',scoreAdjustmentError?'重试加载调整记录':'加载更多调整记录',null,scoreAdjustmentLoading);
      html+='</section>';
    }
    return html;
  }
  async function moreScoreAdjustments() {
    if(scoreAdjustmentLoading)return;
    const route=routeSequence,sequence=matchSequence;scoreAdjustmentLoading=true;scoreAdjustmentError='';render();
    try {
      const result=await request('/api/me/score-adjustments?offset='+scoreAdjustmentRecords.length);
      if(route!==routeSequence || sequence!==matchSequence)return;
      scoreAdjustmentRecords=scoreAdjustmentRecords.concat(result.records);scoreAdjustmentTotal=result.total;scoreAdjustmentMore=result.hasMore;
    }catch(error){if(route===routeSequence && sequence===matchSequence)scoreAdjustmentError=error.message;}
    finally{scoreAdjustmentLoading=false;render();}
  }
  async function loadScoreRules() {
    const route = routeSequence;
    setState({ scoringError: '' });
    try { const rules = await request('/api/scoring/rules'); if (route === routeSequence) setState({ scoringRules: rules }); }
    catch (e) { if (route === routeSequence) setState({ scoringError: '积分规则暂未加载，请重试。' }); }
  }
  function viewScoreRules() {
    const rules = state.scoringRules;
    let html = '<section class="personal-section score-rules"><h2 class="page-subtitle">积分规则</h2>';
    if (state.scoringError) html += '<div role="alert">' + esc(state.scoringError) + btn('secondary','loadScoreRules','重试') + '</div>';
    if (!rules) return html + (state.scoringError ? '' : '<div class="muted" role="status">正在读取积分规则…</div>') + '</section>';
    if (rules.table) {
      html += '<h3>基础积分 <span class="small muted">每人 / 分</span></h3><p class="muted">' + esc(rules.table.note) + '</p>';
      html += '<div class="score-rules-table"><table><caption class="sr-only">角色与三种结局的基础积分对照表</caption><thead><tr><th scope="col">角色 / 阵营</th>';
      html += rules.table.columns.map(column => '<th scope="col">' + esc(column.label) + '<span class="score-rules-caption">' + esc(column.caption) + '</span></th>').join('') + '</tr></thead><tbody>';
      html += rules.table.rows.map(row => '<tr><th scope="row" class="score-rules-role ' + esc(row.faction) + '">' + esc(row.label) + '</th>' + row.scores.map(points => '<td class="' + (points === 0 ? 'is-zero' : '') + '">' + (points > 0 ? '+' : '') + esc(points) + '</td>').join('') + '</tr>').join('');
      html += '</tbody></table></div>';
      for (const board of rules.boardSections || []) {
        html += '<details class="score-board-rules"><summary>'+esc(board.title)+'计分规则</summary><p class="muted">'+esc(board.note)+'</p>'+board.scenarios.map(row =>
          '<div class="score-board-row"><strong>'+esc(row.label)+'</strong><div class="score-board-values">'+row.scores.map(score =>
            '<span>'+esc(score.label)+' <b>'+(score.points>0?'+':'')+esc(score.points)+'</b></span>').join('')+'</div></div>').join('')+'</details>';
      }
      html += '<h3>额外加分</h3>' + rules.bonuses.map(bonus => '<div class="score-rules-bonus ' + (bonus.id === 'shield' ? 'is-shield' : '') + '"><h4>' + esc(bonus.label) + '<span>' + (bonus.points > 0 ? '+' : '') + esc(bonus.points) + ' 分</span></h4><p class="muted">' + esc(bonus.text) + '</p></div>').join('');
    } else html += rules.items.map(item => '<p><strong>' + esc(item.label) + '</strong><br><span class="muted">' + esc(item.text) + '</span></p>').join('');
    return html + '<h3>计分范围</h3><p class="muted">' + esc(rules.scopeLabel) + '</p><h3>补充说明</h3>' + rules.notes.map(note => '<p class="small muted">' + esc(note) + '</p>').join('') + '</section>';
  }
  function viewStats() {
    var html = '<section class="stats-content" aria-label="我的战绩" aria-busy="' + state.statsLoading + '">';
    var stats = state.stats, rate = row => row.winRate === null ? '—' : row.winRate + '%';
    if (state.statsError) html += '<div role="alert">' + esc(state.statsError) + '</div>' + btn('secondary','loadStats','重试',null,state.statsLoading);
    if (state.statsLoading && !stats) html += '<div class="muted" role="status">正在读取战绩…</div>';
    if (stats) {
      if (state.statsTab !== 'fun') html += '<div class="stats-summary"><div><div class="stats-rate">' + rate(stats) + '</div><span class="small muted">总胜率</span></div><div><div>' + stats.wins + ' 胜 · ' + stats.losses + ' 负</div><span class="small muted">' + stats.total + ' 局有效对局</span></div></div>';
      html += '<div class="stats-tabs" role="group" aria-label="战绩分类">' + [['records','胜负积分'],['fun','趣味记录']].map(item=>'<button type="button" data-action="statsTab" data-value="'+item[0]+'" aria-pressed="'+(state.statsTab===item[0])+'">'+item[1]+'</button>').join('') + '</div>';
      if (state.statsTab === 'fun') return html + viewFunStats(stats.fun) + '</section>';
      if (stats.score) html += '<div class="score-stats muted">积分 ' + stats.score.total + ' · ' + stats.score.games + '场计分局 · 场均 ' + (stats.score.average == null ? '—' : stats.score.average.toFixed(2)) + '</div>';
      if (stats.excluded) html += '<div class="small muted">' + stats.excluded + ' 局不计入战绩</div>';
      if (stats.identityType === 'guest') html += '<div class="stats-note small">当前为游客战绩，仅随本浏览器登录凭证保留；清缓存或登录过期后无法自动找回。</div>';
      if (!stats.total) html += '<div class="stats-note">还没有有效战绩</div>';
      [['阵营战绩',(stats.byFaction || []).map(row=>({...row,roles:(stats.byRole || []).filter(role=>role.faction===row.faction)}))],['板子战绩',stats.byBoard]].forEach(function (group) {
        if (!group[1]?.length) return;
        html += '<section class="stats-breakdown"><h2 class="page-subtitle">'+group[0]+'</h2>';
        group[1].forEach(function (row) {
          const summary = '<span class="faction-heading"><span>'+esc(row.label)+'</span><span class="small muted">'+row.total+'局 · '+row.wins+'胜 · 胜率 '+rate(row)+(row.score?' · '+row.score.total+'分':'')+'</span></span>';
          if (row.roles?.length) html += '<details class="faction-group"><summary>'+summary+'</summary><div class="role-list"><div class="role-row role-list-heading"><span>角色</span><span>局数</span><span>胜场</span><span>胜率</span></div>'+row.roles.map(role=>'<div class="role-row"><span>'+esc(role.role)+'</span><span>'+role.total+'</span><span>'+role.wins+'</span><span>'+rate(role)+'</span></div>').join('')+'</div></details>';
          else html += '<div class="stats-row">'+summary+'</div>';
        });
        html += '</section>';
      });
      html += btn('stats-record-link','navigate','对局记录 ›',{page:'matches'});
      html += btn('text-button','loadStats',state.statsLoading ? '刷新中…' : '刷新战绩',null,state.statsLoading);
    }
    return html + '</section>';
  }
  async function retry() {
    setState({ error: "", recoverableError: false });
    if (pending) return executePending();
    if (state.needsLogin || !state.boards.length) return bootstrap();
    try {
      setState({ loading: true });
      if (roomCode) await refresh();
      else await loadRooms();
    } catch (e) {
      handleError(e);
    } finally {
      setState({ loading: false });
    }
  }

  // ===== entry actions =====
  function entryUnavailable() {
    return state.loading || state.reconnecting || !state.network || state.needsLogin;
  }
  function switchEntry(mode) {
    if (state.busy || pending || entryUnavailable() || !["create", "join"].includes(mode)) return;
    closeRoomSwipe();
    setState({ entryMode: mode, entrySheet: true, entryError: "", error: "", notice: "" });
    app.querySelector('.entry-sheet-close')?.focus({ preventScroll: true });
  }
  function openJoinInvitation(code) {
    setState({ code, entryMode: "join", entrySheet: true, entryError: "" });
    app.querySelector('.entry-sheet')?.focus();
  }
  function closeEntry() {
    if (state.busy || pending) return;
    setState({ entrySheet: false, entryError: "" });
    app.querySelector(`.home-action[data-mode="${state.entryMode}"]`)?.focus({ preventScroll: true });
  }
  async function pasteRoomCode() {
    const field = app.querySelector('.entry-sheet #code');
    const canPaste = () => field?.isConnected && !field.disabled && !state.busy && !pending;
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!/^\d{6}$/.test(text)) throw new Error("invalid code");
      if (!canPaste()) return;
      setState({ code: text, entryError: "" });
      field.focus();
    } catch (_) {
      if (canPaste()) setState({ entryError: "请手动输入或粘贴 6 位房间码" });
    }
  }
  function submitEntry() {
    if (!state.entrySheet || state.busy || pending || entryUnavailable()) return;
    const name = nicknameValue(), joining = state.entryMode === "join", code = codeValue();
    if (!name || joining && !/^\d{6}$/.test(code)) {
      setState({ entryError: !name ? "请填写昵称" : "请输入 6 位房间码" });
      app.querySelector(!name ? '#nickname' : '#code')?.focus();
      return;
    }
    state.name = name;
    state.code = code;
    state.entryError = "";
    return joining
      ? mutate("/api/rooms/" + code + "/join", { name, ...entryNicknameData() }, "enter")
      : mutate("/api/rooms", { name, board: state.boardId, capacity: state.capacity, ...entryNicknameData() }, "enter");
  }
  async function openRoom(code) {
    if (state.roomSwipeCode) { closeRoomSwipe(); return; }
    if (state.busy || pending) return;
    var target = state.memberRooms.filter(function (r) {
      return r.code === code;
    })[0];
    if (target && target.isHost && target.seat === null && !target.isMember) {
      if (!(state.name || "").trim()) {
        openJoinInvitation(target.code);
        return;
      }
      return mutate(
        "/api/rooms/" + target.code + "/join",
        { name: state.name },
        "enter",
      );
    }
    if (target && target.available === false) return;
    return mutate("/api/me/rooms/" + code, { action: "visit" }, "entryVisit");
  }
  var roomSwipeGesture = null, roomSwipePointer = null, roomSwipeTapUntil = 0;
  function paintRoomSwipe() {
    // Move the existing DOM during a drag: a full render would replace the touched element.
    if (typeof app.querySelectorAll !== "function") return;
    for (const row of app.querySelectorAll('[data-room-swipe]')) {
      const active = row.dataset.roomSwipe === state.roomSwipeCode;
      row.classList.toggle('is-dragging', active && state.roomSwipeDragging);
      row.classList.toggle('is-exposed', active && state.roomSwipeOffset < 0);
      row.classList.toggle('is-open', active && !state.roomSwipeDragging && state.roomSwipeOffset < 0);
      row.querySelector('.room-swipe-content').style.transform = active && state.roomSwipeDragging ? 'translateX(' + state.roomSwipeOffset + 'px)' : '';
      const actions = row.querySelector('.room-swipe-actions');
      const enabled = active && !state.roomSwipeDragging && !state.busy && !pending && !state.loading && !state.roomsRefreshing;
      actions.setAttribute('aria-hidden', String(!enabled));
      actions.inert = !enabled;
      for (const button of actions.querySelectorAll('button')) button.disabled = !enabled;
    }
  }
  function closeRoomSwipe() {
    if (roomSwipeGesture?.axis) roomSwipeTapUntil = Date.now() + 400;
    const pointer = roomSwipePointer;
    roomSwipeGesture = null;
    roomSwipePointer = null;
    if (pointer?.content.hasPointerCapture?.(pointer.id)) pointer.content.releasePointerCapture(pointer.id);
    if (!state.roomSwipeCode && !state.roomSwipeDragging) return;
    state.roomSwipeCode = ''; state.roomSwipeOffset = 0; state.roomSwipeDragging = false;
    paintRoomSwipe();
  }
  function startRoomSwipe(event) {
    roomSwipeTapUntil = 0;
    if (event.isPrimary === false) return finishRoomSwipe(true);
    if (event.pointerType === 'mouse' || state.page !== 'lobby' || state.busy || pending || state.loading || state.roomsRefreshing) return;
    const row = event.target.closest('[data-room-swipe]');
    const content = event.target.closest('.room-swipe-content') || row?.querySelector('.room-swipe-content');
    if (!row) return;
    const room = state.memberRooms.find(r => r.code === row.dataset.roomSwipe);
    if (!room) return;
    const opened = state.roomSwipeCode === room.code;
    if (!opened) closeRoomSwipe();
    roomSwipeGesture = roomSwipe.start(room, { x: event.clientX, y: event.clientY }, opened);
    roomSwipePointer = { id: event.pointerId, content };
  }
  function moveRoomSwipe(event) {
    if (!roomSwipeGesture || event.pointerId !== roomSwipePointer?.id) return;
    if (state.busy || pending || state.loading) return finishRoomSwipe(true);
    const gesture = roomSwipe.move(roomSwipeGesture, { x: event.clientX, y: event.clientY });
    if (gesture.axis === 'x') {
      if (!roomSwipePointer.content.hasPointerCapture?.(event.pointerId)) roomSwipePointer.content.setPointerCapture?.(event.pointerId);
      state.roomSwipeCode = gesture.code; state.roomSwipeOffset = gesture.offset; state.roomSwipeDragging = true;
      paintRoomSwipe();
    } else if (gesture.axis === 'y') {
      state.roomSwipeCode = ''; state.roomSwipeOffset = 0; state.roomSwipeDragging = false;
      paintRoomSwipe();
    }
  }
  function finishRoomSwipe(cancelled = false, event) {
    if (!roomSwipeGesture || (event && event.pointerId !== roomSwipePointer?.id)) return;
    const gesture = roomSwipeGesture, pointer = roomSwipePointer;
    roomSwipeGesture = null; roomSwipePointer = null;
    if (gesture.axis || cancelled) roomSwipeTapUntil = Date.now() + 400;
    const offset = roomSwipe.settle(gesture, cancelled);
    state.roomSwipeCode = offset ? gesture.code : ''; state.roomSwipeOffset = offset; state.roomSwipeDragging = false;
    paintRoomSwipe();
    if (pointer.content.hasPointerCapture?.(pointer.id)) pointer.content.releasePointerCapture(pointer.id);
  }
  async function swipeRoomAction(code, kind) {
    if (state.busy || pending || state.loading || state.roomsRefreshing || state.roomSwipeDragging) return;
    const room = state.memberRooms.find(r => r.code === code);
    if (!room || state.roomSwipeCode !== code) return;
    closeRoomSwipe();
    if (kind === 'hide') return removeRoomRecord(code);
    if (kind === 'delete' && roomSwipe.canDissolve(room)) return deleteRoom(code, true);
  }
  async function refreshRooms() {
    if (state.busy || pending || state.loading || state.roomsRefreshing) return;
    closeRoomSwipe();
    setState({ roomsRefreshing: true });
    try { await loadRooms(); } catch (e) { handleError(e); }
    finally { setState({ roomsRefreshing: false }); }
  }
  async function roomMenuAction(kind) {
    var room = state.roomMenu;
    if (!room || state.busy || pending) return;
    setState({ roomMenu: null });
    if (kind === "note") return setState({ noteRoom: room, roomNoteDraft: room.note || "" });
    if (kind === "hide") return removeRoomRecord(room.code);
    if (kind === "delete" && room.isHost && room.available !== false) return deleteRoom(room.code);
    if (kind === "leave" && room.canLeave) {
      if (!(await confirmRoomAction("leave", room))) return;
      if (state.busy || pending) return;
      setState({ busy: true });
      try {
        var fresh = await request("/api/rooms/" + room.code);
        setState({ busy: false });
        await mutate("/api/rooms/" + room.code + "/commands", { type: "leave", stage: fresh.stage }, "leave");
      } catch (e) { handleError(e); }
      finally { setState({ busy: false }); }
    }
  }
  async function removeRoomRecord(code) {
    if (state.busy || pending) return;
    setState({ busy: true, error: "" });
    try {
      if (!(await confirmRoomAction("hide", state.memberRooms.find(room => room.code === code) || { code }))) return;
      if (!alive || !foreground) return;
      setState({ busy: false });
      await mutate("/api/me/rooms/" + code, { action: "hide" }, "entryHide");
    } finally {
      setState({ busy: false });
    }
  }
  async function deleteRoom(code, fromSwipe = false) {
    if (state.busy || pending) return;
    setState({ busy: true, error: "" });
    try {
      var room = await request("/api/rooms/" + code + "/management");
      if (!room.isHost) throw new Error("只有当前房主可以删除牌桌");
      if (fromSwipe && !roomSwipe.canDissolve(room)) {
        await loadRooms();
        setState({ notice: "房间状态已更新，解散请使用房间管理" });
        return;
      }
      if (
        !(await confirmRoomAction("delete", room))
      )
        return;
      if (!alive || !foreground) return;
      setState({ busy: false });
      await mutate(
        "/api/rooms/" + code + "/delete",
        { stage: room.stage },
        "delete",
      );
    } catch (e) {
      if (e.status === 404) {
        await loadRooms();
        setState({ notice: "牌桌已删除或不存在" });
      } else handleError(e);
    } finally {
      setState({ busy: false });
    }
  }
  async function returnHome() {
    if (pending || state.busy) {
      setState({ error: "仍有未确认请求，请先重试原请求" });
      return;
    }
    clearRoom();
    setState({ notice: "" });
    try {
      await loadRooms();
    } catch (e) {
      handleError(e);
    }
  }

  // ===== room actions =====
  function seatAvatarError(el) {
    var url = el.dataset.seatAvatarUrl, seatNum = Number(el.dataset.seat);
    if (!alive || !url || !state.seats.some(s => s.seat === seatNum && s.avatarUrl === url)) return;
    seatAvatarFailures.add(url);
    setState({ seats: state.seats.map(s => s.avatarUrl === url ? { ...s, avatarFailed: true } : s) });
  }
  let playerCardSequence = 0;
  function closePlayerCard(restoreFocus = true) {
    const card = state.playerCard, seatNum = card?.seat;
    playerCardSequence++;
    setState({ playerCard: null, playerCardStats: null, playerCardLoading: false, playerCardError: "", playerCardStatus: "", playerCardBadge: null });
    if (restoreFocus && card?.scope === 'leaderboard') app.querySelector('[data-action="' + (state.page === 'monthly' ? 'monthlyPlayer' : 'rankPlayerCard') + '"][data-id="' + card.id + '"]')?.focus({ preventScroll: true });
    if (restoreFocus && seatNum != null) app.querySelector('[data-action="seat"][data-seat="' + seatNum + '"]')?.focus({ preventScroll: true });
  }
  async function openPlayerCard(seatNum) {
    const room = state.room, player = room?.players.find(p => p.seat === seatNum);
    if (!player || !foreground || state.actionDialog || state.dealtIdentityDialog || state.identityChange || state.fairyResult) return;
    const card = { id: player.statsId, seat: seatNum, name: player.name, isHost: player.isHost, sourceAvatarUrl: player.avatarUrl,
      avatarUrl: player.avatarUrl || "", initial: Array.from(player.name || "友")[0], avatarFailed: false };
    return loadPlayerCard(card, '/api/rooms/' + room.code + '/players/' + player.statsId + '/stats',
      () => state.room?.code === room.code && state.room?.stage === room.stage);
  }
  function openRankPlayerCard(id) {
    const row = state.rankBoard?.rows.find(row => row.publicId === id), route = routeSequence, rank = rankSequence;
    if (!row || state.page !== 'leaderboard' || !foreground || state.rankLoading || state.rankMoreLoading || state.rankVisibilitySaving) return;
    setState({ rankMineExpanded: false, rankRulesExpanded: false, rankMetricsExpanded: false });
    return loadPlayerCard({ scope: 'leaderboard', id, name: row.nickname, avatarUrl: row.avatarUrl || '',
      initial: Array.from(row.nickname || '友')[0], avatarFailed: !!row.avatarFailed }, '/api/leaderboard/players/' + encodeURIComponent(id) + '/stats',
      () => state.page === 'leaderboard' && route === routeSequence && rank === rankSequence);
  }
  async function loadPlayerCard(card, path, current) {
    const sequence = ++playerCardSequence;
    const active = () => alive && foreground && sequence === playerCardSequence && current();
    setState({ playerCard: card, playerCardStats: null, playerCardLoading: true, playerCardError: "", playerCardStatus: "", playerCardBadge: null });
    app.querySelector('.player-card-close')?.focus({ preventScroll: true });
    try {
      if (!card.id) throw new Error("当前服务暂不支持查看玩家战绩，请更新服务端后重试");
      const result = await request(path);
      if (!active()) return;
      if (!result?.player || !['available', 'untracked'].includes(result.status) ||
        result.status === 'available' && (!result.stats || !Array.isArray(result.stats.byFaction)))
        throw new Error('战绩暂时无法读取，请稍后重试');
      if (result.player.id !== card.id || card.seat != null && result.player.seat !== card.seat) return closePlayerCard(false);
      const rateLabel = value => value == null ? "—" : value.toFixed(1) + "%";
      const stats = result.status === "available" ? { ...result.stats, rateLabel: rateLabel(result.stats.winRate),
        byFaction: result.stats.byFaction.map(row => ({ ...row, rateLabel: rateLabel(row.winRate) })) } : null;
      let playerCard = card.scope === 'leaderboard' ? { ...card, name: result.player.name, initial: Array.from(result.player.name || '友')[0], avatarUrl: result.player.avatarUrl || '' } : card;
      const badges = (result.player.badges || []).map(badge => badgePresentation.presentPlayerBadge(badge) || { ...badge, artStyle: badgePresentation.badgeArtStyle(badge) });
      playerCard = { ...playerCard, badges, ownedBadgeCount: result.player.ownedBadgeCount, badgesLimited: result.player.badgesLimited };
      setState({ playerCard, playerCardStats: stats, playerCardStatus: result.status });
    } catch (e) {
      if (active()) setState({ playerCardError: e.message || "战绩读取失败，请重试" });
    } finally {
      if (active()) setState({ playerCardLoading: false });
    }
  }
  function seat(seatNum) {
    const r = state.room, s = state.seats.find(x => x.seat === seatNum);
    if (!r || !s || seatDisabled(s)) return;
    if (r.phase === "lobby") {
      if (s.mine) return confirmCommand("站起围观？", "站起后释放座位并取消准备，你仍留在房间，可点击空位重新坐下。", "stand");
      if (!s.occupied) return cmd("seat", { seat: seatNum });
    }
    return openPlayerCard(seatNum);
  }
  function toggleProposalSeat(seatNum) {
    const r = state.room;
    if (r?.phase !== "proposal" || r.flexible || r.leader !== r.me.seat || state.busy || state.hasPendingRequest || !state.network || !r.players.some(p => p.seat === seatNum)) return;
    const selected = state.selected.includes(seatNum) ? state.selected.filter(n => n !== seatNum) : [...state.selected, seatNum];
    setState({ selected, seats: state.seats.map(s => ({ ...s, selected: selected.includes(s.seat) })) });
  }
  function viewAvoidanceResult(raw) {
    if (!raw) return "";
    const value = avoidancePresentation.result(raw);
    const lines = value.lines || [value.detail];
    return '<div class="avoidance-result' + (value.effective ? ' is-effective' : '') + '"><div>' + esc(value.title) + '</div>' + lines.map(line => '<span>' + esc(line) + '</span>').join('') + '</div>';
  }
  async function openAvoidance() {
    const room = state.room;
    if (state.page !== 'table' || !room || room.phase !== 'lobby' || room.me.seat === null || state.busy || pending || !state.network) return;
    mask(); const gen = generation;
    setState({ avoidanceOpen: true, avoidanceLoading: true, avoidance: { balance: room.me.avoidance?.balance || 0 } });
    try {
      const value = await request('/api/rooms/' + room.code + '/avoidance');
      if (!alive || !foreground || gen !== generation || !state.avoidanceOpen || state.room?.code !== value.code || state.room.stage !== value.stage || value.phase !== 'lobby') return;
      setState({ ...avoidancePresentation.panel(value), avoidanceLoading: false });
      app.querySelector('.avoidance-close')?.focus({ preventScroll: true });
    } catch (error) { if (gen === generation && foreground) { closeAvoidance(); handleError(error); } }
  }
  function closeAvoidance() {
    generation++;
    setState({ avoidanceOpen: false, avoidanceLoading: false, avoidance: null, avoidanceDraft: '', avoidanceDraftName: '' });
    app.querySelector('[data-action="openAvoidance"]')?.focus({ preventScroll: true });
  }
  function viewAllocation(value, locked) {
    if (!value.detail) return '';
    const d = value.detail;
    const tiles = value.tiles.map(role => {
      const focused = value.focusId === role.id;
      return `<button type="button" class="avoidance-role${role.used ? ' is-selected' : ''}${focused ? ' is-focused' : ''}" data-action="chooseAvoidance" data-id="${esc(role.id)}" aria-pressed="${focused}" aria-label="${esc(role.name)}，已分配 ${role.used} 张"${locked ? ' disabled' : ''}>
        ${role.used ? '<span class="avoidance-choice-mark">' + role.used + '</span>' : ''}<img src="${esc(role.portrait)}" alt=""><div>${esc(role.label)}</div></button>`;
    }).join('');
    const levels = d.levels.map(level => `<button type="button" data-action="setAvoidanceAmount" data-count="${level.n}" class="${level.active ? 'active' : ''}" aria-pressed="${level.active}"${level.disabled || locked ? ' disabled' : ''}>${level.n} 张</button>`).join('');
    return `<div class="avoidance-grid">${tiles}</div><div class="card-allocation">
      <div class="allocation-hero"><img class="allocation-portrait" src="${esc(d.portrait)}" alt=""><div class="allocation-description"><span class="allocation-faction faction-${esc(d.faction)}">${esc(d.factionLabel)}</span><div class="allocation-name">${esc(d.label)}</div><span>${esc(d.rule)}</span></div></div>
      <div class="allocation-caption"><div>使用张数</div><span>本局最多 ${d.maxCards} 张</span></div>
      <div class="allocation-levels">${levels}</div><div class="allocation-meter" aria-hidden="true">${d.slots.map(slot => '<div class="' + (slot.covered ? 'covered' : '') + '"></div>').join('')}</div>
      <div class="allocation-coverage" role="status"><div>计划回避 ${d.covered} / ${d.count} 张</div><span>${d.remaining ? '仍有 ' + d.remaining + ' 张可能抽到' : '已选回避全部身份牌'}</span></div></div>`;
  }
  function viewAvoidance() {
    if (!state.avoidanceOpen || state.page !== 'table' || state.room?.phase !== 'lobby' || state.error || !modal.hidden) return '';
    const value = state.avoidance;
    const faction = value?.tab === 'faction', draft = state.avoidanceDraft;
    let tabs = '', body = '', footer = '';
    if (state.avoidanceLoading) {
      body = '<div class="avoidance-note" role="status">正在读取本局用卡…</div>';
      footer = btn('primary','closeAvoidance','知道了');
    } else {
      const balance = faction ? value.factionBalance : value.balance;
      const locked = !value.editable || !balance || state.busy || !!pending;
      tabs = '<div class="card-tabs">' + ['faction', 'avoidance'].map(tab => {
        const active = tab === 'faction' ? faction : !faction;
        const label = tab === 'faction' ? '阵营卡' : '<img class="card-tab-icon" src="/assets/table-cards.svg" alt="">回避卡';
        const stock = tab === 'faction' ? value.factionBalance || 0 : value.balance;
        return '<button type="button" data-action="switchCardTab" data-tab="' + tab + '" class="' + (active ? 'active' : '') + '" aria-pressed="' + active + '">' + label + ' <span class="card-stock">' + esc(stock) + '</span></button>';
      }).join('') + '</div>';
      body = '<div class="card-question">' + (faction ? '这局想加入哪个阵营？' : '点角色，分配回避卡') + '</div>';
      if (!balance || !value.editable) body += '<div class="avoidance-note">' + (!balance ? (faction ? '暂无阵营卡' : '暂无回避卡') : '当前无法使用本局用卡') + '</div>';
      if (faction) {
        body += '<div class="faction-choices">' + value.factions.map(option => {
          const chosen = draft === option.id;
          return '<button type="button" class="faction-choice faction-' + option.id + (chosen ? ' is-selected' : '') + '" data-action="chooseAvoidance" data-id="' + option.id + '" aria-pressed="' + chosen + '"' + (locked ? ' disabled' : '') + '>'
            + (chosen ? '<span class="card-check" aria-hidden="true">✓</span>' : '') + '<span class="faction-emblem" aria-hidden="true">'
            + (option.icon ? '<img src="' + esc(option.icon) + '" alt="">' : '<span class="faction-diamond"></span>') + '</span>' + esc(option.name) + '</button>';
        }).join('') + '</div>';
        if (value.exampleText) body += '<div class="faction-examples">' + value.examples.map(o => '<img src="' + esc(o.portrait) + '" alt="">').join('') + '<span>' + esc(value.exampleText) + '</span></div>';
      } else {
        body += viewAllocation(value, !value.editable || state.busy || !!pending);
      }
      if ((faction ? draft : value.total) && value.replaces) footer += '<div class="card-replace">确认后将替换「' + esc(value.replaces) + '」，原卡保留。</div>';
      footer += faction ? '<div class="card-settlement">发牌时尽量满足选择，生效才扣 1 张。</div>'
        : '<div class="allocation-summary"><div>已选 ' + (value.selectedRoles || 0) + ' 个角色</div><span>发牌生效时扣卡</span></div>';
      if (value.editable && (faction ? value.selectedFaction && value.selectedFaction === draft : value.clearSaved)) {
        footer += btn('secondary','cancelAvoidance',faction ? '取消阵营选择（不扣卡）' : '取消本局回避',null,state.busy || !!pending || !state.network);
      } else if (!value.editable || !balance) {
        footer += btn('primary','closeAvoidance','知道了');
      } else {
        const label = faction ? (draft ? (value.replaces ? '改用阵营卡 · 选择' : '选择') + state.avoidanceDraftName : '选择一个阵营') : '保存选择　|　' + value.total + ' 张';
        footer += btn('primary','saveAvoidance',label,null,(faction ? !draft : !value.canSave) || locked || !state.network);
      }
    }
    return '<div class="avoidance-backdrop" data-avoidance-backdrop><section class="avoidance-sheet" role="dialog" aria-modal="true" aria-labelledby="avoidance-title"><div class="avoidance-top"><div class="avoidance-handle" aria-hidden="true"></div><div class="avoidance-heading"><div class="avoidance-heading-copy"><div id="avoidance-title">本局用卡</div><span>' + (value?.boardLabel ? esc(value.boardLabel) + ' · ' : '') + '仅你可见</span></div><button type="button" class="avoidance-close" data-action="closeAvoidance" aria-label="关闭本局用卡">×</button></div>' + tabs + '</div><div class="avoidance-body' + (state.avoidanceLoading ? '' : ' card-short-body') + '"><div class="avoidance-fields">' + body + '</div></div><div class="avoidance-footer">' + footer + '</div></section></div>';
  }
  function ready() {
    cmd("ready", { ready: !state.room.me.ready });
  }
  function propose() {
    cmd("propose", { team: state.selected });
  }
  async function leave() {
    if (state.busy || pending || !state.room) return;
    var room = state.room;
    if (
      !(await confirmRoomAction("leave", room))
    )
      return;
    if (
      !foreground ||
      !state.room ||
      state.room.code !== room.code ||
      state.room.stage !== room.stage
    )
      return;
    cmd("leave", {}, "leave");
  }

  // ===== identity / private views =====
  var dealtIdentityReceipts;
  var identityHintPending = "";
  function identityDealKey() {
    var room = state.room;
    if (!room || !room.flexible || !room.game || room.me.seat == null ||
      ["lobby", "ended", "terminated"].includes(room.phase)) return "";
    return room.code + ":" + room.game + ":" + room.me.seat;
  }
  function identityReceipts() {
    if (!dealtIdentityReceipts) {
      var saved = safeParse(storage.get("dealtIdentityReceipts"));
      dealtIdentityReceipts = Array.isArray(saved) ? saved : [];
    }
    return dealtIdentityReceipts;
  }
  function rememberDealtIdentity() {
    var key = identityDealKey();
    if (!key) return;
    dealtIdentityReceipts = identityReceipts().filter(function (k) { return k !== key; }).concat(key).slice(-50);
    // Persist reminder receipts only; secrets stay in memory.
    storage.set("dealtIdentityReceipts", JSON.stringify(dealtIdentityReceipts));
  }
  function identityOverlayBlocked() {
    return !alive || !foreground || !state.room || state.error || !modal.hidden ||
      state.actionDialog || state.actionLoading || state.identityChange || state.fairyResult ||
      state.identityHistoryOpen || state.identityRoleHelpOpen || state.historyOpen || state.toolType || state.showRoomRules || state.showRoomSettings || state.showBoardDetails;
  }
  function showDealtIdentity() {
    var key = identityDealKey();
    if (!key || state.room.me.identityRevision > 0 || identityOverlayBlocked()) return false;
    if (state.dealtIdentityDialog) return true;
    if (identityReceipts().includes(key)) return false;
    mask();
    setState({ dealtIdentityDialog: true });
    var first = app.querySelector && app.querySelector('[data-action="revealDealtIdentity"]');
    if (first) first.focus({ preventScroll: true });
    return true;
  }
  async function revealDealtIdentity() {
    if (!state.dealtIdentityDialog || state.busy || !state.network || !foreground) return;
    var key = identityDealKey(), stage = state.room.stage, gen = ++generation;
    setState({ busy: true });
    try {
      var secret = await request("/api/rooms/" + roomCode + "/private");
      if (!alive || !foreground || gen !== generation || !state.dealtIdentityDialog ||
        key !== identityDealKey() || state.room.stage !== stage || secret.stage !== stage) return;
      rememberDealtIdentity();
      setState({ dealtIdentitySecret: {
        role: secret.role, faction: secret.faction, factionTone: factionTone(secret.faction),
        cardArt: ["queens","camlann"].includes(state.room.board) ? secret.cardArt : null,
        information: secret.information, skillStatus: secret.skillStatus,
        avoidance: secret.factionCard || secret.avoidance,
      } });
      var close = app.querySelector && app.querySelector('.dealt-identity-dialog [data-action="closeDealtIdentity"]');
      if (close) close.focus({ preventScroll: true });
    } catch (e) {
      if (gen === generation && foreground) handleError(e);
    } finally {
      setState({ busy: false });
    }
  }
  function closeDealtIdentity() {
    if (!state.dealtIdentityDialog) return;
    rememberDealtIdentity();
    mask();
    if (!storage.get("identityEntryHintSeen")) identityHintPending = identityDealKey();
    showIdentityHintWhenVisible();
    var entry = app.querySelector && app.querySelector('[data-action="reveal"]');
    if (entry) entry.focus({ preventScroll: true });
  }
  function showIdentityHintWhenVisible() {
    if (!identityHintPending || identityHintPending !== identityDealKey() || identityOverlayBlocked() ||
      state.dealtIdentityDialog || state.revealed || !app.querySelector) return;
    var anchor = app.querySelector(".room-identity-anchor");
    if (!anchor) return;
    var rect = anchor.getBoundingClientRect();
    if (rect.height <= 0 || rect.top < 0 || rect.bottom > window.innerHeight) return;
    identityHintPending = "";
    storage.set("identityEntryHintSeen", "1");
    setState({ identityHintVisible: true });
  }
  function dismissIdentityHint() {
    identityHintPending = "";
    setState({ identityHintVisible: false });
  }
  async function reveal() {
    dismissIdentityHint();
    if (state.revealed) {
      const fromRoleHelp = state.identityRoleHelpOpen;
      mask();
      if (fromRoleHelp) app.querySelector('.room-identity')?.focus({ preventScroll: true });
      return;
    }
    if (state.busy || !state.network) return;
    generation++;
    var gen = generation;
    var stage = state.room.stage;
    setState({ busy: true, error: "" });
    try {
      var secret = await request("/api/rooms/" + roomCode + "/private");
      if (
        foreground &&
        alive &&
        gen === generation &&
        secret.stage === stage &&
        state.room &&
        state.room.stage === stage
      ) {
        secret.factionTone = factionTone(secret.faction);
        rememberDealtIdentity();
        setState({ revealed: true, secret: secret, identityHelpExpanded: false });
      }
    } catch (e) {
      handleError(e);
    } finally {
      setState({ busy: false });
    }
  }
  function toggleIdentityHelp(el) {
    const surface = el?.dataset?.surface;
    const secret = surface === "dealt" ? state.dealtIdentityDialog && state.dealtIdentitySecret
      : surface === "change" ? state.identityChangeRevealed && state.identityChange
      : surface === "role" && state.identityRoleHelpOpen && state.revealed && state.secret;
    if (state.error || !secret) return;
    const info = identityVision.presentIdentity(secret);
    if (!info.ability || (surface === "role" && !info.roleOverview.hasDetails)) return;
    setState({ identityHelpExpanded: !state.identityHelpExpanded });
    app.querySelector(`[data-action="toggleIdentityHelp"][data-surface="${surface}"]`)?.focus({ preventScroll: true });
  }
  function openIdentityRoleHelp() {
    if (!state.revealed || !state.secret || state.dealtIdentityDialog || state.resultDialog || state.honorDialog ||
      identityOverlayBlocked() || !identityVision.presentIdentity(state.secret).showRoleHelp) return;
    closePlayerCard(false);
    setState({ identityRoleHelpOpen: true, identityHelpExpanded: false });
    app.querySelector('[data-action="closeIdentityRoleHelp"]')?.focus({ preventScroll: true });
  }
  function closeIdentityRoleHelp() {
    setState({ identityRoleHelpOpen: false, identityHelpExpanded: false });
    app.querySelector('[data-action="openIdentityRoleHelp"]')?.focus({ preventScroll: true });
  }
  function openIdentityHistory() {
    var history = state.secret?.identityHistory || [];
    if (!state.revealed || history.length < 2 || identityOverlayBlocked()) return;
    closePlayerCard(false);
    setState({ identityHistoryOpen: true, identityHistoryExpandedId: history.find(record => !record.current)?.id ?? null });
    app.querySelector('.identity-history-close')?.focus({ preventScroll: true });
  }
  function closeIdentityHistory() {
    setState({ identityHistoryOpen: false, identityHistoryExpandedId: null });
    app.querySelector('[data-action="openIdentityHistory"]')?.focus({ preventScroll: true });
  }
  function toggleIdentityHistory(el) {
    var id = Number(el.dataset.id);
    if (!state.identityHistoryOpen || !state.secret?.identityHistory?.some(record => record.id === id && !record.current)) return;
    setState({ identityHistoryExpandedId: state.identityHistoryExpandedId === id ? null : id });
  }
  function hideIdentityHistory() {
    mask();
    app.querySelector('[data-action="reveal"]')?.focus({ preventScroll: true });
  }
  function closeAction() {
    actionGeneration++;
    setState({
      actionDialog: false,
      actionSecret: null,
      actionLoading: false,
      actionLabel: "",
      actionChoices: [],
      voteSkills: [],
      voteSkillIndex: 0,
      hunterModes: false,
      hunterMode: "",
      hunterChoices: [],
      actionTargets: [],
      draftChoice: "",
      draftLabel: "",
      stagedChoice: false,
      skillAction: false, skillTitle: "", skillHint: "", skillTargets: [], skillOtherChoices: [], skillBodyHeight: 0,
      skillTargetMode: "", skillTargetMeta: "", skillTargetCaption: "", skillSwordHint: "", skillConsequence: "", skillConfirmLabel: "",
      swapOptions: [],
      swapSeats: [],
      swapPlayers: [],
    });
  }
  async function openAction() {
    var room = state.room;
    if (
      !room ||
      !room.needsSubmission ||
      room.me.submitted ||
      !foreground ||
      !state.network ||
      state.actionLoading
    )
      return;
    mask();
    var gen = actionGeneration;
    setState({ actionLoading: true });
    try {
      var response = await request("/api/rooms/" + roomCode + "/private");
      var r = state.room;
      if (
        !alive ||
        !foreground ||
        gen !== actionGeneration ||
        !r ||
        r.stage !== room.stage ||
        response.stage !== room.stage ||
        r.me.submitted
      )
        return;
      if (!response.action) return;
      promptedActionStage = room.stage;
      actionDraftStage = room.stage;
      var swapOptions = (response.action.choices || []).filter(function (v) {
        return /^swap:\d+:\d+$/.test(v);
      });
      var swapSeatsSet = new Set(
        swapOptions.flatMap(function (v) {
          return v.split(":").slice(1).map(Number);
        }),
      );
      var hunterChoices = response.action.hunterModes ? response.action.options : [];
      const finalTarget = !!room.knights && response.action.kind === "target";
      const actionChoices = finalTarget ? response.action.targets.map(t => ({ value: "target:" + t.seat, label: t.seat ? "最终盘刀 " + t.seat + "号" : "本次空刀" })) : response.action.hunterModes ? [{ value: "mode:detonate", label: "主动技能" }, { value: "mode:passive", label: "被动技能" }, { value: "pass", label: "本轮不开枪" }] : (response.action.choices || [])
          .filter(function (v) {
            return swapOptions.indexOf(v) === -1;
          })
          .map(function (value) {
            var opt = (response.action.options || []).filter(function (o) {
              return o.value === value;
            })[0];
            return {
              value: value,
              label: (opt && opt.label) || CHOICES[value] || value,
            };
          });
      setState({
        actionDialog: true,
        actionLabel: response.action.label,
        voteSkills: roomSheets.voteSkillChoices(response.action),
        voteSkillIndex: 0,
        hunterModes: !!response.action.hunterModes,
        hunterMode: "",
        hunterChoices: hunterChoices,
        stagedChoice: finalTarget || ["crown", "teamVote", "quest", "skillPrepare", "skillTurn", "paladinTurn", "hunterTurn", "fairy"].includes(room.phase),
        draftChoice: "",
        draftLabel: "",
        swapOptions: swapOptions,
        swapSeats: [],
        swapPlayers: (room.players || [])
          .filter(function (p) {
            return response.action.choices?.includes("mercy") || swapSeatsSet.has(p.seat);
          })
          .map(function (p) {
            return { seat: p.seat, name: p.name, selected: false };
          }),
        actionChoices,
        ...skillView(room, actionChoices, !!response.action.hunterModes, "", swapOptions, response.action.unavailableHint, response.action.swordHint),
        actionTargets: response.action.targets || [],
      });
    } catch (e) {
      if (gen === actionGeneration && foreground) handleError(e);
    } finally {
      if (gen === actionGeneration) setState({ actionLoading: false });
    }
  }
  async function revealActionIdentity() {
    if (state.actionSecret) {
      setState({ actionSecret: null });
      return;
    }
    var room = state.room;
    if (
      !state.actionDialog ||
      !room ||
      room.phase !== "identity" ||
      room.me.submitted ||
      !foreground ||
      state.busy ||
      !state.network
    )
      return;
    var gen = actionGeneration;
    setState({ busy: true });
    try {
      var secret = await request("/api/rooms/" + roomCode + "/private");
      if (
        alive &&
        foreground &&
        state.actionDialog &&
        gen === actionGeneration &&
        state.room &&
        state.room.stage === room.stage &&
        secret.stage === room.stage &&
        !state.room.me.submitted
      ) {
        setState({
          actionSecret: {
            role: secret.role,
            faction: secret.faction,
            factionTone: factionTone(secret.faction),
            information: secret.information,
            skillStatus: secret.skillStatus,
            avoidance: secret.factionCard || secret.avoidance,
          },
        });
      }
    } catch (e) {
      if (gen === actionGeneration && foreground) handleError(e);
    } finally {
      setState({ busy: false });
    }
  }
  async function submitChoice(value) {
    if (state.hunterModes && value.indexOf("mode:") === 0) {
      if (state.busy || state.hasPendingRequest || !state.network || !foreground || !state.actionDialog || !state.room || state.room.me.submitted || state.room.stage !== actionDraftStage) return;
      if (!state.actionChoices.some(c => c.value === value)) return;
      var mode = value.split(":")[1];
      const actionChoices = mode ? state.hunterChoices.filter(function (o) { return o.value.indexOf(mode + ":") === 0; }).concat([{value: "mode:", label: "返回选择技能方式"}]) : [{value: "mode:detonate", label: "主动技能"}, {value: "mode:passive", label: "被动技能"}, {value: "pass", label: "本轮不开枪"}];
      setState({ hunterMode: mode, actionChoices, draftChoice: "", draftLabel: "",
        ...skillView(state.room, actionChoices, true, mode, state.swapOptions) });
      return;
    }
    var room = state.room;
    if (!room) return;
    if (state.stagedChoice) {
      if (
        state.busy ||
        state.hasPendingRequest ||
        !state.network ||
        state.room.me.submitted ||
        !foreground ||
        !state.actionDialog ||
        room.stage !== actionDraftStage
      )
        return;
      if (value === "pick-skill-target" && state.skillPassLabel && state.draftChoice === "pass") {
        setState({ draftChoice: "", draftLabel: "", ...skillSelectionView("", state.skillTargetMode) });
        return;
      }
      var choice = state.actionChoices.filter(function (c) {
        return c.value === value;
      })[0];
      if (choice) setState({ draftChoice: value, draftLabel: state.skillAction ? skillDraftLabel(choice, state.hunterModes, state.skillTargetMode) : choice.label,
        swapSeats: [], swapPlayers: state.swapPlayers.map(p => ({ ...p, selected: false })),
        ...skillSelectionView(value, state.skillTargetMode) });
      return;
    }
    if (
      ["skillPrepare", "skillTurn", "paladinTurn", "hunterTurn", "fairy"].indexOf(
        room.phase,
      ) !== -1
    ) {
      var choice2 = state.actionChoices.filter(function (c) {
        return c.value === value;
      })[0];
      var label = (choice2 && choice2.label) || value;
      return confirmCommand("确认使用技能？", label + "。提交后不可更改。", "submit", {
        value: value,
      });
    }
    cmd("submit", { value: value });
  }
  function confirmChoice() {
    if (
      state.busy ||
      state.hasPendingRequest ||
      !foreground ||
      !state.actionDialog ||
      !state.stagedChoice ||
      !state.room ||
      state.room.stage !== actionDraftStage ||
      state.room.me.submitted ||
      !state.network
    )
      return;
    var value = state.draftChoice;
    if (!value || value.startsWith("mode:") ||
      !(state.actionChoices.some(c => c.value === value) ||
        (state.skillAction && state.swapOptions.includes(value)))) return;
    if (value === "mercy") {
      if (state.swapSeats.length === 3) return cmd("submit", { value, seats: [...state.swapSeats] });
      return;
    }
    const voteSkill = state.voteSkills[state.voteSkillIndex]?.value;
    cmd("submit", { value: state.skillTargetMode === "final" ? Number(value.split(":")[1]) : value, ...(voteSkill ? { voteSkill } : {}) });
  }
  async function submitTarget(seatNum) {
    return confirmCommand(
      "确认提交？",
      state.room.phase === "openingStrike" ? `开局刺杀 ${seatNum} 号？` : "提交 " + seatNum + " 号为最终目标，确认后不可更改。",
      "submit",
      { value: seatNum },
    );
  }
  function toggleSwapSeat(seatNum) {
    if (
      state.busy ||
      state.hasPendingRequest ||
      !state.network ||
      !foreground ||
      !state.actionDialog ||
      !state.room ||
      state.room.me.submitted ||
      state.room.stage !== actionDraftStage
    )
      return;
    if (!state.swapPlayers.some(function (p) {
      return p.seat === seatNum && !p.disabledReason;
    }))
      return;
    var selected =
      state.swapSeats.indexOf(seatNum) !== -1
        ? state.swapSeats.filter(function (s) {
            return s !== seatNum;
          })
        : state.swapSeats.length < (state.draftChoice === "mercy" ? 3 : 2)
          ? state.swapSeats.concat([seatNum])
          : state.swapSeats;
    const pair = selected.slice().sort((a, b) => a - b).join(":");
    const draft = state.swapOptions.find(v => v.split(":").slice(1).map(Number).sort((a, b) => a - b).join(":") === pair);
    setState({
      ...(state.skillAction ? { draftChoice: draft || "", draftLabel: draft ? "交换 " + selected.slice().sort((a, b) => a - b).join(" 号与 ") + " 号" : "" } : {}),
      ...skillSelectionView(draft || "", state.skillTargetMode, selected),
      swapSeats: selected,
      swapPlayers: state.swapPlayers.map(function (p) {
        return { ...p, selected: selected.indexOf(p.seat) !== -1 };
      }),
    });
  }
  async function confirmSwap() {
    if (
      state.busy ||
      !state.network ||
      !foreground ||
      !state.actionDialog ||
      !state.room ||
      state.room.stage !== actionDraftStage ||
      state.swapSeats.length !== 2
    )
      return;
    var seats = state.swapSeats.slice().sort(function (a, b) {
      return a - b;
    });
    var value = (state.swapOptions || []).filter(function (v) {
      var parts = v
        .split(":")
        .slice(1)
        .map(Number)
        .sort(function (a, b) {
          return a - b;
        });
      return parts.join(":") === seats.join(":");
    })[0];
    if (!value) return;
    return confirmCommand(
      "确认秘密换号？",
      "交换 " + seats[0] + " 号与 " + seats[1] + " 号。提交后不可更改。",
      "submit",
      { value: value },
    );
  }
  async function showFairyResult() {
    var room = state.room;
    if (!room || state._fairyLoading) return;
    state._fairyLoading = true;
    var gen = generation;
    try {
      var secret = await request("/api/rooms/" + room.code + "/private");
      if (
        alive &&
        foreground &&
        generation === gen &&
        state.room &&
        state.room.code === room.code &&
        state.room.stage === secret.stage &&
        state.room.me.fairyResultPending &&
        !state.identityChange &&
        secret.fairyResult
      ) {
        closeAction();
        setState({
          fairyResult: secret.fairyResult,
          fairyResultRevealed: false,
          revealed: false,
          secret: null,
          identityHelpExpanded: false,
          identityRoleHelpOpen: false,
          identityHistoryOpen: false,
          identityHistoryExpandedId: null,
        });
      }
    } catch (e) {
      handleError(e);
    } finally {
      state._fairyLoading = false;
    }
  }
  async function acknowledgeFairyResult() {
    if (state.busy || pending || state._fairyAckConfirm || !alive || !foreground || !state.fairyResultRevealed || !state.fairyResult) return;
    var result = state.fairyResult;
    state._fairyAckConfirm = true;
    try {
      setState({ fairyResult: null, fairyResultRevealed: false });
      return cmd("ackFairyResult", { revision: result.revision });
    } finally {
      state._fairyAckConfirm = false;
    }
  }
  async function showIdentityChange() {
    var room = state.room;
    if (!room || state._identityLoading) return;
    state._identityLoading = true;
    var gen = generation;
    try {
      var secret = await request("/api/rooms/" + room.code + "/private");
      if (
        foreground &&
        alive &&
        generation === gen &&
        state.room &&
        state.room.code === room.code &&
        state.room.stage === secret.stage &&
        state.room.me.identityChanged
      ) {
        closeAction();
        secret.factionTone = factionTone(secret.faction);
        setState({
          identityChange: secret,
          identityChangeRevealed: false,
          revealed: false,
          secret: null,
          identityHelpExpanded: false,
          identityRoleHelpOpen: false,
          identityHistoryOpen: false,
          identityHistoryExpandedId: null,
        });
      }
    } catch (e) {
      handleError(e);
    } finally {
      state._identityLoading = false;
    }
  }
  function acknowledgeIdentity() {
    if (state.busy || !state.identityChangeRevealed) return;
    var revision = state.identityChange && state.identityChange.identityRevision;
    if (revision === undefined) return;
    setState({ identityChange: null, identityChangeRevealed: false, identityHelpExpanded: false });
    cmd("ackIdentity", { revision: revision });
  }

  // ===== host tools =====
  function openTool(kind, voteStage) {
    var room = state.room;
    if (!room || !room.canUseTools || room.phase === "quest" || state.busy || pending) return;
    const toolFromVote = voteStage !== undefined;
    if (!toolFromVote && state.toolType === kind) return;
    if (toolFromVote && (voteStage !== room.stage || kind !== "quest")) return;
    const toolSeats = toolFromVote ? roomSheets.reusableQuestTeam(room)
      : ["vote", "quest"].includes(kind) ? room.team.slice() : [];
    if (toolFromVote && !toolSeats.length) return;
    toolStage = room.stage;
    setState({
      toolType: kind, toolFromVote,
      toolTitle:
        {
          skills: "使用技能",
          conversion: "身份转换",
          fairy: "仙女查验",
        }[kind] || "",
      toolDescription:
        {
          skills:
            "全员同时提交。再次发起会进入下一轮，新身份技能随之生效。",
          conversion: "抽取一张转换牌，按牌面决定兰斯洛特是否交换阵营。",
          fairy: "仅仙女持有者选择目标，私密查验并传递仙女。",
        }[kind] || "",
      toolSeats: toolSeats,
      toolThreshold: room.board === "camlann" && room.round === 4 ? 2 : 1,
      toolPlayers: room.players
        .filter(function (p) {
          return kind === "assassination" || p.alive !== false;
        })
        .map(function (p) {
          return {
            seat: p.seat,
            name: p.name,
            alive: p.alive,
            selected: toolSeats.indexOf(p.seat) !== -1,
          };
        }),
    });
    if (kind === "vote" || kind === "quest") app.querySelector('.team-tool-tabs [aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  function closeTool() {
    const { toolFromVote, toolType } = state;
    setState({ toolType: "", toolFromVote: false, toolTitle: "", toolDescription: "" });
    if (toolType === "vote" || toolType === "quest") {
      const opener = toolFromVote ? '.reuse-team' : '.tool-actions [data-kind="' + toolType + '"]';
      app.querySelector(opener)?.focus({ preventScroll: true });
    }
  }
  function toggleToolSeat(seatNum) {
    if (state.busy) return;
    var r = state.room;
    var toolSeats =
      r.knights && state.toolType === "assassination"
        ? [seatNum]
        : state.toolSeats.indexOf(seatNum) !== -1
          ? state.toolSeats.filter(function (s) {
              return s !== seatNum;
            })
          : state.toolSeats.concat([seatNum]);
    setState({
      toolSeats: toolSeats,
      toolPlayers: state.toolPlayers.map(function (p) {
        return {
          seat: p.seat,
          name: p.name,
          alive: p.alive,
          selected: toolSeats.indexOf(p.seat) !== -1,
        };
      }),
    });
  }
  function pickToolThreshold(value) {
    if (state.busy) return;
    if ([1, 2].indexOf(value) !== -1) setState({ toolThreshold: value });
  }
  async function launchTool() {
    if (!state.toolType || state.busy || pending || !state.network) return;
    var room = state.room;
    if (!room || room.stage !== toolStage || (state.toolFromVote && !roomSheets.reusableQuestTeam(room).length)) {
      closeTool();
      setState({ error: "阶段已变化，请重新选择操作" });
      return;
    }
    var kind = state.toolType;
    var extra = {
      kind: kind,
      team: state.toolSeats.slice(),
      threshold: state.toolThreshold,
      actor: state.toolSeats[0],
      replace: room.hasActiveOperation,
    };
    if (kind === "quest" && (!extra.team.length || extra.threshold > extra.team.length)) {
      setState({ error: "请选择任务队员，失败票门槛不能超过队员人数" });
      return;
    }
    if (
      room.hasActiveOperation &&
      !(await confirm(
        "作废当前操作并切换？",
        "当前尚未结算的提交将作废，已结算记录和玩家身份保留。",
      ))
    )
      return;
    if (!foreground || !state.room || state.room.stage !== room.stage) return;
    closeTool();
    cmd("beginActivity", extra);
  }

  // ===== clipboard / misc =====
  async function copyText(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText)
        await navigator.clipboard.writeText(text);
      else throw new Error("unsupported");
      toast(okMsg);
    } catch (e) {
      handleError({ message: "复制失败，请手动记录", status: 400 });
    }
  }
  function connectionInfo() {
    var content = !state.network || state.needsLogin || !state.serverConnected
      ? "连接尚未确认，请检查网络或重试。"
      : state.busy || state.loading || state.roomsRefreshing || pending
        ? "正在确认操作，请稍候。"
        : "最近一次服务器请求成功。";
    confirm("连接状态", content, false);
  }

  // ===== settings dialog =====
  function emptySettings() {
    return {
      loading: true,
      busy: false,
      authorized: false,
      error: "",
      room: null,
      boards: [],
      capacities: [],
      choices: [],
      capacity: 0,
      boardId: "",
      visible: false,
      fairyEnabled: false,
      scoreEnabled: false,
      badgeEnabled: false,
      recordPurpose: "normal",
      dirty: false,
      pendingKick: !!settingsKickPending && settingsKickPending.code === roomCode,
      pendingSave: !!settingsSavePending && settingsSavePending.code === roomCode,
    };
  }
  function toggleRoomSettings() {
    if (!state.room || !state.room.me.isHost || state.busy) return;
    if (state.showRoomSettings) {
      closeSettings();
      return;
    }
    mask();
    state.showRoomSettings = true;
    state.settings = emptySettings();
    render();
    loadSettings();
  }
  function closeSettings() {
    if (state.settings?.busy) return;
    state.showRoomSettings = false;
    state.settings = null;
    render();
  }
  async function loadSettings(quiet = false) {
    var s = state.settings;
    if (!s || (s.busy && !quiet)) return;
    setSettings(quiet ? { error: "" } : { loading: true, error: "", authorized: false });
    try {
      if (!/^\d{6}$/.test(roomCode || "")) throw new Error("房间号无效");
      await login();
      var room = await request("/api/rooms/" + roomCode);
      if (!room.me.isHost) throw Object.assign(new Error("仅房主管理员可访问房间设置"), { status: 403 });
      var boards = (await request("/api/boards")).boards;
      if (!alive || state.settings !== s) return;
      settingsOriginal = room;
      var capacities = [
        ...new Set(
          boards
            .filter(function (b) {
              return b.available;
            })
            .flatMap(function (b) {
              return b.counts;
            }),
        ),
      ]
        .filter(function (n) {
          return room.players.every(function (p) {
            return p.seat <= n;
          });
        })
        .sort(function (a, b) {
          return a - b;
        });
      setSettings({
        authorized: true,
        room: room,
        boards: boards,
        capacities: capacities,
        capacity: room.capacity,
        boardId: room.board,
        visible: room.showSkillDetails === true,
        fairyEnabled: room.fairyEnabled === true,
        scoreEnabled: room.scoreSettings?.enabled === true,
        badgeEnabled: room.badgeSettings?.enabled === true,
        recordPurpose: room.recordSettings?.purpose || "normal",
        dirty: false,
      });
      updateSettingsChoices(room.capacity, room.board);
    } catch (e) {
      if (alive && state.settings === s) setSettings({ error: e.message, authorized: e.status === 403 ? false : s.authorized });
    } finally {
      if (alive && state.settings === s) setSettings({ loading: false });
    }
  }
  function updateSettingsChoices(capacity, boardId) {
    var s = state.settings;
    if (!s) return;
    var choices = s.boards.filter(function (b) {
      return b.available && b.counts.indexOf(capacity) !== -1;
    });
    var selected =
      choices.filter(function (b) {
        return b.id === boardId;
      })[0] || choices[0];
    if (!selected) return;
    setSettings({
      fairyEnabled: capacity !== s.capacity ? capacity >= 8 : s.fairyEnabled,
      scoreEnabled: capacity === s.capacity && selected.id === s.boardId && s.scoreEnabled,
      capacity: capacity,
      boardId: selected.id,
      choices: choices,
      visible: ["knights", "knights-10", "knights-11", "knights-13"].includes(selected.id) ? s.visible : false,
    });
    updateSettingsDirty();
  }
  function updateSettingsDirty() {
    var s = state.settings;
    var r = settingsOriginal;
    setSettings({
      dirty:
        !!r &&
        (s.fairyEnabled !== (r.fairyEnabled === true) ||
          !!r.badgeSettings && s.badgeEnabled !== r.badgeSettings.enabled ||
          !!r.scoreSettings && s.scoreEnabled !== r.scoreSettings.enabled ||
          !!r.recordSettings && s.recordPurpose !== r.recordSettings.purpose ||
          s.capacity !== r.capacity ||
          s.boardId !== r.board ||
          s.visible !== (["knights", "knights-10", "knights-11", "knights-13"].includes(r.board) && r.showSkillDetails === true)),
    });
  }
  function settingsLocked() {
    var s = state.settings;
    return !s || s.loading || s.busy || s.pendingKick || s.pendingSave || !s.authorized;
  }
  async function toggleProtectedSetting(kind, enabled) {
    const s = state.settings, original = settingsOriginal;
    if (settingsLocked() || !s.room?.[kind + "Settings"]?.editable) return;
    let password;
    if (enabled) {
      setSettings({ busy: true, error: "" });
      password = await confirm(kind === "score" ? "开启本局计分" : "开启徽章获取", "",
        true, "开启", null, null, false, { variant: "room-password" });
      if (state.settings !== s) return;
      setSettings({ busy: false });
      if (typeof password !== "string" || !alive || !foreground || !state.showRoomSettings || settingsOriginal !== original) return;
    }
    setSettings({ [kind + "Enabled"]: enabled });
    updateSettingsDirty();
    return settingsSave(password);
  }
  async function settingsSave(password) {
    var s = state.settings;
    if (!s || s.busy || s.pendingKick || !s.authorized || (!s.dirty && !s.pendingSave)) return;
    if (!settingsSavePending || settingsSavePending.code !== roomCode) {
      settingsSavePending = { id: requestId(), code: roomCode, data: {
        type: "updateSettings", stage: settingsOriginal.stage,
        board: s.boardId, capacity: s.capacity, visible: s.visible, fairyEnabled: s.fairyEnabled,
        ...(typeof password === "string" ? { settingsPassword: password } : {}),
        ...(settingsOriginal.badgeSettings ? { badgeEnabled: s.badgeEnabled } : {}),
        ...(settingsOriginal.scoreSettings ? { scoreEnabled: s.scoreEnabled } : {}),
        ...(settingsOriginal.recordSettings ? { recordPurpose: s.recordPurpose } : {}),
      } };
    }
    var saved = settingsSavePending;
    setSettings({ busy: true, pendingSave: true, error: "" });
    try {
      await login();
      await request("/api/rooms/" + saved.code + "/commands", "POST", saved.data, saved.id);
      if (settingsSavePending === saved) settingsSavePending = null;
      if (!alive || state.settings !== s) return;
      setSettings({ dirty: false, pendingSave: false });
      await loadSettings(true);
    } catch (e) {
      if (e.status && e.status < 500 && ![401, 429].includes(e.status) && settingsSavePending === saved)
        settingsSavePending = null;
      if (!alive || state.settings !== s) return;
      const passwordSave = typeof saved.data.settingsPassword === "string";
      const showPasswordError = passwordSave && e.status === 400;
      if (!settingsSavePending && passwordSave) {
        setSettings({ badgeEnabled: !!settingsOriginal.badgeSettings?.enabled, scoreEnabled: !!settingsOriginal.scoreSettings?.enabled });
        updateSettingsDirty();
      }
      setSettings({ error: showPasswordError ? "" : e.message, pendingSave: settingsSavePending === saved,
        authorized: e.status === 403 ? false : s.authorized });
      if (showPasswordError && state.showRoomSettings) {
        await confirm("开启失败", e.message, false, "知道了");
      } else if (e.status === 409) {
        await loadSettings(true);
        setSettings({ error: "房间状态已变化，已刷新设置，请重新修改。" });
      }
    } finally {
      if (alive && state.settings === s) setSettings({ busy: false });
    }
  }
  async function settingsBack() {
    var s = state.settings;
    if (s?.busy) return;
    if (s && (s.dirty || s.pendingKick || s.pendingSave)) {
      if (!(await confirm("返回牌桌？", s.pendingKick ? "移出结果尚未确认，请重新进入房间设置重试确认。" : s.pendingSave ? "保存结果尚未确认，请重新进入设置重试。" : "未保存的修改将放弃。"))) return;
    }
    closeSettings();
  }
  async function kickFromSettings(seat) {
    var s = state.settings;
    if (!s || s.busy || s.pendingKick || s.pendingSave || !s.authorized || !s.room || !s.room.canKick || state.busy || pending) return;
    var target = s.room.players.find(function (p) { return p.seat === seat && p.seat !== s.room.me.seat; });
    if (!target) return;
    var code = roomCode;
    var data = { type: "kick", stage: s.room.stage, seat: seat, targetId: target.managementId, confirm: true };
    setSettings({ busy: true });
    var ok = await confirm("移出玩家？", "将 " + seat + "号 · " + target.name + " 移出房间，其他玩家和已有对局记录保留。准备阶段可凭房间码重新加入。", true, "移出");
    if (state.settings !== s) return;
    setSettings({ busy: false });
    if (!ok || !alive || !foreground || code !== roomCode) return;
    settingsKickPending = { id: requestId(), data: data, code: code };
    return sendKick();
  }
  async function sendKick() {
    var s = state.settings;
    var requestData = settingsKickPending;
    if (!s || s.busy || !requestData || requestData.code !== roomCode) return;
    var draft = s.dirty ? { capacity: s.capacity, boardId: s.boardId, visible: s.visible, fairyEnabled: s.fairyEnabled, scoreEnabled: s.scoreEnabled, badgeEnabled: s.badgeEnabled, recordPurpose: s.recordPurpose } : null;
    setSettings({ busy: true, pendingKick: true, error: "" });
    try {
      await login();
      await request("/api/rooms/" + requestData.code + "/commands", "POST", requestData.data, requestData.id);
      settingsKickPending = null;
      if (!alive || state.settings !== s) return;
      setSettings({ busy: false, pendingKick: false });
      await loadSettings();
      if (state.settings === s && s.authorized && draft) {
        setSettings({ visible: draft.visible });
        updateSettingsChoices(draft.capacity, draft.boardId);
        setSettings({ fairyEnabled: draft.fairyEnabled, scoreEnabled: draft.scoreEnabled, badgeEnabled: draft.badgeEnabled, recordPurpose: draft.recordPurpose });
        updateSettingsDirty();
      }
      if (foreground) toast("玩家已移出");
      await refresh();
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401 && e.status !== 429) settingsKickPending = null;
      if (!alive || state.settings !== s) return;
      setSettings({ error: e.message, pendingKick: !!settingsKickPending, authorized: e.status === 403 ? false : s.authorized });
      if (e.status === 409) {
        setSettings({ busy: false });
        await loadSettings();
        setSettings({ error: "房间或座位已变化，已刷新，请重新选择要移出的玩家。" });
      }
    } finally {
      if (alive && state.settings === s) setSettings({ busy: false });
    }
  }
  async function transferFromSettings(seat) {
    var s = state.settings;
    if (!s || s.busy || s.pendingKick || s.pendingSave || !s.authorized || !s.room || state.busy || pending)
      return;
    var target = s.room.players.filter(function (p) {
      return p.seat === seat && p.seat !== s.room.me.seat;
    })[0];
    if (!target) return;
    if (
      !(await confirm(
        "移交房主？",
        "房主身份将移交给 " +
          seat +
          "号 · " +
          target.name +
          "，你不再拥有管理权限。对局中也可移交，新房主立即接管流程。" +
          (s.dirty ? "未保存的房间设置将放弃。" : ""),
      ))
    )
      return;
    if (!alive || !foreground || !state.room) return;
    var id = requestId();
    var data = { type: "transfer", stage: state.room.stage, seat: seat };
    setSettings({ busy: true, error: "" });
    try {
      await login();
      await request("/api/rooms/" + roomCode + "/commands", "POST", data, id);
      if (!alive) return;
      toast("房主已移交");
      closeSettings();
      await refresh();
    } catch (e) {
      if (!alive) return;
      setSettings({
        error: e.message,
        authorized:
          e.status === 403
            ? false
            : !!(state.settings && state.settings.authorized),
      });
      if (e.status === 409) {
        setSettings({ busy: false });
        await loadSettings();
        setSettings({ error: "房间状态已变化，请重试。" });
      }
    } finally {
      if (alive) setSettings({ busy: false });
    }
  }

  // ===== render =====
  function btn(cls, action, label, opts, disabled) {
    var attrs = [];
    if (action) attrs.push('data-action="' + action + '"');
    if (opts)
      for (var k in opts) {
        if (opts[k] === undefined || opts[k] === null) continue;
        attrs.push('data-' + k + '="' + esc(String(opts[k])) + '"');
      }
    if (disabled) attrs.push("disabled");
    return (
      '<button type="button" class="' +
      cls +
      '" ' +
      attrs.join(" ") +
      ">" +
      esc(label) +
      "</button>"
    );
  }
  function seatMeta(s) {
    var r = state.room;
    if (r.phase === "lobby")
      return s.occupied ? (s.ready ? "已准备" : "未准备") : "可入座";
    return s.selected ? "已选入队" : s.inTeam ? "任务队员" : "";
  }

  function roomMenuButton(kind, title, description, disabled) {
    return '<button type="button" class="room-menu-action' + (kind === "delete" ? ' danger' : kind === "leave" ? ' is-leave' : '') +
      '" data-action="roomMenuAction" data-kind="' + kind + '"' + (disabled ? ' disabled' : '') +
      '><span class="room-menu-action-icon"><img src="/assets/room-menu-' + (kind === 'hide' ? 'remove' : kind) + '.svg" alt="" /></span><span class="room-menu-copy"><span class="room-menu-label">' + esc(title) +
      '</span>' + (description ? '<span class="room-menu-description">' + esc(description) + '</span>' : '') +
      '</span><span class="room-menu-chevron" aria-hidden="true"></span></button>';
  }
  function seatDisabled(s) {
    return state.busy || state.hasPendingRequest || !state.network || (state.room.phase !== "lobby" && !s.occupied);
  }
  function viewPlayerCard() {
    const p = state.playerCard, stats = state.playerCardStats;
    if (!p || state.error || state.actionDialog || state.dealtIdentityDialog || state.identityChange || state.fairyResult || state.identityHistoryOpen || state.identityRoleHelpOpen || state.historyOpen) return "";
    let html = '<div class="dialog-backdrop player-card-backdrop" data-player-card-backdrop><section class="player-card-sheet" role="dialog" aria-modal="true" aria-label="' + esc(p.name + '的玩家战绩') + '"><div class="player-card-handle" aria-hidden="true"></div><div class="player-card-heading"><span>玩家战绩</span>' + '<button type="button" class="player-card-close" data-action="closePlayerCard" aria-label="关闭玩家战绩">×</button>' + '</div><div class="player-card-body"><div class="player-card-identity' + (p.name.length > 8 ? ' is-long-name' : '') + '"><div class="player-card-avatar"><span>' + esc(p.initial) + '</span>' + (p.avatarUrl && !p.avatarFailed ? '<img class="player-card-avatar-image" src="' + esc(p.avatarUrl) + '" alt="" data-player-card-avatar />' : '') + '</div><div class="player-card-name"><span class="player-card-display-name">' + esc(p.name) + '</span>' + (p.scope !== 'leaderboard' ? '<span class="small muted">' + p.seat + '号位' + (p.isHost ? ' · 房主' : '') + '</span>' : '') + '</div>' + viewPlayerBadges(p) + '</div>' + viewPlayerBadgeDetail();
    if (state.playerCardLoading) html += '<div class="player-card-message muted" role="status">正在读取战绩…</div>';
    else if (state.playerCardError) html += '<div class="player-card-message" role="alert">' + esc(state.playerCardError) + btn('text-button','retryPlayerCard','重试') + '</div>';
    else if (state.playerCardStatus === 'untracked') html += '<div class="player-card-message muted">陪测玩家不记录个人战绩</div>';
    else if (stats) {
      html += '<div class="player-card-overview-title player-card-section-title">战绩概览</div><div class="player-card-summary">' + [[stats.scoreTotal,'积分'],[stats.rateLabel,'总胜率'],[stats.total,'有效局数'],[stats.wins,'胜场']].map((row, index) => '<div class="player-card-stat"><span class="small muted">' + row[1] + '</span><span class="player-card-number' + (index === 0 ? ' player-card-score-value' : '') + '">' + esc(row[0]) + '</span></div>').join('') + '</div>';
      html += stats.total ? '<div class="player-card-factions"><div class="player-card-factions-heading"><span class="player-card-section-title">阵营表现</span><span class="small muted">胜率</span></div>' + stats.byFaction.map(row => '<div class="player-card-faction"><div class="player-card-faction-info"><span class="player-card-faction-label faction-' + esc(row.faction) + '">' + esc(row.label) + '</span><span class="small muted">' + row.wins + '胜 / ' + row.total + '局</span><span class="player-card-faction-rate">' + esc(row.rateLabel) + '</span></div><div class="player-card-faction-track" aria-hidden="true"><div class="player-card-faction-fill faction-' + esc(row.faction) + '" style="width:' + esc(row.winRate || 0) + '%"></div></div></div>').join('') + '</div>' : '<div class="player-card-empty small muted">暂无有效战绩</div>';
    } else html += '<div class="player-card-message" role="alert">战绩暂时无法读取，请稍后重试' + btn('text-button','retryPlayerCard','重试') + '</div>';
    return html + '</div></section></div>';
  }
  function viewFairyResult() {
    if (!state.fairyResult || state.identityChange || state.error) return "";
    return (
      '<div class="dialog-backdrop"><div class="error-dialog" role="dialog" aria-modal="true">' +
      '<div class="dialog-title">仙女查验结果</div><div class="small muted">仅供本人查看</div>' +
      (state.fairyResultRevealed
        ? '<div class="fairy-result-summary">' +
          esc(state.fairyResult.summary || state.fairyResult.information) +
          "</div>" +
          btn("text-button", "hideFairyResult", "立即遮盖") +
          btn("primary", "acknowledgeFairyResult", "记住了", null, state.busy)
        : '<div class="private-info muted">结果已遮盖，请确认周围无人查看。</div>' +
          btn("primary", "revealFairyResult", "查看查验结果", null, state.busy)) +
      "</div></div>"
    );
  }
  function viewDealtIdentity() {
    if (!state.dealtIdentityDialog || state.error) return "";
    var secret = state.dealtIdentitySecret;
    return '<div class="dialog-backdrop"><div class="error-dialog identity-reveal-dialog dealt-identity-dialog' + (secret?.role === '莫甘娜' ? ' is-morgana' : '') + '" role="dialog" aria-modal="true" aria-labelledby="dealt-identity-title">' +
      '<div id="dealt-identity-title" class="dialog-title">身份已发放</div><div class="identity-reveal-body"><div class="small muted identity-privacy-note">仅供本人查看</div>' +
      (secret ? viewAvoidanceResult(secret.avoidance) + (secret.cardArt ? '<img class="dealt-queen-board-art" src="' + esc(secret.cardArt) + '" alt="">' : '') + '<div class="dealt-web-role-heading"><div class="identity-title faction-' + secret.factionTone + '">' + esc(secret.role) + '</div><div class="muted">' + esc(secret.faction) +
        '</div></div>' + viewIdentityInformation(secret, state.seats, true, false, 'dealt') +
        '<div class="small muted identity-return-note">之后可在房间号右侧的「我的身份」再次查看。</div>' :
        '<div class="private-info muted">请确认屏幕仅自己可见，再查看身份与视野。</div>') +
      '</div><div class="identity-reveal-footer">' + (secret ? btn("primary", "closeDealtIdentity", "记住了，遮盖身份") :
        btn("primary", "revealDealtIdentity", state.busy ? "正在读取…" : "查看身份", null, state.busy || !state.network) +
        btn("text-button", "closeDealtIdentity", "稍后查看")) + '</div></div></div>';
  }
  function viewReviewLog(title, rows, meta) {
    return '<div class="identity-info-section"><div class="identity-info-heading"><span>' + esc(title) + '</span>' +
      (meta ? '<span class="identity-info-meta">' + esc(meta) + '</span>' : '') + '</div><div class="review-log">' +
      rows.map(row => '<div class="review-record"><span class="review-when">' + esc(row.label) +
        '</span><span class="review-target">' + esc(row.text) + '</span>' +
        (row.result ? '<span class="review-result' + (row.result === '有主动击杀能力' ? ' has-ability' : '') + '">' + esc(row.result) + '</span>' : '') +
        '</div>').join('') + '</div></div>';
  }
  function viewIdentityInformation(secret, profiles = state.seats, showAvatars = false, compact = false, surface = '', info = identityVision.presentIdentity(secret, profiles)) {
    const vision = info.vision, review = surface === 'review';
    const revealSurface = surface && !review;
    function heading(label, meta, summary = false) {
      return '<div class="identity-info-heading"><span>' + esc(label) + '</span>' + (meta ? '<span class="identity-info-meta' + (summary ? ' identity-info-summary' : '') + '">' + esc(meta) + '</span>' : '') + '</div>';
    }
    function note(text) { return text ? '<div class="identity-info-note">' + esc(text) + '</div>' : ''; }
    function seat(number) { return '<span class="identity-info-seat">' + esc(number) + '<span class="identity-info-unit">号</span></span>'; }
    var html = '<div class="identity-information">';
    if (info.showVision && !(review && vision.empty)) {
      var initialSummary = compact && vision.label === '初始见面匪';
      var visionMeta = info.passive?.round ? '第 ' + info.passive.round + ' 轮' : initialSummary ? vision.label + (vision.players.length ? ' · ' + vision.players.length + '人' : '') : vision.label === '初始见面匪' ? '初始视野' : '';
      html += '<div class="identity-info-section' + (vision.empty ? ' identity-info-inline' : '') + '">' + (review ? heading(info.review.visionHeading, info.review.visionMeta) : heading('角色视野', visionMeta, initialSummary));
      if (review && info.review.seats) html += '<div class="review-seats">' + info.review.seats.map(seat).join('') + '</div>' + note(info.passive.note);
      else if (info.passive) html += '<div class="identity-info-result">' + (review ? '' : '<span>存活 B 牌坏人</span>') + '<span class="identity-info-value">' + esc(info.passive.result) + '</span></div>' + note(info.passive.note);
      else {
        if (!review && vision.label && !initialSummary) html += '<div class="identity-info-caption">' + esc(vision.label) + '</div>';
        html += vision.players.length ? '<div class="identity-info-players' + (vision.wide || (review && info.review.fullRows) ? ' is-wide' : '') + '">' +
          vision.players.map(player => '<div class="identity-info-player' + (review && player.role ? ' named-ally' : '') + '">' +
          (showAvatars ? '<div class="vision-player-avatar" aria-hidden="true"><span>' + esc(player.avatarInitial) + '</span>' +
            (player.avatarUrl && !player.avatarFailed ? '<img src="' + esc(player.avatarUrl) + '" alt="" data-seat="' + player.seat + '" data-seat-avatar-url="' + esc(player.avatarUrl) + '" />' : '') + '</div>' : '') + seat(player.seat) +
          ((player.name || player.role) ? '<div class="identity-info-player-copy">' + (player.name ? '<span class="identity-info-name">' + esc(player.name) + '</span>' : '') + (player.role && !review ? '<span class="identity-info-role">' + esc(player.role) + '</span>' : '') + '</div>' : '') +
          (review && player.role ? '<div class="review-ally"><img src="' + esc(player.roleArt) + '" alt=""><span>' + esc(player.role) + '</span></div>' : '') +
          '</div>').join('') + '</div>' : '<div class="identity-info-text">' + esc(revealSurface ? info.summaryVision : vision.text) + '</div>';
        html += note(vision.note);
      }
      html += '</div>';
    }
    if (info.review.inspections?.length) html += viewReviewLog('查验记录', info.review.inspections, '共 ' + info.inspections.length + ' 次');
    else if (info.inspections.length) html += '<div class="identity-info-section">' + heading('角色查验', info.inspections.length + ' 条记录') + info.inspections.map(record =>
      '<div class="identity-info-inspection"><div class="identity-info-record-label"><span>' + esc(record.label) + '</span><span>' + esc(record.source) + '</span></div><div class="identity-info-result">' + seat(record.seat) + '<span class="identity-info-inspection-result">' + esc(record.result) + '</span></div></div>').join('') + '</div>';
    if (info.fairy) html += '<div class="identity-info-section identity-info-fairy">' + heading('仙女查验') + '<div class="identity-info-fairy-result">' + seat(info.fairy.seat) + '<span class="identity-info-value faction-' + info.fairy.tone + '">' + esc(info.fairy.faction) + '</span></div></div>';
    if (revealSurface && info.summary.length) html += '<div class="identity-info-section identity-info-preview">' + info.summary.map(line =>
      '<div class="identity-info-ability"><span class="identity-info-heading">' + esc(line.label) + '</span><span>' + esc(line.text) + '</span></div>').join('') + '</div>';
    if (!compact && !surface && info.ability) html += '<div class="identity-info-section">' + heading('角色能力') + viewRoleAbility(info.ability) + '</div>';
    return html + '</div>' + (!review && (compact || surface) ? viewSkillStatus(secret, surface ? info.ability : null, surface) : '');
  }
  function viewRoleAbility(ability, summarized = false) {
    var html = ability.brief && !summarized ? '<div class="identity-info-brief">' + esc(ability.brief) + '</div>' : '';
    html += ability.lines.map(line => '<div class="identity-info-ability' + (ability.structured ? ' structured' : '') + '">' +
      (line.label ? '<span class="identity-info-ability-label">' + esc(line.label) + (ability.structured ? '：' : '') + '</span>' : '') +
      '<span>' + esc(line.text) + '</span></div>').join('');
    if (ability.note) html += '<div class="identity-info-note">' + (ability.structured ? '注意：' : '') + esc(ability.note) + '</div>';
    return html;
  }
  function viewIdentityChange() {
    if (!state.identityChange || state.error) return "";
    var ic = state.identityChange;
    return (
      '<div class="dialog-backdrop"><div class="error-dialog identity-reveal-dialog" role="dialog" aria-modal="true" aria-labelledby="new-identity-title">' +
      '<div id="new-identity-title" class="dialog-title">你已获得新身份</div>' +
      '<div class="identity-reveal-body"><div class="small muted identity-privacy-note">仅供本人查看</div>' +
      (state.identityChangeRevealed
        ? '<div class="identity-title faction-' +
          (ic.factionTone || "") +
          '">' +
          esc(ic.role) +
          '</div><div class="muted">' +
          esc(ic.faction) +
          '</div>' + viewIdentityInformation(ic, state.seats, false, false, 'change')
        : '<div class="private-info muted">身份已遮盖，请确认周围无人查看。</div>') +
      '</div><div class="identity-reveal-footer">' + (state.identityChangeRevealed
        ? btn("primary", "acknowledgeIdentity", "记住了，遮盖身份", null, state.busy)
        : btn("primary", "revealChangedIdentity", "查看新身份", null, state.busy)) +
      "</div></div></div>"
    );
  }
  function viewShellHeader() {
    const table = state.page === 'table';
    const title = table ? roomSheets.shortBoardName(state.room?.boardName) || '牌桌' : state.page === 'me' ? '我的' : '对局';
    return `<header class="app-shell-header${table ? ' is-table' : ''}"${state.entrySheet || state.showRoomRules || state.showBoardDetails || state.identityRoleHelpOpen ? ' inert' : ''}><div class="app-shell-header-inner">
      ${table ? `<button type="button" class="app-shell-back" data-action="returnHome" aria-label="返回对局，保留当前座位"${state.busy ? ' disabled' : ''}><img src="/assets/chevron-left.svg" alt="" />对局</button><div class="app-shell-connection">${viewConnectionButton()}</div>` : ''}
      <h1 class="app-shell-title" tabindex="-1" data-page-heading title="${esc(title)}">${esc(title)}</h1>
    </div></header>`;
  }
  function viewConnectionButton(showStatus = false) {
    const offline = !state.network || state.needsLogin;
    const syncing = state.reconnecting || state.loading || state.roomsRefreshing || state.busy || state.hasPendingRequest;
    const dot = offline ? 'offline' : syncing ? 'pending' : state.serverConnected ? 'online' : 'offline';
    const label = state.needsLogin ? '待登录' : !state.network ? '未连接' : state.reconnecting ? '等待重连' : syncing ? '同步中' : state.serverConnected ? '连接正常' : '连接未确认';
    return `<button type="button" class="connection-button" data-action="connectionInfo" aria-label="服务器${label}"><span class="connection-dot ${dot}" aria-hidden="true"></span>${showStatus && (offline || syncing) ? `<span class="connection-label">${label}</span>` : ''}</button>`;
  }
  function viewBrand() {
    if (state.page !== 'lobby') return '<div class="brand"><div class="brand-identity"><span class="brand-mark">桌边助手</span>' + viewConnectionButton(true) + '</div></div>';
    const mark = state.homeWordmarkFailed ? '<span class="brand-mark">桌边助手</span>' : '<img class="home-wordmark" src="/assets/home-wordmark.png" alt="桌边助手" />';
    const subtitle = state.homeSubtitleFailed ? '阿瓦隆线下助手' : '<img class="home-subtitle-wordmark" src="/assets/home-subtitle.png" alt="阿瓦隆线下助手" />';
    return `<div class="brand"><div class="brand-identity">${mark}${viewConnectionButton(true)}<span class="home-brand-subtitle">${subtitle}</span></div><button type="button" class="switch-table home-help" data-action="navigate" data-page="help?from=lobby" aria-label="打开使用帮助"><img class="home-help-icon" src="/assets/home-help.svg" alt="" /></button></div>`;
  }
  function viewErrorDialog() {
    if (!state.error) return "";
    return (
      '<div class="dialog-backdrop app-error-backdrop"><div class="error-dialog" role="alertdialog" aria-modal="true" aria-labelledby="app-error-title" aria-describedby="app-error-message">' +
      '<div class="dialog-title" id="app-error-title">' +
      (state.recoverableError ? "连接需要恢复" : "暂时无法完成") +
      '</div><div class="dialog-message" id="app-error-message">' +
      esc(state.error) +
      '</div><div class="dialog-actions">' +
      (state.recoverableError && !state.hasPendingRequest
        ? btn("secondary", "returnHome", "回首页", null, state.busy)
        : "") +
      (state.recoverableError
        ? btn(
            "primary",
            "retry",
            state.needsLogin ? "重新登录" : "重试",
            null,
            state.busy,
          )
        : btn("primary", "dismissError", "知道了")) +
      "</div></div></div>"
    );
  }
  function viewSkillStatus(secret, ability = null, surface = '') {
    const status = secret?.skillStatus;
    if (!status && !ability) return "";
    var html = '<div class="compact-skill-status' + (ability ? ' has-role-help' : '') +
      '"><div class="compact-skill-heading">' + (status ? '<img src="/assets/record-spark.svg" alt="" /><span class="compact-skill-label">技能状态</span><span class="compact-skill-value">' + esc(status.title) + '</span>' : '');
    if (ability) html += '<button type="button" class="disclosure-button identity-help-toggle" data-action="toggleIdentityHelp"' + (surface ? ' data-surface="' + surface + '"' : '') + ' aria-expanded="' + !!state.identityHelpExpanded +
      '"><span>角色说明</span><span class="identity-help-chevron' + (state.identityHelpExpanded ? ' is-expanded' : '') + '" aria-hidden="true"></span></button>';
    html += '</div>';
    if (status?.detail) html += '<div class="identity-info-note">' + esc(status.detail) + '</div>';
    if (ability && state.identityHelpExpanded) html += '<div class="identity-help-body">' + viewRoleAbility(ability, !!surface) + '</div>';
    return html + '</div>';
  }
  function viewIdentityRoleHelp() {
    if (!state.identityRoleHelpOpen || !state.revealed || !state.secret || state.error) return '';
    const secret = state.secret;
    const { roleOverview } = identityVision.presentIdentity(secret);
    if (!roleOverview) return '';
    const tone = factionTone(secret.faction);
    const art = rolePortraits.portrait(secret.role, tone).portrait;
    const expanded = state.identityHelpExpanded;
    const rows = roleOverview.rows.map(row => '<div class="identity-role-help-row' + (row.label === '任务出牌' ? ' is-task' : '') + '"><span class="identity-role-help-row-label">' + esc(row.label) + '</span><span class="identity-role-help-row-value">' + esc(row.text) + '</span></div>').join('');
    return '<div class="dialog-backdrop identity-history-backdrop" data-role-help-backdrop><section class="identity-history-sheet identity-role-help-sheet" role="dialog" aria-modal="true" aria-labelledby="role-help-title">' +
      '<div class="identity-history-handle" aria-hidden="true"></div><div class="identity-history-heading"><div id="role-help-title" class="identity-history-title"><span class="compact-role-help-mark" aria-hidden="true"><img src="/assets/sheet-book.svg" alt="" /></span>角色说明</div>' +
      '<button type="button" class="identity-history-close" data-action="closeIdentityRoleHelp" aria-label="关闭角色说明">×</button></div>' +
      '<div class="identity-history-body"><div class="identity-role-help-intro"><img class="identity-role-help-portrait" src="' + esc(art) + '" alt="" /><div class="identity-role-help-copy">' +
      '<div class="identity-role-help-role faction-' + tone + '">' + esc(secret.role) + '</div><div class="identity-role-help-meta"><span class="faction-' + tone + '">' + esc(secret.faction) + '</span>' +
      (roleOverview.deck ? '<span>· ' + esc(roleOverview.deck) + '</span>' : '') + '</div></div></div>' +
      '<div class="identity-role-help-overview"><div class="identity-role-help-feature">' +
      '<div class="identity-role-help-feature-title"><span>' + esc(roleOverview.title) + '</span>' + (roleOverview.badge ? '<span class="identity-role-help-badge">' + esc(roleOverview.badge) + '</span>' : '') + '</div>' +
      '<div class="identity-role-help-summary">' + esc(roleOverview.brief) + '</div></div>' + rows + '</div>' +
      (roleOverview.hasDetails ? '<button type="button" class="disclosure-button identity-role-help-toggle" data-action="toggleIdentityHelp" data-surface="role" aria-label="' + (expanded ? '收起完整规则' : '展开完整规则') + '" aria-expanded="' + expanded + '">' +
        '<span>完整规则</span><span class="identity-help-chevron' + (expanded ? ' is-expanded' : '') + '" aria-hidden="true"></span></button>' : '') +
      (expanded ? '<dl class="identity-role-help-rules">' + roleOverview.rules.map(rule =>
        '<div class="role-rule"><dt class="role-rule-label">' + esc(rule.label) + '</dt><dd class="role-rule-text">' +
        (rule.emphasis ? '<strong class="role-rule-emphasis">' + esc(rule.emphasis) + '</strong>' : '') +
        esc(rule.text) + '</dd></div>').join('') + '</dl>' : '') + '</div>' +
      '<div class="identity-history-footer">' + btn('primary', 'reveal', '立即遮盖') + '</div></section></div>';
  }
  function viewIdentityHistory() {
    var history = state.secret?.identityHistory || [];
    if (!state.identityHistoryOpen || !state.revealed || history.length < 2 || state.error) return "";
    var html = '<div class="dialog-backdrop identity-history-backdrop" data-identity-history-backdrop><section class="identity-history-sheet" role="dialog" aria-modal="true" aria-label="本局身份历程"><div class="identity-history-handle" aria-hidden="true"></div><div class="identity-history-heading"><div><div class="identity-history-title">身份历程</div><div class="small muted">本局 · ' + esc(state.room.me.seat) + '号</div></div><button type="button" class="identity-history-close" data-action="closeIdentityHistory" aria-label="关闭身份历程">×</button></div><div class="identity-history-body"><div class="identity-history-timeline">';
    history.forEach(record => {
      var expanded = state.identityHistoryExpandedId === record.id;
      const tone = factionTone(record.faction);
      const art = rolePortraits.portrait(record.role, tone).portrait;
      const info = !record.current && record.detailAvailable ? roomSheets.presentIdentityReview(record, null) : null;
      const heading = '<img class="review-history-art" src="' + esc(art) + '" alt=""><span class="review-history-copy">' +
        '<span class="identity-history-role faction-' + tone + '">' + esc(record.role) + '</span>' +
        '<span class="identity-history-meta small muted">' + esc(record.sinceLabel) + ' · ' + esc(record.faction) + '</span></span>' +
        '<span class="identity-history-badge' + (record.current ? ' is-current' : '') + '">' + (record.current ? '当前' : record.initial ? '初始' : '曾用') + '</span>';
      html += '<div class="identity-history-event"><span class="identity-history-dot' + (record.current ? ' is-current' : '') + '" aria-hidden="true"></span>' +
        (record.current ? '<div class="identity-history-record-heading">' + heading + '</div>' : '<button type="button" class="identity-history-toggle" data-action="toggleIdentityHistory" data-id="' + record.id + '" aria-expanded="' + expanded + '" aria-controls="identity-history-detail-' + record.id + '">' + heading + '<span class="identity-history-chevron' + (expanded ? ' is-expanded' : '') + '" aria-hidden="true"></span></button>');
      if (record.current && record.skillStatus) html += '<div class="identity-history-summary small muted">' + esc(record.skillStatus.title) + '</div>';
      if (!info?.review.mergedInspections) html += viewSkillHistory(record);
      if (!record.current) html += '<div id="identity-history-detail-' + record.id + '" class="identity-history-detail"' + (expanded ? '' : ' hidden') + '><div class="identity-history-information">' + (info ? viewIdentityInformation(record, null, false, true, '', info) : esc('旧对局未记录当时视野，仅保留初始身份。')) + '</div><div class="identity-history-readonly small muted">曾用身份 · 仅供回看</div></div>';
      html += '</div>';
    });
    return html + '</div></div><div class="identity-history-footer"><div class="small muted">本局记录 · 仅你可见</div>' + btn('secondary', 'hideIdentityHistory', '立即遮盖') + '</div></section></div>';
  }
  function viewSkillHistory(secret) {
    if (!secret?.skillHistory?.length) return "";
    return '<div class="identity-skill-history"><div class="small muted">技能记录</div>' +
      secret.skillHistory.map(record => '<div class="identity-skill-record"><span class="identity-skill-round small muted">' + esc(record.roundLabel || ("第" + record.round + "轮")) + '</span><span class="identity-skill-text">' + esc(record.text) + '</span></div>').join('') + '</div>';
  }
  function viewSkillDialog() {
    var locked = state.busy || state.hasPendingRequest || !state.network;
    var targetMode = !!state.skillTargetMode;
    const skipping = state.skillPassLabel && state.draftChoice === 'pass';
    var description = [state.skillHint && !skipping && 'skill-hint', targetMode && state.skillConsequence && 'skill-consequence'].filter(Boolean).join(' ');
    const icon = state.skillTargetMode === 'inspect' ? 'process-eye' : ['sword', 'attack', 'duel'].includes(state.skillTargetMode) ? 'record-swords' : 'record-spark';
    const titleIcon = state.skillPassLabel ? '<img src="/assets/' + icon + '.svg" alt="">' : '';
    const title = '<div id="skill-title" class="skill-title">' + titleIcon + esc(state.skillTitle) + '</div>';
    const meta = targetMode && state.skillTargetMode !== 'fairy' ? '<div class="skill-meta">' + esc(state.skillTargetMeta) + '</div>' : '';
    const heading = state.skillPassLabel ? '<div class="skill-title-row">' + title +
      '<button class="skill-close" type="button" data-action="closeAction" aria-label="稍后选择技能"' +
      (state.busy ? ' disabled' : '') + '>×</button></div>' + meta : meta + title;
    var html = '<div class="dialog-backdrop' + (targetMode ? ' skill-target-backdrop' : '') + '"><div class="error-dialog action-dialog skill-dialog' + (targetMode ? ' skill-target-dialog' : '') + (state.skillPassLabel ? ' skill-sheet' : '') + '" role="dialog" aria-modal="true" aria-labelledby="skill-title"' +
      (description ? ' aria-describedby="' + description + '"' : '') + '>' +
      '<div class="skill-header">' + heading +
      (state.skillHint && !skipping ? '<div id="skill-hint" class="skill-hint">' + esc(state.skillHint) + '</div>' : '') +
      '</div><div class="skill-body">';
    if (state.skillPassLabel) {
      const modeButton = (value, label, active) => '<button type="button" class="skill-mode' + (active ? ' is-active' : '') +
        '" data-action="submitChoice" data-value="' + value + '" aria-pressed="' + active + '"' + (locked ? ' disabled' : '') +
        '><span class="skill-radio" aria-hidden="true"></span>' + label + '</button>';
      html += '<div class="skill-modes" role="group" aria-label="本轮行动">' + modeButton('pick-skill-target', state.skillPickLabel, !skipping) + modeButton('pass', state.skillPassLabel, skipping) + '</div>';
    }
    if (targetMode && !skipping) html += '<div class="skill-target-heading"><span>' + (state.skillTargetMode === 'swap' ? '选择两个座位' : '选择目标') + '</span><span class="skill-target-caption">' + esc(state.skillTargetCaption) + '</span></div>';
    if (state.skillSwordHint && !skipping) {
      html += '<button type="button" class="disclosure-button sword-help" data-action="toggleSkillHelp" aria-expanded="' + state.skillHelpExpanded + '" aria-controls="sword-rules">技能说明<span class="identity-help-chevron' + (state.skillHelpExpanded ? ' is-expanded' : '') + '" aria-hidden="true"></span></button>';
      if (state.skillHelpExpanded) html += '<div id="sword-rules" class="skill-context">' + esc(state.skillSwordHint) + '</div>';
    }
    if (["hunterTurn", "paladinTurn"].includes(state.room.phase) && state.room.operationStatus)
      html += '<div class="skill-context">' + esc(state.room.operationStatus.detail) + '</div>';
    function seatButton(c, swap) {
      var selected = swap ? c.selected : state.draftChoice === c.value;
      return '<button type="button" class="skill-option' + (selected ? ' is-selected' : '') + (c.disabledReason ? ' skill-option-unavailable' : '') + '" data-action="' + (swap ? 'toggleSwapSeat' : 'submitChoice') + '" ' +
        (swap ? 'data-seat="' + c.seat : 'data-value="' + esc(c.value)) + '" aria-pressed="' + selected + '" aria-label="' + esc((swap ? c.seat + '号' : c.label) + ' ' + c.name + (c.disabledReason ? '，' + c.disabledReason : '')) + '"' +
        (c.disabledReason || locked || (swap && state.swapSeats.length === 2 && !selected) ? ' disabled' : '') + '><span class="skill-seat">' + c.seat + '<span class="skill-seat-unit"> 号</span></span><span class="skill-name">' + esc(c.disabledReason || c.name) + '</span>' +
        (selected ? '<span class="skill-check" aria-hidden="true">✓</span>' : '') + '</button>';
    }
    if (!skipping && state.skillTargets.length) html += '<div class="skill-target-grid">' + state.skillTargets.map(c => seatButton(c, false)).join('') + '</div>';
    if (!skipping && state.swapOptions.length) html += '<div class="skill-target-grid">' + state.swapPlayers.map(c => seatButton(c, true)).join('') + '</div>';
    html += '</div>' + (state.skillOtherChoices.length ? '<div class="skill-other-choices">' : '');
    for (var c of state.skillOtherChoices) {
      var selected = state.draftChoice === c.value;
      var navigation = c.value.startsWith('mode:');
      html += '<button type="button" class="skill-other' + (navigation ? ' skill-navigation' : '') + (selected ? ' is-selected' : '') + '" data-action="submitChoice" data-value="' + esc(c.value) + '"' +
        (!navigation ? ' aria-pressed="' + selected + '"' : '') + (locked ? ' disabled' : '') + '>' + (targetMode ? '<span>' + esc(c.label) + '</span>' + (navigation ? '' : '<span class="skill-pass-mark" aria-hidden="true"></span>') : '<span class="skill-other-mark" aria-hidden="true">' +
        (selected ? '✓' : c.value === 'pass' ? '○' : '›') + '</span>' + esc(c.label)) + '</button>';
    }
    html += (state.skillOtherChoices.length ? '</div>' : '') + '<div class="skill-footer">' +
      (!targetMode ? '<div class="skill-summary" aria-live="polite">' + (state.draftChoice ? '已选择：' + esc(state.draftLabel) : '尚未选择') + '</div>' : '') +
      (targetMode && state.skillConsequence ? '<div id="skill-consequence" class="skill-consequence" aria-live="polite">' + esc(state.skillConsequence) + '</div>' : '') +
      (state.hunterModes && state.draftChoice === 'pass' ? '<div class="small">本轮若出局，将不会触发被动开枪。是否确认？</div>' : '') +
      btn('primary skill-confirm', 'confirmChoice', state.busy && state.busyAction === 'submit' ? '正在提交…' : targetMode ? state.skillConfirmLabel : state.draftChoice ? (state.draftLabel === '本轮确认' ? '确认本轮选择' : '确认' + state.draftLabel) : '请先选择', null, locked || !state.draftChoice) +
      btn('text-button skill-later', 'closeAction', '稍后选择', null, state.busy) + '</div></div></div>';
    return html;
  }
  function viewActionDialog() {
    var r = state.room;
    if (
      !state.actionDialog ||
      state.error ||
      !r ||
      !r.needsSubmission ||
      r.me.submitted
    )
      return "";
    if (state.skillAction) return viewSkillDialog();
    var html =
      '<div class="dialog-backdrop"><div class="error-dialog action-dialog" role="dialog" aria-modal="true">' +
      '<div class="dialog-title">' +
      (r.phase === "identity" ? "查看身份" : esc(state.actionLabel)) +
      "</div>";
    if (r.phase === "teamVote") html += '<div class="action-team">' + (r.team.length ? '任务队伍：' + esc(r.team.join("、")) + '号' : '本次为全员表决（未指定任务队伍）') + '</div>';
    if (r.phase === "identity") {
      html += '<div class="action-identity">';
      if (state.actionSecret) {
        var s = state.actionSecret;
        html +=
          '<div class="action-identity-details"><div class="identity-title faction-' +
          (s.factionTone || "") +
          '">' +
          esc(s.role) +
          '</div><div class="muted">' +
          esc(s.faction) +
          '</div>' + viewIdentityInformation(s) + viewSkillStatus(s) + "</div>";
      }
      html +=
        btn(
          "secondary",
          "revealActionIdentity",
          state.actionSecret ? "立即遮盖" : "查看身份与视角",
          null,
          state.busy || !state.network,
        ) +
        "</div>";
    }
    if (["paladinTurn", "hunterTurn"].indexOf(r.phase) !== -1) html += '<div class="small muted">' + esc(r.operationStatus ? r.operationStatus.detail : "进入追加技能确认，上一阶段提交已完成。") + '</div>';
    if (state.hunterModes) html += '<div class="small muted">' + (state.hunterMode ? (state.hunterMode === "detonate" ? "第 2 步：选择相邻一人，自己将自爆出局" : "第 2 步：选择出局时开枪的目标") : "第 1 步：选择技能方式") + '</div>';
    html += '<div class="action-choice-list">';
    for (var i = 0; i < state.actionChoices.length; i++) {
      var c = state.actionChoices[i];
      var cls =
        state.stagedChoice
          ? state.draftChoice === c.value
            ? "primary"
            : "secondary"
          : "secondary";
      var label =
        (state.stagedChoice && state.draftChoice === c.value ? "✓ " : "") +
        (r.phase === "identity" ? "已记住身份与视野" : c.label);
      html += btn("action-choice " + cls, "submitChoice", label, { value: c.value }, state.busy || !state.network);
    }
    html += "</div>";
    const mercy = state.draftChoice === "mercy";
    if (state.swapOptions.length || mercy) {
      const limit = mercy ? 3 : 2;
      html +=
        '<div class="small muted">' + (mercy ? "仁慈 · 选择三个座位" : "选择两个座位") +
        " · 已选 " + state.swapSeats.length + " / " + limit + "，再次点击可取消</div>" +
        '<div class="tool-seat-grid swap-seat-grid">';
      for (var j = 0; j < state.swapPlayers.length; j++) {
        var p = state.swapPlayers[j];
        html +=
          '<button type="button" class="tool-seat-option' +
          (p.selected ? " active" : "") +
          '" data-action="toggleSwapSeat" data-seat="' +
          p.seat +
          '"' +
          (state.busy || !state.network || (state.swapSeats.length === limit && !p.selected)
            ? " disabled"
            : "") +
          '><span>' +
          (p.selected ? "✓ " : "") +
          p.seat +
          '号</span><span class="swap-seat-name">' +
          esc(p.name) +
          "</span></button>";
      }
      html +=
        "</div>" +
        (mercy ? "" : btn("primary", "confirmSwap", "确认换号", null, state.busy || !state.network || state.swapSeats.length !== 2));
    }
    if (r.phase === "teamVote" && state.voteSkills.length) {
      html += '<label>本次投票技能<select class="input" data-input="voteSkill"' +
        (state.busy || pending || !state.network ? ' disabled' : '') + '>' +
        state.voteSkills.map((option, index) => '<option value="' + index + '"' +
          (index === state.voteSkillIndex ? ' selected' : '') + '>' + esc(option.label) + '</option>').join('') + '</select></label>';
    }
    if (state.stagedChoice) {
      html +=
        '<div class="small muted">' +
        (state.draftChoice
          ? "已选：" + esc(state.draftLabel) + "，确认提交后不可更改"
          : "请先选择，再确认提交") +
        "</div>" +
        btn("primary", "confirmChoice", "确认提交", null, state.busy || !state.network || !state.draftChoice || (mercy && state.swapSeats.length !== 3));
    }
    if (state.actionTargets.length) {
      html += '<div class="action-target-scroll">';
      for (var k = 0; k < state.actionTargets.length; k++) {
        var t = state.actionTargets[k];
        html +=
          btn("secondary", "submitTarget", t.seat + "号 · " + t.name, { seat: t.seat }, state.busy || !state.network);
      }
      html += "</div>";
    }
    html += btn("text-button", "closeAction", "稍后", null, state.busy);
    html += "</div></div>";
    return html;
  }
  function viewToolDialog() {
    var r = state.room;
    if (!state.toolType || !r || !r.canUseTools || state.error) return "";
    var kind = state.toolType;
    var title = state.toolTitle
      ? state.toolTitle
      : kind === "vote"
        ? "发起投票"
        : kind === "quest"
          ? "发起任务"
          : kind === "reverseStrike"
            ? "刀逆仆"
            : kind === "offline"
              ? "线下刀人"
              : "刀梅林";
    const teamTool = kind === "vote" || kind === "quest";
    var html = teamTool
      ? '<div class="dialog-backdrop team-tool-backdrop"><div class="error-dialog team-tool-sheet" role="dialog" aria-modal="true" aria-labelledby="team-tool-title">' +
        '<div class="team-tool-heading"><img src="/assets/' + (kind === "vote" ? "process-vote" : "table-cards") + '.svg" alt="">' +
        '<strong id="team-tool-title">' + esc(title) + '</strong><button type="button" data-action="closeTool" aria-label="取消发起操作">×</button></div><div class="team-tool-body">' +
        '<div class="team-tool-tabs" role="group" aria-label="房主操作">' +
        ["vote", "quest"].map(k => '<button type="button" data-action="openTool" data-kind="' + k + '" aria-pressed="' + (k === kind) + '">' +
          (k === "vote" ? "发起投票" : "发起任务") + '</button>').join('') + '</div>'
      : '<div class="dialog-backdrop"><div class="error-dialog" role="dialog" aria-modal="true"><div class="dialog-title">' + esc(title) + '</div>';
    if (kind === "vote" || kind === "quest" || (r.knights && kind === "assassination")) {
      var hint =
        r.knights && kind === "assassination"
          ? "选择线下多数决议的红方带刀人（平票先猜拳）；由本人录入目标或空刀。提前起刀只能在发言环节。"
          : kind === "vote"
            ? "可选队伍，也可直接发起全员投票。"
            : state.toolFromVote ? "已沿用刚通过的队伍，可点座号调整。" : "再次点击可取消选择。";
      html += teamTool ? '<div class="team-tool-label"><strong>' + (kind === "quest" ? "选择任务队员" : "选择投票队伍") +
        '</strong><span class="small muted">已选 ' + state.toolSeats.length + ' 人</span></div>' : '<div class="small muted">' + esc(hint) + '</div>';
      html += '<div class="tool-seat-scroll"><div class="tool-seat-grid">';
      for (var i = 0; i < state.toolPlayers.length; i++) {
        var p = state.toolPlayers[i];
        html +=
          '<button type="button" class="tool-seat-option' +
          (p.selected ? " active" : "") +
          '" data-action="toggleToolSeat" data-seat="' +
          p.seat +
          '" aria-pressed="' + p.selected + '"' +
          (state.busy ? " disabled" : "") +
          ">" +
          (teamTool ? '<strong>' + p.seat + '<small>号</small></strong><span>' + esc(p.name) + '</span>' : p.seat + "号 · " + esc(p.name)) +
          "</button>";
      }
      html += '</div></div><div class="small muted">' + (teamTool ? esc(hint) : "已选 " + state.toolSeats.length + " 人") + '</div>';
      if (kind === "quest") {
        html +=
          '<div class="quest-threshold"><div class="label">失败票门槛</div><div class="threshold-options">' +
          btn("tool-seat-option" + (state.toolThreshold === 1 ? " active" : ""), "pickToolThreshold", (state.toolThreshold === 1 ? "✓ " : "") + "1 张", { value: 1 }, state.busy) +
          btn("tool-seat-option" + (state.toolThreshold === 2 ? " active" : ""), "pickToolThreshold", (state.toolThreshold === 2 ? "✓ " : "") + "2 张", { value: 2 }, state.busy) +
          '</div><div class="small muted">至少 ' +
          state.toolThreshold +
          " 张失败票，任务才失败</div>" +
          (state.toolSeats.length > 0 && state.toolSeats.length < state.toolThreshold
            ? '<div class="small threshold-hint">请至少选择 ' + state.toolThreshold + " 名任务队员</div>"
            : "") +
          "</div>";
      }
    } else {
      var desc = state.toolDescription
        ? state.toolDescription
        : kind === "offline"
          ? "线下刀人后，由房主记录完成。"
          : kind === "reverseStrike"
            ? "刺客选择逆仆，结果私密。"
            : "刺客选择梅林，结算后公开是否命中。";
      html += '<div class="dialog-message">' + esc(desc) + "</div>";
    }
    const launchLabel = kind === "quest"
      ? (state.toolSeats.length ? "发起" + state.toolSeats.length + "人任务" : "请选择任务队员")
      : kind === "vote" ? (state.toolSeats.length ? "发起投票" : "发起全员投票") : "发起";
    if (teamTool) html += '</div>';
    html +=
      '<div class="dialog-actions">' +
      (teamTool ? '' : btn("secondary", "closeTool", "取消", null, state.busy)) +
      btn("primary", "launchTool", launchLabel, null, state.busy || pending || !state.network || (kind === "quest" && state.toolSeats.length < state.toolThreshold)) +
      (teamTool ? btn("text-button", "closeTool", "取消", null, state.busy) : '') +
      "</div></div></div>";
    return html;
  }
  function viewPersonalRoom(m, compact = false) {
    const active = state.roomSwipeCode === m.code, exposed = active && state.roomSwipeOffset < 0;
    const locked = state.busy || state.loading || pending;
    const swipeLocked = locked || state.roomsRefreshing || state.roomSwipeDragging || !active;
    const code = esc(m.code), unavailable = m.available === false;
    const relation = esc(m.compactRelation || m.relationLabel || (unavailable ? '房间已无法进入' : ''));
    const copy = `<button type="button" class="room-list-copy" data-action="copyListedRoom" data-code="${code}" aria-label="复制房间码${code}"><span class="lobby-copy-icon" aria-hidden="true"></span></button>`;
    const swipeButton = (kind, label, icon) => `<button type="button" class="room-swipe-action${kind === 'delete' ? ' danger' : ''}" data-action="swipeRoomAction" data-kind="${kind}" data-code="${code}" aria-label="${label}，房间${code}${kind === 'delete' ? '，需再次确认' : '，保留房间和座位，需再次确认'}"${swipeLocked ? ' disabled' : ''}><span class="${icon}" aria-hidden="true">${kind === 'delete' ? '<span></span>' : ''}</span><span class="room-swipe-label">${label}</span></button>`;
    let html = `<div class="room-swipe${compact ? ' is-compact' : ''}${roomSwipe.canDissolve(m) ? ' has-dissolve' : ''}${exposed ? ' is-exposed' : ''}${active && state.roomSwipeDragging ? ' is-dragging' : active ? ' is-open' : ''}" data-room-swipe="${code}"><div class="room-swipe-actions" aria-hidden="${!!swipeLocked}"${swipeLocked ? ' inert' : ''}>${swipeButton('hide', '移除记录', 'room-swipe-remove-icon')}${roomSwipe.canDissolve(m) ? swipeButton('delete', '解散房间', 'room-swipe-dissolve-icon') : ''}</div>`;
    html += `<div class="member-room room-list-item room-swipe-content${m.isPreferred ? ' is-preferred' : ''}${unavailable ? ' is-unavailable' : ''}"${unavailable ? '' : ' data-action="openRoom"'} data-code="${code}"><div class="room-list-top">${!compact ? '<img class="home-room-icon" src="/assets/home-table-blue.svg" alt="" />' : ''}<span class="room-list-title">${esc(m.note || m.boardLabel || m.boardName || '房间 ' + m.code)}</span></div>${m.note && m.boardName ? '<div class="room-list-board">' + esc(m.boardName) + '</div>' : ''}`;
    if (unavailable) {
      html += `<div class="room-list-expired-meta"><div class="room-list-code-row"><div class="room-list-code"><span>房间 <span class="home-room-code-value">${code}</span></span>${copy}</div><span class="room-status unavailable">已失效</span></div><div class="room-list-expired-status"><span class="room-list-expired-reason">${relation}</span>${m.lastActivityAt || m.updatedAt ? '<span class="room-list-expired-time">' + esc(m.activityLabel) + '</span>' : ''}</div></div>`;
    } else {
      const entry = esc(m.entryLabel || (m.status === 'ended' ? '查看结果' : '返回牌桌'));
      const host = m.isHost || m.hostName
        ? `<span class="room-list-host">${m.isHost ? '' : '房主 '}<span class="room-list-emphasis">${m.isHost ? '我是房主' : esc(m.hostName)}</span></span>` : '';
      const seat = m.seat != null ? `我在 <span class="room-list-emphasis">${esc(m.seat)} 号</span>`
        : m.relation === '旁观者' ? '旁观中' : '未入座';
      const identity = host || m.seat != null || m.relation
        ? `<div class="room-list-identity">${host}<span class="room-list-seat">${seat}</span></div>` : relation;
      html += `<div class="room-list-code-row">${identity}<span class="room-status ${esc(m.status)}">${esc(m.statusLabel)}</span></div>
        <div class="room-list-meta"><div class="room-list-code"><span>房间 <span class="home-room-code-value">${code}</span></span>${copy}</div><span>${esc(m.peopleLabel)}</span></div>
        <div class="room-list-footer"><span class="room-list-time">${m.lastActivityAt || m.updatedAt ? '<img src="/assets/home-clock.svg" alt="" />' + esc(m.activityLabel) : ''}</span><button type="button" class="room-list-open" data-action="openRoom" data-code="${code}" aria-label="${entry}，房间${code}，${esc(m.statusLabel)}"${locked ? ' disabled' : ''}>${entry}<span class="home-room-arrow" aria-hidden="true"></span></button></div>`;
    }
    return html + `<button type="button" class="room-more" data-action="openRoomMenu" data-code="${code}" aria-label="管理房间${code}的个人记录"${locked ? ' disabled' : ''}><img src="/assets/record-more.svg" alt="" /></button></div></div>`;
  }
  function viewRoomArchive(rooms, expanded) {
    const disabled = state.busy || state.loading || state.roomsRefreshing || pending;
    return `<section class="room-archive-section${expanded ? ' is-expanded' : ''}"><button type="button" class="disclosure-button room-archive-toggle" data-action="toggleRoomHistory" aria-label="${expanded ? '收起' : '展开'}历史牌桌" aria-expanded="${expanded}" aria-controls="room-history-list"${disabled ? ' disabled' : ''}><span class="room-archive-title">历史牌桌</span><span class="room-archive-chevron${expanded ? ' is-expanded' : ''}" aria-hidden="true"></span></button><div id="room-history-list">${expanded ? rooms.map(m => viewPersonalRoom(m, true)).join('') : ''}</div></section>`;
  }
  function viewRoomRoleGroups(groups, compact = false) {
    return `<div class="room-role-groups${compact ? ' is-compact' : ''}">${roomSheets.presentRoleGroups(groups).map(group => `<div class="room-role-group">
      <div class="room-role-faction"><div><span class="room-role-dot is-${esc(group.faction)}" aria-hidden="true"></span><span>${esc(group.label)}</span></div>${group.count ? `<span>${esc(group.count)} 人</span>` : ''}</div>
      ${group.entries.length ? `<div class="room-role-grid">${group.entries.map(role => `<div class="room-role"><img src="${esc(role.portrait)}" alt="" /><div class="room-role-name">${compact ? esc(role.name) : `<div>${esc(role.roleTitle)}</div>${role.roleSubtitle ? `<div>${esc(role.roleSubtitle)}</div>` : ''}`}${role.countLabel ? `<span class="room-role-count">${esc(role.countLabel)}</span>` : ''}</div></div>`).join('')}</div>` : `<div class="room-role-text">${esc(group.roles)}</div>`}
    </div>`).join('')}</div>`;
  }
  function viewSheetHeading(title, icon, closeAction, rules = false) {
    return `<div class="${rules ? 'room-rules-sheet-top' : 'entry-sheet-top'}">
      <div class="entry-sheet-handle" aria-hidden="true"></div><div class="entry-sheet-heading">
        <h2 class="entry-sheet-title" id="room-sheet-title"><span class="room-sheet-symbol${icon === 'home-join-gold' ? ' is-gold' : ''}"><img src="/assets/${icon}.svg" alt="" /></span>${title}</h2>
        <button type="button" class="${rules ? 'room-rules-close' : 'entry-sheet-close'}" data-action="${closeAction}" aria-label="关闭${title}"${!rules && (state.busy || pending) ? ' disabled' : ''}><span class="room-sheet-close-icon" aria-hidden="true"></span></button>
      </div>
    </div>`;
  }
  function viewEntrySheet() {
    if (!state.entrySheet || state.page !== "lobby") return "";
    const joining = state.entryMode === 'join';
    const locked = state.busy || pending || entryUnavailable(), disabled = locked ? ' disabled' : '';
    const setup = needsNicknameSetup(), title = joining ? '加入房间' : '创建房间';
    const avatar = state.profile?.avatarUrl;
    const check = '<span class="entry-selection-check" aria-hidden="true"></span>';
    let fields = `<label class="label" for="nickname">${setup ? '玩家昵称' : '本桌昵称'}</label>
      <div class="entry-name-field">${avatar ? `<img class="entry-avatar" src="${esc(avatar)}" alt="" />` : '<span class="entry-avatar entry-avatar-fallback"><img src="/assets/sheet-user.svg" alt="" /></span>'}
      <input class="input entry-name-input" id="nickname" name="nickname" maxlength="16" autocomplete="nickname" data-input="name" value="${esc(state.name)}" placeholder="填写玩家昵称"${disabled} />
      <button type="button" class="entry-name-edit" data-action="editEntryName" aria-label="修改昵称"${disabled}><img class="entry-name-pencil" src="/assets/edit.svg" alt="" /></button></div>
      ${setup ? '<p class="entry-field-help">昵称用于牌桌和排行榜</p>' : ''}`;
    if (joining) {
      fields += `<div class="entry-code-section"><div class="entry-field-heading"><label class="field-title" for="code">房间码</label><button type="button" class="entry-paste" data-action="pasteRoomCode"${disabled}><img src="/assets/sheet-copy.svg" alt="" />粘贴</button></div>
        <input class="input entry-code-input" id="code" name="code" inputmode="numeric" maxlength="6" data-input="code" value="${esc(state.code)}" placeholder="------" aria-describedby="entry-code-help"${disabled} />
        <p id="entry-code-help" class="entry-field-help">向房主获取 6 位房间码</p></div>`;
    } else {
      const boards = state.availableBoards.map(board => roomSheets.presentBoardOption(board, state.capacity));
      const option = board => `<span class="entry-board-option-name">${esc(board.shortName)}</span><span class="entry-board-option-hint">${esc(board.entryHint)}</span>`;
      fields += `<div class="entry-field-heading"><div class="field-title"><img src="/assets/record-users.svg" alt="" />游戏人数</div><span class="entry-current-count">${state.capacity} 人</span></div>
        <div class="capacity-grid" role="group" aria-label="游戏人数">${state.capacities.map(capacity => {
          const active = capacity === state.capacity;
          return `<button type="button" class="capacity-option${active ? ' active' : ''}" data-action="entryCapacity" data-value="${capacity}" aria-pressed="${active}"${disabled}><span>${capacity}<span class="entry-capacity-unit">人</span></span>${active ? check : ''}</button>`;
        }).join('')}</div>
        <div class="entry-field-heading"><div class="field-title"><img src="/assets/home-table-blue.svg" alt="" />游戏板子</div>${boards.length > 1 ? `<span class="entry-available-label">${boards.length} 种可选</span>` : ''}</div>
        ${boards.length > 1 ? `<div class="board-options" role="group" aria-label="游戏板子">${boards.map(board => {
          const active = board.id === state.boardId;
          return `<button type="button" class="board-option${active ? ' active' : ''}" data-action="entryBoard" data-value="${esc(board.id)}" aria-pressed="${active}"${disabled}>${option(board)}${active ? check : ''}</button>`;
        }).join('')}</div>` : boards[0] ? `<div class="entry-single-board"><span class="room-sheet-symbol"><img src="/assets/home-table-blue.svg" alt="" /></span><div>${option(boards[0])}</div></div>` : ''}
        <div class="entry-role-heading"><span class="entry-board-title">初始角色</span><button type="button" class="entry-board-details" data-action="openBoardDetails"${locked || !boards.length ? ' disabled' : ''}><img src="/assets/sheet-book.svg" alt="" />板子详情<span class="room-sheet-chevron" aria-hidden="true"></span></button></div>
        ${viewRoomRoleGroups(state.boardRoleConfiguration, true)}`;
    }
    const submit = state.busy ? (joining ? '加入中…' : '创建中…') : joining
      ? (setup ? '确认昵称并加入房间' : title)
      : (setup ? '确认昵称并创建 ' : '创建 ') + state.capacity + ' 人房间';
    return `<div class="entry-backdrop" data-entry-backdrop${state.error || state.showBoardDetails ? ' inert' : ''}>
      <form class="entry-panel entry-sheet${joining ? '' : ' is-create'}" data-form="entry" role="dialog" aria-modal="true" aria-labelledby="room-sheet-title" tabindex="-1">
        <div class="entry-sheet-layout">${viewSheetHeading(title, joining ? 'home-join-gold' : 'home-create-blue', 'closeEntry')}
          <div class="entry-sheet-body"><div class="entry-sheet-fields">${fields}</div></div>
          <div class="entry-sheet-footer">${state.entryError ? `<p class="entry-field-error" role="alert">${esc(state.entryError)}</p>` : ''}
            ${entryUnavailable() ? '<p class="entry-field-help" role="status">' + (pending ? '正在确认提交结果，请勿重复提交' : '连接暂不可用，恢复后可继续') + '</p>' : ''}
            ${state.reconnecting && state.network ? btn('text-button entry-retry', 'recoverConnection', '立即重试', null, state.busy || state.loading) : ''}
            <button type="submit" class="primary entry-submit"${disabled}>${submit}<span class="room-sheet-chevron" aria-hidden="true"></span></button>
          </div>
        </div>
      </form>
    </div>`;
  }
  function viewEntry() {
    const locked = state.busy || pending || entryUnavailable();
    const entry = (mode, label, first, last, hintStart, hintEnd) => `<button type="button" class="home-action home-action-${mode}" data-action="switchEntry" data-mode="${mode}" aria-label="${label}" aria-haspopup="dialog"${locked ? ' disabled' : ''}>
      <span class="home-action-symbol"><img class="home-action-icon" src="/assets/home-${mode}-outline.svg" alt="" /></span>
      <span class="home-action-copy"><span class="home-action-heading"><span class="home-action-title"><span class="home-action-word">${first}</span><span class="home-action-word">${last}</span></span><span class="home-entry-arrow" aria-hidden="true"></span></span>
      <span class="home-action-hint"><span class="home-action-word">${hintStart}</span><span class="home-action-word">${hintEnd}</span></span></span>
    </button>`;
    let html = '<div class="home-entry-actions">' + entry('create', '创建房间，选择人数和玩法', '创建', '房间', '选人数，', '开新局') +
      entry('join', '加入房间，输入6位房间码', '加入', '房间', '输入6位', '房间码') + '</div>';

    var partition = roomList.present(state.memberRooms, state.roomListFilter, state.roomsServerTime || Date.now());
    html += '<section class="room-directory"><div class="section-title history-heading room-directory-heading"><span>我的牌桌</span><button type="button" class="history-toggle room-refresh" data-action="refreshRooms" aria-label="' + (state.roomsRefreshing ? '正在刷新牌桌' : '刷新我的牌桌') + '"' + (locked || state.roomsRefreshing ? ' disabled' : '') + '><img class="room-refresh-icon' + (state.roomsRefreshing ? ' is-refreshing' : '') + '" src="/assets/home-refresh.svg" alt="" /></button></div>';
    if (partition.currentRoomCount >= 6 || state.roomListFilter !== "all") {
      html += '<div class="room-filters">' + [["all","全部"],["playing","进行中"],["lobby","待开局"],["ended","已结束"]].map(function (f) {
        return '<button type="button" class="room-filter ' + (state.roomListFilter === f[0] ? 'active' : '') + '" data-action="filterRooms" data-filter="' + f[0] + '" aria-pressed="' + (state.roomListFilter === f[0]) + '">' + f[1] + '</button>';
      }).join('') + '</div>';
    }
    html += partition.visibleMemberRooms.map(room => viewPersonalRoom(room)).join('');
    if (partition.showHistorySection && partition.historyRooms.length) {
      html += '<div class="room-archive-group">';
      html += viewRoomArchive(partition.historyRooms, state.historyExpanded);
      html += '</div>';
    }
    if (!partition.availableRoomCount) {
      html += entryUnavailable() ? '<div class="room-empty" role="status">连接恢复后将显示牌桌</div>' : '<div class="room-empty"><div class="room-empty-title">还没有牌桌</div><div class="room-empty-hint">创建新房间，或输入房间码与朋友同桌。</div></div>';
    }
    else if (!partition.visibleMemberRooms.length && !(partition.showHistorySection && partition.historyRooms.length)) html += '<div class="room-empty">没有符合条件的牌桌' + btn("history-toggle","filterRooms","查看全部",{filter:"all"}) + '</div>';
    html += '</section>';
    if (state.roomMenu && !state.error) {
      const m = state.roomMenu, locked = state.busy || !!pending;
      html += '<div class="dialog-backdrop room-menu-backdrop"><section class="error-dialog room-list-dialog room-menu-dialog' + (m.available === false ? ' is-expired' : '') + '" role="dialog" aria-modal="true" aria-labelledby="room-menu-title" aria-describedby="room-menu-code"><div class="room-menu-handle" aria-hidden="true"></div><div class="room-menu-header"><div id="room-menu-title" class="room-menu-heading">房间管理</div><button type="button" class="room-menu-close" data-action="closeRoomMenu" aria-label="关闭房间管理"' + (locked ? ' disabled' : '') + '><span class="room-menu-cross" aria-hidden="true"></span></button></div><div class="room-menu-body"><div class="room-menu-context"><span class="room-menu-table-icon"><img src="/assets/home-table-blue.svg" alt="" /></span><div class="room-menu-copy"><div id="room-menu-code" class="room-menu-code">房间 <span>' + esc(m.code) + '</span></div><div class="room-menu-board">' + esc(m.boardName || '牌桌') + '</div></div>' + (m.available === false || m.statusLabel ? '<span class="room-menu-status">' + esc(m.available === false ? '已失效' : m.statusLabel) + '</span>' : '') + '</div><div class="room-menu-options">' +
        roomMenuButton("hide", m.available === false ? "移除失效记录" : "从列表移除", m.available === false ? "从你的牌桌列表清理这条记录" : "仅整理个人列表，保留成员关系与座位", locked) +
        (m.available !== false && m.isMember && m.canLeave === true ? roomMenuButton("leave", "离开房间", "退出成员关系，并释放座位", locked) : '') +
        (m.available !== false && m.isHost ? roomMenuButton("delete", "解散房间", "关闭房间，所有成员将无法继续进入", locked) : '') + '</div></div>' +
        '<div class="room-menu-footer">' + btn("secondary room-menu-cancel","closeRoomMenu","取消",null,locked) + '</div></section></div>';
    }
    if (state.noteRoom && !state.error) html += '<div class="dialog-backdrop"><div class="error-dialog room-list-dialog" role="dialog" aria-modal="true" aria-label="个人备注"><div class="dialog-title">个人备注 · ' + esc(state.noteRoom.code) + '</div><label for="room-note" class="small muted">仅你可见，最多30字；留空可清除</label><input id="room-note" class="input" data-input="roomNote" maxlength="30" placeholder="例如：周五朋友局" value="' + esc(state.roomNoteDraft) + '"' + (state.busy || pending ? ' disabled' : '') + ' /><div class="dialog-actions">' + btn("secondary","closeRoomMenu","取消",null,state.busy || !!pending) + btn("primary","saveRoomNote","保存",null,state.busy || !!pending) + '</div></div></div>';
    return html;
  }
  function viewRoomHeader(room) {
    const lobby = room.phase === "lobby", spectator = room.me.seat == null;
    const ended = ["ended", "terminated"].includes(room.phase);
    const blocked = state.busy || pending || entryUnavailable();
    const tool = (action, label, icon, disabled = false) => `<button type="button" class="lobby-header-link" data-action="${action}" aria-label="${label}" title="${label}"${action === 'openRoomRules' ? ' aria-haspopup="dialog"' : ''}${disabled ? ' disabled' : ''}><img class="lobby-header-icon" src="/assets/${icon}.svg" alt="" /></button>`;
    const toolbar = `<div class="lobby-header-actions${room.me.isHost ? '' : ' is-guest'}" role="group" aria-label="牌桌工具">
      ${lobby ? tool('copyInviteLink', '复制邀请链接', 'room-invite', blocked) : ''}
      ${tool('openRoomRules', '查看本局角色配置与计分说明', 'room-config')}
      ${room.me.isHost ? tool('toggleRoomSettings', '打开房间设置', 'room-settings', blocked) : ''}
    </div>`;
    const identityLabel = state.revealed ? '隐藏身份' : '查看身份';
    return `<div class="lobby-room-header"><div class="room-summary">
      <button type="button" class="copy-room lobby-room-code" data-action="copyRoomCode" aria-label="复制房间号${esc(room.code)}"><span>房间 ${esc(room.code)}</span><img src="/assets/sheet-copy.svg" alt="" /></button>
      ${lobby ? toolbar : spectator ? '' : `<div class="room-identity-anchor"><button type="button" class="room-identity${state.identityHintVisible ? ' identity-entry-highlight' : ''}" data-action="reveal" aria-label="${room.me.seat}号 · ${identityLabel}"${!state.revealed && (state.busy || !state.network) ? ' disabled' : ''}><span class="room-identity-icon" aria-hidden="true"></span>${identityLabel}</button>
        ${state.identityHintVisible && !state.dealtIdentityDialog && !identityOverlayBlocked() ? '<div class="identity-entry-hint"><span role="status">随时点这里，查看身份与视野。</span><button type="button" class="identity-hint-close" data-action="dismissIdentityHint" aria-label="关闭身份入口提示">×</button></div>' : ''}</div>`}
    </div><div class="lobby-room-status"><div class="lobby-status-tags">
      <span class="lobby-chip${lobby ? ' lobby-phase-chip' : ended ? '' : ' room-playing-chip'}">${lobby ? '准备中' : room.phase === 'ended' ? '已结束' : ended ? '已终止' : '对局中'}</span>
      ${room.scoreSettings ? `<span class="lobby-chip" title="${esc(room.scoreNotice || '')}">${room.scoreSettings.enabled ? '计分局' : '不计分'}</span>` : ''}
      ${room.testRoom ? '<span class="lobby-chip">测试房间</span>' : ''}
      ${room.me.avoidance?.refund ? '<div class="small muted" role="status">已返还 ' + esc(room.me.avoidance.refund.amount) + ' 张' + esc(room.me.avoidance.refund.cardType) + (room.me.avoidance.refund.cardType === '回避卡' ? ' · 当前余额 ' + esc(room.me.avoidance.balance) + ' 张' : '') + '</div>' : ''}
    ${!lobby && spectator ? '<span class="lobby-chip">围观中</span>' : ''}
    </div>${lobby ? '' : toolbar}</div>
    ${!lobby && spectator ? '<div class="small muted" role="status">' + (ended ? '本局已结束，你正在旁观；房主重开后可手动入座。' : '本局进行中，你正在旁观；下一局可手动入座。') + '</div>' : ''}</div>`;
  }
  function viewRoomRules() {
    const room = state.room;
    if (!room || !state.showRoomRules || state.error) return '';
    const duplicateScoreNotice = room.scoreSettings?.enabled === false && ['本局不计积分', '本局未开启计分'].includes(room.scoreNotice);
    return `<div class="dialog-backdrop room-rules-backdrop" data-room-rules-backdrop${state.showBoardDetails ? ' inert' : ''}><section class="error-dialog room-rules-sheet" role="dialog" aria-modal="true" aria-labelledby="room-sheet-title" tabindex="-1">
      ${viewSheetHeading('角色配置', 'sheet-shield', 'closeRoomRules', true)}
      <div class="room-rules-body"><div class="room-rules-sheet-fields">
        <div class="room-rules-summary"><div><img src="/assets/home-table-blue.svg" alt="" /><span>${esc(room.boardName)}</span></div><span class="room-rules-capacity">${room.capacity} 人</span></div>
        ${viewRoomRoleGroups(room.roleConfiguration)}
        <div class="room-rules-options">
          ${room.scoreSettings ? `<div class="room-rules-option${room.scoreSettings.enabled ? ' is-enabled' : ''}"><img src="/assets/record-coin.svg" alt="" /><span>本局计分</span><span>${room.scoreSettings.enabled ? '已开启' : '未开启'}</span></div>` : ''}
          ${room.scoreNotice && !duplicateScoreNotice ? `<div class="room-rules-notice">${esc(room.scoreNotice)}</div>` : ''}
          ${room.testRoom ? '<div class="room-rules-option"><img src="/assets/sheet-flask.svg" alt="" /><span>测试房间 · 陪测</span><span>已开启</span></div>' : ''}
        </div>
        ${room.phase !== 'lobby' ? btn('text-button room-rules-invite', 'copyInviteLink', '复制邀请链接') : ''}
      </div></div>
      <div class="room-rules-sheet-footer"><button type="button" class="secondary" data-action="openBoardDetails"><img src="/assets/sheet-book.svg" alt="" />板子详情</button>${btn('primary', 'closeRoomRules', '知道了')}</div>
    </section></div>`;
  }
  function viewCurrentIdentity(identity) {
    const tone = identity.factionTone || factionTone(identity.faction);
    const art = rolePortraits.portrait(identity.role, tone).portrait;
    const info = roomSheets.presentIdentityReview(identity, state.seats);
    const review = info.review, status = identity.skillStatus;
    const empty = info.showVision && info.vision.empty ? info.vision.text : '';
    const history = identity.identityHistory?.length > 1
      ? '<button type="button" class="identity-history-entry compact-history-entry" data-action="openIdentityHistory" aria-haspopup="dialog">' +
        '<span class="identity-history-icon" aria-hidden="true"></span><span>身份历程</span><span class="review-since">' +
        esc(identity.identityHistory[0].sinceLabel) + '</span><span aria-hidden="true">›</span></button>' : '';
    return '<div class="identity open identity-compact tone-' + esc(tone) + '">' +
      '<div class="compact-privacy-row"><div class="compact-privacy-note"><img src="/assets/table-lock.svg" alt="" /><span>仅你可见</span></div><button type="button" class="text-button compact-hide" data-action="reveal"><span class="compact-hide-face"><img src="/assets/identity-hide-muted.svg" alt="" /><span>隐藏身份</span></span></button></div>' +
      '<div class="compact-role-heading"><img class="compact-role-art" src="' + esc(art) + '" alt="" /><div class="compact-role-copy"><div class="compact-role-name"><div class="compact-role-title faction-' + esc(tone) + '">' + esc(identity.role) + '</div>' +
      (info.showRoleHelp ? '<button type="button" class="compact-role-help" data-action="openIdentityRoleHelp" aria-haspopup="dialog" aria-label="角色说明"><span class="compact-role-help-mark" aria-hidden="true"><img src="/assets/sheet-book.svg" alt="" /></span></button>' : '') +
      '</div><div class="compact-faction faction-' + esc(tone) + '"><span class="compact-faction-dot" aria-hidden="true"></span><span>' + esc(identity.faction) + '</span>' +
      (status?.title ? '<span class="compact-faction-skill' + (status.title === '技能可用' ? ' is-ready' : '') + '">' + esc(status.title) + '</span>' : '') + '</div></div></div>' +
      (empty && !review.skills.length ? '<div class="review-empty">' + esc(empty) + '</div>' : '') +
      (review.previousFaction ? '<div class="review-conversion"><span>转换前后</span><span class="review-before">' + esc(review.previousFaction) +
        '</span><span>→</span><span class="faction-' + esc(tone) + '">' + esc(identity.faction) + '</span></div>' : '') +
      (status?.detail ? '<div class="identity-info-note compact-review-detail">' + esc(status.detail) + '</div>' : '') +
      viewWayfarer(identity) + viewQueenInspection(identity) + viewIdentityInformation(identity, state.seats, false, true, 'review', info) +
      (review.skills.length ? viewReviewLog(review.skillHeading, review.skills, empty) : '') + history + '</div>';
  }
  function viewQueenNight(night) {
    const locked = state.busy || !!pending;
    const option = (value, label, name, cls) => {
      const chosen = night.choice === value;
      return '<button type="button" class="' + cls + (chosen ? ' is-selected' : '') +
        '" data-action="selectNightChoice" data-value="' + esc(value) + '" aria-pressed="' + chosen + '"' +
        (locked ? ' disabled' : '') + '><span>' + esc(label) + '</span>' +
        (name ? '<span class="queen-night-name">' + esc(name) + '</span>' : '') + '</button>';
    };
    const controls = night.phase === "choose" ?
      '<div class="queen-night-options' + (night.conversion ? ' is-pair' : '') + '">' +
      night.options.map(item => option(item.value, item.label, item.name, 'queen-night-option')).join('') + '</div>' +
      option("pass", "本轮跳过", "", "queen-night-pass") +
      btn("queen-night-confirm", "confirmNightChoice", state.busy ? "正在确认…" : night.choice ? "确认 · " + night.selectedLabel : "确认选择", null, !night.choice || locked || !state.network) :
      '<div class="queen-night-receipt" role="status">' + esc(night.phase === "waiting" ? "等待统一揭晓" : night.detail || (night.receiptError ? "正在重新连接…" : "正在读取回执…")) + '</div>';
    return '<section class="queen-night" role="dialog" aria-modal="true" aria-label="全员夜晚行动"><div class="queen-night-scroll"><div class="queen-night-panel">' +
      '<div class="queen-night-header"><span>全员夜晚行动 · ' + esc(night.event) + '</span><span class="queen-night-time">' + night.seconds + ' 秒</span></div>' +
      '<h2 class="queen-night-title">' + esc(night.title) + '</h2><div class="queen-night-hint">' + esc(night.hint) + '</div>' + controls +
      (state.error || state.hasPendingRequest || !state.network ? btn('queen-night-pass', 'retry', '重新连接', null, state.busy) : '') + '</div></div></section>';
  }
  function viewWayfarer(identity) {
    const skill = identity.wayfarer;
    if (!skill) return "";
    const locked = state.busy || !!pending || !state.network;
    return '<div class="plan-vote"><div class="label">秘密代投 · 选择座号和任务牌</div>' +
      skill.marks.map(seat => '<div class="plan-vote-row"><span>' + esc(seat) + ' 号</span>' +
        ["success", "fail"].map(value => btn(skill.plan?.target === seat && skill.plan.value === value ? "primary" : "secondary",
          "planWayfarer", value === "success" ? "成功" : "失败", { seat, value }, locked)).join("") + '</div>').join("") +
      (skill.plan ? btn("text-button", "planWayfarer", "撤回预选", { value: "clear" }, locked) : "") + "</div>";
  }
  function viewQueenInspection(identity) {
    const skill = identity.queenSkill;
    if (!skill) return "";
    return '<div class="queen-inspection"><div class="label">王后查验 · ' + esc(skill.status) + '</div>' +
      (skill.detail ? '<div>' + esc(skill.detail) + '</div>' : '') + '</div>';
  }
  function viewPlayerAction(r, card) {
    const { progress } = card;
    const action = card.button ? btn("primary player-action-button" + (state.actionDialog ? "" : " action-entry-reminder"),
      "openAction", card.button, null, !!pending || state.busy || state.actionLoading || !state.network) : "";
    const meter = progress ? `<div class="player-action-progress"><div class="player-action-count"><span>${esc(progress.label)}</span><span><strong class="player-action-completed">${progress.completed}</strong> / ${progress.total} 人已提交</span></div>
      <div class="progress-meter" role="progressbar" aria-label="提交进度" aria-valuemin="0" aria-valuemax="${progress.total}" aria-valuenow="${progress.completed}">${Array.from({ length: progress.total }, (_, i) => '<span class="progress-segment' + (i < progress.completed ? ' completed' : '') + '"></span>').join("")}</div></div>` : "";
    return `<section class="player-action is-${card.mode}">
      <div class="player-action-head"><div class="player-action-phase"><span class="player-action-symbol"><img class="player-action-icon" src="${card.icon}" alt="" /></span><span>${esc(card.label)}</span></div><span class="player-action-seat">我在 ${r.me.seat} 号</span></div>
      <div class="player-action-title" role="status">${card.mode === "done" ? '<span class="player-action-check" aria-hidden="true">✓</span>' : ""}${esc(card.title)}</div>
      <div class="player-action-context">${esc(card.context)}</div>
      ${!r.flexible && r.leader ? '<div class="player-action-context">队长 ' + r.leader + ' 号 · 连续否决 ' + r.rejects + ' / 5</div>' : ""}${action}${meter}</section>`;
  }
  function viewTablePhase(r) {
    var phaseHtml =
      '<div class="phase-strip"><div class="phase-heading"><span class="phase-symbol"><img src="' + roomSheets.phaseIcon(r.phase) + '" alt="" /></span><span class="phase-heading-copy"><span class="phase-label">当前阶段</span><span class="phase-name">' +
      esc(r.phaseName) +
      "</span></span></div>" +
      (!r.flexible && (r.round || r.leader)
        ? '<div class="phase-detail">' +
          (r.round ? "<span>任务 " + r.round + "</span>" : "") +
          (r.leader
            ? "<span>队长 " + r.leader + " 号 · 连续否决 " + r.rejects + " / 5</span>"
            : "") +
          "</div>"
        : "");
    if (["teamVote", "quest", "teamResult"].includes(r.phase))
      phaseHtml +=
          '<div class="phase-team"><span class="label">' +
          (r.team.length ? "任务队伍 " + esc(state.teamText) + " 号" : "全员投票") +
          '</span><span class="muted">' +
          (r.phase === "quest" ? "结算后公开任务结果和汇总票数，个人出牌保密"
            : r.phase === "teamVote" ? "全员表决，结算后公开票型" : "已公开各座位的投票") +
          "</span></div>";
    if (r.operationStatus || r.needsSubmission)
      phaseHtml +=
        '<div class="action-entry" role="status"><div class="action-status-copy"><div>' +
        esc(r.operationStatus ? r.operationStatus.title : r.me.submitted ? "已提交，等待其他玩家" : "请完成本次操作") +
        '</div><div class="small muted">' + esc(r.operationStatus ? r.operationStatus.detail : "") + '</div></div>' +
        (r.needsSubmission && !r.me.submitted
          ? btn("primary", "openAction", "立即操作", null, state.busy || state.actionLoading || !state.network)
          : "") +
        "</div>";
    return phaseHtml + "</div>";
  }
  function viewRoom() {
    var r = state.room;
    var html = viewRoomHeader(r);
    if (r.phase !== "lobby" && r.me.seat !== null) {
      if (state.revealed && state.secret) {
        html += viewCurrentIdentity(state.secret);
      }
    }

    var operationFirst = !["tools", "ended", "lobby"].includes(r.phase);
    var resultHtml = "";
    if (state.latestResult && (["tools", "ended"].includes(r.phase) || (r.board === "camlann" && r.phase === "assassination"))) {
      var latest = state.latestResult;
      const historyButton = btn("history-toggle", "showLatestRecord", "查看记录 ›");
      resultHtml += '<div class="latest-result' + (latest.voteGroups ? ' latest-vote-result' : '') + '" role="status" aria-label="最近操作结果">';
      if (!latest.voteGroups) resultHtml += '<div class="result-summary-heading"><span class="small muted">最近结果</span>' + historyButton + '</div>';
      resultHtml += '<div class="latest-result-title result-heading">' + resultIcon(latest.resultTone) + '<span>' + esc(latest.resultRows ? "技能最终结果" : latest.text) + '</span>' + (latest.voteGroups ? historyButton : '') + '</div>';
      if (latest.resultTeam) resultHtml += '<div class="vote-result-team"><img class="vote-result-team-icon" src="/assets/record-users.svg" alt=""><span>提名队伍</span><span class="vote-result-members">' + esc(latest.resultTeam) + '</span></div>';
      if (latest.resultRows) {
        if (latest.historyNote) resultHtml += '<div class="latest-result-note small muted">' + esc(latest.historyNote) + '</div>';
        resultHtml += '<div class="history-result-rows">' + latest.resultRows.map(function (row) { return '<div class="history-result-line' + (row.final ? ' is-final' : '') + '"><span class="history-result-label">' + esc(row.label) + '</span><span class="history-result-value">' + esc(row.value) + '</span></div>'; }).join('') + '</div>';
      } else if (latest.voteGroups) {
        resultHtml += '<div class="vote-result-groups">' + latest.voteGroups.map(viewVoteResultRow).join('') + '</div>';
      } else resultHtml += '<div class="history-detail">' + esc(latest.latestDetail || latest.detail) + '</div>';
      const teamSize = latest.voteGroups && roomSheets.reusableQuestTeam(r).length;
      if (teamSize) resultHtml += btn('reuse-team', 'openTool', '用这 ' + teamSize + ' 人发起任务', { kind: 'quest', 'vote-stage': r.stage }, state.busy || pending || !state.network);
      resultHtml += '</div>';
    }
    const card = roomSheets.playerActionCard(r);
    const phaseHtml = !card && r.phase !== "lobby" ? viewTablePhase(r) : "";
    if (resultHtml || phaseHtml) html += '<div class="table-dynamics ' + (operationFirst ? 'operation-first' : 'result-first') + (resultHtml && state.latestResult.voteGroups ? ' vote-result-panel' : '') + '">' + resultHtml + phaseHtml + '</div>';
    if (card) html += viewPlayerAction(r, card);
    if (r.recordNotice) html += '<div class="small muted">' + esc(r.recordNotice) + '</div>';
    let lobbyActionHtml = "";
    if (r.phase === "lobby") {
      const blocked = state.busy || !!pending || !state.network, card = r.me.avoidance;
      let cardEntry = "";
      if (r.me.seat !== null && card) {
        const hasCount = Number.isSafeInteger(card.totalBalance);
        const label = '用卡' + (hasCount ? '，共 ' + card.totalBalance + ' 张' : '，张数待同步') + (card.selected ? '，本局已选' : '');
        cardEntry = '<button type="button" class="web-avoidance-entry" data-action="openAvoidance" aria-label="' + label + '"' + (blocked ? ' disabled' : '') + '>' +
          '<span class="avoidance-entry-line"><img src="/assets/table-cards.svg" alt="" /><span>' + (hasCount ? '×' + card.totalBalance : '…') + '</span></span>' +
          '<span class="avoidance-entry-state">' + (card.selectedCount ? '已选 ' + card.selectedCount + ' 张' : card.selected ? '✓ 已选' : '用卡') + '</span></button>';
      }
      lobbyActionHtml = '<div class="web-lobby-action-bar"><div class="web-lobby-action-inner">' +
        cardEntry +
        (r.me.seat !== null ? btn(r.me.ready ? 'secondary' : 'primary', 'ready', r.me.ready ? '取消准备' : '准备', null, blocked) : '<span class="web-lobby-spectator-hint">' + (r.players.length < r.capacity ? '选择空位入座' : '座位已满，正在围观') + '</span>') +
        (r.me.isHost ? '<button type="button" class="' + (state.canStart ? 'primary' : 'secondary') + '" data-action="start" aria-label="' + esc(state.canStart ? '发放身份' : '发放身份，' + (state.startHint || '等待所有玩家准备')) + '"' + (blocked || !state.canStart ? ' disabled' : '') + '>发放身份</button>' : '') + '</div></div>';
    }
    if (r.operationProgress && r.canUseTools) {
      var progress = r.operationProgress;
      var allCompleted = progress.total > 0 && progress.completed === progress.total;
      html +=
        '<div class="operation-progress' + (allCompleted ? ' all-done' : '') + '">' +
        '<button type="button" class="progress-heading progress-toggle" data-action="toggleOperationProgress" aria-expanded="' + !!state.operationProgressExpanded + '" aria-label="当前操作进度，' + progress.completed + '人已完成，共' + progress.total + '人，' + (state.operationProgressExpanded ? '收起' : '展开') + '">' +
        '<span class="progress-title">当前操作进度</span>' +
        '<span class="progress-count"><span class="progress-completed-count">' + progress.completed + '</span><span class="progress-total">/ ' + progress.total + '</span><span class="progress-count-label">已完成</span></span>' +
        '<span class="progress-disclosure" aria-hidden="true"><span>' + (state.operationProgressExpanded ? '收起' : '展开') + '</span><span class="progress-chevron' + (state.operationProgressExpanded ? ' expanded' : '') + '"></span></span></button>' +
        '<div class="progress-meter" role="progressbar" aria-label="当前操作完成进度" aria-valuemin="0" aria-valuemax="' + progress.total + '" aria-valuenow="' + progress.completed + '">';
      for (var segment = 0; segment < progress.total; segment++) {
        html += '<span class="progress-segment' + (segment < progress.completed ? ' completed' : '') + '"></span>';
      }
      html += '</div><div class="progress-note" role="status">' +
        '<span class="progress-note-dot" aria-hidden="true"></span>' +
        '<span>' + (allCompleted ? '全部玩家已完成操作' : progress.total > 0 ? '等待 ' + (progress.total - progress.completed) + ' 位玩家完成操作' : '暂无待完成操作') + '</span></div>';
      if (r.canUseTools && state.operationProgressExpanded) {
        html += '<div class="progress-players" role="list">';
        for (var q = 0; q < (progress.players || []).length; q++) {
          var pp = progress.players[q];
          if (!pp.required) continue;
          html += '<div class="progress-player' + (pp.completed ? ' completed' : '') + '" role="listitem" aria-label="' + esc(pp.seat + '号，' + pp.name + '，' + (pp.completed ? '已完成' : '待完成')) + '">' +
            '<span class="progress-seat" aria-hidden="true">' + esc(pp.seat) + '</span><span class="progress-player-name" aria-hidden="true">' + esc(pp.name) + '</span>' +
            '<span class="progress-state ' + (pp.completed ? 'completed' : 'pending') + '" aria-hidden="true"></span></div>';
        }
        html += '</div><div class="progress-legend" aria-hidden="true"><span class="progress-legend-item"><span class="progress-state completed"></span><span>已完成</span></span><span class="progress-legend-item"><span class="progress-state pending"></span><span>待完成</span></span></div>';
      }
      html += "</div>";
    }
    if (r.canUseTools && r.phase !== "quest") {
      html +=
        '<div class="panel host-panel"><div class="host-panel-heading"><div class="label">房主操作</div>' +
        (r.knights
          ? '<div class="small muted">B牌剩余' + esc(r.knights.remainingCards) + '张</div>'
          : "") +
        '</div><div class="tool-actions' + (r.knights && r.fairyEnabled ? ' has-three-extras' : '') + '">' +
        btn("secondary", "openTool", "投票", { kind: "vote" }, state.busy) +
        btn("secondary", "openTool", "做任务", { kind: "quest" }, state.busy) +
        (r.knights
          ? btn("secondary", "openTool", "使用技能", { kind: "skills" }, state.busy)
          : "") +
        (r.knights || r.supportsConversion
          ? btn("secondary", "openTool", "身份转换", { kind: "conversion" }, state.busy)
          : "") +
        (r.fairyEnabled ? btn("secondary", "openTool", "仙女查验", { kind: "fairy" }, state.busy) : "") +
        (r.hasReverse && !r.reverseSettlement && !r.knifeOffline
          ? btn("secondary", "openTool", "刀逆仆", { kind: "reverseStrike" }, state.busy)
          : "") +
        "</div>";
      html += "</div>";
    }
    const waiting = r.phase === "lobby";
    const occupied = state.seatOccupiedCount + '/' + r.capacity + ' 人';
    html += '<div class="task-progress">';
    if (!waiting) {
      const { questRounds } = publicHistory.questProgress(r, state.history.filter(h => h.questResult));
      html += '<div class="quest-track"><div class="quest-rounds">' + questRounds.map(round =>
        '<button type="button" class="quest-round" aria-label="' + esc(round.label) + '"' +
        (round.key === null ? ' disabled' : ' data-action="showQuestRecord" data-key="' + round.key + '"') + '>' +
        '<span aria-hidden="true" class="quest-disc ' + round.result + (round.protectedRound ? ' protected' : '') + '">' +
        '<span class="quest-size">' + round.teamSize + '</span>' +
        (round.key === null ? '' : '<span class="quest-mark"></span>') + '</span></button>'
      ).join("") + '</div></div>';
    }
    html += '<div class="section-title history-heading"><span class="seat-section-title"><span>玩家</span>' +
      (waiting ? '' : '<span class="seat-count">' + state.seatOccupiedCount + '人</span>') + '</span>' +
      (waiting ? '<span class="seat-count">' + occupied + '入座 · ' + state.seatReadyCount + ' 人已准备</span>' :
        '<button type="button" class="history-toggle" data-action="toggleSeats" aria-expanded="' + !!state.seatsExpanded + '">' + (state.seatsExpanded ? "收起座位" : "座位（" + r.capacity + "）⌄") + '</button>') + '</div>';
    html += '</div>';
    if (r.phase === "lobby" || state.seatsExpanded) {
    html += '<div class="seats' + (r.capacity >= 10 ? ' seats-compact' : '') + '">';
    for (var i = 0; i < state.seats.length; i++) {
      const s = state.seats[i], fairy = !waiting && s.occupied && r.fairyHolder === s.seat;
      const status = seatMeta(s);
      html +=
        '<button type="button" class="seat' +
        (s.occupied ? "" : " seat-empty") +
        (s.mine ? " mine" : "") +
        (s.inTeam ? " team" : "") +
        (s.selected ? " selected" : "") +
        (fairy ? " has-fairy" : "") +
        '" data-action="seat" data-seat="' + s.seat + '"' +
        ' aria-label="' + esc(s.seat + '号，' + s.name + (s.mine ? '，你的座位' : '') + (s.host ? '，房主' : '') + (s.alive === false ? '，已出局' : '') + (s.selected ? '，已选入队' : s.inTeam ? '，任务队员' : '') + (fairy ? '，湖中仙女持有者' : '') + (waiting ? '，' + status : '')) + '"' +
        ' aria-description="' + (waiting && s.mine ? '点击站起围观' : s.occupied ? '点击查看战绩' : waiting ? '点击入座' : '空位') + '"' +
        (seatDisabled(s) ? " disabled" : "") +
        '><span class="seat-head"><span class="seat-number">' + s.seat + '号</span><span class="seat-head-tags">' +
        (s.host ? '<span class="seat-flag">房主</span>' : '') + (s.mine ? '<span class="seat-self">你</span>' : '') + '</span></span>';
      if (s.occupied) {
        html += '<span class="seat-player"><span class="seat-avatar" aria-hidden="true"><span class="seat-avatar-fallback">' + esc(s.avatarInitial) + '</span>' +
          (s.avatarUrl && !s.avatarFailed ? '<img class="seat-avatar-image" src="' + esc(s.avatarUrl) + '" alt="" data-seat="' + s.seat + '" data-seat-avatar-url="' + esc(s.avatarUrl) + '" />' : '') +
          '</span><span class="seat-name">' + esc(s.name) + '</span></span>';
        if (waiting && s.ready) html += '<span class="seat-ready-badge" aria-hidden="true"><span class="seat-ready-check"></span></span>';
        if (fairy) html += '<span class="seat-fairy" aria-hidden="true"><img src="/assets/lake-fairy.svg" alt="" /></span>';
        if (!waiting && (status || s.alive === false)) html += '<span class="seat-meta">' +
          (status ? '<span class="seat-status">' + esc(status) + '</span>' : '') +
          (s.alive === false ? '<span class="seat-out">已出局</span>' : '') + '</span>';
      } else {
        html += '<span class="seat-empty-body"><span class="seat-empty-mark" aria-hidden="true">+</span><span class="seat-empty-label">' + (waiting ? '入座' : '空位') + '</span></span>';
      }
      html += '</button>';
    }
    html += "</div>";
    }
    if (r.phase === "lobby") {
      html += btn("leave-button", "leave", "离开房间", null, state.busy);
    } else {
      if (r.me.seat === null && !r.me.isHost)
        html += btn("leave-button", "leave", "离开房间", null, state.busy);
      if (r.phase === "proposal" && !r.canUseTools && !r.flexible)
        html +=
          '<div class="panel"><div class="label">本轮需要 ' +
          r.teamSize +
          ' 人</div><span class="muted">' +
          (r.leader === r.me.seat ? "在下方选择队员，再提交队伍" : "等待队长选人") +
          '</span><div class="team-line">当前队伍：' +
          esc(state.teamText) +
          "</div>" +
          (r.leader === r.me.seat
            ? '<div class="proposal-player-options">' + r.players.map(p => btn(state.selected.includes(p.seat) ? 'selected' : '', 'toggleProposalSeat', p.seat + '号 · ' + p.name + (state.selected.includes(p.seat) ? ' ✓' : ''), { seat: p.seat }, state.busy || state.hasPendingRequest || !state.network)).join('') + '</div>' + btn(
                "primary",
                "propose",
                "提交队伍（已选 " + state.selected.length + " / " + r.teamSize + "）",
                null,
                state.busy || state.selected.length !== r.teamSize,
              )
            : "") +
          "</div>";
      if (r.result) {
        var resultCls =
          r.result.winner === "good"
            ? "result-good"
            : r.result.winner === "evil"
              ? "result-evil"
              : "result-neutral";
        var kicker = r.result.winner
          ? "最终结果"
          : (r.flexible || r.assisted || r.offlineAssassination) && r.phase === "ended"
            ? "线下结算完毕"
            : "本局终止";
        var resultTitle =
          r.result.winner === "good"
            ? "好人获胜"
            : r.result.winner === "evil"
              ? "坏人获胜"
              : r.winnerLabel ? esc(r.winnerLabel) : r.result.winner === "third" ? "盗贼阵营获胜" : (r.flexible || r.assisted || r.offlineAssassination) && r.phase === "ended"
                ? "以线下结算为准"
                : "不判胜负";
        html +=
          '<div class="result ' +
          resultCls +
          '"><span class="kicker">' +
          esc(kicker) +
          '</span><div class="phase-title">' +
          esc(resultTitle) +
          "</div><span>" +
          esc(r.result.reason || "") +
          "</span>" +
          '<div class="small muted">' + (r.result.source === "manual" ? "房主登记" : r.result.source === "system" ? "系统判定" : "") + "</div>" +
          (r.myFun?.hasEffectiveHighlights && r.phase === "ended" ? viewFunStory(r.myFun) + btn("text-button","navigate","查看趣味统计 ›",{page:"stats?tab=fun"}) : "") +
          (r.myScore ? viewScoreBreakdown(r.myScore) + btn("text-button", "scoreRecords", "查看积分明细 ›") : "") +
          viewHonors(state.honors) +
          (r.me.isHost
            ? btn(state.honors && ["not_started", "open"].includes(state.honors.status) ? "secondary" : "primary", "rematch", "同房再开一局", null, state.busy)
            : '<span class="muted">等待房主开启下一局</span>') +
          "</div>";
      }
      if (r.phase === "offlineFinal")
        html +=
          '<div class="panel"><span class="label">' +
          (r.offlineAssassination ? "请莫德雷德线下刺梅林" : "请线下完成特殊结算") +
          '</span><span class="muted">' +
          (r.offlineAssassination
            ? "三次任务已成功，请在线下完成刺梅林并确认胜负。"
            : "任务记录已保留。起刀、内奸及最终胜负在线下完成，本系统不自动判定。") +
          "</span>" +
          (r.me.isHost
            ? btn("primary", "closeOffline", "线下已完成，记录结果", null, state.busy)
            : "") +
          "</div>";

    }
    if (r.canUseTools)
      html +=
        '<div class="finish-game-footer">' +
        btn("finish-game-button", "finishTools", "结束本局", null, state.busy) +
        "</div>";
    if (r.phase !== 'lobby') html += '<div class="public-history-dock' + (r.canUseTools && r.hasActiveOperation && r.phase !== 'offlineFinal' ? ' with-host-actions' : '') + '">' + viewHistoryEntry() + viewHostBar() + '</div>';
    return html + lobbyActionHtml;
  }
  function viewVoteResultRow(group) {
    const seats = group.seatNumbers.map(seat =>
      '<span class="vote-result-seat" aria-label="' + esc(seat) + '号">' + esc(seat) + '</span>').join('');
    return '<div class="vote-result-row ' + esc(group.tone) + '"><span class="vote-result-label">' + esc(group.label) +
      '</span><div class="vote-result-seats">' + (seats || '<span class="vote-result-empty">无</span>') +
      '</div><span class="vote-result-count">' + esc(group.count) + ' 票</span></div>';
  }
  function resultIcon(tone) {
    return tone ? '<span class="quest-result-icon ' + tone + '" aria-hidden="true">' + (tone === "success" ? "✓" : "×") + '</span>' : '';
  }
  function viewHostBar() {
    var r = state.room;
    if (!r.canUseTools || !r.hasActiveOperation || r.phase === "offlineFinal")
      return "";
    if (r.closeWaiting) return '<div class="host-action-bar-inner has-waiting' + (r.closeWaiting.mode === 'cancel' ? ' has-single-action' : '') + '"><div class="host-waiting-copy small muted">' + esc(state.settleHint) + '<div>收齐自动结算</div></div>' +
      btn("secondary bar-cutoff" + (r.closeWaiting.mode === 'cancel' ? ' is-destructive' : ''), "closeWaiting", r.closeWaiting.label || "结束等待", null, state.busy || !state.network) +
      (r.closeWaiting.mode !== "cancel" ? btn("secondary bar-cancel", "cancelTool", "作废", null, state.busy || !state.network) : "") + '</div>';
    return (
      '<div class="host-action-bar-inner">' +
      btn(
        "primary bar-settle",
        "settleTool",
        state.canSettle ? "结算当前操作" : state.settleHint,
        null,
        state.busy || !state.network || !state.canSettle,
      ) +
      btn("secondary bar-cancel", "cancelTool", "作废", null, state.busy) +
      "</div>"
    );
  }
  function hasPublicHistorySheet() {
    return state.historyOpen && state.room && state.room.phase !== 'lobby' &&
      !state.error && !state.actionDialog && !state.dealtIdentityDialog && !state.identityChange &&
      !state.fairyResult && !state.identityHistoryOpen && !state.identityRoleHelpOpen && !state.toolType && !state.resultDialog &&
      !state.showRoomRules && !state.showRoomSettings;
  }
  function viewHistoryEntry() {
    const latest = state.historyLatest;
    const preview = latest ? (latest.historyText || latest.text) + (latest.timeLabel ? ' · ' + latest.timeLabel : '') : '本局暂无公开记录';
    return '<button type="button" class="public-history-entry" data-action="openHistory" aria-haspopup="dialog" aria-label="查看公开记录，共' + state.history.length + '条' + (state.historyUnreadCount ? '，' + state.historyUnreadCount + '条新记录' : '') + '"><span class="public-history-icon" aria-hidden="true"></span><span class="public-history-entry-copy"><span class="public-history-entry-title">公开记录 <span class="public-history-total">' + state.history.length + '</span></span><span class="public-history-preview ' + esc(latest?.resultTone || '') + '">' + esc(preview) + '</span></span>' + (state.historyUnreadCount ? '<span class="public-history-badge">' + state.historyUnreadCount + '条新</span>' : '') + '<span class="public-history-chevron is-forward" aria-hidden="true"></span></button>';
  }
  function viewHistorySummary(h) {
    let html = '<span class="public-history-summary"><span class="public-history-event-icon is-' + esc(h.eventIcon || 'record') + '" aria-hidden="true"></span><span class="public-history-copy"><span class="public-history-headline"><span class="public-history-row-title"><span>' + esc(h.historyText || h.text) + '</span>' + (h.isLatest ? '<span class="public-history-latest-mark">最新</span>' : h.isNew ? '<span class="public-history-new-mark">新</span>' : '') + '</span></span>';
    if (h.inspectionLabel) html += '<span class="public-history-inspection">' + esc(h.inspectionLabel) + '</span>';
    return html + '</span><span class="public-history-meta"><span>' + esc(h.timeLabel || '') + '</span></span><span class="public-history-chevron-slot" aria-hidden="true">' + (h.hasDetails ? '<span class="public-history-chevron' + (h.expanded ? ' is-expanded' : '') + '"></span>' : '') + '</span></span>';
  }
  function viewHistoryResult(row) {
    return '<div class="public-history-result' + (row.final ? ' is-final' : '') + ' ' + esc(row.tone) + '">' +
      (row.tone ? '<span class="public-history-outcome-icon ' + esc(row.tone) + '" aria-hidden="true"></span>' : '') +
      '<span class="public-history-result-label">' + esc(row.label) + '</span><span class="public-history-result-value">' +
      (row.seatNumbers.length ? row.seatNumbers.map(seat => '<span class="public-history-result-seat ' + esc(row.tone) + '">' + seat + '号</span>').join('') : esc(row.value)) + '</span></div>';
  }
  function viewHistorySheet() {
    if (!hasPublicHistorySheet()) return '';
    let html = '<div class="dialog-backdrop public-history-backdrop" data-public-history-backdrop><section class="public-history-sheet" role="dialog" aria-modal="true" aria-labelledby="public-history-title"><div class="public-history-handle" aria-hidden="true"></div><div class="public-history-header"><div class="public-history-heading"><div class="public-history-title" id="public-history-title">公开记录</div><div class="public-history-subtitle">共' + state.history.length + '条</div></div><button type="button" class="public-history-close" data-action="closeHistory" aria-label="关闭公开记录">×</button></div>';
    html += '<div class="public-history-filters" role="group" aria-label="记录分类">' + state.historyFilters.map(item => '<button type="button" class="public-history-filter' + (state.historyFilter === item.value ? ' is-active' : '') + '" data-action="filterHistory" data-value="' + item.value + '" aria-pressed="' + (state.historyFilter === item.value) + '">' + item.label + '</button>').join('') + '</div>';
    html += '<div class="public-history-toolbar"><span class="public-history-order">最新在前</span>' + (state.historyUnreadCount ? '<button type="button" class="public-history-new" data-action="showNewHistory">' + state.historyUnreadCount + '条新记录 · 点击查看 ↑</button>' : '') + '</div>';
    html += '<div class="public-history-body" id="public-history-body" tabindex="0" aria-label="公开记录列表，最新在前"><div id="public-history-top"></div>';
    if (!state.visibleHistory.length) html += '<div class="public-history-empty">' + (state.history.length ? '暂无此类公开记录' : '投票、任务等结算后，记录会显示在这里') + '</div>';
    html += '<div class="public-history-timeline">';
    for (const h of state.visibleHistory) {
      html += '<div id="history-record-' + h.key + '" tabindex="-1" class="public-history-row' + (state.focusedHistoryKey === h.key ? ' is-focused' : '') + (h.isLatest ? ' is-latest' : '') + '">';
      html += h.hasDetails ? '<button type="button" class="public-history-row-toggle" data-action="toggleHistoryRow" data-key="' + h.key + '" aria-expanded="' + h.expanded + '" aria-label="' + esc((h.expanded ? '收起' : '展开') + (h.historyText || h.text) + '详情') + '">' + viewHistorySummary(h) + '</button>' : viewHistorySummary(h);
      if (h.expanded && h.hasDetails) {
        html += '<div class="public-history-details">';
        if (h.teamLabel) html += '<span class="public-history-team"><span class="public-history-team-label">队伍</span>' + (h.teamSeatNumbers?.length ? '<span class="public-history-team-seats">' + h.teamSeatNumbers.map(seat => '<span class="public-history-team-seat">' + seat + '号</span>').join('') + '</span>' : '<span>' + esc(h.teamLabel) + '</span>') + '</span>';
        if (h.voteGroups) html += '<span class="public-history-counts">' + h.voteGroups.map(g => '<span class="public-history-count ' + esc(g.tone) + '">' + g.count + '票' + esc(g.label) + '</span>').join('') + '</span>';
        else if (h.cards) html += '<span class="public-history-counts">' + h.cards.map(c => '<span class="public-history-count ' + esc(c.tone || '') + '">' + esc(c.label) + ' ' + c.count + ' 张</span>').join('') + '</span>';
        if (h.historyNote) html += '<div class="public-history-note-badge">' + esc(h.historyNote) + '</div>';
        if (h.resultRows) html += '<div class="public-history-results">' + h.resultRows.map(viewHistoryResult).join('') + '</div>';
        if (h.voteGroups) html += '<div class="public-history-voters">' + h.voteGroups.map(g => '<div class="public-history-vote-group"><span class="public-history-vote-label">' + esc(g.label) + '</span><div class="public-history-seat-list">' + (g.seatNumbers.length ? g.seatNumbers.map(seat => '<span class="public-history-seat">' + seat + '</span>').join('') : '<span class="public-history-note">无</span>') + '</div></div>').join('') + '</div>';
        else if (h.detail && !h.cards && !h.resultRows) html += '<div class="public-history-note">' + esc(h.detail) + '</div>';
        if (h.thresholdLabel) html += '<div class="public-history-note">' + esc(h.thresholdLabel) + '</div>';
        html += '</div>';
      }
      html += '</div>';
    }
    html += '</div>';
    if (state.visibleHistory.length) html += '<div class="public-history-end">已显示' + state.visibleHistory.length + '条' + (state.historyFilter === 'all' ? '记录' : '筛选记录') + '</div>';
    return html + '</div></section></div>';
  }
  let historyReturnFocus = null;
  function openHistoryRecord(key = null, trigger) {
    historyReturnFocus = trigger || document.activeElement;
    closePlayerCard(false);
    setState({ ...publicHistory.open(state, key), identityHintVisible: false });
    const body = document.getElementById('public-history-body');
    const target = key === null ? null : document.getElementById('history-record-' + key);
    if (body) {
      if (target?.getBoundingClientRect && body.getBoundingClientRect)
        body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top;
      else body.scrollTop = 0;
    }
    (target || app.querySelector('.public-history-close'))?.focus({ preventScroll: true });
  }
  function closeHistory() {
    setState({ historyOpen: false, focusedHistoryKey: null, visibleHistory: [] });
    const target = historyReturnFocus?.isConnected ? historyReturnFocus : app.querySelector('.public-history-entry');
    target?.focus({ preventScroll: true });
    historyReturnFocus = null;
  }
  function viewSettingsDialog() {
    if (!state.showRoomSettings || !state.settings) return "";
    var s = state.settings;
    var html =
      '<div class="dialog-backdrop"><div class="error-dialog" role="dialog" aria-modal="true">' +
      '<div class="dialog-title">房间设置</div>';
    if (s.loading) html += '<div class="muted settings-loading">正在加载房间设置…</div>';
    else if (s.error && (!s.authorized || s.pendingSave || s.dirty || s.pendingKick))
      html +=
        '<div class="settings-error">' +
        esc(s.error) +
        '</div><div class="dialog-actions">' +
        (s.pendingKick ? btn("secondary", "retryKick", "重试确认移出结果", null, s.busy) : (s.pendingSave || s.dirty) && s.authorized ? btn("secondary", "settingsSave", "重试保存", null, s.busy) : btn("secondary", "retrySettings", "重新加载")) +
        btn("secondary", "settingsBack", "返回牌桌", null, s.busy) +
        "</div>";
    else if (s.authorized && s.room) {
      var room = s.room;
      if (s.error) html += '<div class="settings-error" role="alert">' + esc(s.error) + '</div>';
      html +=
        '<div class="settings-header"><div class="settings-eyebrow">房间 ' +
        esc(room.code) +
        ' · 管理员</div><div class="settings-title">' +
        esc(room.boardName) +
        '</div><div class="muted">' +
        room.capacity +
        "人 · " +
        (room.phase === "lobby" ? "准备中" : room.phase === "ended" ? "本局已结束" : room.phase === "terminated" ? "本局已终止" : "对局进行中") +
        "</div></div>";
      if (s.pendingSave || s.dirty) html += '<div class="settings-caption" role="status">' + (s.pendingSave ? (s.busy ? '正在保存…' : '保存未确认') : '尚未保存') + '</div>';
      if (s.pendingSave && !s.busy) html += btn("secondary", "settingsSave", "重试保存");
      html += '<div class="settings-section-title">房间配置</div><div class="settings-section">';
      if (room.phase === "lobby") {
        html +=
          '<div class="settings-row"><span>人数</span><select class="settings-select" data-change="settingsCapacity"' +
          (s.busy || s.pendingKick || s.pendingSave ? " disabled" : "") +
          ">";
        for (var i = 0; i < s.capacities.length; i++)
          html +=
            '<option value="' +
            s.capacities[i] +
            '"' +
            (s.capacity === s.capacities[i] ? " selected" : "") +
            ">" +
            s.capacities[i] +
            " 人</option>";
        html += "</select></div>";
        html +=
          '<div class="settings-row"><span>板子</span><select class="settings-select" data-change="settingsBoard"' +
          (s.busy || s.pendingKick || s.pendingSave ? " disabled" : "") +
          ">";
        for (var j = 0; j < s.choices.length; j++)
          html +=
            '<option value="' +
            esc(s.choices[j].id) +
            '"' +
            (s.boardId === s.choices[j].id ? " selected" : "") +
            ">" +
            esc(s.choices[j].name) +
            "</option>";
        html += "</select></div>";
      } else {
        html +=
          '<div class="settings-row"><span>人数</span><span class="muted">' +
          room.capacity +
          ' 人</span></div><div class="settings-row"><span>板子</span><span class="muted">' +
          esc(room.boardName) +
          "</span></div>";
      }
      html += "</div>";
      if (room.recordSettings) html += '<div class="settings-section-title">对局用途</div><div class="settings-section"><label class="settings-row fairy-setting"><span><span>仅测试，不计战绩</span><span class="settings-caption">保留对局记录，不计入胜率、积分和趣味统计。' + (room.recordSettings.editable ? '发牌后固定' : '本局设置已固定') + '</span></span><input type="checkbox" aria-label="仅测试，不计战绩" data-change="settingsRecordPurpose"' + (s.recordPurpose === "test" ? ' checked' : '') + (settingsLocked() || !room.recordSettings.editable ? ' disabled' : '') + ' /></label></div>';
      if (room.badgeSettings) html += '<div class="settings-section-title">徽章</div><div class="settings-section"><label class="settings-row fairy-setting"><span><span>徽章获取</span><span class="settings-caption">' +
        (s.badgeEnabled ? '本局计入徽章进度' : '本局不计入徽章进度') + ' · ' + (room.badgeSettings.editable ? (s.badgeEnabled ? '发牌后固定' : '仅限内部玩家开启') : '本局设置已固定') +
        '</span></span><input type="checkbox" aria-label="徽章获取" data-change="settingsBadges"' + (s.badgeEnabled ? ' checked' : '') +
        (settingsLocked() || !room.badgeSettings.editable ? ' disabled' : '') + ' /></label></div>';
      if (room.scoreSettings) html += '<div class="settings-section-title">积分</div><div class="settings-section"><label class="settings-row fairy-setting"><span><span>本局计分</span><span class="settings-caption">' +
        esc(room.scoreSettings.unavailableReason || (s.scoreEnabled ? '已开启' : room.scoreSettings.editable ? '仅限内部玩家开启' : '已关闭')) + ' · ' + (room.scoreSettings.editable ? '发牌后固定' : '本局设置已固定') +
        '</span></span><input type="checkbox" aria-label="本局计分" data-change="settingsScoring"' + (s.scoreEnabled ? ' checked' : '') +
        (settingsLocked() || !room.scoreSettings.editable ? ' disabled' : '') + ' /></label></div>';
      html += '<div class="settings-section-title">湖中仙女</div><div class="settings-section"><label class="settings-row fairy-setting"><span><span>启用湖中仙女</span><span class="settings-caption">' +
        (s.capacity < 7 ? "5、6人局不支持" : s.fairyEnabled ? "持有者对所有玩家公开" : "本房间不使用仙女查验") +
        '</span></span><input type="checkbox" aria-label="启用湖中仙女" data-change="settingsFairy"' +
        (s.fairyEnabled ? " checked" : "") +
        (s.busy || s.pendingKick || s.pendingSave || s.capacity < 7 || room.phase === "fairy" ? " disabled" : "") +
        ' /></label></div>' +
        (room.phase === "fairy" ? '<div class="settings-help">请先完成或作废当前查验。</div>' : '');
      if (["knights", "knights-10", "knights-11", "knights-13"].includes(s.boardId)) {
        html +=
          '<div class="settings-section-title">信息公开</div><div class="settings-section"><div class="settings-row"><span><span>公开技能过程</span><span class="settings-caption">' +
          (s.visible ? "所有玩家可见" : "仅公示最终结果") +
          "</span></span>" +
          '<input type="checkbox" data-change="settingsVisibility"' +
          (s.visible ? " checked" : "") +
          (s.busy || s.pendingKick || s.pendingSave ? " disabled" : "") +
          ' /></div></div>';
      }
      var transfers = room.players.filter(function (p) {
        return p.seat !== room.me.seat;
      });
      html += '<div class="transfer-entry"><select class="secondary" data-change="settingsTransfer"' +
        (s.busy || s.pendingKick || s.pendingSave || !transfers.length ? " disabled" : "") + '><option value="" disabled selected>移交房主</option>';
      transfers.forEach(function (player) {
        html += '<option value="' + player.seat + '">' + player.seat + '号 · ' + esc(player.name) + '</option>';
      });
      html += '</select>' + (!transfers.length ? '<div class="settings-help">暂无可移交的玩家</div>' : '') + '</div>';
      html += '<div class="transfer-entry"><select class="secondary kick-entry" data-change="settingsKick"' +
        (s.busy || s.pendingKick || s.pendingSave || !room.canKick || !transfers.length ? " disabled" : "") + '><option value="" disabled selected>移出玩家</option>';
      transfers.forEach(function (player) {
        html += '<option value="' + player.seat + '">' + player.seat + '号 · ' + esc(player.name) + '</option>';
      });
      html += '</select>' + (!room.canKick || !transfers.length ? '<div class="settings-help">' + (typeof room.canKick !== 'boolean' ? '暂不支持移出玩家' : !room.canKick ? '对局进行中不能移出玩家' : '暂无可移出的玩家') + '</div>' : '') + '</div>';
      if (s.pendingKick) html += btn("secondary", "retryKick", "重试确认移出结果", null, s.busy);
      html +=
        '<div class="settings-footer">' +
        btn("text-button", "settingsBack", "返回牌桌", null, s.busy) +
        "</div>";
    } else
      html +=
        '<div class="dialog-actions">' +
        btn("secondary", "retrySettings", "重新加载") +
        btn("secondary", "settingsBack", "返回牌桌") +
        "</div>";
    html += "</div></div>";
    return html;
  }
  function detailText(text) {
    var split = text.indexOf("：");
    return split > 0 && split <= 24
      ? "<strong>" + esc(text.slice(0, split)) + "</strong>：" + esc(text.slice(split + 1))
      : esc(text);
  }
  function viewBoardChapter(chapter, index) {
    var expanded = chapter.expanded;
    var html = '<section class="detail-chapter" id="board-section-' + index + '"><button type="button" class="detail-chapter-toggle" data-action="toggleBoardChapter" data-value="' + index + '" aria-expanded="' + expanded + '" aria-controls="board-chapter-' + index + '"><span class="detail-chapter-number">' + chapter.number + '</span><span class="detail-chapter-title">' + esc(chapter.displayTitle) + '</span><span class="detail-chevron' + (expanded ? ' up' : '') + '" aria-hidden="true"></span></button>';
    if (expanded) {
      html += '<div class="detail-chapter-body" id="board-chapter-' + index + '">';
      if (chapter.decks) html += chapter.decks.map(function (deck) {
        return '<div class="detail-deck"><div class="detail-deck-heading"><span class="detail-deck-name">' + deck.name + '</span><span class="detail-deck-purpose">' + esc(deck.purpose) + ' · ' + deck.count + ' 张</span><span class="detail-deck-count"><span class="tone-good">' + deck.good + ' 蓝</span> / <span class="tone-evil">' + deck.evil + ' 红</span></span></div>' +
          (deck.factions || []).map(function (faction) { return '<div class="detail-deck-faction"><span class="tone-' + faction.tone + '">' + esc(faction.label) + '</span><span>' + esc(faction.roles) + '</span></div>'; }).join('') +
          (deck.layers ? '<div class="detail-layer-hint">' + esc(deck.layerHint) + '</div><div class="detail-layers">' + deck.layers.map(function (layer) { return '<div class="detail-layer"><div>' + esc(layer.label) + '</div><span>' + esc(layer.text) + '</span></div>'; }).join('') + '</div>' : '') +
          (deck.note ? '<div class="detail-deck-note">' + esc(deck.note) + '</div>' : '') + '</div>';
      }).join('');
      else if (chapter.kind === 'configuration') html += chapter.configuration.map(function (faction) {
        return '<div class="detail-configuration"><div class="detail-configuration-heading"><span class="tone-' + esc(faction.faction) + '">' + esc(faction.label) + '</span><span>' + faction.count + ' 人</span></div><div>' + esc(faction.roles) + '</div></div>';
      }).join('');
      else html += chapter.items.map(function (text) { return '<p class="detail-paragraph">' + detailText(text) + '</p>'; }).join('');
      html += '</div>';
    }
    return html + '</section>';
  }
  function viewBoardDetails() {
    if (!state.showBoardDetails || !state.boardDetail) return '';
    var b = state.boardDetail, chapters = state.boardChapters, tab = state.boardDetailTab;
    var html = '<div class="dialog-backdrop board-detail-backdrop"><div class="board-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="board-detail-title"><div class="board-detail-main"' + (state.boardDirectory ? ' inert' : '') + '><header class="detail-toolbar"><div id="board-detail-title">板子详情</div>' + btn('detail-close', 'closeBoardDetails', '关闭') + '</header><div class="detail-scroll" tabindex="0" aria-label="板子规则正文"><div class="detail-hero"><div class="detail-eyebrow">' + esc(b.eyebrow) + '</div><div class="detail-title-line"><h1 class="detail-title">' + esc(b.title) + '</h1>' + (b.capacity ? '<span class="detail-capacity">' + b.capacity + ' 人</span>' : '') + '</div>' + (b.subtitle || b.summary ? '<div class="detail-subtitle">' + esc(b.subtitle || b.summary) + '</div>' : '') + '</div>';
    html += '<div class="detail-tabs"><div class="detail-tab-list" role="tablist" aria-label="详情内容">' + (b.hasRoles ? '<button type="button" class="detail-tab' + (tab === 'roles' ? ' selected' : '') + '" data-action="boardDetailTab" data-value="roles" role="tab" aria-selected="' + (tab === 'roles') + '" aria-controls="detail-role-panel">角色速查</button>' : '') + '<button type="button" class="detail-tab' + (tab === 'rules' ? ' selected' : '') + '" data-action="boardDetailTab" data-value="rules" role="tab" aria-selected="' + (tab === 'rules') + '" aria-controls="detail-rule-panel">玩法规则</button></div>' + (chapters.length ? '<button type="button" class="detail-directory-button" data-action="openBoardDirectory" aria-expanded="' + !!state.boardDirectory + '"><img src="/assets/board-directory.svg" alt="" aria-hidden="true">目录</button>' : '') + '</div><div class="board-detail-content">';
    if (tab === 'roles') {
      var query = state.boardDetailQuery, rows = boardDetailPresentation.visibleRoles(b, state.boardDetailGroup, query, state.expandedBoardRoles);
      html += '<section id="detail-role-panel" role="tabpanel" aria-label="角色速查"><label class="detail-search"><img src="/assets/board-search.svg" alt="" aria-hidden="true"><input type="search" data-input="boardDetailSearch" value="' + esc(query) + '" placeholder="搜索角色或技能" aria-label="搜索角色或技能"></label>';
      if (b.groups.length > 1) html += '<div class="detail-filters' + (query ? ' searching' : '') + '">' + b.groups.map(function (group) { return '<button type="button" class="detail-filter' + (state.boardDetailGroup === group.id ? ' selected' : '') + (group.id === 'b-evil' ? ' filter-evil' : '') + '" data-action="boardDetailGroup" data-value="' + esc(group.id) + '" aria-pressed="' + (state.boardDetailGroup === group.id) + '">' + esc(group.label) + '</button>'; }).join('') + '</div>';
      html += '<div class="detail-hint"><span class="detail-info-icon" aria-hidden="true">i</span><span>' + esc(query ? '搜索当前板子的全部角色与技能' : b.roleHint) + '</span></div><div class="detail-role-list">';
      html += rows.map(function (role) {
        return '<article class="detail-role' + (role.expanded ? ' expanded' : '') + '" id="board-role-' + role.id + '"><button type="button" class="detail-role-toggle" data-action="toggleBoardRole" data-value="' + role.id + '" aria-expanded="' + role.expanded + '" aria-controls="role-body-' + role.id + '"><span class="detail-role-copy"><span class="detail-role-heading"><span class="detail-role-name tone-' + esc(role.tone || '') + '">' + esc(role.name) + '</span><span class="detail-role-type">' + esc(role.showGroup ? role.groupLabel : role.type) + '</span></span>' + ('<span class="detail-role-brief">' + esc(role.brief) + '</span>') + '</span><span class="detail-chevron' + (role.expanded ? ' up' : '') + '" aria-hidden="true"></span></button>' +
          (role.expanded ? '<div class="detail-role-body" id="role-body-' + role.id + '">' + role.facts.map(function (fact) { return '<div class="detail-fact"><span class="detail-fact-label">' + esc(fact.label) + '：</span><span class="detail-fact-text">' + esc(fact.text) + '</span></div>'; }).join('') + (role.exception ? '<div class="detail-exception"><div class="detail-exception-title">' + esc(role.exceptionTitle) + '</div><div>' + esc(role.exception) + '</div></div>' : '') + '</div>' : '') + '</article>';
      }).join('') + '</div>' + (!rows.length ? '<div class="detail-empty" role="status">未找到匹配角色，请换个关键词。</div>' : '') + '</section>';
    } else html += '<section id="detail-rule-panel" role="tabpanel" aria-label="玩法规则">' + (chapters.length ? '<div class="detail-rule-intro"><span>共 ' + chapters.length + ' 章 · 按需展开阅读</span>' + btn('detail-expand-all', 'toggleAllBoardChapters', chapters.every(c => c.expanded) ? '收起全部' : '展开全部') + '</div>' : '') + chapters.map(viewBoardChapter).join('') + (!b.hasDetail ? '<div class="detail-empty">本板子暂无详细说明，以上为角色配置。</div>' : '') + '</section>';
    html += '</div></div></div>';
    if (state.boardDirectory) html += '<div class="directory-backdrop" data-action="closeBoardDirectory"><div class="directory-panel" role="dialog" aria-modal="true" aria-label="章节目录" data-action="boardDirectoryContent"><div class="directory-header"><div>章节目录 <span class="directory-count">共 ' + chapters.length + ' 章</span></div>' + btn('directory-close', 'closeBoardDirectory', '关闭') + '</div><nav class="directory-list" aria-label="规则章节">' + chapters.map(function (chapter, index) { return '<button type="button" class="directory-item" data-action="jumpBoardSection" data-value="' + index + '"><span class="detail-chapter-number">' + chapter.number + '</span><span>' + esc(chapter.displayTitle) + '</span></button>'; }).join('') + '</nav></div></div>';
    return html + '</div></div>';
  }
  // Keep option selection in a themed, keyboard-accessible modal above settings.
  var optionDialog = null;
  function enhanceSelects(root) {
    root.querySelectorAll("select[data-change]").forEach(function (select) {
      var key = select.dataset.change;
      if (key === "clearingMonth") return;
      var label = key.startsWith('funRank') ? ({funRankMode:'玩法',funRankMetric:'趣味指标',funRankRole:'出刀角色'})[key] : key === "settingsKick" ? "要移出的玩家" : key === "settingsTransfer" ? "新房主" : /Capacity$/.test(key) ? "人数" : "板子";
      var trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = select.className + " option-trigger";
      trigger.dataset.optionTrigger = key;
      trigger.disabled = select.disabled || state.busy;
      trigger.setAttribute("aria-haspopup", "dialog");
      trigger.setAttribute("aria-label", key === "settingsKick" ? "移出玩家" : key === "settingsTransfer" ? "移交房主" : label + "：" + (select.selectedOptions[0] || {}).textContent);
      trigger.textContent = (select.selectedOptions[0] || {}).textContent || "请选择";
      select.hidden = true;
      select.after(trigger);
    });
  }
  function validateOptionDialog() {
    if (optionDialog) {
      var current = app.querySelector('select[data-change="' + optionDialog.dataset.key + '"]');
      if (!current || current.disabled || state.busy || current.innerHTML !== optionDialog.optionSnapshot)
        optionDialog.close();
    }
  }
  function openOptions(select, label) {
    if (optionDialog) return;
    var key = select.dataset.change;
    var dialog = document.createElement("dialog");
    optionDialog = dialog;
    dialog.className = "option-dialog";
    dialog.dataset.key = key;
    dialog.optionSnapshot = select.innerHTML;
    dialog.setAttribute("aria-labelledby", "option-title");
    dialog.innerHTML = '<div class="option-header"><div><div class="settings-eyebrow">' + (key.startsWith('funRank') ? '榜单筛选' : '房间配置') + '</div><h2 id="option-title">选择' + label +
      '</h2></div><button type="button" class="option-close" aria-label="关闭选项">×</button></div><div class="option-list"></div>';
    var list = dialog.querySelector(".option-list");
    Array.from(select.options).forEach(function (option) {
      if (option.disabled) return;
      var button = document.createElement("button");
      button.type = "button";
      button.className = "option-item";
      button.disabled = option.disabled;
      button.setAttribute("aria-pressed", String(option.selected));
      button.innerHTML = '<span>' + esc(option.textContent) + '</span><span class="option-check" aria-hidden="true">' + (option.selected ? "✓" : "") + '</span>';
      button.addEventListener("click", function () {
        // Finish native dialog focus restoration before opening confirmation.
        dialog.addEventListener("close", function () {
          var current = app.querySelector('select[data-change="' + key + '"]');
          if (!current || current.disabled || state.busy) return;
          current.value = option.value;
          CHANGES[key](current);
          if (key === "settingsTransfer" || key === "settingsKick") current.value = "";
          var trigger = app.querySelector('[data-option-trigger="' + key + '"]');
          if (modal.hidden && trigger) trigger.focus();
        }, { once: true });
        dialog.close();
      });
      list.appendChild(button);
    });
    dialog.querySelector(".option-close").addEventListener("click", function () { dialog.close(); });
    dialog.addEventListener("click", function (event) {
      if (event.target !== dialog) return;
      var rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    dialog.addEventListener("keydown", function (event) {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      var items = Array.from(list.querySelectorAll("button:not(:disabled)"));
      var index = items.indexOf(document.activeElement);
      var next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      if (items[next]) items[next].focus();
    });
    dialog.addEventListener("close", function () {
      optionDialog = null;
      dialog.remove();
      var trigger = app.querySelector('[data-option-trigger="' + key + '"]');
      if (!modal.hidden) modalCancel.focus();
      else if (trigger) trigger.focus();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    var selected = list.querySelector('[aria-pressed="true"]') || list.querySelector("button");
    if (selected) selected.focus();
  }
  // Reconcile matching nodes in place: polling and selection must not restart
  // animations, detach focused controls, or reset scroll containers.
  function nodeKey(node) {
    if (node.nodeType !== 1) return "";
    if (node.id) return node.tagName + "#" + node.id;
    var identity = ["data-action", "data-change", "data-input", "data-option-trigger"]
      .map(function (attr) { return node.getAttribute(attr) || ""; }).join("|");
    var detail = ["data-seat", "data-value", "data-code", "data-kind", "data-mode"]
      .map(function (attr) { return node.getAttribute(attr) || ""; }).join("|");
    return node.tagName + ":" + identity + ":" + detail + ":" + (node.classList[0] || "");
  }
  function patchDOM(parent, source) {
    var cursor = parent.firstChild;
    Array.from(source.childNodes).forEach(function (next) {
      var match = cursor;
      while (match && (match.nodeType !== next.nodeType || nodeKey(match) !== nodeKey(next)))
        match = match.nextSibling;
      if (!match) {
        parent.insertBefore(next, cursor);
        return;
      }
      if (match !== cursor) parent.insertBefore(match, cursor);
      if (match.nodeType === 3) {
        if (match.nodeValue !== next.nodeValue) match.nodeValue = next.nodeValue;
      } else if (match.nodeType === 1) {
        var nextValue = next.value;
        var nextChecked = next.checked;
        Array.from(match.attributes).forEach(function (attr) {
          if (!next.hasAttribute(attr.name)) match.removeAttribute(attr.name);
        });
        Array.from(next.attributes).forEach(function (attr) {
          if (match.getAttribute(attr.name) !== attr.value) match.setAttribute(attr.name, attr.value);
        });
        patchDOM(match, next);
        if (match.tagName === "INPUT") {
          if (match.value !== nextValue) match.value = nextValue;
          if (match.checked !== nextChecked) match.checked = nextChecked;
        }
        if (match.tagName === "SELECT" && match.value !== nextValue) match.value = nextValue;
      }
      cursor = match.nextSibling;
    });
    while (cursor) {
      var removed = cursor;
      cursor = cursor.nextSibling;
      parent.removeChild(removed);
    }
  }
  function viewTableLoading() {
    return '<section class="table-loading" aria-busy="' + !state.error + '"><div class="section-title">房间 ' + esc(roomCode || state.code) + '</div><div class="status" role="status">' + (state.error ? '牌桌暂未载入，请重试' : '正在读取牌桌…') + '</div></section>';
  }
  function render() {
    var hasHostBar =
      state.room &&
      state.room.canUseTools &&
      state.room.hasActiveOperation &&
      state.room.phase !== "offlineFinal";
    const shell = ["lobby", "me", "table"].includes(state.page);
    const roomSheet = state.entrySheet || state.showRoomRules || state.showBoardDetails;
    var next = document.createElement("div");
    if (state.night && state.page === "table" && state.room?.stage === state.night.stage) {
      next.innerHTML = viewQueenNight(state.night);
      patchDOM(app, next);
      return;
    }
    next.innerHTML =
      viewFairyResult() +
      viewIdentityChange() +
      viewDealtIdentity() +
      viewAvoidance() +
      viewIdentityRoleHelp() +
      viewIdentityHistory() +
      (state.page === 'profile' ? viewProfileHeader() : shell ? viewShellHeader() : '') + '<div class="page' +
      (state.page === 'lobby' ? ' home-lobby' : state.page === 'me' ? ' me-page' : state.page === 'table' ? ' table-page' : '') +
      (state.page === 'table' && state.room?.phase !== 'lobby' && !state.room?.result && !state.room?.canUseTools && state.room?.me.seat != null ? ' player-table' : '') +
      (state.page === 'table' && state.room?.phase === 'lobby' ? ' has-lobby-actions' : '') + (state.page === 'table' && state.room && state.room.phase !== 'lobby' ? ' has-public-history' : '') + (hasHostBar ? " has-host-bar" : "") + (["lobby","me"].includes(state.page) ? " has-bottom-nav" : "") + (["me","profile","stats","leaderboard","monthly","help"].includes(state.page) ? " personal-page" : "") +
      (state.page === 'data-management' ? ' data-page-shell' : '') + (['badges','badge-ranks','player-badges'].includes(state.page) ? ' badge-page-shell' : '') + (state.page === 'monthly' ? ' monthly-page-shell' : '') + (state.page === 'profile' ? ' profile-page' + (profilePending ? ' has-pending-save' : '') : '') + '"' + (roomSheet || state.clearingConfirming || state.avoidanceOpen || state.page === 'me' && state.monthlyReset || state.identityHistoryOpen || state.identityRoleHelpOpen || (state.page === 'table' && (hasPublicHistorySheet() || state.honorDialog && !state.error)) ? ' inert' : '') + '>' +
      (['table', 'me', 'profile', 'badges', 'badge-ranks', 'player-badges', 'data-management', 'monthly'].includes(state.page) ? '' : viewBrand()) +
      (state.loading && state.page !== 'table' ? '<div class="status">正在连接牌桌…</div>' : "") +
      viewActionDialog() +
      viewToolDialog() +
      viewResultDialog() +
      (state.reconnecting ? '<div class="notice" role="status">' + (pending ? '正在确认提交结果，请勿重复提交' : '连接中断，正在重连；当前显示上次同步的内容') + btn('text-button','recoverConnection','立即重试',null,state.busy || state.loading) + '</div>' : '') +
      (state.notice ? '<div class="notice">' + esc(state.notice) + "</div>" : "") +
      (state.page === 'login' ? viewWebLogin() : state.page === 'me' ? viewMe() : state.page === 'data-management' ? viewRecordClearing() : state.page === 'player-badges' ? viewPlayerCollection() : state.page === 'badge-ranks' ? window.shadowtableBadgeRankView(state.badgeRankView, esc, badge => viewBadgeDetail(null, badge, false, 'brCloseBadge')) : state.page === 'badges' ? viewBadgeManager() : state.page === 'profile' ? viewProfileEditor() : state.page === 'matches' ? viewMatches() : state.page === 'stats' ? personalTitle('我的战绩','MY RECORDS') + viewStats() : state.page === 'leaderboard' ? viewLeaderboard() : state.page === 'monthly' ? viewMonthlyReport() : state.page === 'help' ? viewHelp() : state.page === 'table' ? (state.room ? viewRoom() : viewTableLoading()) : viewEntry()) +
      "</div>" + viewEntrySheet() + viewRoomRules() + viewRecordClearingConfirmation() +
      (state.page === 'table' ? viewHistorySheet() + viewHonorBallot() : '') + viewPlayerCard() + viewSettingsDialog() +
      viewBoardDetails() + viewErrorDialog() + (state.page === "me" && state.monthlyReset ? "" : viewNavigation()) + viewMonthlyReset();
    enhanceSelects(next);
    patchDOM(app, next);
    updateFunOptionsScrollHint();
    validateOptionDialog();
    showIdentityHintWhenVisible();
  }

  // ===== event delegation =====
  var ACTIONS = {
    brBack: el => {
      const parent = window.history.state?.badgeParent, target = '#/' + el.dataset.page;
      if (parent === target || parent === '#/badge-ranks' && target === '#/badge-ranks/honor') return window.history.back();
      return navigate(el.dataset.page,null,true);
    },
    brSelect: el => { if (el.dataset.kind !== state.badgeRankView?.kind) return navigate('badge-ranks/'+el.dataset.kind,null,true); },
    brPlayer: el => navigate('badge-ranks/'+state.badgeRankView.kind+'/'+el.dataset.id),
    brOpenBadge: el => {
      badgeRankController?.openBadge(el.dataset.id);
      app.querySelector('[data-action="brCloseBadge"]')?.focus({ preventScroll: true });
    },
    brCloseBadge: () => {
      const id = state.badgeRankView?.selectedBadge?.id;
      badgeRankController?.closeBadge();
      if (id) app.querySelector('[data-action="brOpenBadge"][data-id="' + id + '"]')?.focus({ preventScroll: true });
    },
    brMore: () => badgeRankController?.load(true),
    brReload: () => badgeRankController?.load(),
    brToggle: () => badgeRankController?.visibility(!state.badgeRankView.detail.visible),
    monthlyResetDismiss: dismissMonthlyReset,
    reloadRecordClearing: loadRecordClearing,
    clearPersonalRecords,
    confirmPersonalRecordClearing,
    closeRecordClearingConfirmation,
    clearingSheetContent() {},
    clearingRules() { setState({ clearingRulesExpanded: !state.clearingRulesExpanded }); },
    monthlyRoster: openMonthlyRoster,
    monthlyRosterClose: closeMonthlyRoster,
    monthlyPlayer: el => openMonthlyPlayer(el.dataset.id),
    monthlyRetry: () => loadMonthlyReport(),
    monthlyRules: () => { if (state.monthlyReport) return confirm('月报统计口径', state.monthlyReport.rules.join('\n\n'), false, '知道了'); },
    monthlyShare: shareMonthlyReport,
    toggleIdentityHelp, openIdentityRoleHelp, closeIdentityRoleHelp, openIdentityHistory, closeIdentityHistory, toggleIdentityHistory, hideIdentityHistory,
    selectNightChoice: el => { if (!state.busy && !pending) nightSession?.select(el.dataset.value); },
    confirmNightChoice: () => {
      const night = state.night;
      if (night?.phase === "choose" && night.choice && night.stage === state.room?.stage)
        return cmd("confirmQueenNight", { value: night.choice });
    },
    startWebLogin, continueAsGuest,
    loadBadgeManager,
    openBadgePicker: el => {
      if (!state.badgeCollection || state.badgeManagerSaving || state.badgeManagerLoading) return;
      const badgePickerSlot = Number(el.dataset.slot);
      if (!badgePresentation.presentCollection(state.badgeCollection).slots[badgePickerSlot]?.empty) return;
      setState({ badgePicker: 'add', badgePickerSlot, badgePickerChoice: null });
      app.querySelector('.badge-detail-close')?.focus({ preventScroll: true });
    },
    openBadgeReplacement: () => {
      if (!state.badgeCollection || state.badgeManagerLoading || state.badgeManagerSaving) return;
      const collection = badgePresentation.presentCollection(state.badgeCollection);
      const selected = collection.badges.find(badge => badge.id === state.selectedBadgeId);
      if (!selected || !collection.availableBadges.length || (!selected.equipped && collection.equippedCount < collection.maxEquipped)) return;
      setState({ badgePicker: selected.equipped ? 'replace-equipped' : 'replace', badgePickerChoice: null });
      app.querySelector('.badge-detail-close')?.focus({ preventScroll: true });
    },
    closeBadgePicker,
    chooseBadgePickerItem: el => {
      if (!state.badgePicker || !state.badgeCollection || state.badgeManagerSaving || state.badgeManagerLoading) return;
      const collection = badgePresentation.presentCollection(state.badgeCollection);
      const choices = state.badgePicker === 'replace' ? collection.equippedBadges : collection.availableBadges;
      const badgePickerChoice = choices.find(badge => badge.id === el.dataset.id);
      if (!badgePickerChoice) return;
      setState({ badgePickerChoice });
      app.querySelector('.badge-picker-item.is-selected')?.focus({ preventScroll: true });
    },
    confirmBadgePicker: () => {
      const { badgePicker, badgePickerChoice, badgePickerSlot, selectedBadgeId } = state;
      if (!badgePicker || !badgePickerChoice) return;
      if (badgePicker === 'add') return toggleOwnedBadge(badgePickerChoice.id, undefined, badgePickerSlot);
      if (badgePicker === 'replace-equipped') return toggleOwnedBadge(badgePickerChoice.id, selectedBadgeId);
      return toggleOwnedBadge(selectedBadgeId, badgePickerChoice.id);
    },
    badgeCategory: el => {
      if (!badgePresentation.categories.includes(el.dataset.category)) return;
      setState({ badgeCategory: el.dataset.category });
      app.querySelector('[data-action="badgeCategory"].selected')?.focus({ preventScroll: true });
    },
    badgeFilter: el => { if (['all', 'owned', 'unowned'].includes(el.dataset.id)) { setState({ badgeFilter: el.dataset.id }); app.querySelector('[data-action="badgeFilter"].selected')?.focus({ preventScroll: true }); } },
    showBadgeDetail: el => {
      if (!state.badgeCollection || !badgePresentation.presentCollection(state.badgeCollection).items.some(b => b.id === el.dataset.id)) return;
      setState({ selectedBadgeId: el.dataset.id, badgePickerSlot: el.dataset.slot === undefined ? null : Number(el.dataset.slot) });
      app.querySelector('.badge-detail-close')?.focus({ preventScroll: true });
    },
    closeBadgeDetail,
    badgeRules: () => confirm('徽章规则', badgePresentation.rules + '\n最多佩戴3枚，展示在玩家名片中；佩戴已满时可替换已佩戴的徽章。', false),
    toggleOwnedBadge: el => toggleOwnedBadge(el.dataset.id),
    openPlayerCollection,
    showCollectionBadge: el => {
      setState({ selectedBadgeId: el.dataset.id });
      app.querySelector('.badge-detail-close')?.focus({ preventScroll: true });
    },
    retryPlayerCollection: () => loadPlayerCollection(routeInfo(currentRoute)),
    backPlayerCollection: () => {
      if (window.history.state?.collectionOrigin) return window.history.back();
      const scope = routeInfo(currentRoute).scope;
      return scope === 'leaderboard' ? navigate('leaderboard', null, true) : navigate('table', scope, true);
    },
    showPlayerCardBadge: el => showPlayerCardBadge(el.dataset.id),
    closePlayerCardBadge,
    closePlayerCard: () => closePlayerCard(),
    rankPlayerCard: el => openRankPlayerCard(el.dataset.id),
    retryPlayerCard: () => state.playerCard && !state.playerCardLoading && (state.page === 'monthly' ? openMonthlyPlayer(state.playerCard.id) : state.playerCard.scope === 'leaderboard' ? openRankPlayerCard(state.playerCard.id) : openPlayerCard(state.playerCard.seat)),
    toggleProposalSeat: el => toggleProposalSeat(Number(el.dataset.seat)),
    recoverConnection: recoverConnection,
    filterFun: el => { if (['all','counted'].includes(el.dataset.filter)) setState({funFilter:el.dataset.filter}); },
    statsTab: el => { if(['records','fun'].includes(el.dataset.value)) setState({statsTab:el.dataset.value}); },
    funDetails: el => {
      if (state.page !== 'stats' || state.statsTab !== 'fun') return;
      const tile = funCopy.records(state.stats?.fun, { includeCatalogue: true }).tiles.find(row => row.key === el.dataset.key);
      if (!tile) return;
      const info = funCopy.recordInfo(tile);
      return confirm(info.title, info.content, false, info.confirmText, null, null, false, info);
    },
    funRecords: el => navigate('matches?fun='+encodeURIComponent(el.dataset.metric)+'&mode='+encodeURIComponent(el.dataset.mode)+(el.dataset.role ? '&role='+encodeURIComponent(el.dataset.role) : '')),
    funRankMetric: el => { if(el.dataset.value!==state.rankMetric && state.rankFunMetrics.some(item=>item.key===el.dataset.value)) return loadLeaderboard(false,{rankMetric:el.dataset.value,rankFunMode:'all',rankFunRole:''}); },
    funRankSort: el => { if(['count','rate'].includes(el.dataset.value)) return loadLeaderboard(false,{rankFunSort:el.dataset.value}); },
    rankMetric: el => { if(el.dataset.value==='fun' && state.rankFunMetrics.length && !state.rankMetric.startsWith('fun_')) return loadLeaderboard(false,{rankMetric:state.rankFunMetrics[0].key,rankFunMode:'all',rankFunSort:'count',rankFunRole:''}); if (rankMetrics.some(item => item[0] === el.dataset.value) && el.dataset.value !== state.rankMetric && (el.dataset.value !== 'points' || state.rankPointsAvailable)) return loadLeaderboard(false, { rankMetric: el.dataset.value }); },
    rankToggleMine: () => toggleRankSheet('rankMineExpanded', '.rank-mine-toggle'),
    rankToggleRules: () => toggleRankSheet('rankRulesExpanded', '[data-action="rankToggleRules"]'),
    rankToggleMetrics: () => {
      if (!state.rankMetricsExpanded) {
        if (!state.rankFunMetrics.length || state.rankLoading) return;
        const session = window.shadowtableRankPicker.create({ options: state.rankFunMetrics, metric: state.rankMetric, request,
          update: (view, resetScroll) => {
            if (!state.rankMetricsExpanded || rankPicker !== session) return;
            setState({ rankPickerView: view });
            const list = app.querySelector('.fun-metric-options');
            if (resetScroll && list) list.scrollTop = 0;
            updateFunOptionsScrollHint();
          } });
        rankPicker = session;
        state.rankPickerView = session.view();
      }
      toggleRankSheet('rankMetricsExpanded', '.fun-metric-toggle');
      if (!state.rankMetricsExpanded) rankPicker = null;
      app.querySelector('.fun-metric-options .selected')?.scrollIntoView({block:'nearest'});
      updateFunOptionsScrollHint();
    },
    rankPickerMode: el => rankPicker?.switchMode(el.dataset.value),
    rankPickerRetry: () => rankPicker?.loadBadges(),
    funRankCategory: el => rankPicker?.category(el.dataset.value),
    funRankPreview: el => rankPicker?.select(el.dataset.value),
    funRankConfirm: async () => {
      const view = state.rankPickerView, metric = view?.pendingFunMetric;
      if (!state.rankMetricsExpanded || state.rankLoading || !metric) return;
      if (view.pickerMode === 'badges') return navigate('badge-ranks/lookup/' + encodeURIComponent(metric));
      toggleRankSheet('rankMetricsExpanded', '.fun-metric-toggle');
      if (metric !== state.rankMetric) await loadLeaderboard(false, {rankMetric:metric,rankFunMode:'all',rankFunRole:''});
      app.querySelector('.fun-metric-toggle')?.focus({preventScroll:true});
    },
    rankPeriod: el => { if (rankPresentation.periodsFor(state.rankMetric).includes(el.dataset.value) && el.dataset.value !== state.rankPeriod) return loadLeaderboard(false, { rankPeriod: el.dataset.value }); },
    rankMore: () => loadLeaderboard(true),
    rankVisibilityRetry: () => changeRankVisibility(rankVisibilityTarget),
    rankRetry: () => loadLeaderboard(state.rankMoreError, rankFailedSelection || {}),
    rankRefresh: () => loadLeaderboard(),
    navigate: el => navigate(el.dataset.page),
    saveProfile,
    chooseBuiltinProfileAvatar,
    chooseProfileAvatarStyle,
    editProfileNickname,
    finishProfileNickname,
    reloadProfile: async () => { if (!state.profileDirty || await confirm('重新载入资料？', '当前未保存的修改将丢弃。')) { profilePending = null; try { await login(); await loadProfile(state.page === 'profile'); } catch (e) { setState({ profileError: e.message }); } } },
    removeProfileAvatar: () => { if (state.profileDraft && !state.profileSaving && !profilePending) { state.profileDraft.avatar = null; state.profileDraft.avatarPreview = null; profileDirty(); } },
    about: () => { const value = aboutPresentation.present(); return confirm(value.title, value.content, false, value.confirmText, null, null, false, value); },
    returnHome: returnHome,
    connectionInfo: connectionInfo,
    retry: retry,
    dismissError: function () {
      setState({ error: "", recoverableError: false, hasPendingRequest: false });
    },
    reveal: reveal,
    revealDealtIdentity: revealDealtIdentity,
    closeDealtIdentity: closeDealtIdentity,
    dismissIdentityHint: dismissIdentityHint,
    revealActionIdentity: revealActionIdentity,
    toggleSkillHelp: () => {
      if (state.actionDialog && state.skillSwordHint) setState({ skillHelpExpanded: !state.skillHelpExpanded });
    },
    openAction: openAction,
    closeAction: closeAction,
    submitChoice: function (el) {
      submitChoice(el.dataset.value);
    },
    confirmChoice: confirmChoice,
    submitTarget: function (el) {
      submitTarget(Number(el.dataset.seat));
    },
    planWayfarer: function (el) {
      if (!state.revealed || state.busy || pending || !foreground || !state.network || state.secret?.stage !== state.room?.stage) return;
      const plan = roomSheets.wayfarerCommand(state.secret, Number(el.dataset.seat), el.dataset.value);
      if (plan) return confirmCommand(plan.title, plan.detail, "planWayfarer", plan.data);
    },
    toggleSwapSeat: function (el) {
      toggleSwapSeat(Number(el.dataset.seat));
    },
    confirmSwap: confirmSwap,
    revealFairyResult: function () {
      if (state.busy || !foreground || !state.fairyResult) return;
      setState({ fairyResultRevealed: true });
    },
    hideFairyResult: function () { setState({ fairyResultRevealed: false }); },
    acknowledgeFairyResult: acknowledgeFairyResult,
    revealChangedIdentity: function () {
      if (state.busy || !foreground || !state.identityChange) return;
      setState({ identityChangeRevealed: true, identityHelpExpanded: false });
    },
    acknowledgeIdentity: acknowledgeIdentity,
    openTool: function (el) {
      openTool(el.dataset.kind, el.dataset.voteStage);
    },
    closeTool: closeTool,
    toggleToolSeat: function (el) {
      toggleToolSeat(Number(el.dataset.seat));
    },
    pickToolThreshold: function (el) {
      pickToolThreshold(Number(el.dataset.value));
    },
    launchTool: launchTool,
    switchEntry: el => switchEntry(el.dataset.mode),
    closeEntry,
    pasteRoomCode,
    editEntryName: () => app.querySelector('#nickname')?.focus(),
    entryCapacity: el => { if (!state.busy && !pending && !entryUnavailable()) selectCapacity(Number(el.dataset.value)); },
    entryBoard: el => { if (!state.busy && !pending && !entryUnavailable()) pickBoard(el.dataset.value); },
    openRoom: function (el) {
      openRoom(el.dataset.code);
    },
    copyListedRoom: function (el) {
      const selected = state.memberRooms.find(r => r.code === el.dataset.code);
      if (selected) return copyText(selected.code, "房间号已复制");
    },
    refreshRooms: refreshRooms,
    filterRooms: function (el) { closeRoomSwipe(); if (["all", "playing", "lobby", "ended"].includes(el.dataset.filter)) setState({ roomListFilter: el.dataset.filter, historyExpanded: false }); },
    toggleRoomHistory: function () { if (state.busy || pending || state.loading || state.roomsRefreshing) return; closeRoomSwipe(); setState({ historyExpanded: !state.historyExpanded }); },
    openRoomMenu: function (el) { closeRoomSwipe(); if (!state.busy && !pending) setState({ roomMenu: state.memberRooms.find(function (r) { return r.code === el.dataset.code; }) || null }); },
    swipeRoomAction: function (el) { return swipeRoomAction(el.dataset.code, el.dataset.kind); },
    closeRoomMenu: function () { if (!state.busy && !pending) setState({ roomMenu: null, noteRoom: null }); },
    roomMenuAction: function (el) { return roomMenuAction(el.dataset.kind); },
    saveRoomNote: function () { if (state.noteRoom) return mutate("/api/me/rooms/" + state.noteRoom.code, { action: "note", note: state.roomNoteDraft }, "entryNote"); },
    deleteRoom: function (el) {
      deleteRoom(el.dataset.code);
    },
    copyRoomCode: function () {
      if (state.room) copyText(state.room.code, "房间号已复制");
    },
    copyInviteLink: function () {
      if (state.room)
        copyText(location.origin + "/?code=" + state.room.code, "邀请链接已复制");
    },
    openRoomRules: function () {
      setState({ showRoomRules: true });
      app.querySelector('.room-rules-close')?.focus();
    },
    closeRoomRules: function () {
      setState({ showRoomRules: false });
      app.querySelector('[data-action="openRoomRules"]')?.focus({ preventScroll: true });
    },
    openBoardDetails: function () {
      const room = state.room, fromEntry = state.page === 'lobby' && state.entrySheet && state.entryMode === 'create';
      if (!room && !fromEntry) return;
      const id = room ? room.board : state.boardId;
      const board = state.boards.find(value => value.id === id);
      if (!room && !board) return;
      const detail = boardDetailPresentation.presentBoard({
        ...(board || { name: room.boardName }),
        roleConfiguration: room ? room.roleConfiguration : state.boardRoleConfiguration,
      }, room ? room.capacity : state.capacity, room?.archivedBoardRules);
      setState({
        showBoardDetails: true,
        expandedBoardRoles: {},
        boardDetail: detail, boardDetailTab: detail.defaultTab, boardDetailQuery: "",
        boardDetailGroup: detail.groups[0]?.id || "", boardChapters: detail.chapters, boardDirectory: false,
      });
      app.querySelector('[data-action="closeBoardDetails"]')?.focus();
    },
    toggleBoardRole: function (el) {
      if (!state.boardDetail?.roles.some(role => role.id === el.dataset.value)) return;
      var expanded = Object.assign({}, state.expandedBoardRoles || {});
      expanded[el.dataset.value] = !expanded[el.dataset.value];
      setState({ expandedBoardRoles: expanded });
    },
    boardDetailTab: function (el) {
      var tab = el.dataset.value;
      if (tab === 'rules' || tab === 'roles' && state.boardDetail?.hasRoles) setState({ boardDetailTab: tab });
    },
    boardDetailGroup: function (el) {
      if (state.boardDetail?.groups.some(group => group.id === el.dataset.value))
        setState({ boardDetailGroup: el.dataset.value, boardDetailQuery: '' });
    },
    toggleBoardChapter: function (el) {
      var index = Number(el.dataset.value);
      if (!state.boardChapters?.[index]) return;
      setState({ boardChapters: state.boardChapters.map((chapter, i) => i === index ? { ...chapter, expanded: !chapter.expanded } : chapter) });
    },
    toggleAllBoardChapters: function () {
      var expanded = !state.boardChapters.every(chapter => chapter.expanded);
      setState({ boardChapters: state.boardChapters.map(chapter => ({ ...chapter, expanded })) });
    },
    boardDirectoryContent: function () {},
    openBoardDirectory: function () {
      setState({ boardDirectory: true });
      app.querySelector('.directory-close')?.focus({ preventScroll: true });
    },
    closeBoardDirectory: function () {
      setState({ boardDirectory: false });
      app.querySelector('[data-action="openBoardDirectory"]')?.focus({ preventScroll: true });
    },
    jumpBoardSection: function (el) {
      var index = Number(el.dataset.value);
      if (!Number.isInteger(index) || !state.boardChapters?.[index]) return;
      setState({ boardDirectory: false, boardDetailTab: 'rules', boardChapters: state.boardChapters.map((chapter, i) => i === index ? { ...chapter, expanded: true } : chapter) });
      var target = document.getElementById("board-section-" + index);
      var scroll = app.querySelector(".detail-scroll");
      var tabs = app.querySelector('.detail-tabs');
      if (target && scroll) scroll.scrollTop += target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - (tabs?.getBoundingClientRect().height || 0) - 12;
      app.querySelector('#board-section-' + index + ' button')?.focus({ preventScroll: true });
    },
    closeBoardDetails: function () {
      setState({ showBoardDetails: false, boardDetail: null, boardDirectory: false });
      const selector = state.entrySheet || state.showRoomRules ? '[data-action="openBoardDetails"]' : '[data-action="openRoomRules"]';
      app.querySelector(selector)?.focus({ preventScroll: true });
    },
    toggleRoomSettings: toggleRoomSettings,
    seat: function (el) {
      seat(Number(el.dataset.seat));
    },
    ready: ready,
    openAvoidance, closeAvoidance,
    switchCardTab: function (el) {
      const value = state.avoidance, tab = el.dataset.tab;
      if (!value?.options || tab === value.tab || state.busy || pending || !['faction','avoidance'].includes(tab)) return;
      setState(avoidancePresentation.panel(value, tab));
      app.querySelector('.card-tabs .active')?.focus({ preventScroll: true });
    },
    chooseAvoidance: function (el) {
      if (state.busy || pending) return;
      const patch = avoidancePresentation.choose(state.avoidance, el.dataset.id);
      if (patch) setState(patch);
    },
    setAvoidanceAmount: function (el) {
      if (state.busy || pending) return;
      const patch = avoidancePresentation.setAmount(state.avoidance, Number(el.dataset.count));
      if (patch) setState(patch);
    },
    saveAvoidance: function () {
      const choice = avoidancePresentation.saveChoice(state.avoidance);
      if (choice && !state.avoidanceLoading) cmd('avoidance', choice);
    },
    cancelAvoidance: function () { if (state.avoidance?.editable) cmd('avoidance', { role: null }); },
    start: async function () {
      const room = state.room, deal = roomSheets.dealConfirmation(room);
      if (!deal || state.busy || pending) return;
      const action = await confirm(deal.title, deal.hint, true, "确认发牌", null, null, false, { variant: "deal-confirm", deal });
      if (!action || !foreground || !state.network) return;
      const current = state.room;
      if (current?.code !== room.code || current?.phase !== "lobby" || !current.me.isHost) return;
      if (action === "adjustDeal") return toggleRoomSettings();
      if (current.stage !== room.stage || JSON.stringify(roomSheets.dealConfirmation(current)) !== JSON.stringify(deal)) {
        setState({ error: "房间信息已变化，请重新核对后发牌" });
        return;
      }
      return cmd("start", { flexible: true });
    },
    propose: propose,
    leave: leave,
    startHonors: () => { if (state.honors?.canStart) return cmd('honorStart',{matchId:state.honors.matchId}); },
    openHonors, dismissHonors,
    chooseHonor: function (el) {
      const d = el.dataset;
      if (!state.honorDialog || state.busy || pending) return;
      const group = state.honors?.groups.find(g=>g.key===d.key);
      if (!group?.players.some(p=>p.seat===Number(d.seat) && !p.disabled)) return;
      const draft = {...state.honorDraft,[d.key]:Number(d.seat)};
      setState({honorDraft:draft,...honorPresentation.selection(state.honors,draft)});
    },
    submitHonors: function () {
      if (!state.honorDialog || !state.honorReady || state.busy || pending) return;
      const h=state.honors,draft={...state.honorDraft};
      h.groups.filter(g=>g.skip).forEach(g=>draft[g.key]=null);
      setState({honorDialog:false,honorDismissed:h.matchId});
      return cmd('honorVote',{matchId:h.matchId,...draft});
    },
    closeHonors: function () {
      const h=state.honors;if (!h?.canClose) return;
      return confirmCommand('结束本场票选？',`已收到 ${h.completed} / ${h.total} 人投票，至少 ${h.required} 人完成才颁奖。截止后不可修改。`,'honorClose',{matchId:h.matchId});
    },
    rematch: function () {
      if (state.honors?.status==='open') return confirmCommand('结束票选并开下一局？','将按当前选票结算；未达到半数参与则不颁奖。投票和结果都会保留在本局记录中。','rematch');
      return cmd("rematch");
    },
    closeOffline: function () {
      confirmCommand(
        "线下已结算完毕？",
        "记录线下操作完成，随后可继续发起其他操作。",
        "closeOffline",
        { keepPlaying: true },
      );
    },
    offline: function () {
      confirmCommand(
        "转入线下结算？",
        "停止线上任务推进，在线下完成起刀、内奸及最终胜负。本系统不会代判。",
        "offline",
      );
    },
    closeWaiting: function () {
      var policy = state.room && state.room.closeWaiting;
      if (!policy) return;
      return confirmCommand(policy.title, policy.description, "closeWaiting", { confirm: true });
    },
    settleTool: function () {
      cmd("settleTool");
    },
    cancelTool: function () {
      confirmCommand(
        "作废当前操作？",
        "本次未结算的提交将作废，玩家身份和已结算记录保留。",
        "cancelActivity",
      );
    },
    finishTools: function () {
      if (!state.room?.canUseTools || state.busy || pending) return;
      resultStage = state.room.stage;
      updateResult({ resultDialog: true, resultStep: "reason", resultOther: false, resultChoice: "", resultBoardChoices: {}, resultReason: "", resultTarget: null, resultReverseTarget: null, resultActor: null, resultRequiresTarget: false, resultReasonDraft: null, resultChoiceDraft: "" });
      var first = app.querySelector('.result-dialog button');
      if (first) first.focus();
    },
    closeResult: closeResult,
    toggleResultOther: () => {
      if (!state.busy && !pending && state.resultDialog) updateResult(resultRegistration.switchMode(state));
    },
    nextResult: () => {
      if (state.busy || pending || !state.resultDialog) return;
      if (state.room?.stage !== resultStage) { setState({resultDialog:false,error:"阶段已变化，请重新登记胜负"}); return; }
      const flow = resultFlow(state);
      if (flow.resultNextEnabled && flow.resultStep !== 'review') updateResult({resultStep:flow.resultSteps[flow.resultStepIndex+1].id});
    },
    backResult: () => {
      if (state.busy || pending) return;
      const flow = resultFlow(state);
      if (flow.resultStepIndex) updateResult({resultStep:flow.resultSteps[flow.resultStepIndex-1].id});
      else closeResult();
    },
    pickResult: el => {
      if (el.dataset.value !== 'none' && !state.room?.winnerOptions?.some(item=>item.value===el.dataset.value)) return;
      updateResult({resultOther:el.dataset.value!=='none',resultChoice:el.dataset.value,resultReason:'',resultRequiresTarget:false,resultTarget:null,resultReverseTarget:null,resultActor:null});
    },
    pickBoardChoice: el => updateResult({resultBoardChoices:{...state.resultBoardChoices, [el.dataset.field]:el.dataset.value}}),
    pickScoreReason: el => {
      const reason=resultRegistration.reasons(state.room).find(item=>item.id===el.dataset.id);
      if (reason && reason.id !== state.resultReason) updateResult({resultOther:false,resultReason:reason.id,resultBoardChoices:{},resultChoice:'',resultRequiresTarget:!!reason.requiresTarget,resultTarget:null,resultReverseTarget:null,resultActor:null});
    },
    pickFunActor: el => {
      const seat=Number(el.dataset.seat);
      if (!state.room?.players?.some(player=>player.seat===seat && player.alive!==false)) return;
      updateResult({resultActor:seat,...(state.resultTarget===seat?{resultTarget:null}:{})});
    },
    pickReverseTarget: el => {
      const seat=Number(el.dataset.seat);
      if (!state.room?.players?.some(player=>player.seat===seat && player.alive!==false)) return;
      updateResult({resultReverseTarget:seat});
    },
    pickScoreTarget: el => {
      const seat=Number(el.dataset.seat);
      if (seat!==0 && !state.room?.players?.some(player=>player.seat===seat && player.alive!==false)) return;
      if ((state.room?.settlementRequiresActor ?? state.room?.knights) && state.resultActor===seat) return;
      updateResult({resultTarget:seat});
    },
    scoreRecords: function () { return navigate('matches?scored=1'); },
    filterMatches: function (el) { return navigate('matches?scored=' + (el.dataset.scored === '1' ? '1' : '0')); },
    loadMatches: function () { return loadMatches(); },
    moreMatches: function () { return loadMatches(true); },
    moreScoreAdjustments: moreScoreAdjustments,
    loadScoreRules: loadScoreRules,
    saveResult: saveResult,
    toggleStats: async function () {
      setState({ statsOpen: !state.statsOpen });
      if (state.statsOpen) await loadStats();
    },
    loadStats: loadStats,
    retrySettings: loadSettings,
    toggleSeats: function () { if (state.room && state.room.phase !== "lobby") setState({ seatsExpanded: !state.seatsExpanded }); },
    toggleOperationProgress: function () { if (state.room?.canUseTools && state.room.operationProgress) setState({ operationProgressExpanded: !state.operationProgressExpanded }); },
    openHistory: el => { if (state.room && state.room.phase !== 'lobby') openHistoryRecord(null, el); },
    closeHistory,
    filterHistory: el => {
      setState(publicHistory.filter(state, el.dataset.value));
      const body = document.getElementById('public-history-body');
      if (body) body.scrollTop = 0;
    },
    toggleHistoryRow: el => setState(publicHistory.toggleRow(state, Number(el.dataset.key))),
    showNewHistory: () => {
      openHistoryRecord(null, historyReturnFocus);
    },
    showLatestRecord: el => { if (state.latestResult) openHistoryRecord(state.latestResult.key, el); },
    showQuestRecord: function (el) {
      var entry = state.history.find(function (h) { return h.key === Number(el.dataset.key); });
      if (entry) confirm(entry.text, entry.detail, false);
    },
    settingsSave: settingsSave,
    settingsBack: settingsBack,
    retryKick: sendKick,
    transferFromSettings: function (el) {
      transferFromSettings(Number(el.dataset.seat));
    },
  };
  var CHANGES = {

    clearingMonth: function (el) {
      if (state.clearingLoading || state.clearingSaving || state.clearingConfirming || clearingPending || !state.clearingMonths.includes(el.value)) return;
      state.clearingMonth = el.value; state.clearingNotice = '';
      return loadRecordClearing();
    },
    monthlyMonth: el => navigate('monthly?month=' + encodeURIComponent(el.value)),
    funRankRole: el => loadLeaderboard(false,{rankFunRole:el.value}),
    rankVisibility: el => changeRankVisibility(el.checked),
    settingsKick: function (el) { kickFromSettings(Number(el.value)); },
    settingsTransfer: function (el) { transferFromSettings(Number(el.value)); },
    settingsCapacity: function (el) {
      if (settingsLocked() || !state.settings.room) return;
      if (state.settings.room.phase !== "lobby") return;
      updateSettingsChoices(Number(el.value), state.settings.boardId);
      return settingsSave();
    },
    settingsBoard: function (el) {
      if (settingsLocked() || !state.settings.room) return;
      if (state.settings.room.phase !== "lobby") return;
      var b = state.settings.choices.filter(function (x) {
        return x.id === el.value;
      })[0];
      if (b) {
        updateSettingsChoices(state.settings.capacity, b.id);
        return settingsSave();
      }
    },
    settingsFairy: function (el) {
      var s = state.settings;
      if (settingsLocked() || s.capacity < 7 || s.room.phase === "fairy") return;
      setSettings({ fairyEnabled: el.checked });
      updateSettingsDirty();
      return settingsSave();
    },
    settingsRecordPurpose: function (el) {
      const s = state.settings;
      if (settingsLocked() || !s.room?.recordSettings?.editable) return;
      setSettings({recordPurpose:el.checked ? "test" : "normal"});
      updateSettingsDirty();
      return settingsSave();
    },
    settingsScoring: el => toggleProtectedSetting("score", el.checked),
    settingsBadges: el => toggleProtectedSetting("badge", el.checked),
    settingsVisibility: function (el) {
      if (settingsLocked()) return;
      setSettings({ visible: el.checked });
      updateSettingsDirty();
      return settingsSave();
    },
  };
  var INPUTS = {
    voteSkill: function (el) {
      const index = Number(el.value);
      if (state.actionDialog && state.voteSkills[index]) setState({ voteSkillIndex: index });
    },
    rankPickerSearch: el => rankPicker?.search(el.value),
    badgeLookup: el => badgeRankController?.search(el.value),
    boardDetailSearch: function (el) { setState({ boardDetailQuery: el.value }); },
    profileName: el => { if (state.profileDraft && !state.profileSaving && !profilePending) { state.profileDraft.nickname = el.value; state.profileNicknameError = ''; state.profileError = ''; profileDirty(); } },
    roomNote: function (el) { state.roomNoteDraft = el.value; },
    name: function (el) {
      state.nameEdited = true;
      state.name = el.value;
      if (state.entryError) setState({ entryError: "" });
    },
    code: function (el) {
      var v = el.value.replace(/\D/g, "").slice(0, 6);
      state.code = v;
      if (el.value !== v) el.value = v;
      if (state.entryError) setState({ entryError: "" });
    },
  };

  // Image errors do not bubble; capture them without changing seat click handling.
  app.addEventListener("error", function (e) {
    if (e.target?.hasAttribute?.('data-honor-avatar')) {
    const url = e.target.getAttribute('src');
    honorAvatarFailures.add(url);
    if (state.room?.honors) {
      const honors = honorPresentation.present(state.room.honors, undefined, honorAvatarFailures);
      setState({honors,...honorPresentation.selection(honors,state.honorDraft)});
    } else render();
    }

    if (e.target?.classList?.contains?.('home-wordmark') && !state.homeWordmarkFailed)
      setState({ homeWordmarkFailed: true });
    if (e.target?.classList?.contains?.('home-subtitle-wordmark') && !state.homeSubtitleFailed)
      setState({ homeSubtitleFailed: true });
    if (e.target?.classList?.contains?.("monthly-roster-image")) e.target.hidden = true;
    if (e.target?.dataset?.seatAvatarUrl) seatAvatarError(e.target);
    if (e.target?.dataset?.rankAvatarId && state.rankBoard) {
      const id = e.target.dataset.rankAvatarId, src = e.target.getAttribute('src');
      setState({ rankBoard: { ...state.rankBoard, rows: state.rankBoard.rows.map(row => row.publicId === id && row.avatarUrl === src ? { ...row, avatarFailed: true } : row) } });
    }
    if (e.target?.hasAttribute?.('data-collection-avatar') && state.playerCollection)
      setState({ playerCollection: { ...state.playerCollection, avatarUrl: '' } });
    if (e.target?.hasAttribute?.('data-player-card-avatar') && state.playerCard) setState({ playerCard: { ...state.playerCard, avatarFailed: true } });
  }, true);
  app.addEventListener("click", function (e) {
    if (e.detail !== 0 && Date.now() < roomSwipeTapUntil) { e.preventDefault(); return; }
    if (state.roomSwipeCode && !e.target.closest('.room-swipe-actions')) {
      const closeOnly = e.target.closest('.room-swipe-content') && !e.target.closest('[data-action="openRoomMenu"]');
      closeRoomSwipe();
      if (closeOnly) { e.preventDefault(); return; }
    }
    if (e.target?.hasAttribute?.('data-entry-backdrop')) return closeEntry();
    if (e.target?.hasAttribute?.('data-room-rules-backdrop')) return ACTIONS.closeRoomRules();
    if (e.target?.hasAttribute?.('data-public-history-backdrop')) return closeHistory();
    if (e.target?.hasAttribute?.('data-role-help-backdrop')) return closeIdentityRoleHelp();
    if (e.target?.hasAttribute?.('data-identity-history-backdrop')) return closeIdentityHistory();
    if (e.target?.dataset?.rankDismiss) return ACTIONS[e.target.dataset.rankDismiss]?.();
    if (e.target?.hasAttribute?.('data-player-card-backdrop')) return closePlayerCard();
    var picker = e.target.closest("[data-option-trigger]");
    if (picker && !picker.disabled) {
      var key = picker.dataset.optionTrigger;
      var select = app.querySelector('select[data-change="' + key + '"]');
      if (select) openOptions(select, key === 'funRankRole' ? '出刀角色' : key === "settingsKick" ? "要移出的玩家" : key === "settingsTransfer" ? "新房主" : /Capacity$/.test(key) ? "人数" : "板子");
      return;
    }
    var t = e.target.closest("[data-action]");
    if (!t || t.disabled) return;
    var fn = ACTIONS[t.dataset.action];
    if (fn) fn(t);
  });
  app.addEventListener("change", function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.change && CHANGES[t.dataset.change])
      CHANGES[t.dataset.change](t);
  });
  app.addEventListener("input", function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.input && INPUTS[t.dataset.input])
      INPUTS[t.dataset.input](t);
  });
  app.addEventListener("submit", function (e) {
    e.preventDefault();
    if (e.target.dataset.form === "profile") saveProfile();
    if (e.target.dataset.form === "entry") submitEntry();
  });
  app.addEventListener('focusout', function (e) {
    if (e.target?.dataset?.input === 'profileName' && e.relatedTarget?.dataset?.action !== 'finishProfileNickname') finishProfileNickname();
  });
  app.addEventListener('keydown', function (e) {
    if (e.target?.dataset?.input === 'profileName' && e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      finishProfileNickname();
      if (!state.profileEditingNickname) app.querySelector('[data-action="editProfileNickname"]')?.focus({ preventScroll: true });
    }
  });

  app.addEventListener("keydown", function (event) {
    const sheet = event.target.closest?.(".team-tool-sheet");
    if (!sheet || !modal.hidden || state.error) return;
    if (event.key === "Escape") { event.preventDefault(); closeTool(); return; }
    if (event.key !== "Tab") return;
    const buttons = sheet.querySelectorAll("button:not(:disabled)");
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

  // ===== lifecycle =====
  app.addEventListener('click', function (event) { if (event.target.hasAttribute?.('data-avoidance-backdrop')) closeAvoidance(); });
  document.addEventListener('keydown', function (event) {
    if (!state.avoidanceOpen || state.error || !modal.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); closeAvoidance(); return; }
    if (event.key !== 'Tab') return;
    const controls = Array.from(app.querySelectorAll('.avoidance-sheet button:not(:disabled)'));
    if (!controls.length) return;
    event.preventDefault(); const index = controls.indexOf(document.activeElement);
    controls[(index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length].focus({ preventScroll: true });
  });
  app.addEventListener('pointerdown', startRoomSwipe);
  document.addEventListener('pointerdown', function (event) {
    if (state.roomSwipeCode && !event.target.closest('[data-room-swipe]')) closeRoomSwipe();
  });
  document.addEventListener('pointermove', moveRoomSwipe);
  document.addEventListener('pointerup', function (event) { finishRoomSwipe(false, event); });
  document.addEventListener('pointercancel', function (event) { finishRoomSwipe(true, event); });
  window.addEventListener('resize', closeRoomSwipe);
  window.addEventListener('scroll', function () {
    if (roomSwipeGesture?.axis !== 'x') closeRoomSwipe();
  }, { passive: true });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && state.roomSwipeCode) { closeRoomSwipe(); event.preventDefault(); }
  });
  window.addEventListener("scroll", showIdentityHintWhenVisible, { passive: true });
  window.addEventListener("resize", showIdentityHintWhenVisible);
  document.addEventListener("keydown", function (event) {
    if ((state.identityHistoryOpen || state.identityRoleHelpOpen) && !state.error) {
      if (event.key === "Escape") { event.preventDefault(); (state.identityRoleHelpOpen ? closeIdentityRoleHelp : closeIdentityHistory)(); }
      else if (event.key === "Tab") {
        var historyButtons = app.querySelectorAll('.identity-history-sheet button:not(:disabled)');
        if (historyButtons.length) {
          var historyIndex = Array.prototype.indexOf.call(historyButtons, document.activeElement);
          event.preventDefault();
          historyButtons[(historyIndex + (event.shiftKey ? historyButtons.length - 1 : 1)) % historyButtons.length].focus();
        }
      }
      return;
    }
    if (state.playerCard && !state.error) {
      if (event.key === "Escape") { event.preventDefault(); if (state.playerCardBadge) closePlayerCardBadge(); else closePlayerCard(); }
      else if (event.key === "Tab") {
        const buttons = app.querySelectorAll('.player-card-sheet button:not(:disabled)');
        if (buttons.length) {
          const index = Array.prototype.indexOf.call(buttons, document.activeElement);
          event.preventDefault(); buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
        }
      }
      return;
    }
    if (!state.dealtIdentityDialog || state.error) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDealtIdentity();
    } else if (event.key === "Tab") {
      var buttons = app.querySelectorAll('.dealt-identity-dialog button:not(:disabled)');
      if (!buttons.length) return;
      var index = Array.prototype.indexOf.call(buttons, document.activeElement);
      event.preventDefault();
      buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
    }
  });
  document.addEventListener("keydown", event => {
    if (!state.monthlyRoster) return;
    if (event.key === "Escape") { event.preventDefault(); closeMonthlyRoster(); }
    if (event.key !== "Tab") return;
    const controls = Array.from(app.querySelectorAll('.monthly-roster-sheet button'));
    if (!controls.length) return;
    event.preventDefault();
    const index = controls.indexOf(document.activeElement);
    controls[(index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length].focus();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden && state.clearingConfirming) setState({ clearingConfirming: false, clearingConfirmation: null });
    if (document.hidden) {
      foreground = false;
      if (state.monthlyRoster) setState({ monthlyRoster: null });
      grantNotifier.stop(); badgeNotifier.stop(); badgeNoticeCancel?.();
      if (grantNoticeOpen) modalCancel.onclick?.();
      clearTimeout(webLoginTimer);
      clearTimeout(timer);
      mask();
    } else {
      foreground = true;
      grantNotifier.start(); badgeNotifier.start();
      if (state.page === 'login') pollWebLogin();
      if (state.page === 'monthly') loadMonthlyReport();
      if (state.page === 'badges') loadBadgeManager();
      if (state.page === 'player-badges') loadPlayerCollection(routeInfo(currentRoute));
      if (state.page === 'badge-ranks' && !badgeRankController?.state.saving) badgeRankController?.load();
      if (alive) {
        if (state.reconnecting || pending) recoverConnection();
        else if (roomCode && !state.needsLogin) refresh().catch(handleError);
        schedule();
      }
    }
  });
  window.addEventListener('pagehide', () => { grantNotifier.stop(); badgeNotifier.stop(); badgeNoticeCancel?.(); if (grantNoticeOpen) modalCancel.onclick?.(); });
  window.addEventListener('pageshow', () => { if (!document.hidden) grantNotifier.start(); badgeNotifier.start(); });
  window.addEventListener("offline", function () {
    state.network = false;
    mask();
    handleError(new Error("连接已断开，请恢复网络后重试"));
  });
  window.addEventListener("online", function () {
    state.network = true;
    if (state.page === 'login') pollWebLogin();
    if (state.reconnecting || pending) recoverConnection();
    else if (roomCode && foreground && !state.needsLogin) refresh().catch(handleError);
    render();
  });

  document.addEventListener("keydown", function (event) {
    if ((!state.entrySheet && !state.showRoomRules) || state.showBoardDetails || state.error || !modal.hidden) return;
    const dialog = app.querySelector(state.entrySheet ? '.entry-sheet' : '.room-rules-sheet');
    if (!dialog) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (state.entrySheet) closeEntry();
      else ACTIONS.closeRoomRules();
    } else if (event.key === 'Tab') {
      const controls = Array.from(dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)'));
      const index = controls.indexOf(document.activeElement);
      if (!controls.length || index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1)) {
        event.preventDefault();
        (controls[event.shiftKey ? controls.length - 1 : 0] || dialog).focus();
      }
    }
  });
  document.addEventListener("keydown", function (event) {
    if (!state.showBoardDetails || !modal.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (state.boardDirectory) ACTIONS.closeBoardDirectory();
      else ACTIONS.closeBoardDetails();
    } else if (event.key === "Tab") {
      var dialog = app.querySelector(state.boardDirectory ? ".directory-panel" : ".board-detail-dialog");
      if (!dialog) return;
      var controls = Array.from(dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]'));
      var first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  document.addEventListener("keydown", function (event) {
    if (!(state.roomMenu || state.noteRoom) || state.error || !modal.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); ACTIONS.closeRoomMenu(); return; }
    if (event.key !== "Tab") return;
    var dialog = app.querySelector(".room-list-dialog");
    if (!dialog) return;
    var controls = Array.from(dialog.querySelectorAll("button:not(:disabled), input:not(:disabled)"));
    if (!controls.length) { event.preventDefault(); return; }
    var first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  document.addEventListener("keydown", function (event) {
    if (!state.resultDialog || state.error || !modal.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); closeResult(); return; }
    if (event.key !== "Tab") return;
    var controls = Array.from(app.querySelectorAll('.result-dialog button:not(:disabled)'));
    if (!controls.length) return;
    var index = controls.indexOf(document.activeElement);
    event.preventDefault();
    controls[(index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length].focus();
  });
  document.addEventListener("keydown", function (event) {
    if (!(state.rankMineExpanded || state.rankRulesExpanded || state.rankMetricsExpanded) || state.page !== 'leaderboard' || !modal.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); ACTIONS[state.rankMineExpanded ? 'rankToggleMine' : state.rankRulesExpanded ? 'rankToggleRules' : 'rankToggleMetrics'](); return; }
    if (event.key !== "Tab") return;
    const controls = Array.from(app.querySelectorAll('.rank-sheet button:not(:disabled), .rank-sheet input:not(:disabled)'));
    if (!controls.length) return;
    const index = controls.indexOf(document.activeElement);
    event.preventDefault();
    controls[(index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length].focus();
  });
  document.addEventListener("keydown", function (event) {
    if (state.page !== 'table' || !hasPublicHistorySheet() || !modal.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); closeHistory(); return; }
    if (event.key !== 'Tab') return;
    const controls = Array.from(app.querySelectorAll('.public-history-sheet button, .public-history-body'));
    if (!controls.length) return;
    const index = controls.indexOf(document.activeElement);
    event.preventDefault();
    controls[(index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length].focus({ preventScroll: true });
  });
  document.addEventListener("keydown", function (event) {
    if (!state.honorDialog || state.page !== 'table' || state.error || !modal.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); dismissHonors(); return; }
    if (event.key !== 'Tab') return;
    const controls = Array.from(app.querySelectorAll('.honor-sheet button:not(:disabled)'));
    if (!controls.length) return;
    event.preventDefault();
    const index = controls.indexOf(document.activeElement);
    controls[(index+(event.shiftKey ? controls.length-1 : 1))%controls.length].focus();
  });
  window.addEventListener('hashchange', async function () {
    if (location.hash === currentRoute) return;
    const requested = location.hash;
    if (!(await mayNavigate())) { window.history.pushState({}, '', currentRoute); return; }
    await applyRoute(requested);
  });
  window.addEventListener('beforeunload', function (event) {
    if (pending || state.profileDirty || profilePending || state.profileSaving || clearingPending || state.clearingSaving) { event.preventDefault(); event.returnValue = ''; }
  });
  window.addEventListener('storage', function (event) {
    if (event.key === 'accountRevision') {
      mask();
      window.location.reload();
    }
  });
  window.addEventListener('resize', updateFunOptionsScrollHint);
  document.addEventListener('keydown', function(event) {
    if (state.clearingConfirming) {
      if (event.key === 'Escape') { event.preventDefault(); closeRecordClearingConfirmation(); }
      if (event.key === 'Tab') {
        const controls = Array.from(app.querySelectorAll('.data-confirm-sheet button:not(:disabled)'));
        if (controls.length) {
          event.preventDefault();
          const index = controls.indexOf(document.activeElement);
          const next = index < 0 ? (event.shiftKey ? controls.length - 1 : 0) : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
          controls[next].focus();
        }
      }
      return;
    }
    const rankedBadge = state.page === 'badge-ranks' && state.badgeRankView?.selectedBadge;
    const collectionDetail = ['badges', 'player-badges'].includes(state.page) && (state.selectedBadgeId || state.badgePicker);
    if (!modal.hidden || (!rankedBadge && !collectionDetail)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (state.badgeManagerSaving) return;
      if (rankedBadge) ACTIONS.brCloseBadge();
      else if (state.badgePicker) closeBadgePicker();
      else closeBadgeDetail();
    }
    if (event.key === 'Tab') {
      const controls = Array.from(app.querySelectorAll('.badge-detail button:not(:disabled)'));
      if (!controls.length) return;
      event.preventDefault();
      const index = controls.indexOf(document.activeElement);
      const next = index < 0 ? (event.shiftKey ? controls.length - 1 : 0) : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      controls[next].focus();
    }
  });
  // ===== boot =====
  var codeMatch = /(?:\?|&)code=(\d{6})/.exec(location.search || "");
  if (codeMatch) inviteCode = codeMatch[1];
  state.name = storage.get("nickname") || "";
  state.code = inviteCode || storage.get("roomCode") || "";
  var initialRoute = routeInfo(location.hash || (inviteCode ? '#/table/' + inviteCode : '#/lobby'));
  state.page = initialRoute.page;
  if (initialRoute.code) state.code = initialRoute.code;
  render();
  bootstrap();
  grantNotifier.start(); badgeNotifier.start();
})();
