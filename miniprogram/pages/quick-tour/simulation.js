// The practice table is local to this subpackage. Only the replay contains individual quest plays.
const historyView = require("../../public-history");
const { playerActionCard, presentIdentityInformation, presentIdentityReview } = require("../../room-sheet-presentation");
const { forResult } = require("../table/quest-reveal");

const seats = ["小鹿", "阿哲", "你", "小满", "北辰", "阿梨"].map((name, i) => ({
  name, seat: i + 1, mine: i === 2, host: i === 0, ready: i !== 2,
  avatarInitial: name[0], avatarUrl: "/pages/quick-tour/assets/geometric-0" + [6, 2, 5, 9, 8, 7][i] + ".jpg",
}));

function identity(practice) {
  const secret = practice
    ? { role: "莫甘娜", faction: "坏人阵营", information: "你的坏人同伴：5号（刺客）" }
    : { role: "梅林", faction: "好人阵营", information: "你看见的举手座位：2、5号" };
  return { ...secret, portrait: practice ? "/assets/roles/morgana.png" : "/assets/roles/merlin.png",
    info: presentIdentityInformation(secret, seats), review: presentIdentityReview(secret, seats) };
}

function ballot(team, supporters) {
  return { kind: "toolVote", round: 1, team, approved: supporters.length > seats.length / 2,
    votes: seats.map(({ seat }) => ({ seat, approve: supporters.includes(seat) })) };
}

function quest(round, team, fails) {
  return { kind: "toolQuest", round, team, fails, threshold: 1, success: fails === 0 };
}

function events(vote, card, ending, mission = false) {
  if (!vote) return card ? [quest(1, [3, 5], Number(card === "fail"))] : [];
  const first = ballot([3, 5], vote === "approve" ? [1, 2, 3, 5] : [1, 2, 5]);
  const list = [first];
  if (!first.approved && (card || mission)) list.push(ballot([1, 3], [1, 3, 4, 6]));
  if (card) list.push(quest(1, list[list.length - 1].team, Number(first.approved)));
  if (ending) list.push(
    quest(2, first.approved ? [1, 3, 4] : [1, 2, 4], Number(!first.approved)),
    quest(3, [1, 3, 4, 6], 0), quest(4, [1, 2, 4], 1), quest(5, [1, 3, 4, 6], 0)
  );
  return list;
}

function record(source, key) {
  const resultTone = source.success || source.approved ? "success" : "failure";
  if (source.kind === "toolVote") return { ...historyView.voteRecord(source, key), category: "vote", resultTone };
  return { key, category: "quest", resultTone, questResult: resultTone, text: source.success ? "任务成功" : "任务失败",
    teamLabel: source.team.join("、") + " 号", cards: [
      { label: "成功", tone: "success", count: source.team.length - source.fails }, { label: "失败", tone: "failure", count: source.fails },
    ] };
}

function table(scene, { vote, card, game }) {
  const voting = scene === "vote" || scene === "waiting";
  const mission = scene === "mission";
  const ending = scene === "ending";
  const flipping = scene === "flip";
  const team = voting ? [3, 5] : mission ? (vote === "reject" ? [1, 3] : [3, 5]) : [];
  const progress = { completed: voting ? (scene === "waiting" ? 4 : 3) : 0, total: voting ? 6 : mission ? 2 : 0 };
  const sources = events(scene === "waiting" ? "" : vote, card, ending, mission);
  const room = {
    game, code: "practice", flexible: true, capacity: 6, board: "classic", team, history: sources,
    phase: scene === "ready" ? "lobby" : voting ? "teamVote" : mission ? "quest" : ending ? "ended" : "tools",
    me: { seat: 3, submitted: scene === "waiting" }, needsSubmission: mission || scene === "vote",
    operationProgress: progress, result: ending ? { winner: "good" } : null,
  };
  const records = sources.map(record);
  const latestResult = records[records.length - 1] || null;
  // During the short reveal, do not spoil the result via the history dock or quest track.
  const history = flipping ? records.slice(0, -1) : records;
  return {
    room, history, latestResult, historyLatest: history[history.length - 1] || null,
    questTickets: forResult(room, latestResult), playerActionCard: playerActionCard(room),
    ...historyView.questProgress(room, history.filter(item => item.questResult)),
    operationProgressSegments: Array.from({ length: progress.total }, (_, index) => ({ index, completed: index < progress.completed })),
    teamText: team.join("、"), seats: seats.map(p => ({ ...p, inTeam: team.includes(p.seat) })),
  };
}

function replay(vote, endedAt) {
  const roles = ["亚瑟的忠臣", "莫甘娜", "梅林", "派西维尔", "刺客", "亚瑟的忠臣"];
  const players = seats.map(({ seat, name }, i) => ({
    seat, name, alive: true, role: roles[i], faction: seat === 2 || seat === 5 ? "evil" : "good",
  }));
  const rounds = events(vote, "success", true).map((event, index) => {
    const id = "practice-" + index;
    if (event.kind === "toolVote") return { ...event, id, kind: "vote" };
    const cards = event.team.map(seat => {
      const actor = players[seat - 1];
      return { actor, value: event.fails && actor.faction === "evil" ? "fail" : "success" };
    });
    return { ...event, id, kind: "quest", cards };
  });
  return { board: "classic", boardName: "快速体验 · 经典基础", capacity: 6, endedAt, status: "complete", winner: "good",
    self: { ...players[2], outcome: "win", score: { status: "disabled" } }, initialPlayers: players, finalPlayers: players,
    events: rounds, final: { reason: "assassination", actor: players[4], target: players[0], targetSeat: 1, hit: false } };
}

module.exports = { identity, table, replay };
