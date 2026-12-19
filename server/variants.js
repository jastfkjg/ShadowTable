"use strict";
// Variant metadata and anonymous quest aggregation. No player information here.
const roles = {
  arthur: ["亚瑟", "good"],
  informant: ["细作", "evil"],
  wayfarer: ["行者", "third"],
  blueWarlock: ["蓝术士", "good"],
  redWarlock: ["红术士", "evil"],
  gawain: ["高文", "good"],
  trickster: ["捣蛋鬼", "good"],
  blueThief: ["蓝盗贼", "third"],
  redThief: ["红盗贼", "third"],
  gareth: ["蓝刀客·加雷斯", "good"],
  gaheris: ["蓝刀客·加赫雷斯", "good"],
  blueLancelot: ["蓝兰斯洛特", "good"],
  redLancelot: ["红兰斯洛特", "evil"],
  blueQueen: ["蓝王后·桂妮薇儿", "good"],
  redQueen: ["红王后·桂妮薇儿", "evil"],
  redSwordsman: ["红刀客·奥伯伦", "evil"],
  blueAwakened: ["觉醒蓝刀客", "good"],
  redAwakened: ["觉醒红刀客", "evil"],
  blueKnight: ["蓝骑士", "good"],
  redKnight: ["红骑士", "evil"],
  blueHunter: ["蓝猎人", "good"],
  redHunter: ["红猎人", "evil"],
  blueGuard: ["蓝守卫", "good"],
  gargoyle: ["石像鬼", "evil"],
  paladin: ["圣骑士", "good"],
  magician: ["魔术师", "good"],
  prophet: ["月下先知", "good"],
  witch: ["女巫", "evil"],
};
const decks = {
  camlann: [
    "arthur", "merlin", "servant", "servant", "servant",
    "mordred", "informant", "assassin", "wayfarer",
  ],
  queens: [
    "merlin", "percival", "blueLancelot", "blueQueen", "servant", "servant",
    "redQueen", "morgana", "assassin", "redLancelot",
  ],
  chaos: [
    "merlin",
    "percival",
    "servant",
    "blueWarlock",
    "gawain",
    "trickster",
    "mordred",
    "morgana",
    "redWarlock",
    "oberon",
    "blueThief",
    "redThief",
  ],
  knights: [
    "merlin",
    "percival",
    "servant",
    "servant",
    "gareth",
    "gaheris",
    "blueLancelot",
    "redSwordsman",
    "redLancelot",
    "assassin",
    "mordred",
    "morgana",
  ],
  // 十二骑士 10 人局：A 牌去掉红蓝兰斯洛特（6 蓝 4 红共 10 张），
  // B 牌堆由 knights 逻辑按 10 人局分段配比组成，其余技能规则与 12 人局一致。
  "knights-10": [
    "merlin",
    "percival",
    "servant",
    "servant",
    "gareth",
    "gaheris",
    "redSwordsman",
    "assassin",
    "mordred",
    "morgana",
  ],
  // 十二骑士 11 人局：A 牌去掉红兰斯洛特（7 蓝 4 红共 11 张），
  // 蓝兰斯洛特被梅林视为坏人；其余规则与 12 人局一致。
  "knights-11": [
    "merlin",
    "percival",
    "servant",
    "servant",
    "gareth",
    "gaheris",
    "blueLancelot",
    "redSwordsman",
    "assassin",
    "mordred",
    "morgana",
  ],
};
// 13 人局仅在 12 人局 A 牌基础上增加一名忠臣，B 牌及技能规则不变。
decks["knights-13"] = [...decks.knights, "servant"];
function chaosQuest(values, threshold) {
  const counts = Object.fromEntries(
    ["success", "fail", "thiefFail", "magic"].map((k) => [
      k,
      values.filter((v) => v === k).length,
    ]),
  );
  const fails = counts.fail + counts.thiefFail;
  let success = fails < threshold;
  if (counts.thiefFail && threshold === 1) success = false;
  else if (counts.magic % 2) success = !success;
  return { fails, success, counts };
}
module.exports = { roles, decks, chaosQuest };
