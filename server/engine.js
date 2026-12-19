"use strict";
const { randomInt, randomUUID, createHash } = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const { factionNames, factionLabels } = require("../miniprogram/role-portraits");
const variants = require("./variants");
const camlann = require("./camlann");
const knights = require("./knights");
const fairy = require("./fairy");
const queens = require("./queens");
const lancesAndQueens = require("./lances-and-queens");
const scoring = require("./scoring");
const RuleError = require("./rule-error");
const fun = require("./fun");
const replay = require("./replay");
const avoidance = require("./avoidance");
const TEAMS = require("../miniprogram/quest-team-sizes");
const funCopy = require("../miniprogram/fun-copy");
const KNIGHT_PHASES = ["skillPrepare", "skillTurn", "paladinTurn", "hunterTurn"];
const SPECIAL_PHASES = [...KNIGHT_PHASES, "fairy"];
const assisted = (room) => ["shadow-assist", "chaos"].includes(room.board);
const COUNTS = {
  5: [3, 2],
  6: [4, 2],
  7: [4, 3],
  8: [5, 3],
  9: [6, 3],
  10: [6, 4],
  11: [7, 4],
  12: [7, 5],
  13: [8, 5],
};
// 十二骑士系列板子共享技能、B牌、女巫、圣骑士等规则；10 人局仅 A 牌去红蓝兰斯洛特，
// 11 人局去红兰斯洛特且蓝兰斯洛特对梅林可见；13 人局仅比 12 人局多一张忠臣。
const KNIGHTS_BOARDS = ["knights", "knights-10", "knights-11", "knights-13"];
const isKnights = (board) => KNIGHTS_BOARDS.includes(board);
const BOARDS = [
  {
    id: "classic",
    name: "阿瓦隆 · 经典基础",
    available: true,
    counts: [5, 6, 7, 8, 9],
    namesByCapacity: { 9: "阿瓦隆 · 9人逆仆" },
    description: "按人数配置梅林、派西维尔及坏人角色；9人含逆仆",
  },
  {
    id: "classic-court",
    name: "阿瓦隆 · 经典基础",
    available: true,
    counts: [9, 10, 12],
    description: "9人无逆仆；10人增加奥伯伦，12人双奥伯伦",
  },
  {
    id: "camlann",
    name: "阿瓦隆 · 剑栏之战",
    available: true,
    counts: [9],
    description: "双王同现，细作潜伏，行者可秘密代投并独赢",
  },
  {
    id: "classic-11",
    name: "阿瓦隆 · 11人逆仆",
    available: true,
    counts: [11],
    description: "逆仆只投成功；先指认逆仆，再刺梅林；匪队在线下决策",
  },
  {
    id: "shadow-blade",
    name: "阿瓦隆 · 影中执刃",
    available: false,
    counts: [12],
    description: "待确认：初始互认、内奸挡刀及起刀结算",
  },
  {
    id: "shadow-assist",
    name: "阿瓦隆 · 影中执刃",
    available: true,
    mode: "assisted",
    counts: [12],
    description: "初始身份视野、组队与任务；含红蓝内奸",
  },
  {
    id: "chaos",
    mode: "assisted",
    name: "阿瓦隆 · 混沌契约",
    available: true,
    counts: [12],
    description: "初始身份视野、组队与魔法任务；含术士、高文与盗贼",
  },
  {
    id: "knights",
    name: "阿瓦隆 · 十二骑士",
    available: true,
    counts: [12],
    description:
      "同时秘密提交技能，同时生效，B牌复活；按需发起转换、仙女和夜晚",
  },
  {
    id: "knights-10",
    name: "阿瓦隆 · 十二骑士（10人）",
    available: true,
    counts: [10],
    description:
      "十二骑士10人局：A牌去掉红蓝兰斯洛特（6蓝4红），B牌采用10人局分段配比，技能规则不变",
  },
  {
    id: "knights-11",
    name: "阿瓦隆 · 十二骑士（11人）",
    available: true,
    counts: [11],
    description:
      "十二骑士11人局：A牌去掉红兰斯洛特（7蓝4红），蓝兰斯洛特被梅林视为坏人，B牌堆与技能规则不变",
  },
  {
    id: "knights-13",
    name: "阿瓦隆 · 十二骑士（13人）",
    available: true,
    counts: [13],
    description:
      "十二骑士13人局：在12人局A牌中增加一名忠臣（8蓝5红），其余规则不变",
  },
  {
    id: "lancelot",
    name: "阿瓦隆 · 红蓝兰斯",
    available: true,
    counts: [11, 12],
    description: "11人7蓝4红；12人增加奥伯伦，7蓝5红；均含红蓝兰斯洛特",
  },
  {
    id: "queens",
    name: "阿瓦隆 · 兰斯与王后",
    available: true,
    counts: [10, 11, 12],
    description: "10人6蓝4红，11人加逆仆，12人在十人基础上加忠臣和奥伯伦。刺客开局刺杀，双兰斯反转组队票，蓝王后可封锁反转",
  },
];
const ROLES = {
  ...variants.roles,
  merlin: ["梅林", "good"],
  servant: ["亚瑟的忠臣", "good"],
  assassin: ["刺客", "evil"],
  minion: ["莫德雷德的爪牙", "evil"],
  percival: ["派西维尔", "good"],
  morgana: ["莫甘娜", "evil"],
  mordred: ["莫德雷德", "evil"],
  oberon: ["奥伯伦", "evil"],
  reverse: ["逆仆", "good"],
  blueTraitor: ["蓝内奸", "good"],
  redTraitor: ["红内奸", "evil"],
};
const PHASES = {
  crown: "双王行动",
  openingStrike: "开局刺杀",
  tools: "等待房主发起操作",
  lobby: "入座与准备",
  identity: "私密身份确认",
  proposal: "队长组队",
  teamVote: "组队表决",
  teamResult: "组队结果",
  quest: "秘密任务",
  questResult: "任务结果",
  assassination: "最终行动",
  reverseStrike: "最终行动 · 第一段",
  offlineFinal: "线下特殊结算",
  ended: "对局结束",
  terminated: "对局已终止",
};
function requireRule(ok, message, status) {
  if (!ok) throw new RuleError(message, status);
}
function shuffle(xs) {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}
function member(room, uid) {
  const p = room.players.find((p) => p.uid === uid) ||
    room.spectators?.find((p) => p.uid === uid);
  requireRule(
    p,
    room.removedPlayers?.includes(uid) ? "你已被房主移出房间" : "你不在该房间",
    403,
  );
  return p;
}
function managementId(room, player) {
  // Old saved rooms have no membership token. Never expose account identifiers.
  return (
    player.membershipId ||
    createHash("sha256")
      .update(JSON.stringify([room.code, player.uid]))
      .digest("hex")
  );
}
function board(id, capacity) {
  const b = BOARDS.find((b) => b.id === id);
  requireRule(b?.available, "该板子规则尚未确认，暂不可用");
  requireRule(b.counts.includes(capacity), "人数不在板子支持范围");
  return b;
}
function nickname(value) {
  requireRule(
    typeof value === "string" &&
      value.trim().length >= 1 &&
      value.trim().length <= 16,
    "昵称需要1–16个字符",
  );
  return value.trim();
}
function newRoom(code, uid, name, boardId = "classic", capacity = 6) {
  board(boardId, capacity);
  return {
    code,
    createdAt: Date.now(),
    host: uid,
    board: boardId,
    capacity,
    ...(boardId === "queens" && capacity === 12 ? { queensVoteRules: true } : {}),
    scoreEnabled: false,
    badgeEnabled: false,
    recordPurpose: "normal",
    fairyEnabled: capacity >= 8,
    phase: "lobby",
    stage: randomUUID(),
    game: 0,
    players: [
      {
        uid,
        membershipId: randomUUID(),
        name: nickname(name),
        seat: 1,
        ready: false,
      },
    ],
    history: [],
  };
}
function enter(room, uid, name) {
  if ([...room.players, ...(room.spectators || [])].some((p) => p.uid === uid)) return;
  // Seats are assigned only in the lobby; spectators choose a seat after a rematch.
  const seat = room.phase === "lobby"
    ? Array.from({ length: room.capacity }, (_, i) => i + 1).find(
        (s) => !room.players.some((p) => p.seat === s),
      ) ?? null
    : null;
  const player = {
    uid,
    membershipId: randomUUID(),
    tableActivityAt: Date.now(),
    name: nickname(name),
    seat,
    ready: false,
  };
  if (seat === null) (room.spectators ||= []).push(player);
  else room.players.push(player);
  if (room.removedPlayers)
    room.removedPlayers = room.removedPlayers.filter((id) => id !== uid);
}
function stage(room, phase) {
  room.phase = phase;
  room.stage = randomUUID();
  room.submissions = {};
}
function setLobbyScoring(room, enabled) {
  requireRule(room.phase === "lobby", "计分开关只能在发牌前修改", 409);
  room.scoreEnabled = enabled;
  room.players.forEach(player => (player.ready = false));
  stage(room, "lobby");
}
function setLobbyBadges(room, enabled) {
  requireRule(room.phase === "lobby", "徽章开关只能在发牌前修改", 409);
  room.badgeEnabled = enabled;
  room.players.forEach(player => (player.ready = false));
  stage(room, "lobby");
}
function end(room, winner, reason, source = "system", facts = null) {
  if (facts && !scoring.exclusion(room)) {
    const error = scoring.reverseSettlementError(room, facts.reason);
    requireRule(!error, error);
  }
  room.result = { winner, reason, source };
  if (source === "manual" && winner === null) room.result.reason += "本局扣除的卡片已退还给原玩家。";
  room.scoringFacts = facts;
  if (room.fun) room.fun.terminal = fun.terminal(room, facts || room.fun.pendingTerminal, ROLES, source);
  stage(room, "ended");
}
function winnerOptions(room) {
  // Use the public board composition, never the players' secret current sides.
  return ["good", "evil", ...(roleDeck(room.board, room.capacity).some(role => ROLES[role][1] === "third") ? ["third"] : [])]
    .map(value => ({ value, label: { good: "好人胜", evil: "坏人胜", third: room.board === "camlann" ? "行者胜" : "盗贼阵营胜" }[value] }));
}
function manualResult(room, input) {
  const winner = input.winner ?? null;
  requireRule(winner === null || winnerOptions(room).some(option => option.value === winner), "胜方不适用于当前板子");
  return winner;
}
function archiveResult(room) {
  const excludedReason = room.phase === "terminated" ? "对局终止" : !room.result?.winner ? "未登记胜负"
      : room.players.some(p => !ROLES[room.roles[p.uid]]) ? "身份记录不完整" : null;
  const scoreExcludedReason = scoring.exclusion(room) || excludedReason || (!room.scoringFacts ? "未登记计分依据" : null);
  room.matchRecord = {
    id: room.matchId || randomUUID(), code: room.code, roomCreatedAt: room.createdAt || 0, game: room.game,
    board: room.board, boardName: boardName(room), capacity: room.capacity,
    startedAt: room.startedAt || null, endedAt: Date.now(),
    badgeEnabled: room.badgeEnabled === true,
    recordPurpose: room.recordPurpose || "normal",
    winner: room.result?.winner || null, source: room.result?.source || null, excludedReason,
    scorePolicy: room.scorePolicy || null, scoringFacts: room.scoringFacts || null,
    ...(scoring.isReverseBoard(room) ? { reverseStrike: room.reverseStrike || null } : {}),
    scoreEligibilityReason: scoring.exclusion(room),
    scoreExcludedReason,
    funFacts: room.fun ? {
      ...room.fun, attacksComplete: true,
      badgeTimeline: badgeTimeline(room),
      questsComplete: (!room.flexible || (!!room.camlann && room.result.source === "system")) && room.fun.events.filter(event => event.kind === "quest").length === room.quests.length,
      ...(room.lancelot ? {
        lancelotConversions: Object.fromEntries(Object.entries(room.lancelot.players)
          .map(([uid, state]) => [uid, state.identityRevision])),
      } : {}),
    } : null,
    replay: replay.snapshot(room),
    players: room.players.map(p => ({
      uid: p.uid, name: p.name, seat: p.seat, role: ROLES[room.roles[p.uid]]?.[0] || "未知角色", roleId: room.roles[p.uid] || null,
      alive: room.knights?.players[p.uid].alive ?? true,
      faction: ROLES[room.roles[p.uid]] ? faction(room, p.uid) : "unknown",
      outcome: excludedReason ? "excluded" : faction(room, p.uid) === room.result.winner ? "win" : "loss",
      score: scoring.scorePlayer({ seat: p.seat, roleId: room.roles[p.uid], alive: room.knights?.players[p.uid].alive ?? true, faction: ROLES[room.roles[p.uid]] ? faction(room, p.uid) : "unknown",
        outcome: ROLES[room.roles[p.uid]] && faction(room, p.uid) === room.result?.winner ? "win" : "loss" }, room.scoringFacts, room.scorePolicy, scoreExcludedReason),
    })),
  };
  const projections = fun.project(room.matchRecord, room.matchRecord.players, ROLES);
  for (const player of room.matchRecord.players) player.fun = projections.find(row => row.uid === player.uid).fun;
}
function roleDeck(boardId, capacity) {
  if (boardId === "queens" && capacity === 11) return [...variants.decks.queens, "reverse"];
  if (boardId === "queens" && capacity === 12)
    return [...variants.decks.queens, "servant", "oberon"];
  if (variants.decks[boardId]) return [...variants.decks[boardId]];
  if (boardId === "lancelot")
    return [
      "merlin",
      "percival",
      ...Array(4).fill("servant"),
      "blueLancelot",
      "mordred",
      "morgana",
      "assassin",
      ...(capacity === 12 ? ["oberon"] : []),
      "redLancelot",
    ];
  if (boardId === "classic" && capacity <= 9) {
    const goodRoles = [
      "merlin",
      "percival",
      ...Array(capacity === 5 ? 1 : capacity <= 7 ? 2 : 3).fill("servant"),
    ];
    const evilRoles = {
      5: ["morgana", "assassin"],
      6: ["morgana", "assassin"],
      7: ["morgana", "assassin", "oberon"],
      8: ["mordred", "morgana", "oberon"],
      9: ["mordred", "morgana", "assassin"],
    };
    return [
      ...goodRoles,
      ...(capacity === 9 ? ["reverse"] : []),
      ...evilRoles[capacity],
    ];
  }
  const [good, evil] = COUNTS[capacity];
  const courtRoles = [
    "merlin",
    "percival",
    ...Array(4).fill("servant"),
    "assassin",
    "morgana",
    "mordred",
    "oberon",
  ];
  return boardId === "classic-11"
    ? [...courtRoles, "reverse"]
    : boardId === "shadow-assist"
      ? [
          "merlin",
          "percival",
          ...Array(4).fill("servant"),
          "blueTraitor",
          "mordred",
          "morgana",
          "assassin",
          "oberon",
          "redTraitor",
        ]
      : boardId === "classic-court"
        ? [
            "merlin",
            "percival",
            ...Array(good - 2).fill("servant"),
            "assassin",
            "morgana",
            "mordred",
            ...Array(evil - 3).fill("oberon"),
          ]
        : [
            "merlin",
            ...Array(good - 1).fill("servant"),
            "assassin",
            ...Array(evil - 1).fill("minion"),
          ];
}
function roleConfiguration(roles) {
  return [
    "good",
    "evil",
    ...(roles.some((r) => ROLES[r][1] === "third") ? ["third"] : []),
  ].map((faction) => {
    const ids = [
      "merlin",
      "percival",
      "servant",
      "reverse",
      "blueTraitor",
      "mordred",
      "morgana",
      "assassin",
      "oberon",
      "minion",
      "redTraitor",
      ...Object.keys(variants.roles),
    ].filter((id) => roles.includes(id) && ROLES[id][1] === faction);
    return {
      faction,
      count: roles.filter((id) => ROLES[id][1] === faction).length,
      label:
        faction === "good"
          ? "好人阵营"
          : faction === "third"
            ? (roles.includes("wayfarer") ? "第三方阵营" : "盗贼阵营")
            : "坏人阵营",
      roles: ids
        .map((id) => {
          const count = roles.filter((role) => role === id).length;
          const name = id === "servant" ? "忠臣" : ROLES[id][0];
          return name + (count > 1 ? `×${count}` : "");
        })
        .join("，"),
    };
  });
}
// Public composition only; never include player identities or seat assignments.
for (const b of BOARDS) {
  if (b.available)
    b.roleConfigurations = Object.fromEntries(
      b.counts.map((capacity) => [
        capacity,
        roleConfiguration(roleDeck(b.id, capacity)),
      ]),
    );
}
function clearGame(room) {
  // Older games derive the switch from scorePolicy, which is cleared below.
  room.scoreEnabled = scoring.enabled(room);
  room.fairyEnabled = fairy.enabled(room);
  if (room.lastStartingFairySeat === undefined && room.fairyEnabled) {
    // Older saves only tracked the holder and the seats that passed the fairy.
    const state = fairy.state(room);
    room.lastStartingFairySeat = state?.fairyVisited?.[0] ?? state?.fairy ?? null;
  }
  for (const key of [
    "roles",
    "knights",
    "lancelot",
    "queenNight",
    "queens",
    "camlann",
    "fairy",
    "submissions",
    "leader",
    "round",
    "quests",
    "team",
    "result",
    "proposalSubmitted",
    "rejects",
    "teamApproved",
    "convertedReverse",
    "reverseStrike",
    "flexible",
    "activity",
    "toolSequence",
    "matchId",
    "startedAt",
    "lastGameActivityAt",
    "matchRecord",
    "recordManagement",
    "scorePolicy",
    "adminScoreRevision",
    "adminBadgeRevision",
    "scoringFacts",
    "fun",
    "replay",
    "avoidanceChoices",
    "avoidanceResults",
    "avoidanceUnavailable",
  ])
    delete room[key];
  room.history = [];
}
function restartPlaytest(room) {
  requireRule(!["lobby", "ended", "terminated"].includes(room.phase), "只能快速重开进行中的对局", 409);
  const flexible = room.flexible === true;
  clearGame(room);
  start(room, flexible);
}
function start(room, flexible = false) {
  requireRule(
    room.players.length === room.capacity && room.players.every((p) => p.ready),
    "需要所有座位入座且全员准备",
  );
  const legacyQueens = usesLegacyQueens(room);
  board(room.board, room.capacity);
  delete room.previousCardRefunds;
  room.fairyEnabled = fairy.enabled(room);
  room.players.sort((a, b) => a.seat - b.seat);
  room.avoidanceResults = { ...room.avoidanceUnavailable };
  const roles = avoidance.deal(room.players, roleDeck(room.board, room.capacity), room.avoidanceChoices, shuffle, ROLES, room.avoidanceResults);
  room.roles = Object.fromEntries(
    room.players.map((p, i) => [p.uid, roles[i]]),
  );
  delete room.avoidanceChoices;
  delete room.avoidanceUnavailable;
  fun.init(room);
  room.voteSides = {};
  room.game++;
  room.matchId = randomUUID();
  room.startedAt = Date.now();
  room.scoreEnabled = scoring.enabled(room);
  room.scorePolicy = scoring.policy();
  room.scoringFacts = null;
  delete room.matchRecord;
  delete room.recordManagement;
  const leaderSeats = fairy.firstLeaderSeats(room);
  room.leader = leaderSeats[randomInt(leaderSeats.length)];
  room.lastStartingFairySeat = room.fairyEnabled ? room.leader : null;
  room.round = 1;
  room.rejects = 0;
  room.quests = [];
  room.history = [];
  room.team = [];
  room.result = null;
  room.proposalSubmitted = false;
  room.convertedReverse = null;
  room.reverseStrike = null;
  room.flexible = flexible;
  room.activity = null;
  room.toolSequence = 0;
  if (isKnights(room.board)) knights.init(room, shuffle);
  replay.init(room, ROLES);
  if (room.board === "lancelot" || legacyQueens) room.lancelot = {
    conversions: shuffle([true, true, false, false, false, false, false]),
    players: Object.fromEntries(Object.entries(room.roles)
      .filter(([, role]) => ["blueLancelot", "redLancelot"].includes(role))
      .map(([uid, role]) => [uid, { faction: ROLES[role][1], identityRevision: 0, identityAcknowledged: 0 }])),
  };
  if (room.board === "queens" && !legacyQueens) lancesAndQueens.init(room, ROLES);
  fairy.init(room);
  if (room.board === "camlann") {
    camlann.init(room);
    room.flexible = true;
    stage(room, "crown");
    return;
  }
  if (isKnights(room.board) || room.board === "chaos" || room.lancelot || room.queens) room.flexible = true;
  stage(room, room.queens ? "openingStrike" : room.flexible ? "tools" : "identity");
}
function faction(room, uid) {
  if (room.knights) return knights.side(room, uid, ROLES);
  if (room.lancelot?.players[uid]) return room.lancelot.players[uid].faction;
  if (uid === room.convertedReverse) return "evil";
  if (!room.scoringFacts?.board) return ROLES[room.roles[uid]][1];
  return scoring.settlementFaction({ seat: room.players.find(player => player.uid === uid)?.seat, roleId: room.roles[uid], faction: ROLES[room.roles[uid]][1] }, room);
}
function questChoices(room, uid) {
  if (room.camlann) return camlann.questChoices(room, uid);
  const role = room.roles[uid];
  if (room.board === "chaos") {
    if (["blueWarlock", "redWarlock"].includes(role))
      return ["success", "magic"];
    if (role === "redThief") return ["thiefFail"];
    if (role === "oberon") return ["fail"];
    if (role === "blueThief") return ["success"];
  }
  if (
    (room.queens && role === "redLancelot") ||
    (room.knights && role === "redSwordsman") ||
    ((room.knights || room.lancelot) &&
      ["blueLancelot", "redLancelot"].includes(role) &&
      faction(room, uid) === "evil")
  )
    return ["fail"];

  if (
    room.board === "shadow-assist" &&
    ["oberon", "redTraitor"].includes(room.roles[uid])
  )
    return ["fail"];
  return faction(room, uid) === "good" ? ["success"] : ["success", "fail"];
}
function identityState(room, uid) {
  return room.knights?.players[uid] || room.lancelot?.players[uid];
}
function identityRevision(room, uid) {
  const state = identityState(room, uid);
  return state?.identityRevision ?? (state?.availableRound > 1 ? 1 : 0);
}
function knightKnifeAllowed(room, uid) {
  const threeSuccesses =
    room.history.filter((h) => h.kind === "toolQuest" && h.success).length >= 3;
  return (
    faction(room, uid) === "evil" &&
    (threeSuccesses ||
      (room.knights.players[uid].alive &&
        ["mordred", "morgana", "assassin"].includes(room.roles[uid])))
  );
}
function actionSpec(room, uid) {
  const p = member(room, uid);
  if (p.seat === null) return null;
  if (room.phase === "fairy") return fairy.action(room, uid);
  if (room.knights && KNIGHT_PHASES.includes(room.phase))
    return knights.action(room, uid);
  if (
    room.knights &&
    !room.knights.players[uid].alive &&
    ["teamVote", "quest"].includes(room.phase)
  )
    return null;
  const targets = room.players.map((p) => ({ seat: p.seat, name: p.name }));
  switch (room.phase) {
    case "crown":
      return camlann.openingAction(room.roles[uid]);
    case "openingStrike":
      return room.roles[uid] === "assassin"
        ? { kind: "target", label: "选择开局刺杀目标", targets: targets.filter(t => t.seat !== p.seat) }
        : null;
    case "identity":
      return {
        kind: "confirm",
        label: "我已查看并记住身份与视野",
        choices: ["confirm"],
      };
    case "teamVote":
      return {
        kind: "vote",
        label: "是否同意这支队伍？",
        choices: ["approve", "reject"],
        ...(room.queens ? { voteSkills: lancesAndQueens.voteOptions(room, p) } : {}),
      };
    case "quest":
      return room.team.includes(p.seat)
        ? {
            kind: "quest",
            label: "选择本轮任务牌",
            choices: questChoices(room, uid),
          }
        : room.flexible
          ? null
          : {
              kind: "confirm",
              label: "本轮未上车，确认等待结算",
              choices: ["confirm"],
            };
    case "reverseStrike":
    case "assassination":
      if (room.knights)
        return room.activity.actor === p.seat && knightKnifeAllowed(room, uid)
          ? {
              kind: "target",
              label: "录入线下多数决议的梅林目标；0号表示空刀",
              targets: [
                { seat: 0, name: "空刀（场上没有梅林）" },
                ...knights
                  .living(room)
                  .filter((t) => t.uid !== uid)
                  .map((t) => ({ seat: t.seat, name: t.name })),
              ],
            }
          : { kind: "confirm", label: "确认最终盘刀", choices: ["confirm"] };
      return room.roles[uid] === "assassin"
        ? {
            kind: "target",
            label:
              room.phase === "reverseStrike"
                ? "填入匪队线下决定的逆仆目标"
                : "填入匪队线下决定的梅林目标",
            targets: targets.filter((t) => t.seat !== p.seat),
          }
        : { kind: "confirm", label: "确认本次刀人操作", choices: ["confirm"] };
    default:
      return null;
  }
}
function privateIdentity(room, uid) {
  requireRule(member(room, uid).seat !== null, "围观玩家没有身份", 403);
  requireRule(room.roles && room.phase !== "lobby", "身份尚未分配");
  const role = room.roles[uid],
    name = ROLES[role][0],
    side = faction(room, uid);
  let information = "没有视野。";
  const seats = (predicate) =>
    room.players
      .filter(
        (p) =>
          p.uid !== uid &&
          predicate(room.knights?.initialRoles[p.uid] || room.roles[p.uid]),
      )
      .map((p) => p.seat)
      .join("、");
  const namedInitialAllies = (allowed) =>
    room.players
      .filter(
        (p) =>
          p.uid !== uid &&
          allowed.includes(
            room.knights?.initialRoles[p.uid] || room.roles[p.uid],
          ),
      )
      .map((p) => {
        const initialRole =
          room.knights?.initialRoles[p.uid] || room.roles[p.uid];
        return `${p.seat}号（${ROLES[initialRole][0]}）`;
      })
      .join("、") || "无可见同伴";
  if (room.camlann) information = camlann.vision(room, role);
  else if (assisted(room)) {
    const visible = (allowed) => seats((r) => allowed.includes(r));
    if (role === "merlin")
      information = `你看见的坏人座位：${visible(room.board === "chaos" ? ["morgana", "redWarlock", "oberon", "redThief"] : ["morgana", "assassin", "oberon", "redTraitor"]) || "无"}号（不区分身份）。`;
    else if (role === "percival")
      information = `梅林与莫甘娜位于：${visible(["merlin", "morgana"])}号。你无法区分谁是梅林。`;
    else if (room.board === "shadow-assist" && role === "redTraitor")
      information = `你看见的坏人座位：${visible(["morgana", "assassin", "oberon"])}号（不区分身份）。`;
    else if (
      (room.board === "shadow-assist"
        ? ["mordred", "morgana", "assassin"]
        : ["mordred", "morgana", "redWarlock"]
      ).includes(role)
    )
      information =
        room.board === "shadow-assist"
          ? `你的坏人同伴：${visible(["mordred", "morgana", "assassin"])}号（不区分身份）。`
          : `你的坏人同伴：${namedInitialAllies(["mordred", "morgana", "redWarlock"])}。`;
    else if (room.board === "chaos" && role === "gawain")
      information = `蓝术士与红术士位于：${visible(["blueWarlock", "redWarlock"])}号（不区分身份）。`;
    else if (room.board === "chaos" && ["blueThief", "redThief"].includes(role))
      information = `你的盗贼同伴：${visible(["blueThief", "redThief"])}号。`;
    else if (role === "oberon") information = "没有视野。你与其他坏人不互认。";
  } else if (role === "reverse")
    information = `刺客位于：${seats((r) => r === "assassin")}号。${room.convertedReverse === uid ? "你已被命中，现随坏人阵营结算。" : "你只能投任务成功；被逆仆刀命中后转入坏人阵营。"}`;
  else if (room.queens) {
    information = lancesAndQueens.vision(room, role, seats, namedInitialAllies);
  } else if (room.board === "queens" && role !== "percival") {
    if (role === "merlin")
      information = `你看见的举手座位：${seats(r => ["morgana", "assassin", "oberon", "redLancelot"].includes(r))}号（不区分身份）。`;
    else if (role === "morgana")
      information = `你的坏人同伴：${namedInitialAllies(["assassin", "oberon", "redLancelot"])}。`;
    else if (role === "assassin")
      information = `你的坏人同伴：${namedInitialAllies(["morgana"])}。`;
  } else if (role === "merlin")
    information = `你看见的举手座位：${seats((r) => (ROLES[r][1] === "evil" && r !== "mordred") || r === "reverse" || (room.board === "knights-11" && r === "blueLancelot"))}${room.board === "knights-11" ? "（蓝兰斯洛特对你可见，视为坏人；莫德雷德不在视野中）" : room.board !== "classic" ? "（莫德雷德不在视野中）" : ""}`;
  else if (role === "percival")
    information = `梅林与莫甘娜位于：${seats((r) => ["merlin", "morgana"].includes(r))}号。你无法区分谁是梅林。`;
  else if (role === "oberon")
    information = "你不知道其他坏人是谁，其他坏人也看不见你。";
  else if (room.lancelot && ["blueLancelot", "redLancelot"].includes(role))
    information = "没有视野。";
  else if (side === "evil") {
    const allies = room.players
      .filter(
        (p) =>
          p.uid !== uid &&
          ROLES[room.roles[p.uid]][1] === "evil" &&
          room.roles[p.uid] !== "oberon" &&
          !(room.lancelot && room.roles[p.uid] === "redLancelot"),
      )
      .map((p) => `${p.seat}号（${ROLES[room.roles[p.uid]][0]}）`);
    information = `你的坏人同伴：${allies.join("、") || "无可见同伴"}`;
  }
  if (room.knights) {
    const state = room.knights.players[uid];
    if (
      [
        "redSwordsman",
        "redLancelot",
        "blueLancelot",
        "gareth",
        "gaheris",
      ].includes(role)
    )
      information = "没有视野。";
    else if (state.b) information = "没有视野。";
    else if (["assassin", "mordred", "morgana"].includes(role))
      information = `初始见面匪：${namedInitialAllies(["assassin", "mordred", "morgana"])}。`;

    if (role === "gargoyle") {
      const history = knights.gargoyleHistory(state);
      const partialHistory = history.some((result) => result.number === null);
      if (history.length) information += "\n\n查验记录";
      for (const result of history) {
        const label = result.number === null
          ? "历史查验（旧版仅保留最近一次）"
          : `第${result.number}次查验${result.initial ? "（抽牌随机）" : partialHistory ? "（更新后）" : ""}`;
        information += `\n${label}：${result.seat}号${result.canKill ? "拥有" : "没有"}主动击杀能力。`;
      }
    }
    if (role === "prophet") {
      information = "";
      if (state.nightInfo) information += ` ${state.nightInfo}`;
      else information += " 等待技能结算后自动更新。";
    }
  }
  const fairyResult = fairy.result(room, uid);
  if (fairyResult?.fairyInfo) information += ` ${fairyResult.fairyInfo}`;
  if (room.knights) information += require("./knight-role-help").identityHelp(role, room.capacity);
  if (room.camlann) information += "\n\n角色能力\n一句话：" + camlann.abilities[role];
  if (room.queens && lancesAndQueens.abilities[role])
    information += "\n\n角色能力\n一句话：" + lancesAndQueens.abilities[role];
  const queenSkill = room.board === "queens" && room.lancelot ? queens.privateSkill(room, role) : null;
  if (queenSkill) {
    information += "\n\n角色能力\n一句话：" + queens.abilities[role];
    if (role === "redQueen") information += "\n初始视野：你看不见任何人，也不会被任何人看见。";
  }
  return {
    ...(queenSkill ? { queenSkill } : {}),
    game: room.game,
    stage: room.stage,
    identityRevision: identityRevision(room, uid),
    skillStatus: room.queens ? lancesAndQueens.skillStatus(room, role) : room.knights ? knights.skillStatus(room, uid) : null,
    skillHistory: room.queens && role === "blueQueen" ? lancesAndQueens.skillHistory(room) : room.knights ? knights.skillHistory(room, uid) : [],
    ...(room.camlann ? camlann.privateSkill(room, role) : {}),
    passiveVision: !!room.knights && role === "prophet",
    fairyResult: fairyResult?.fairyInfo
      ? {
          revision: fairyResult.fairyRevision || 1,
          information: fairyResult.fairyInfo,
          summary: fairyResult.fairyInfo.replace(/（第\d+轮）$/, "").replace("号查验结果：", "号 · "),
        }
      : null,
    role: name,
    faction: role === "wayfarer" ? "第三方阵营" : factionLabels[side],
    information,
    outcome: room.result?.winner
      ? room.result.winner === side
        ? "本局你获胜"
        : "本局你失败"
      : null,
  };
}
function previousKnightIdentities(room, uid) {
  const state = room.knights.players[uid];
  if (state.identityHistory) return state.identityHistory;
  const initialRole = room.knights.initialRoles?.[uid];
  if (!initialRole || (initialRole === room.roles[uid] && ROLES[initialRole][1] === faction(room, uid))) return [];
  // Older saves only retain the initial role; never reconstruct a lost vision
  // using today's seats, roles, or inspection results.
  return [{
    id: 0, role: ROLES[initialRole][0],
    faction: ROLES[initialRole][1] === "good" ? "好人阵营" : "坏人阵营",
    information: null, detailAvailable: false, round: 1, reason: "initial",
  }];
}
function knightIdentitySince(room, uid) {
  const state = room.knights.players[uid];
  if (state.identitySince) return state.identitySince;
  const initialRole = room.knights.initialRoles?.[uid];
  return initialRole === room.roles[uid] && !state.b && ROLES[initialRole][1] === faction(room, uid)
    ? { round: 1, reason: "initial" }
    : { round: null, reason: "legacy" };
}
function rememberKnightIdentity(room, uid, reason = "redraw") {
  const state = room.knights.players[uid];
  const history = previousKnightIdentities(room, uid);
  const view = privateIdentity(room, uid);
  state.identityHistory = [...history, {
    id: history.length, role: view.role, faction: view.faction,
    information: view.information, detailAvailable: true,
    skillHistory: view.skillHistory,
    ...knightIdentitySince(room, uid),
  }];
  state.identitySince = { round: room.knights.round, reason };
  state.skillHistory = [];
}
function privateView(room, uid) {
  const view = privateIdentity(room, uid);
  // matchId is randomized at each deal. Reopening the same private card,
  // including after a reconnect, must keep its illustration.
  const deal = room.matchId || [room.code, room.createdAt, room.game].join(":");
  const variant = createHash("sha256").update(JSON.stringify([deal, uid])).digest()[0] & 1;
  view.cardArt = `/assets/role-cards/${room.roles[uid]}-${variant ? "b" : "a"}.jpg`;
  const cardResult = room.avoidanceResults?.[uid];
  if (cardResult?.faction) view.factionCard = cardResult;
  else if (cardResult?.items) view.avoidance = { ...cardResult, items: cardResult.items.map(item => ({ ...item, roleName: ROLES[item.role][0] })) };
  else if (cardResult) view.avoidance = { ...cardResult, roleName: ROLES[cardResult.role]?.[0] };
  view.action = actionSpec(room, uid);
  if (!room.knights) return view;
  view.knightBCard = room.knights.players[uid].b === true;
  const history = previousKnightIdentities(room, uid);
  const records = [{
    id: history.length, role: view.role, faction: view.faction,
    information: view.information, skillStatus: view.skillStatus,
    skillHistory: view.skillHistory,
    detailAvailable: true, current: true, ...knightIdentitySince(room, uid),
  }, ...history.slice().reverse().map(record => ({ ...record, current: false }))];
  view.identityHistory = records.map(record => ({
    ...record,
    initial: record.reason === "initial",
    sinceLabel: record.reason === "initial" ? "开局 · A牌"
      : record.round == null ? "此前身份 · 具体轮次未记录"
        : `第${record.round}轮 · ${record.reason === "conversion" ? "阵营转换" : "换牌"}`,
  }));
  return view;
}
function offlineAssassination(room) {
  return (
    room.board === "classic" &&
    room.capacity === 8 &&
    (room.phase === "lobby" ||
      !room.roles ||
      !Object.values(room.roles).includes("assassin"))
  );
}
// Twelve-seat rooms saved before the vote rules have no edition marker.
function usesLegacyQueens(room) {
  return room.board === "queens" && room.capacity === 12 && !room.queensVoteRules;
}
function boardName(room) {
  if (usesLegacyQueens(room)) return "阿瓦隆 · 红蓝王后";
  const b = BOARDS.find((b) => b.id === room.board);
  return b.namesByCapacity?.[room.capacity] || b.name;
}
function hasActiveOperation(room) {
  return [
    ...SPECIAL_PHASES,
    "teamVote",
    "quest",
    "assassination",
    "reverseStrike",
    "offlineFinal",
  ].includes(room.phase);
}
function lockedCamlann(room) {
  return !!room.camlann && ["crown", "assassination"].includes(room.phase);
}
function canUseTools(room) {
  if (lockedCamlann(room)) return false;
  return !!room.roles && !["lobby", "ended", "terminated"].includes(room.phase);
}
function advanceKnightRound(room) {
  room.knights.round++;
  room.round = room.knights.round;
  room.leader = (room.leader % room.capacity) + 1;
  room.history.push({ kind: "variant", text: `进入第${room.round}轮` });
}
function convertLancelots(room) {
  const k = room.knights || room.lancelot;
  requireRule(k.conversions.length > 0, "转换牌已用完");
  const change = k.conversions.shift();
  if (change)
    for (const p of room.players) {
      if (["blueLancelot", "redLancelot"].includes(room.roles[p.uid])) {
        if (room.knights) rememberKnightIdentity(room, p.uid, "conversion");
        k.players[p.uid].faction =
          faction(room, p.uid) === "good" ? "evil" : "good";
        if (room.lancelot) k.players[p.uid].identityRevision++;
      }
    }
  if (room.knights) k.convertedRound = k.round;
  room.history.push({
    kind: "variant",
    text: change ? "本轮阵营转换" : "本轮不转换",
    resultType: "conversion",
  });
  return change;
}
function startQueenNight(room, kind) {
  queens.startNight(room, kind);
  stage(room, "queenNight");
}
function expireQueenNight(room, now = Date.now()) {
  if (room?.phase !== "queenNight" || now < room.queenNight.endsAt) return false;
  const startedAt = room.queenNight.endsAt;
  queens.finishNight(room);
  room.history.push({ kind: "variant", resultType: "queenNight", text: "夜晚行动结束", startedAt });
  stage(room, "tools");
  return true;
}
function beginActivity(room, input) {
  requireRule(canUseTools(room), "请先发放身份，结束后需重新开局");
  const kind = input.kind;
  if (room.camlann)
    requireRule(["vote", "quest", "fairy"].includes(kind), "剑栏之战在三蓝车后自动进入刺杀");
  requireRule(
    !SPECIAL_PHASES.includes(room.phase),
    "技能或查验进行中，请先结算或明确作废",
  );
  requireRule(
    [
      "vote",
      "quest",
      "assassination",
      "reverseStrike",
      "offline",
      "skills",
      "conversion",
      "fairy",
    ].includes(kind),
    "操作类型无效",
  );
  requireRule(
    !hasActiveOperation(room) || input.replace === true,
    "当前操作尚未结算，请先结算或确认作废",
    409,
  );
  if (kind === "fairy") {
    requireRule(fairy.enabled(room), "本房间未开启湖中仙女");
    requireRule(!hasActiveOperation(room), "请先完成或作废当前操作");
    requireRule(fairy.targets(room).length > 0, "没有可查验的仙女目标");
    room.flexible = true;
    room.toolSequence = (room.toolSequence || 0) + 1;
    room.activity = { kind, number: room.toolSequence, threshold: null, startedAt: Date.now() };
    room.team = [];
    stage(room, "fairy");
    return;
  }
  if (["skills", "conversion"].includes(kind)) {
    requireRule(isKnights(room.board) || (kind === "conversion" && !!room.lancelot), "当前板子不支持此操作");
    requireRule(!hasActiveOperation(room), "请先完成或作废当前操作");
    const k = room.knights;
    if (kind === "skills") {
      if (k.skillRound === k.round) advanceKnightRound(room);
      knights.begin(room, kind, requireRule);
      room.toolSequence++;
      room.activity = { kind, number: room.toolSequence, threshold: null, startedAt: Date.now() };
    } else {
      const changed = convertLancelots(room);
      room.flexible = true;
      if (changed && room.board === "queens") startQueenNight(room, "conversion");
      else stage(room, "tools");
    }
    return;
  }
  const team = input.team || [];
  if (["vote", "quest"].includes(kind)) {
    requireRule(
      Array.isArray(team) &&
        new Set(team).size === team.length &&
        team.every((seat) =>
          room.players.some(
            (p) =>
              p.seat === seat &&
              (!room.knights || room.knights.players[p.uid].alive),
          ),
        ),
      "队伍座位不合法",
    );
    if (kind === "quest") {
      requireRule(team.length > 0, "请至少选择一位任务队员");
      requireRule(
        [1, 2].includes(input.threshold) && input.threshold <= team.length,
        "失败票门槛无效",
      );
    }
  }
  if (["assassination", "reverseStrike"].includes(kind)) {
    if (scoring.usesReverseRules(room) && !scoring.exclusion(room)) {
      requireRule(kind !== "reverseStrike" || !room.reverseStrike, "本局已结算刀逆仆，不能重复发起");
      requireRule(kind !== "assassination" || !!room.reverseStrike, "请先完成刀逆仆并结算，再刺梅林");
    }
    requireRule(!assisted(room), "本板子请在线下完成最终盘刀");
    requireRule(
      !!room.knights || Object.values(room.roles).includes("assassin"),
      "本配置请在线下刺梅林",
    );
    if (kind === "reverseStrike")
      requireRule(
        Object.values(room.roles).includes("reverse"),
        "当前配置没有逆仆",
      );
  }
  if (room.knights && kind === "assassination") {
    // Validate only public seat data here; an error must not become a faction oracle.
    requireRule(
      room.players.some((p) => p.seat === input.actor),
      "请选择线下决议的带刀人",
    );
  }
  if (kind === "offline")
    requireRule(
      assisted(room) || !!room.knights || offlineAssassination(room),
      "当前配置支持线上刀人",
    );
  // A new task opens the next round only after the previous skill cycle ended.
  // Validate before mutating so malformed or stale requests cannot advance time.
  if (
    kind === "quest" &&
    room.knights &&
    room.knights.skillRound === room.knights.round
  ) {
    advanceKnightRound(room);
  }
  if (hasActiveOperation(room)) {
    knights.cancel(room);
    room.history.push({ kind: "toolCanceled" });
  }
  room.flexible = true;
  room.toolSequence = (room.toolSequence || 0) + 1;
  room.activity = {
    kind,
    number: room.toolSequence,
    startedAt: Date.now(),
    threshold: kind === "quest" ? input.threshold : null,
    ...(room.knights && kind === "assassination" ? { actor: input.actor } : {}),
  };
  room.team = ["vote", "quest"].includes(kind)
    ? [...team].sort((a, b) => a - b)
    : [];
  room.result = null;
  stage(
    room,
    {
      vote: "teamVote",
      quest: "quest",
      assassination: "assassination",
      reverseStrike: "reverseStrike",
      offline: "offlineFinal",
    }[kind],
  );
}
// Keep vote-time alignments private even on boards with public voting history.
function recordVote(room, entry) {
  (room.voteSides ||= {})[room.history.length] = Object.fromEntries(
    room.players.map(p => [p.seat, faction(room, p.uid)]));
  room.history.push(entry);
}
function badgeTimeline(room) {
  return room.history.flatMap((e, i) => {
    if (e.kind === "team" || e.kind === "toolVote") return [{ kind: "vote", team: e.team,
      votes: e.votes, approved: e.approved, sides: room.voteSides?.[i] }];
    if (e.kind === "quest" || e.kind === "toolQuest") return [{ kind: "quest", team: e.team, success: e.success }];
    if (e.resultType === "fairy") return [{ kind: "fairy", actor: e.actor, target: e.target }];
    if (e.kind === "toolCanceled") return [{ kind: "canceled" }];
    return [];
  });
}
function settleActivity(room, defaulted = []) {
  requireRule(
    hasActiveOperation(room) && room.phase !== "offlineFinal",
    "当前没有可结算的线上操作",
  );
  const participants = room.players.filter((p) => actionSpec(room, p.uid));
  requireRule(
    participants.length > 0 &&
      participants.every((p) => Object.hasOwn(room.submissions, p.uid)),
    "操作尚未完成，请等待参与者提交",
    409,
  );
  const number = room.activity.number;
  if (room.phase === "fairy") {
    const inspection = fairy.settle(room, faction);
    room.history.push({ kind: "variant", text: "仙女查验已完成", resultType: "fairy", number, ...inspection });
    room.activity = null;
    room.team = [];
    stage(room, "tools");
    return;
  }
  if (KNIGHT_PHASES.includes(room.phase)) {
    if (!knights.settle(room, requireRule, ROLES, rememberKnightIdentity)) return;
    if (room.activity.kind === "skills") knights.updateNight(room, ROLES);
    if (room.activity.kind === "skills")
      for (const text of room.knights.events || [])
        room.history.push({ kind: "skillDetail", number, text });
    if (room.activity.kind === "skills") {
      const result = room.knights.summary;
      const list = (seats) => (seats.length ? seats.join("、") + "号" : "无");
      room.history.push({
        kind: "skillResult",
        number,
        ...result,
        text: room.activity.earlyClosed
          ? "技能最终结果 · 含提前截止"
          : "技能最终结果",
        detail: [
          `本轮出局：${list(result.eliminated)}`,
          `抽牌复活：${list(result.redrawn)}`,
          ...(result.restored.length ? [`原牌复活：${list(result.restored)}`] : []),
          ...(result.out.length ? [`最终仍出局：${list(result.out)}`] : []),
        ].join("；"),
      });
    }
    room.activity = null;
    room.team = [];
    stage(room, "tools");
    return;
  }
  if (room.phase === "teamVote") {
    const votes = participants.map((p) => ({
      seat: p.seat,
      approve:
        room.submissions[p.uid] === "abstain"
          ? null
          : room.submissions[p.uid] === "approve",
    }));
    if (room.queens) lancesAndQueens.settleVote(room, votes);
    recordVote(room, {
      kind: "toolVote",
      number,
      team: [...room.team],
      votes,
      approved: votes.filter((v) => v.approve).length > votes.length / 2,
      ...(room.activity.earlyClosed ? { earlyClosed: true } : {}),
    });
  } else if (room.phase === "quest") {
    const fails = participants.filter(
      (p) => room.submissions[p.uid] === "fail",
    ).length;
    const result = {
      kind: "toolQuest",
      number,
      team: [...room.team],
      fails,
      threshold: room.activity.threshold,
      success: fails < room.activity.threshold,
      ...(room.activity.earlyClosed ? { earlyClosed: true } : {}),
      ...(room.board === "chaos"
        ? variants.chaosQuest(
            participants.map((p) => room.submissions[p.uid]),
            room.activity.threshold,
          )
        : {}),
    };
    const outcome = room.camlann && camlann.settleQuest(room, result, defaulted);
    room.history.push(result);
    fun.recordQuest(room, result, faction, defaulted);
    if (room.camlann) {
      room.activity = null;
      room.team = [];
      if (outcome === "fifth" || outcome === "alternating")
        return end(room, "third", outcome === "fifth" ? "第五车完成，行者在车上，独自获胜。" : "前四车红、蓝、红、蓝，行者在第四车上，独自获胜。", "system", { reason: "wayfarer_" + outcome });
      if (outcome === "red")
        return end(room, "evil", "三次任务失败，红方获胜。", "system", { reason: "quest_fail" });
      if (outcome === "knife") {
        room.activity = { kind: "assassination", number: ++room.toolSequence, threshold: null, startedAt: Date.now() };
        return stage(room, "assassination");
      }
      room.round++;
      room.leader = room.leader % room.capacity + 1;
    }
    if (room.board === "queens" && room.lancelot && result.success) {
      room.activity = null;
      room.team = [];
      startQueenNight(room, "quest");
      return;
    }
  } else {
    const assassin = room.players.find((p) =>
      room.knights
        ? p.seat === room.activity.actor
        : room.roles[p.uid] === "assassin",
    );
    if (room.knights && room.submissions[assassin.uid] === "confirm") {
      room.history.push({
        kind: "variant",
        number,
        resultType: "knifeUnavailable",
        text: "未形成有效盘刀决定，请根据线下翻牌重新选择带刀人",
      });
      room.activity = null;
      room.team = [];
      stage(room, "tools");
      return;
    }
    const target = room.players.find(
      (p) => p.seat === room.submissions[assassin.uid],
    );
    if (room.phase === "reverseStrike") {
      room.reverseStrike = { target: target.seat, hit: room.roles[target.uid] === "reverse" };
      if (room.roles[target.uid] === "reverse")
        room.convertedReverse = target.uid;
      room.history.push({ kind: "toolReverse", number });
    } else {
      room.history.push({
        kind: "toolKnife",
        number,
        target: target?.seat ?? 0,
        hit: room.knights
          ? target
            ? room.roles[target.uid] === "merlin"
            : !knights.living(room).some((p) => room.roles[p.uid] === "merlin")
          : room.roles[target.uid] === "merlin",
      });
      if (room.camlann) {
        room.activity = null;
        const hit = room.roles[target.uid] === "merlin";
        return end(room, hit ? "evil" : "good", hit ? "刺杀命中梅林，红方获胜。" : "刺杀未命中梅林，蓝方获胜。",
          "system", { reason: "assassination", target: target.seat });
      }
      // An assist-mode knife proves a final shot, but does not prove three green quests.
      if (room.fun) room.fun.lastFinal = { reason: "final_action", target: target?.seat ?? 0, actor: assassin.seat };
    }
  }
  room.activity = null;
  room.team = [];
  stage(room, "tools");
}
// These policies depend only on the public phase, never on a secret role or choice.
function closeWaitingPolicy(room) {
  if (lockedCamlann(room)) return null;
  if (
    !room.flexible ||
    !room.activity ||
    !hasActiveOperation(room) ||
    room.phase === "offlineFinal"
  )
    return null;
  if (room.phase === "teamVote")
    return {
      mode: "abstain",
      label: "未交者记弃权并结算",
      title: "提前截止投票？",
      description:
        room.queens
          ? "未提交者记为弃权。已提交的投票技能照常结算，最终赞成票须超过全桌半数。"
          : "未提交者记为弃权；赞成票仍需超过本次全部有投票资格玩家的一半才通过。已提交的票不会更改。",
    };
  if (room.phase === "quest")
    return {
      mode: "questDefault",
      label: "跳过未提交玩家并结算",
      title: "提前结算本次任务？",
      description:
        room.camlann ? "未提交者按蓝方成功、红方及行者失败补票。补票不产生新标记，已预设的代投正常结算。" :
        "未交牌玩家将按当前阵营补票：\n好人默认成功，坏人默认失败。",
    };
  if (["skillPrepare", "skillTurn", "paladinTurn", "hunterTurn"].includes(room.phase))
    return {
      mode: "pass",
      label: "未交者跳过技能",
      title: "结束本阶段等待？",
      description:
        "本阶段未提交者按不使用技能／确认处理，不额外消耗技能次数；已提交的行动照常结算。后续如有追加行动，仍会等待新的提交。",
    };
  return {
    mode: "cancel",
    label: room.phase === "fairy" ? "作废本次查验" : "作废本次操作",
    title: "作废本次操作并结束等待？",
    description:
      "本次操作作废，不代选目标、不产生查验或命中结果。可重新发起或在线下处理。",
  };
}
function settleIfComplete(room, defaulted = []) {
  // Legacy sequential games retain their original transitions; current clients use tools.
  if (!room.flexible || !room.activity || room.phase === "offlineFinal") return;
  const participants = room.players.filter((p) => actionSpec(room, p.uid));
  if (
    participants.length &&
    participants.every((p) => Object.hasOwn(room.submissions, p.uid))
  )
    settleActivity(room, defaulted);
}
function phaseName(room) {
  if (room.phase === "queenNight") return "全员夜晚行动";
  if (SPECIAL_PHASES.includes(room.phase))
    return {
      skillPrepare: "同时秘密使用技能",
      skillTurn: "技能结算",
      hunterTurn: "出局技能确认",
      paladinTurn: "追加技能确认",
      fairy: "仙女查验",
    }[room.phase];
  if (room.flexible)
    return (
      {
        teamVote: "全员投票",
        quest: "任务出牌",
        assassination: "刀梅林",
        reverseStrike: "刀逆仆",
        offlineFinal: "线下刀人",
      }[room.phase] || PHASES[room.phase]
    );
  return room.phase === "offlineFinal" && offlineAssassination(room)
    ? "线下刺梅林"
    : PHASES[room.phase];
}
function roomSummary(room, uid) {
  const p = room.players.find((p) => p.uid === uid) ||
    room.spectators?.find((p) => p.uid === uid);
  requireRule(p || room.host === uid, "你不在该房间", 403);
  return {
    code: room.code,
    testRoom: room.testRoom === true,
    boardName: boardName(room),
    capacity: room.capacity,
    phaseName: phaseName(room),
    phase: room.phase,
    status: room.phase === "lobby" ? "lobby" : ["ended", "terminated"].includes(room.phase) ? "ended" : "playing",
    occupied: room.players.length,
    hostName: [...room.players, ...(room.spectators || [])].find(p => p.uid === room.host)?.name || "房主未入座",
    relation: room.host === uid ? "房主" : p?.seat != null ? "玩家" : "旁观者",
    canLeave: !!p && (room.phase === "lobby" || (p.seat === null && uid !== room.host)),
    createdAt: room.createdAt || 0,
    updatedAt: room.updatedAt || 0,
    game: room.game,
    seat: p?.seat ?? null,
    isMember: !!p,
    isHost: room.host === uid,
  };
}
function operationProgress(room, uid) {
  const host = room.host === uid;
  if (room.phase !== "identity" && (!hasActiveOperation(room) || room.phase === "offlineFinal")) return null;
  if (!host && member(room, uid).seat === null) return null;
  const players = room.players.map((p) => {
    const required = !!actionSpec(room, p.uid);
    return {
      seat: p.seat,
      name: p.name,
      required,
      completed: required && Object.hasOwn(room.submissions || {}, p.uid),
    };
  });
  const total = players.filter((p) => p.required).length;
  // Public identity, vote and quest groups already show progress even with one participant.
  if (!host && total < 2 && !["identity", "teamVote", "quest"].includes(room.phase)) return null;
  return {
    ...(host ? { players } : {}),
    total,
    completed: players.filter((p) => p.completed).length,
  };
}
// Invitation previews expose room context only, before the viewer has joined.
function invitationView(room, uid) {
  return {
    code: room.code,
    createdAt: room.createdAt || 0,
    boardName: boardName(room),
    capacity: room.capacity,
    occupied: room.players.length,
    phase: room.phase,
    isMember: [...room.players, ...(room.spectators || [])].some(p => p.uid === uid),
  };
}
function publicView(room, uid) {
  const p = member(room, uid);
  const action = actionSpec(room, uid);
  const fairyResult = fairy.result(room, uid);
  const awaiting = !!action && !Object.hasOwn(room.submissions || {}, uid);
  // Finishing discards pending skills; derive the form from the same restored state.
  const settlementSnapshot = hasActiveOperation(room) ? room.knights?.snapshot : null;
  const settlementRoles = settlementSnapshot?.roles || room.roles;
  const settlementPlayers = settlementSnapshot?.players || room.knights?.players;
  const requiresActor = fun.settlementOptions(room.board, room.capacity).length > 0 && !room.players.some(player =>
    settlementRoles?.[player.uid] === "assassin" && settlementPlayers?.[player.uid].alive !== false);
  const registrationOptions = options => options.filter(option => !["early_assassination", "five_rejections"].includes(option.id))
    .map(option => scoring.isReverseBoard(room) && option.requiresTarget ? { ...option, requiresReverseTarget: true } : option);
  const managedState = room.recordManagement?.state;
  const excludedRecord = managedState && managedState !== "active";
  const recordNotice = managedState === "deleted" ? "管理员已删除本局记录，不计战绩"
    : managedState === "excluded" ? "本局不计战绩" + (room.recordManagement.reason ? " · " + room.recordManagement.reason : "")
    : room.recordPurpose === "test" ? managedState === "active" ? "测试用途 · 管理员已恢复计入战绩" : "测试对局，不计战绩、积分和趣味统计" : null;
  // Explicit allowlist only: never spread the authoritative room into a response.
  return {
    code: room.code,
    createdAt: room.createdAt || 0,
    testRoom: room.testRoom === true,
    recordPurpose: room.recordPurpose || "normal",
    board: room.board,
    ...(usesLegacyQueens(room) ? { archivedBoardRules: true } : {}),
    boardName:
      room.board === "classic" && room.capacity === 10
        ? "旧版10人配置（请更换板子）"
        : boardName(room),
    roleConfiguration: roleConfiguration(
      room.phase !== "lobby" && room.roles
        ? room.knights
          ? roleDeck(room.board, room.capacity)
          : Object.values(room.roles)
        : roleDeck(room.board, room.capacity),
    ),
    showSkillDetails: room.showSkillDetails === true,
    fairyEnabled: fairy.enabled(room),
    fairyHolder: fairy.holder(room),
    operationProgress: operationProgress(room, uid),
    closeWaiting: room.host === uid ? closeWaitingPolicy(room) : null,
    operationStatus:
      action || hasActiveOperation(room) || room.phase === "crown"
        ? {
            title: action
              ? awaiting
                ? "请完成本次操作"
                : "已提交，等待其他玩家"
              : "本次你无需操作",
            detail:
              room.phase === "crown" ? "等待亚瑟与莫德雷德同时完成开局行动。"
                : room.camlann && room.phase === "assassination" ? "三次任务成功，刺客选择梅林，其他玩家确认后揭晓胜负。"
                : ["paladinTurn", "hunterTurn"].includes(room.phase)
                ? "进入追加技能确认，上一阶段提交已完成。所有玩家均需再次操作；没有可用行动时请选择确认，收齐后继续结算。"
                : room.phase === "offlineFinal"
                ? "等待线下处理完成，由房主记录。"
                : room.flexible
                  ? "参与者全部提交后自动结算；下一项由房主发起。"
                  : "等待本阶段完成后由房主推进。",
          }
        : null,
    flexible: !!room.flexible,
    canUseTools: room.host === uid && canUseTools(room) && !["queenNight", "openingStrike"].includes(room.phase),
    ...(room.phase === "queenNight" ? { queenNight: { kind: room.queenNight.kind, chooseUntil: room.queenNight.chooseUntil, endsAt: room.queenNight.endsAt, serverTime: Date.now(), confirmed: !!room.queenNight.confirmed[uid] } } : {}),
    winnerOptions: winnerOptions(room),
    unrecordedCardNotice: "本局已扣的回避卡和阵营卡将退还给对应玩家。",
    scoreSettlement: registrationOptions(scoring.settlementOptions(room)),
    reverseSettlement: scoring.isReverseBoard(room),
    funSettlement: registrationOptions(fun.settlementOptions(room.board, room.capacity)),
    settlementRequiresActor: room.host === uid && canUseTools(room) ? requiresActor : null,
    recordSettings: {purpose:room.recordPurpose || "normal",editable:room.phase === "lobby"},
    recordNotice,
    scoreSettings: scoring.settings(room),
    badgeSettings: { enabled: room.badgeEnabled === true, editable: room.phase === "lobby" },
    scoreNotice: excludedRecord || room.recordPurpose === "test" && managedState !== "active" ? "本局不计积分" : room.phase === "lobby" ? scoring.settings(room).unavailableReason || (!scoring.enabled(room) ? "本局未开启计分" : null) : scoring.exclusion(room),
    myScore: excludedRecord ? {status:"excluded",total:0,breakdown:[],reason:room.recordManagement.state === "deleted" ? "管理员已删除本局记录" : room.recordManagement.reason || "本局不计战绩"} : room.matchRecord?.players.find(player => player.uid === uid)?.score || null,
    myFun: excludedRecord ? null : funCopy.story(room.matchRecord?.players.find(player => player.uid === uid)?.fun) || null,
    replayId: ["ended", "terminated"].includes(room.phase) && managedState !== "deleted" &&
      room.matchRecord?.players.some(player => player.uid === uid)
      ? room.matchRecord.id : null,
    canKick:
      room.host === uid &&
      ["lobby", "ended", "terminated"].includes(room.phase),
    hasActiveOperation: hasActiveOperation(room),
    activity: room.activity
      ? {
          kind: room.activity.kind,
          number: room.activity.number,
          threshold: room.activity.threshold,
        }
      : null,
    knifeOffline: assisted(room) || offlineAssassination(room),
    knights: room.knights
      ? {
          round: room.knights.round,
          fairy: fairy.holder(room),
          remainingCards: room.knights.deck.length,
        }
      : null,
    supportsConversion: !!room.knights || !!room.lancelot,
    hasReverse: !!room.roles && Object.values(room.roles).includes("reverse"),
    assisted: assisted(room),
    offlineAssassination: offlineAssassination(room),
    capacity: room.capacity,
    phase: room.phase,
    phaseName: phaseName(room),
    stage: room.stage,
    game: room.game,
    me: {
      seat: p.seat,
      name: p.name,
      isHost: room.host === uid,
      ready: p.ready,
      submitted: Object.hasOwn(room.submissions || {}, uid),
      identityRevision: identityRevision(room, uid),
      fairyResultPending:
        !!fairyResult?.fairyInfo &&
        (fairyResult.fairyRevision || 1) >
          (fairyResult.fairyAcknowledged || 0),
      // This board delivers conversion notices privately during the common receipt window.
      identityChanged: room.board !== "queens" &&
        identityRevision(room, uid) >
        (identityState(room, uid)?.identityAcknowledged || 0),
    },
    players: room.players.map((p) => ({
      seat: p.seat,
      ...(room.host === uid ? { managementId: managementId(room, p) } : {}),
      name: p.name,
      ready: p.ready,
      isHost: p.uid === room.host,
      alive: room.knights
        ? (room.knights.snapshot?.players[p.uid] || room.knights.players[p.uid])
            .alive
        : true,
    })),
    leader: room.leader || null,
    round: room.round || null,
    team: room.team || [],
    teamSize: room.flexible
      ? (room.team || []).length
      : room.round
        ? TEAMS[room.capacity][room.round - 1]
        : null,
    rejects: room.rejects || 0,
    quests: room.quests || [],
    history: room.history.filter(
      (h) =>
        h.kind !== "toolCutoff" && (room.showSkillDetails === true ||
        !(
          h.kind === "skillDetail" ||
          (isKnights(room.board) &&
            h.kind === "variant" &&
            /^\d+号(?:使用技能|开枪|使用复活)/.test(h.text || ""))
        )),
    ),
    result: room.result || null,
    winnerLabel: room.result?.winner ? (room.result.winner === "third" ? (room.camlann ? "行者" : "盗贼阵营") : factionNames[room.result.winner]) + "获胜" : "",
    proposalSubmitted: !!room.proposalSubmitted,
    needsSubmission: p.seat !== null && (room.flexible
      ? !!actionSpec(room, uid)
      : [
          "identity",
          "teamVote",
          "quest",
          "assassination",
          "reverseStrike",
        ].includes(room.phase)),
    canAdvance:
      room.host === uid && !lockedCamlann(room) &&
      (room.flexible
        ? hasActiveOperation(room) && room.phase !== "offlineFinal"
        : !["lobby", "ended", "terminated", "offlineFinal"].includes(
            room.phase,
          )),
  };
}
const playActions = new Set([
  "submit", "planWayfarer", "propose", "confirmQueenNight", "advance", "beginActivity",
  "settleTool", "closeWaiting", "cancelActivity", "offline", "closeOffline",
]);
function isGameAction(type, room, previousTeam) {
  return playActions.has(type) && (type !== "propose" || !isDeepStrictEqual(previousTeam, room.team));
}
// Joining (even with an automatically assigned seat), passive receipts and
// maintenance writes do not count as a player's decision to use the table.
function roomActivity(before, room, action) {
  if (!before) return "room";
  if (["join", "ackIdentity", "ackFairyResult"].includes(action)) return null;
  if (room.matchId && room.matchId !== before.matchId) return "game";
  if (isGameAction(action, room, before.proposalSubmitted && before.team)) return "game";
  if (before.phase !== room.phase && ["lobby", "ended", "terminated"].includes(room.phase)) return "room";
  if (["honorStart", "honorVote", "honorClose"].includes(action)) return "room";
  if (before.host !== room.host || before.players.length > room.players.length) return "room";
  for (const player of room.players) {
    const old = before.players.find(p => p.uid === player.uid);
    if (!old) {
      if (before.spectators?.some(p => p.uid === player.uid)) return "room";
      continue;
    }
    if (player.lastPlayedAt !== old.lastPlayedAt) return "game";
    if (player.seat !== old.seat || player.ready !== old.ready) return "room";
  }
  if (["board", "capacity", "fairyEnabled", "scoreEnabled", "badgeEnabled", "showSkillDetails", "recordPurpose"]
    .some(key => before[key] !== room[key])) return "room";
  if (!isDeepStrictEqual(before.avoidanceChoices || {}, room.avoidanceChoices || {})) return "room";
  return null;
}
function command(room, uid, input) {
  const replayBefore = replay.capture(room, ROLES);
  const previousPhase = room.phase;
  const proposed = room.proposalSubmitted && room.team;
  const previous = new Set(room.history);
  const startedAt = room.activity?.startedAt || Date.now();
  applyCommand(room, uid, input);
  if (isGameAction(input.type, room, proposed)) {
    const actor = room.players.find(player => player.uid === uid);
    if (actor) actor.lastPlayedAt = Date.now();
  }
  for (const entry of room.history) {
    if (!previous.has(entry) && !entry.startedAt) entry.startedAt = startedAt;
  }
  replay.observe(room, replayBefore, input, uid, ROLES);
  if (!["ended", "terminated"].includes(previousPhase) && ["ended", "terminated"].includes(room.phase) && room.roles)
    archiveResult(room);
}
function applyCommand(room, uid, input) {
  const p = member(room, uid);
  requireRule(input && typeof input === "object", "请求格式错误");
  if (input.type === "avoidance") requireRule(room.phase === "lobby", "身份已发放，无法修改本局用卡", 409);
  requireRule(input.stage === room.stage, "阶段已变化，请刷新后重新操作", 409);
  const { type } = input;
  if (type === "planWayfarer") return camlann.planVote(room, uid, input);
  if (lockedCamlann(room) && ["beginActivity", "advance", "settleTool", "closeWaiting", "cancelActivity", "finishTools"].includes(type))
    throw new RuleError("请等待" + PHASES[room.phase] + "完成", 409);
  if (type === "confirmQueenNight") return queens.confirm(room, uid, input.value, faction);
  if (room.phase === "openingStrike" && ["beginActivity", "advance", "settleTool", "closeWaiting", "cancelActivity", "finishTools"].includes(type))
    throw new RuleError("请等待刺客完成开局刺杀", 409);
  if (room.phase === "queenNight" && ["beginActivity", "advance", "settleTool", "closeWaiting", "cancelActivity", "finishTools"].includes(type))
    throw new RuleError("全员夜晚行动中，请在统一收屏后继续", 409);
  if (
    [
      "configure",
      "start",
      "advance",
      "terminate",
      "rematch",
      "transfer",
      "kick",
      "offline",
      "closeOffline",
      "beginActivity",
      "settleTool",
      "closeWaiting",
      "cancelActivity",
      "finishTools",
    ].includes(type)
  )
    requireRule(uid === room.host, "只有房主可以管理流程", 403);
  if (type === "updateSettings") {
    requireRule(uid === room.host, "只有房主可以管理流程", 403);
    requireRule(typeof input.visible === "boolean", "显示设置无效");
    const next = structuredClone(room);
    if (input.board !== room.board || input.capacity !== room.capacity)
      command(next, uid, {
        type: "configure",
        stage: next.stage,
        board: input.board,
        capacity: input.capacity,
      });
    if (isKnights(next.board)) next.showSkillDetails = input.visible;
    else requireRule(input.visible === false, "当前板子没有技能过程设置");
    if (input.fairyEnabled !== undefined) {
      requireRule(typeof input.fairyEnabled === "boolean", "湖中仙女设置无效");
      requireRule(next.capacity >= 7 || !input.fairyEnabled, "5、6人局不支持湖中仙女");
      if (input.fairyEnabled !== fairy.enabled(next)) {
        requireRule(next.phase !== "fairy", "请先完成或作废当前仙女查验");
        next.fairyEnabled = input.fairyEnabled;
        if (next.roles) fairy.init(next);
        if (next.phase === "lobby") {
          next.players.forEach((player) => (player.ready = false));
          stage(next, "lobby");
        }
      }
    }
    if (input.scoreEnabled !== undefined) {
      requireRule(typeof input.scoreEnabled === "boolean", "计分设置无效");
      if (input.scoreEnabled !== scoring.enabled(next)) setLobbyScoring(next, input.scoreEnabled);
    }
    if (input.badgeEnabled !== undefined) {
      requireRule(typeof input.badgeEnabled === "boolean", "徽章设置无效");
      if (input.badgeEnabled !== (next.badgeEnabled === true)) setLobbyBadges(next, input.badgeEnabled);
    }
    if (input.recordPurpose !== undefined) {
      requireRule(["normal","test"].includes(input.recordPurpose), "对局用途无效");
      if (input.recordPurpose !== (next.recordPurpose || "normal")) {
        requireRule(next.phase === "lobby", "对局用途只能在发牌前修改",409);
        next.recordPurpose = input.recordPurpose;
        next.players.forEach(player => (player.ready = false));
        stage(next,"lobby");
      }
    }
    // configure clears pending card choices on the validated copy.
    if (!next.avoidanceChoices) delete room.avoidanceChoices;
    Object.assign(room, next);
    return;
  }
  if (type === "setSkillVisibility") {
    requireRule(uid === room.host, "只有房主可以管理流程", 403);
    requireRule(isKnights(room.board), "当前板子没有技能过程设置");
    requireRule(typeof input.visible === "boolean", "显示设置无效");
    room.showSkillDetails = input.visible;
    return;
  }
  if (type === "ackFairyResult") {
    const state = fairy.result(room, uid);
    requireRule(
      state?.fairyInfo && input.revision === (state.fairyRevision || 1),
      "查验结果已变化，请重新查看",
      409,
    );
    state.fairyAcknowledged = input.revision;
    return;
  }
  if (type === "ackIdentity") {
    const state = identityState(room, uid);
    requireRule(
      state && input.revision === identityRevision(room, uid),
      "身份已变化，请重新查看",
      409,
    );
    state.identityRevision = input.revision;
    state.identityAcknowledged = input.revision;
    return;
  }
  if (type === "closeWaiting") {
    const policy = closeWaitingPolicy(room);
    requireRule(policy, "当前操作不支持结束等待");
    requireRule(input.confirm === true, "请确认结束等待的处理规则");
    const next = structuredClone(room);
    const participants = next.players.filter((p) => actionSpec(next, p.uid));
    const missing = participants.filter(
      (p) => !Object.hasOwn(next.submissions, p.uid),
    );
    if (participants.length && !missing.length) settleIfComplete(next);
    else if (policy.mode === "cancel" || !participants.length) {
      knights.cancel(next);
      next.history.push({
        kind: "toolCanceled",
        number: next.activity.number,
        text: next.phase === "quest" ? "任务已作废" : "操作已作废",
        detail: participants.length
          ? policy.description
          : "本阶段没有参与者，操作已作废。",
      });
      next.activity = null;
      next.team = [];
      stage(next, "tools");
    } else {
      for (const player of missing) {
        if (policy.mode === "pass")
          requireRule(
            actionSpec(next, player.uid).choices.includes("pass"),
            "本阶段不支持跳过",
          );
        next.submissions[player.uid] = policy.mode === "questDefault"
          ? faction(next, player.uid) === "good" ? "success" : "fail"
          : policy.mode;
      }
      next.activity.earlyClosed = true;
      settleIfComplete(next, missing.map(player => player.uid));
    }
    Object.assign(room, next);
    return;
  }
  if (type === "settleTool") {
    requireRule(
      canUseTools(room) &&
        hasActiveOperation(room) &&
        room.phase !== "offlineFinal",
      "当前没有可结算的线上操作",
    );
    // Validate settlement on a copy so a failed attempt leaves the original stage intact.
    const next = structuredClone(room);
    next.flexible = true;
    if (!next.activity) {
      next.toolSequence = (next.toolSequence || 0) + 1;
      next.activity = {
        kind: next.phase,
        number: next.toolSequence,
        threshold: next.capacity >= 7 && next.round === 4 ? 2 : 1,
      };
    }
    settleActivity(next);
    Object.assign(room, next);
    return;
  }
  if (type === "beginActivity") {
    beginActivity(room, input);
    return;
  }
  if (type === "cancelActivity") {
    requireRule(
      canUseTools(room) && hasActiveOperation(room),
      "当前没有进行中的操作",
    );
    knights.cancel(room);
    room.history.push({ kind: "toolCanceled" });
    room.flexible = true;
    room.activity = null;
    room.team = [];
    stage(room, "tools");
    return;
  }
  if (type === "finishTools") {
    requireRule(canUseTools(room), "当前没有已发牌的对局");
    // Mid-game admin changes preserve the stage for votes. A settlement form
    // opened earlier can therefore still submit a reason for the previous mode.
    if (room.adminScoreRevision && (input.funReason !== undefined || input.scoreReason !== undefined)) {
      requireRule((input.scoreReason !== undefined) === scoring.enabled(room),
        "本局计分设置已变化，请刷新后重新登记结果", 409);
    }
    const active = hasActiveOperation(room);
    requireRule(!active || input.replace === true, "请先结算或确认作废当前操作", 409);
    const next = structuredClone(room);
    // Discard an unfinished skill cycle before resolving final identity and side.
    if (active) knights.cancel(next);
    let winner, facts = null;
    if (input.scoreReason !== undefined) {
      const option = scoring.settlementOptions(next).find(item => item.id === input.scoreReason);
      requireRule(option, "计分结束原因无效，请重新选择");
      const players = next.players.map(player => ({ seat: player.seat, roleId: next.roles[player.uid], alive: next.knights?.players[player.uid].alive ?? true }));
      ({ winner, facts } = scoring.resolveSettlement(option, input, players, next.board, next.scorePolicy));
    } else if (input.funReason !== undefined) {
      const option = fun.settlementOptions(next.board, next.capacity).find(item => item.id === input.funReason);
      requireRule(option, "趣味结束原因无效");
      const players = next.players.map(player => ({ seat: player.seat, roleId: next.roles[player.uid], alive: next.knights?.players[player.uid].alive ?? true }));
      const rules = { targetModes: next.knights ? { [next.board]: "living_merlin" } : {} };
      if (option.requiresTarget) requireRule(scoring.validTarget(input.funTarget, players, next.board, rules), "请选择实际在场刺杀目标或空刀");
      winner = scoring.resolveWinner(option, input.funTarget, players, next.board, rules);
      if (next.fun) next.fun.pendingTerminal = { reason: option.id, ...(option.requiresTarget ? { target: input.funTarget } : {}) };
    } else {
      winner = manualResult(next, input);
      if (next.fun?.lastFinal && winner) {
        const terminal = fun.terminal(next, next.fun.lastFinal, ROLES, "system");
        if ((terminal.hit || terminal.emptyWin ? "evil" : "good") === winner) next.fun.pendingTerminal = next.fun.lastFinal;
      }
    }
    const registeredReason = input.scoreReason ?? input.funReason;
    if (input.reverseTarget !== undefined) {
      requireRule(scoring.isReverseBoard(next) && registeredReason === "assassination", "仅逆仆局的三绿刺杀可填写逆仆刀目标");
      requireRule(Number.isInteger(input.reverseTarget) && next.players.some(player => player.seat === input.reverseTarget), "请选择逆仆刀的实际玩家目标");
    }
    if (scoring.isReverseBoard(next) && registeredReason === "assassination") {
      // Both targets are committed together. Never reveal a hit during form entry.
      if (input.reverseTarget !== undefined) {
        const target = next.players.find(player => player.seat === input.reverseTarget);
        next.reverseStrike = { target: target.seat, hit: next.roles[target.uid] === "reverse" };
        next.convertedReverse = next.reverseStrike.hit ? target.uid : null;
      }
      // Existing clients may still complete the legacy private action first.
      requireRule(!!next.reverseStrike, "请在结束本局时填写逆仆刀目标");
    } else if (scoring.isReverseBoard(next) && registeredReason === "quest_fail") {
      next.reverseStrike = null;
      next.convertedReverse = null;
    }
    const finalFacts = facts || next.fun?.pendingTerminal;
    const assassin = next.players.find(player => next.roles[player.uid] === "assassin" && next.knights?.players[player.uid].alive !== false);
    if (facts?.board) {
      requireRule(input.funActor === undefined, "此板子按线下结果登记带刀方");
    } else if (assassin && ["assassination", "early_assassination"].includes(finalFacts?.reason)) {
      requireRule(input.funActor === undefined || input.funActor === assassin.seat, "场上有刺客，无需另选带刀人");
      finalFacts.actor = assassin.seat;
    } else if (input.funActor !== undefined) {
      requireRule(["assassination", "early_assassination"].includes(finalFacts?.reason), "仅最终盘刀可登记带刀人");
      requireRule(next.players.some(player => player.seat === input.funActor && next.knights?.players[player.uid].alive !== false), "请选择实际在场带刀人");
      requireRule(input.funActor !== finalFacts.target, "带刀人不能选择自己");
      finalFacts.actor = input.funActor;
    }
    if (active) next.history.push({ kind: "toolCanceled" });
    next.flexible = true;
    next.activity = null;
    end(next, winner, winner ? "房主已登记线下结果，战绩已归档。" : "房主已结束本局，以线下确认的胜负为准。本局不计战绩。", "manual", facts);
    Object.assign(room, next);
    return;
  }
  if (type === "kick") {
    requireRule(
      ["lobby", "ended", "terminated"].includes(room.phase),
      "仅准备阶段或对局结束后可以移出玩家",
      409,
    );
    requireRule(input.confirm === true, "请确认移出玩家");
    const target = room.players.find((player) => player.seat === input.seat);
    requireRule(
      target && input.targetId === managementId(room, target),
      "该座位玩家已变化，请刷新后重新选择",
      409,
    );
    requireRule(target.uid !== room.host, "不能移出房主，请先移交房主");
    room.removedPlayers = [
      ...new Set([...(room.removedPlayers || []), target.uid]),
    ];
    room.players = room.players.filter((player) => player.uid !== target.uid);
    if (room.avoidanceChoices) delete room.avoidanceChoices[target.uid];
    // Revoke stale submissions and management confirmations without changing the result.
    stage(room, room.phase);
    return;
  }
  if (type === "stand") {
    requireRule(room.phase === "lobby", "对局中不可站起");
    requireRule(p.seat !== null, "你已在围观");
    room.players = room.players.filter((player) => player.uid !== uid);
    p.seat = null;
    p.ready = false;
    if (room.avoidanceChoices) delete room.avoidanceChoices[uid];
    (room.spectators ||= []).push(p);
    return;
  }
  if (type === "leave") {
    requireRule(room.phase === "lobby" || (p.seat === null && uid !== room.host), "对局中不可离开座位，请联系房主终止");
    room.players = room.players.filter((p) => p.uid !== uid);
    room.spectators = (room.spectators || []).filter((p) => p.uid !== uid);
    if (room.avoidanceChoices) delete room.avoidanceChoices[uid];
    return;
  }
  if (type === "transfer") {
    const target = room.players.find((p) => p.seat === input.seat);
    requireRule(target, "目标座位无人");
    requireRule(target.uid !== uid, "不能转交给自己");
    room.host = target.uid;
    return;
  }
  if (type === "seat") {
    requireRule(room.phase === "lobby", "对局中不可换座");
    requireRule(
      Number.isInteger(input.seat) &&
        input.seat >= 1 &&
        input.seat <= room.capacity,
      "座位无效",
    );
    requireRule(
      !room.players.some(
        (other) => other.seat === input.seat && other.uid !== uid,
      ),
      "座位已被占用",
      409,
    );
    if (p.seat === input.seat) return;
    if (p.seat === null) {
      room.spectators = room.spectators.filter((player) => player.uid !== uid);
      room.players.push(p);
    }
    p.seat = input.seat;
    p.tableActivityAt = Date.now();
    p.ready = false;
    return;
  }
  if (type === "avoidance") {
    requireRule(p.seat !== null, "请先入座再使用本局用卡");
    const deck = roleDeck(room.board, room.capacity);
    if (input.faction !== undefined) {
      requireRule(input.role === undefined && input.allocations === undefined, "阵营卡和回避卡请选择一种");
      requireRule(deck.some(role => ROLES[role][1] === input.faction), "请选择本局初始牌中的阵营");
    } else if (input.allocations !== undefined) {
      const plan = input.allocations;
      requireRule(input.role === undefined && plan && typeof plan === "object" && !Array.isArray(plan), "回避卡选择无效");
      const entries = Object.entries(plan);
      requireRule(entries.length > 0 && entries.length <= deck.length, "请选择想回避的角色");
      for (const [role, count] of entries) {
        const copies = deck.filter(id => id === role).length;
        requireRule(copies > 0, "请选择本局初始牌中的角色");
        requireRule(Number.isSafeInteger(count) && count >= 1 && count <= avoidance.roleLimit(role, copies).maxCards, "该角色的回避卡张数无效");
      }
    } else {
      requireRule(input.role === null || deck.includes(input.role), "请选择本局初始牌中的角色");
    }
    room.avoidanceChoices ||= {};
    if (input.role === null) delete room.avoidanceChoices[uid];
    else if (input.allocations) room.avoidanceChoices[uid] = { allocations: { ...input.allocations } };
    else room.avoidanceChoices[uid] = input.faction ? { faction: input.faction } : input.role;
    return;
  }
  if (type === "ready") {
    requireRule(p.seat !== null, "请先入座再准备");
    requireRule(room.phase === "lobby", "当前不能准备");
    requireRule(typeof input.ready === "boolean", "准备状态无效");
    if (p.ready === input.ready) return;
    p.ready = input.ready;
    p.tableActivityAt = Date.now();
    return;
  }
  if (type === "configure") {
    requireRule(room.phase === "lobby", "只能在准备阶段修改板子");
    board(input.board, input.capacity);
    requireRule(
      room.players.every((p) => p.seat <= input.capacity),
      "请先让超出新人数的玩家换座或离开",
    );
    if (room.capacity !== input.capacity) {
      room.fairyEnabled = input.capacity >= 8;
    }
    if (room.board !== input.board || room.capacity !== input.capacity)
      room.scoreEnabled = false;
    if (input.board === "queens" && input.capacity === 12) room.queensVoteRules = true;
    else delete room.queensVoteRules;
    room.board = input.board;
    room.capacity = input.capacity;
    delete room.avoidanceChoices;
    room.players.forEach((p) => (p.ready = false));
    stage(room, "lobby");
    return;
  }
  if (type === "start") {
    requireRule(room.phase === "lobby", "对局已经开始");
    requireRule(
      input.flexible === undefined || typeof input.flexible === "boolean",
      "流程设置无效",
    );
    start(room, input.flexible === true);
    return;
  }
  if (type === "rematch") {
    requireRule(
      ["ended", "terminated"].includes(room.phase),
      "只能在结束后重开",
    );
    // clearGame removes the deal and settlement times. Retain them only on
    // the memberships that played, never on a seat or a reusable room code.
    for (const player of room.players) {
      player.ready = false;
      player.lastPlayedAt = Math.max(player.lastPlayedAt || 0, room.startedAt || 0);
      player.tableActivityAt = room.matchRecord?.endedAt || player.lastPlayedAt;
    }
    clearGame(room);
    stage(room, "lobby");
    return;
  }
  if (type === "terminate") {
    requireRule(
      !["lobby", "ended", "terminated"].includes(room.phase),
      "没有进行中的对局",
    );
    if (room.phase === "queenNight") queens.finishNight(room);
    room.result = { winner: null, reason: "房主终止了对局，本局不判胜负" };
    stage(room, "terminated");
    return;
  }
  if (type === "offline") {
    requireRule(
      room.board === "shadow-assist" &&
        !["lobby", "ended", "terminated", "offlineFinal"].includes(room.phase),
      "当前不能转入线下结算",
    );
    stage(room, "offlineFinal");
    return;
  }
  if (type === "closeOffline") {
    requireRule(room.phase === "offlineFinal", "当前不是线下结算阶段");
    if (room.flexible || input.keepPlaying === true) {
      room.flexible = true;
      room.history.push({ kind: "toolOffline", number: room.activity?.number });
      room.activity = null;
      stage(room, "tools");
      return;
    }
    const winner = manualResult(room, input);
    room.history.push({ kind: "toolOffline" });
    end(
      room,
      winner,
      winner ? "房主已登记线下胜负，战绩已归档。" : offlineAssassination(room)
        ? "莫德雷德线下刺梅林已结算，以线下胜负为准。"
        : "线下特殊结算已完成。小程序未判定最终胜方。",
      "manual",
    );
    return;
  }
  if (type === "propose") {
    requireRule(
      room.phase === "proposal" && p.seat === room.leader,
      "只有当前队长可组队",
      403,
    );
    requireRule(
      Array.isArray(input.team) &&
        input.team.length === TEAMS[room.capacity][room.round - 1] &&
        new Set(input.team).size === input.team.length &&
        input.team.every((s) => room.players.some((p) => p.seat === s)),
      "队伍人数或座位不合法",
    );
    room.team = [...input.team].sort((a, b) => a - b);
    room.proposalSubmitted = true;
    return;
  }
  if (type === "submit") {
    const spec = actionSpec(room, uid);
    requireRule(spec, "当前阶段没有秘密操作");
    requireRule(
      !Object.hasOwn(room.submissions, uid),
      "你已提交，不可修改",
      409,
    );
    requireRule(
      spec.kind === "target"
        ? spec.targets.some((t) => t.seat === input.value)
        : spec.choices.includes(input.value),
      "该操作或目标不合法",
    );
    if (input.voteSkill !== undefined)
      requireRule(spec.voteSkills?.some(option => option.value === input.voteSkill), "本次投票技能或目标不合法");
    if (room.phase === "crown") {
      if (camlann.submitOpening(room, uid, input)) stage(room, "tools");
      return;
    }
    if (room.phase === "openingStrike") {
      room.queens.openingTarget = input.value;
      stage(room, "tools");
      return;
    }
    // Last submission and settlement commit together, including any hunter interruption.
    const next = room.flexible && room.activity ? structuredClone(room) : room;
    if (input.voteSkill !== undefined)
      (next.activity.voteSkills ||= {})[room.roles[uid]] = input.voteSkill;
    next.submissions[uid] = input.value;
    settleIfComplete(next);
    Object.assign(room, next);
    return;
  }
  requireRule(type === "advance", "未知操作");
  if (room.flexible) {
    settleActivity(room);
    return;
  }
  if (
    [
      "identity",
      "teamVote",
      "quest",
      "assassination",
      "reverseStrike",
    ].includes(room.phase)
  ) {
    requireRule(
      room.players.every((p) => Object.hasOwn(room.submissions, p.uid)),
      "阶段尚未完成，请所有玩家在各自手机确认后再试",
      409,
    );
  }
  switch (room.phase) {
    case "identity":
      stage(room, "proposal");
      break;
    case "proposal":
      requireRule(room.proposalSubmitted, "请等待队长提交队伍");
      stage(room, "teamVote");
      break;
    case "teamVote": {
      const votes = room.players.map((p) => ({
        seat: p.seat,
        approve: room.submissions[p.uid] === "approve",
      }));
      const approved =
        votes.filter((v) => v.approve).length > room.capacity / 2;
      recordVote(room, {
        kind: "team",
        round: room.round,
        leader: room.leader,
        team: [...room.team],
        approved,
        votes,
      });
      room.teamApproved = approved;
      if (!approved) room.rejects++;
      else room.rejects = 0;
      if (room.rejects === 5) {
        if (room.board === "shadow-assist") stage(room, "offlineFinal");
        else end(room, "evil", "连续五次组队被否决，坏人获胜", "system", { reason: "five_rejections" });
      } else stage(room, "teamResult");
      break;
    }
    case "teamResult":
      if (room.teamApproved) stage(room, "quest");
      else {
        room.leader = (room.leader % room.capacity) + 1;
        room.team = [];
        room.proposalSubmitted = false;
        stage(room, "proposal");
      }
      break;
    case "quest": {
      const fails = room.players.filter(
        (p) => room.team.includes(p.seat) && room.submissions[p.uid] === "fail",
      ).length;
      const threshold = room.capacity >= 7 && room.round === 4 ? 2 : 1;
      const result = {
        round: room.round,
        team: [...room.team],
        fails,
        success: fails < threshold,
        threshold,
      };
      room.quests.push(result);
      room.history.push({ kind: "quest", ...result });
      fun.recordQuest(room, result, faction);
      if (room.quests.filter((q) => !q.success).length === 3) {
        if (room.board === "shadow-assist") stage(room, "offlineFinal");
        else end(room, "evil", "三次任务失败，坏人获胜", "system", { reason: "quest_fail" });
      } else stage(room, "questResult");
      break;
    }
    case "questResult":
      if (room.quests.filter((q) => q.success).length === 3)
        stage(
          room,
          Object.values(room.roles).includes("reverse")
            ? "reverseStrike"
            : room.board === "shadow-assist" || offlineAssassination(room)
              ? "offlineFinal"
              : "assassination",
        );
      else {
        room.round++;
        room.leader = (room.leader % room.capacity) + 1;
        room.team = [];
        room.proposalSubmitted = false;
        stage(room, "proposal");
      }
      break;
    case "reverseStrike": {
      const assassin = room.players.find(
        (p) => room.roles[p.uid] === "assassin",
      );
      const target = room.players.find(
        (p) => p.seat === room.submissions[assassin.uid],
      );
      room.reverseStrike = { target: target.seat, hit: room.roles[target.uid] === "reverse" };
      if (room.roles[target.uid] === "reverse")
        room.convertedReverse = target.uid;
      // Do not publish target, hit, role or faction changes to the host/public view.
      stage(room, "assassination");
      break;
    }
    case "assassination": {
      const assassin = room.players.find(
        (p) => room.roles[p.uid] === "assassin",
      );
      const target = room.players.find(
        (p) => p.seat === room.submissions[assassin.uid],
      );
      const hit = room.roles[target.uid] === "merlin";
      room.history.push({ kind: "assassination", target: target.seat, hit });
      end(
        room,
        hit ? "evil" : "good",
        hit ? "刺杀命中梅林，坏人获胜" : "刺杀未命中梅林，好人获胜",
        "system", { reason: "assassination", target: target.seat },
      );
      break;
    }
    default:
      throw new RuleError("当前阶段不可推进");
  }
}
module.exports = {
  BOARDS,
  COUNTS,
  TEAMS,
  RuleError,
  newRoom,
  enter,
  command,
  restartPlaytest,
  publicView,
  invitationView,
  roomSummary,
  roomActivity,
  setLobbyScoring,
  setLobbyBadges,
  privateView,
  expireQueenNight,
  actionSpec,
  roleIds: Object.keys(ROLES),
  roleName: (role) => ROLES[role]?.[0] || null,
  avoidanceOptions(room) {
    const deck = roleDeck(room.board, room.capacity);
    return [...new Set(deck)].map(id => {
      const count = deck.filter(role => role === id).length;
      return { id, name: ROLES[id][0], faction: ROLES[id][1], count, ...avoidance.roleLimit(id, count) };
    });
  },
};
