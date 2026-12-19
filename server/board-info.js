"use strict";
// 板子详情说明内容（只读，供「配置说明」弹窗中的详情入口展示）。
// 规则依据 docs/rules.md，多人数板的正文按公开角色配置与任务人数生成。
// 仅承载规则说明，不参与任何裁决或结算逻辑。
// schema：{ summary, sections: [{ title, kind: "lines"|"blocks"|"roles", items }] }
//   lines/blocks 的 items 为字符串；roles 的 items 为 { name, meta, text }。
const { abilities } = require("./lances-and-queens");
const { abilities: camlann } = require("./camlann");
module.exports = {
  camlann: {
    summary: "9 人，5 蓝 3 红 1 行者。双王同时行动，行者可标记同车玩家并秘密改票。",
    sections: [
      { title: "身份构成", kind: "lines", items: [] },
      { title: "初始视野", kind: "lines", items: [
        "梅林看见莫德雷德、刺客、行者三个座号，无法区分身份。细作不在其中。",
        "蓝方和行者看到两位王的座号，不标明谁是亚瑟。所有红方知道亚瑟、莫德雷德各自的座号。",
        "莫德雷德另知刺客和细作各是谁。细作另知一名随机蓝方的座号（不含亚瑟），不会得知具体身份。刺客没有额外视野。",
      ] },
      { title: "角色技能", kind: "roles", items: [
        { name: "亚瑟", meta: "蓝方", type: "开局查验", text: camlann.arthur },
        { name: "梅林", meta: "蓝方", type: "初始视野", text: camlann.merlin },
        { name: "忠臣", meta: "蓝方", type: "无技能", text: camlann.servant },
        { name: "莫德雷德", meta: "红方", type: "伪装", text: camlann.mordred },
        { name: "细作", meta: "红方", type: "潜伏", text: camlann.informant },
        { name: "刺客", meta: "红方", type: "压制与刺杀", text: camlann.assassin },
        { name: "行者", meta: "第三方", type: "标记与代投", text: camlann.wayfarer },
      ] },
      { title: "双王行动", kind: "lines", items: [
        "发牌后两王同时操作。莫德雷德选择无技能，亚瑟二选一。两人提交后进入讨论，亚瑟可在「我的身份」查看结果。",
        "威严按环形座次取最近距离，首尾相邻。莫德雷德、刺客和行者均算非蓝方。例如 5 号查到距离 2，则 3 号和 7 号至少有一位非蓝方。",
        "仁慈选三个不同的座号，得知其中的红方人数。只统计莫德雷德和刺客。细作在两种查验中都视作蓝方。",
      ] },
      { title: "出牌限制", kind: "lines", items: [
        "所有阵营均可出成功或失败。仅当刺客与行者同车时，行者必须出失败。",
      ] },
      { title: "标记与代投", kind: "lines", items: [
        "行者上车亲自投失败后，除亚瑟、莫德雷德和自己外的同车人都被标记，标记可累积。任务本身不必失败。",
        "行者在车下可从「我的身份」预选已标记玩家及成功或失败，收齐任务票前可以修改或撤回。目标没上车或行者也上车时保留预选。第五车禁用。",
        "每局限一次。目标照常出牌，以行者的票替换其原票。若刺客也在车上，代投失效，仍消耗次数。结算只公布票数，复盘不公开个人出牌。",
      ] },
      { title: "目标与胜负", kind: "lines", items: [
        "行者优先独赢。第四车行者在车上，且前四车依次为红、蓝、红、蓝，或第五车完成时行者在车上，均立即结束对局。",
        "其他情况下，三红车直接判红方胜。三蓝车后进入刺杀，刺客命中梅林则红方胜，未命中则蓝方胜。",
      ] },
    ],
  },
  queens: {
    summary: "刺客开局选人，兰斯与蓝王后在组队投票时行动。",
    sections: [
      { title: "身份构成", kind: "lines", items: [] },
      { title: "初始视野", kind: "lines", items: [
        "梅林看见莫甘娜、刺客、红兰斯洛特的座位，无法分辨具体身份。",
        "莫甘娜知道刺客、红兰斯洛特和红王后各自的座位与身份。刺客、红兰斯洛特和红王后各自只认出莫甘娜。红王后额外得知一名随机蓝方玩家的座号。",
        "派西维尔须等开局刺杀完成，再到「我的身份」查看梅林与莫甘娜的座位，无法区分两人。蓝兰斯、蓝王后和忠臣均无开局视野。",
      ] },
      { title: "角色技能", kind: "roles", items: [
        { name: "刺客", meta: "红方", type: "开局刺杀", text: abilities.assassin },
        { name: "蓝兰斯洛特", meta: "蓝方", type: "投票反转", text: abilities.blueLancelot },
        { name: "红兰斯洛特", meta: "红方", type: "邻座反转", text: abilities.redLancelot },
        { name: "蓝王后·桂妮薇儿", meta: "蓝方", type: "观察与封锁", text: abilities.blueQueen },
        { name: "红王后·桂妮薇儿", meta: "红方", type: "开局情报", text: abilities.redQueen },
      ] },
      { title: "开局刺杀", kind: "lines", items: [
        "发牌后，刺客秘密选择一个其他座位。刺中派西维尔，其视野延迟到首个任务结算后开放。刺中蓝王后，其主动封锁和投票后情报均暂停到首个任务结算，期间的情报不会补发。刺中其他角色无额外效果。",
        "首个任务成功或失败都能解除限制。组队投票遭否决、任务作废时继续等待。",
      ] },
      { title: "组队投票", kind: "lines", items: [
        "两名兰斯与蓝王后各有一次主动技能。投票时选择是否使用，与自己的选票一起确认。首尾座位相邻，提前截止产生的弃权票保持弃权。",
        "蓝王后封锁时，两名兰斯本次已提交的技能均消耗次数。公开结果只展示结算后的票型，赞成票严格过半才通过。",
      ] },
      { title: "出牌限制", kind: "lines", items: ["红兰斯上车必须出失败。其他红方均可出成功或失败，蓝方只能出成功。两名兰斯的阵营固定。"] },
      { title: "目标与胜负", kind: "lines", items: ["三次任务失败或连续五次否决，红方胜。三次任务成功后，刺客另行刺梅林，命中则红方胜，未命中则蓝方胜。"] },
    ],
  },
  legacyQueens: {
    summary: "12 人，7 好 5 坏。两位王后各有一次私密查验机会。",
    sections: [
      { title: "身份构成", kind: "lines", items: ["蓝方为梅林、派西维尔、蓝王后、蓝兰斯和三名忠臣。红方为莫甘娜、刺客、红兰斯、红王后和奥伯伦。"] },
      { title: "初始视野", kind: "lines", items: [
        "梅林看见莫甘娜、刺客、奥伯伦、初始红兰斯洛特的座位，无法分辨身份。派西维尔看见梅林和莫甘娜的座位，无法分辨身份。",
        "莫甘娜知道刺客、奥伯伦、初始红兰斯洛特各自的身份与座位。刺客只认识莫甘娜。",
        "两位王后、两名兰斯、奥伯伦和忠臣都没有初始视野。红王后不被任何人看见。",
      ] },
      { title: "王后查验", kind: "roles", items: [
        { name: "蓝王后·桂妮薇儿", meta: "蓝方", type: "主动 · 寻人", text: require("./queens").abilities.blueQueen },
        { name: "红王后·桂妮薇儿", meta: "红方", type: "主动 · 查验", text: require("./queens").abilities.redQueen },
      ] },
      { title: "兰斯阵营转换", kind: "lines", items: [
        "房主按线下进度抽转换牌。牌堆含两张转换、五张不转换。转换时两名兰斯交换阵营，保留初始身份与座位。",
        "实际转换或任务成功时，全员有30秒选择并确认，随后有10秒私看回执，到时统一收屏。即使对应王后已用过技能，大家仍走相同流程。",
        "跳过或超时保留次数。每位王后每局可查一次，结果可在「我的身份」回看。",
      ] },
      { title: "出牌限制", kind: "lines", items: [
        "当前红方兰斯必须投失败，其余坏人可投成功或失败。好人只能投成功。绿车指按本次失败票门槛结算为成功的任务。",
      ] },
      { title: "目标与胜负", kind: "lines", items: [
        "三次任务失败或连续五次否决，坏人胜。三次任务成功后由刺客刺梅林，命中坏人胜，否则好人胜。兰斯随结束时的当前阵营判定胜负。",
      ] },
    ],
  },
  lancelot: {
    summary: "红蓝兰斯洛特配置，支持 11 / 12 人；12 人比 11 人增加一名奥伯伦。",
    sections: [
      {
        title: "阵容",
        kind: "blocks",
        items: [
          "11 人：7 蓝——梅林、派西维尔、忠臣×4、蓝兰斯洛特；4 红——莫德雷德、莫甘娜、刺客、红兰斯洛特。",
          "12 人：7 蓝——梅林、派西维尔、忠臣×4、蓝兰斯洛特；5 红——莫德雷德、莫甘娜、刺客、奥伯伦、红兰斯洛特。",
        ],
      },
      {
        title: "初始视野",
        kind: "lines",
        items: [
          "梅林看见莫甘娜、刺客、红兰斯洛特及 12 人局的奥伯伦，看不到莫德雷德和蓝兰斯洛特；派西维尔看到梅林与莫甘娜，但无法区分身份。",
          "红蓝兰斯洛特均没有初始视野；红兰斯洛特和奥伯伦均不与其他坏人互认。莫德雷德、莫甘娜、刺客互见同伴座位与具体角色。",
        ],
      },
      {
        title: "兰斯阵营转换",
        kind: "lines",
        items: [
          "转换牌 2 张转换 / 5 张不转换，混洗后由房主按需发起身份转换，每次消耗一张，牌堆耗尽后不能继续抽取。",
          "抽到转换时，红蓝兰斯洛特立即互换阵营；角色和初始视野保持不变，各自私密查看当前阵营。当前好人阵营的兰斯只能投成功，当前坏人阵营的兰斯必须投失败。其他坏人可成功或失败。",
          "三次任务失败或连续五次否决：坏人胜。三次任务成功后由刺客刀梅林，命中坏人胜，否则好人胜；个人胜负按当前阵营结算。",
        ],
      },
      {
        title: "组队与任务",
        kind: "lines",
        items: [
          "11 / 12 人任务人数均为 3 / 4 / 5 / 6 / 6，第 4 轮需两张失败。",
          "组队表决严格过半才通过，平票视为否决；连续 5 次否决坏人胜。",
        ],
      },
    ],
  },
  classic: {
    summary: "基础阿瓦隆：组队、表决、任务，最终在线下刺梅林。",
    sections: [
      {
        title: "目标与胜负",
        kind: "lines",
        items: [
          "三次任务失败：坏人胜。",
          "三次任务成功：进入最终行刺；刺客在线下指认梅林，命中坏人胜，未命中好人胜。",
        ],
      },
      {
        title: "组队与任务",
        kind: "lines",
        items: [
          "组队表决严格过半才通过，平票视为否决；连续 5 次否决坏人胜。",
          "任务只能由队员出牌；好人必须投成功，坏人可投成功或失败。",
        ],
      },
      {
        title: "初始视野",
        kind: "lines",
        items: [
          "梅林看见所有坏人，但看不到莫德雷德；派西维尔看到梅林与莫甘娜的座位，不区分身份。",
          "普通坏人只看到非奥伯伦的同阵营伙伴的座位；奥伯伦与其他坏人互不认识。",
          "9 人逆仆：逆仆只能投成功，能看到刺客的确切座位，其他坏人看不到逆仆。",
        ],
      },
    ],
  },
  "classic-court": {
    summary: "经典阿瓦隆的 9 / 10 / 12 人配置，9 人无逆仆。",
    sections: [
      {
        title: "阵容与目标",
        kind: "blocks",
        items: [
          "9 人：6 好 3 坏——梅林、派西维尔、忠臣×4、莫德雷德、莫甘娜、刺客；将 9 人逆仆配置中的逆仆替换为忠臣。",
          "10 人：6 好 4 坏——梅林、派西维尔、忠臣×4、莫德雷德、莫甘娜、刺客、奥伯伦。",
          "12 人：在 10 人基础上增加忠臣与奥伯伦，即 7 好 5 坏、两名奥伯伦。",
        ],
      },
      {
        title: "目标与胜负",
        kind: "lines",
        items: [
          "三次任务失败：坏人胜。",
          "三次任务成功：刺客在线下指认梅林，命中坏人胜，未命中好人胜。",
        ],
      },
      {
        title: "组队与任务",
        kind: "lines",
        items: [
          "9 / 10 人任务人数为 3 / 4 / 4 / 5 / 5，第 4 轮需两张失败。",
          "12 人任务人数为 3 / 4 / 5 / 6 / 6，第 4 轮需两张失败。",
          "组队表决严格过半才通过，平票视为否决；连续 5 次否决坏人胜。",
        ],
      },
      {
        title: "初始视野",
        kind: "lines",
        items: [
          "梅林看见所有坏人，但看不到莫德雷德；派西维尔看到梅林与莫甘娜的座位，不区分身份。",
          "奥伯伦彼此以及与其他坏人不互认；其他坏人只看见非奥伯伦的同阵营座位。",
        ],
      },
    ],
  },
  "classic-11": {
    summary: "经典阿瓦隆的 11 人逆仆配置。",
    sections: [
      {
        title: "阵容与逆仆",
        kind: "blocks",
        items: [
          "10 人完整配置增加 1 名逆仆，初始 7 好 4 坏。",
          "逆仆能看到刺客的确切座位，其他坏人看不到逆仆；逆仆只能投成功。",
        ],
      },
      {
        title: "目标与胜负",
        kind: "lines",
        items: [
          "三次任务失败：坏人胜，逆仆随好人阵营失败。",
          "三次任务成功：先指认逆仆（命中则逆仆转阵营随坏人胜，未中保留原阵营），无论命中与否都再刺梅林；两次决策在线下讨论后，由房主在结束本局中依次录入两刀目标，确认后统一结算，其他玩家无需确认。",
          "逆仆刀目标由房主录入，目标与命中结果不向其他玩家公开。",
        ],
      },
      {
        title: "组队与任务",
        kind: "lines",
        items: [
          "任务人数 3 / 4 / 5 / 6 / 6，第 4 轮需两张失败。",
          "组队表决严格过半才通过，平票视为否决；连续 5 次否决坏人胜。",
        ],
      },
    ],
  },
  "shadow-assist": {
    summary: "影中执刃辅助模式：软件承担组队与任务，特殊规则在线下完成。",
    sections: [
      {
        title: "身份构成",
        kind: "blocks",
        items: [
          "12 人：7 蓝——梅林、派西维尔、忠臣×4、蓝内奸；5 红——莫德雷德、莫甘娜、刺客、奥伯伦、红内奸。",
        ],
      },
      {
        title: "线上线下分工",
        kind: "lines",
        items: [
          "线上部分：随机首队长、座位顺时针轮换、组队表决与任务。",
          "初始视野在私密身份卡查看；内奸挡刀、猜角色与起刀等特殊规则在线下完成。",
          "三次任务成功、三次任务失败或连续 5 次组队否决后，在线下按内奸与阵营规则判定最终胜负。",
        ],
      },
      {
        title: "出牌限制",
        kind: "lines",
        items: [
          "蓝方只能投成功；奥伯伦与红内奸必须失败；其余红方可选成功或失败。",
          "组队表决严格过半通过，平票视为否决；组队票按座位公开，任务只公开汇总。",
        ],
      },
      {
        title: "初始视野",
        kind: "lines",
        items: [
          "梅林见莫甘娜、刺客、奥伯伦与红内奸；派西维尔见梅林与莫甘娜且不区分。",
          "莫德雷德、莫甘娜、刺客互认但不区分身份；红内奸见莫甘娜、刺客、奥伯伦且不区分；其余无视野。",
        ],
      },
    ],
  },
  chaos: {
    summary: "混沌契约辅助模式：魔法任务与术士出牌，盗贼排名等在线下结算。",
    sections: [
      {
        title: "身份构成",
        kind: "blocks",
        items: [
          "12 人：6 蓝——梅林、派西维尔、忠臣、蓝术士、高文、捣蛋鬼；4 红——莫德雷德、莫甘娜、红术士、奥伯伦；2 第三方——蓝盗贼、红盗贼。",
        ],
      },
      {
        title: "线上线下分工",
        kind: "lines",
        items: [
          "线上完成组队、任务、投票与术士/盗贼出牌；捣蛋鬼首夜绑定、盗贼共同盘刀与排名在线下处理。",
          "三次任务成功、三次任务失败后，按盗贼、捣蛋鬼与好坏阵营的特殊胜负规则在线下结算；起刀、混合排名与合并刺杀也在线下处理。",
        ],
      },
      {
        title: "出牌限制",
        kind: "lines",
        items: [
          "蓝/红术士可选成功或魔法；蓝盗贼只能成功、红盗贼只能盗贼失败、奥伯伦只能失败。",
          "普通轮盗贼失败强制失败且禁止反转；两失败门槛的保护轮中盗贼失败计 1 张失败。",
          "奇数张魔法反转任务结果，偶数张魔法结果不变。",
        ],
      },
      {
        title: "结算公开",
        kind: "lines",
        items: ["任务结算公开成功、普通失败、盗贼失败、魔法四类票数，绝不公开出牌人。"],
      },
      {
        title: "初始视野",
        kind: "lines",
        items: [
          "梅林见莫甘娜、红术士、奥伯伦、红盗贼；派西维尔见梅林与莫甘娜且不区分。",
          "莫德雷德、莫甘娜、红术士互见同伴座位与具体身份；高文见两名术士的座位，不区分红蓝；两名盗贼互认；其余无视野。",
        ],
      },
    ],
  },
  knights: {
    summary:
      "12 人扩展板：A 牌为基础身份，技能环节同时秘密提交、允许互刀；出局后按序抽 B 牌复活，B 牌与新身份带来完整技能生态。",
    sections: [
      {
        title: "目标与胜负",
        kind: "lines",
        items: [
          "三次任务失败：红方（坏人）胜利。",
          "三次任务成功：进入最终行刺；带刀人线下指向梅林，命中红胜、未命中好人胜。",
          "三次任务成功前允许存活见面匪提前起刀；带刀人由红方多数决议，平票先在线下猜拳。",
        ],
      },
      {
        title: "AB 牌堆与身份构成",
        kind: "blocks",
        items: [
          "A 牌 12 张（初始身份）：蓝方 7 张——蓝刀客×3（加雷斯、加赫雷斯、兰斯洛特）、忠臣×2、派西维尔、梅林；红方 5 张——红刀客×2（奥伯伦、兰斯洛特）、刺客、莫德雷德、莫甘娜。",
          "B 牌 12 张：蓝方 7 张、红方 5 张，分 3 层混洗——先 2 红 3 蓝，再 2 红 2 蓝，最后 1 红 2 蓝。从牌堆顶起：第 1–5 张 3 好 2 坏，第 6–9 张 2 好 2 坏，第 10–12 张 2 好 1 坏；各段内随机混洗。",
        ],
      },
      {
        title: "B 牌、复活与转换",
        kind: "blocks",
        items: [
          "抽牌复活：技能结算后按出局顺序依次抽取 B 牌复活；新身份在下一轮技能环节才获得行动资格。",
          "复活甲：梅林、派西维尔、莫甘娜首次出局后，消耗一张 B 牌恢复原身份与初始视野；B 牌耗尽时无法触发。",
          "B 牌耗尽后出局者不再复活，不能参加投票与组队但可发言，并保留最后阵营。",
          "身份转换：转换牌 2 张转换 / 5 张不转换，混洗后由房主按线下进度独立发起。每次消耗一张，牌堆耗尽后不能继续抽取。",
        ],
      },
      {
        title: "组队与表决",
        kind: "lines",
        items: [
          "任务人数 3 / 4 / 5 / 6 / 6，第 4 轮需两张失败。",
          "组队表决严格过半才通过，平票视为否决；连续 5 次否决红方胜利。",
        ],
      },
      {
        title: "流程顺序",
        kind: "lines",
        items: [
          "技能环节全员同时秘密提交，收齐后自动结算，允许互刀；完成全部技能后，按出局顺序抽 B 牌复活，并自动更新月下先知视野。",
          "第一轮可直接使用技能；本轮技能结算后，下一次发起任务或技能时自动推进技能轮次，新抽 B 牌的主动技能随之启用。",
          "身份转换与仙女查验可按线下进度独立发起，不限制轮次或每轮次数；已开始的操作须先结算或明确作废。",
        ],
      },
      {
        title: "角色技能 · A牌 · 蓝方（好人）",
        kind: "roles",
        items: [
          {
            name: "蓝刀客 · 加雷斯 / 加赫雷斯",
            meta: "蓝方",
          },
          {
            name: "蓝刀客 · 兰斯洛特",
            meta: "蓝方",
          },
          {
            name: "梅林 / 派西维尔 / 忠臣",
            meta: "蓝方",
          },
        ],
      },
      {
        title: "角色技能 · A牌 · 红方（坏人）",
        kind: "roles",
        items: [
          {
            name: "红刀客 · 奥伯伦",
            meta: "红方",
          },
          {
            name: "红刀客 · 兰斯洛特",
            meta: "红方",
          },
          {
            name: "刺客",
            meta: "红方",
          },
          {
            name: "莫德雷德 / 莫甘娜",
            meta: "红方",
          },
        ],
      },
      {
        title: "角色技能 · B牌 · 蓝方（好人）",
        kind: "roles",
        items: [
          {
            name: "圣骑士",
            meta: "蓝方",
          },
          {
            name: "魔术师",
            meta: "蓝方",
          },
          {
            name: "月下先知",
            meta: "蓝方",
          },
          {
            name: "觉醒蓝刀客",
            meta: "蓝方",
          },
          {
            name: "蓝骑士",
            meta: "蓝方",
          },
          {
            name: "蓝守卫",
            meta: "蓝方",
          },
          {
            name: "蓝猎人",
            meta: "蓝方",
          },
        ],
      },
      {
        title: "角色技能 · B牌 · 红方（坏人）",
        kind: "roles",
        items: [
          {
            name: "觉醒红刀客",
            meta: "红方",
          },
          {
            name: "红骑士",
            meta: "红方",
          },
          {
            name: "石像鬼",
            meta: "红方",
          },
          {
            name: "红猎人",
            meta: "红方",
          },
          {
            name: "女巫",
            meta: "红方",
          },
        ],
      },
      {
        title: "补充约定",
        kind: "lines",
        items: [
          "技能寻址使用本轮座位号码；换号后按交换后的号码结算，已提交的动作不因中刀取消，允许互刀与循环刀。",
          "开刀、决斗和开枪不能选择自己的号码；猎人可主动自爆并向相邻其他玩家开枪。",
          "初始互认固定在发牌时，不随同伴死亡、阵营转换或更换 B 牌更新；新 B 牌没有额外初始互认视野。",
          "仙女初始由首车长持有，不能自验或查验此前持有过仙女的人；即使出局仍可传递。",
          "技能或查验进行中需先结算，或明确「作废当前操作」才能切换；作废恢复本环节开始时的状态。",
          "最终刀梅林、带刀人决议与最终胜负在线下判定，个人胜负按最终阵营结算。",
        ],
      },
    ],
  },
};
// 十二骑士 10 人局由 12 人局内容派生：A 牌去掉红蓝兰斯洛特；
// 组队任务人数按服务端 TEAMS[10]（3/4/4/5/5）改写，其余章节保持一致。
module.exports["knights-10"] = (() => {
  const base = structuredClone(module.exports.knights);
  const sections = base.sections.map((sec) => {
    if (sec.title === "AB 牌堆与身份构成")
      return {
        title: sec.title,
        kind: "blocks",
        items: [
          "A 牌 10 张（初始身份）：蓝方 6 张——蓝刀客×2（加雷斯、加赫雷斯）、忠臣×2、派西维尔、梅林；红方 4 张——红刀客·奥伯伦、刺客、莫德雷德、莫甘娜。10 人局无红蓝兰斯洛特。",
          "B 牌 12 张：蓝方 7 张、红方 5 张，分 3 层混洗——先 1 红 2 蓝，再 2 红 2 蓝，最后 2 红 3 蓝。从牌堆顶起：第 1–3 张 2 好 1 坏，第 4–7 张 2 好 2 坏，第 8–12 张 3 好 2 坏；各段内随机混洗。",
        ],
      };
    if (sec.title === "组队与表决")
      return {
        ...sec,
        items: [
          "任务人数 3 / 4 / 4 / 5 / 5，第 4 轮需两张失败。",
          "组队表决严格过半才通过，平票视为否决；连续 5 次否决红方胜利。",
        ],
      };
    if (sec.kind === "roles")
      return {
        ...sec,
        items: sec.items.filter((item) => !item.name.includes("兰斯洛特")),
      };
    return sec;
  });
  return {
    summary:
      "十二骑士 10 人局：A 牌去掉红蓝兰斯洛特（6 蓝 4 红共 10 张），B 牌采用 10 人局分段配比，全部技能规则与 12 人局一致。",
    sections,
  };
})();
// 十二骑士 11 人局由 12 人局内容派生：A 牌去掉红兰斯洛特（7 蓝 4 红共 11 张），
// 蓝兰斯洛特被梅林视为坏人；组队任务人数按服务端 TEAMS[11]（3/4/5/6/6）改写。
module.exports["knights-11"] = (() => {
  const base = structuredClone(module.exports.knights);
  const sections = base.sections.map((sec) => {
    if (sec.title === "AB 牌堆与身份构成")
      return {
        title: sec.title,
        kind: "blocks",
        items: [
          "A 牌 11 张（初始身份）：蓝方 7 张——蓝刀客×3（加雷斯、加赫雷斯、蓝兰斯洛特）、忠臣×2、派西维尔、梅林；红方 4 张——红刀客·奥伯伦、刺客、莫德雷德、莫甘娜。11 人局无红兰斯洛特；蓝兰斯洛特被梅林视为坏人。",
          "B 牌 12 张：蓝方 7 张、红方 5 张，分 3 层混洗——先 2 红 3 蓝，再 2 红 2 蓝，最后 1 红 2 蓝。从牌堆顶起：第 1–5 张 3 好 2 坏，第 6–9 张 2 好 2 坏，第 10–12 张 2 好 1 坏；各段内随机混洗，与 12 人局一致。",
        ],
      };
    if (sec.title === "组队与表决")
      return {
        ...sec,
        items: [
          "任务人数 3 / 4 / 5 / 6 / 6，第 4 轮需两张失败。",
          "组队表决严格过半才通过，平票视为否决；连续 5 次否决红方胜利。",
        ],
      };
    if (sec.kind === "roles")
      return {
        ...sec,
        items: sec.items
          .filter(
            (item) => !(item.name.includes("兰斯洛特") && item.meta === "红方"),
          ),
      };
    return sec;
  });
  return {
    summary:
      "十二骑士 11 人局：A 牌去掉红兰斯洛特（7 蓝 4 红共 11 张），蓝兰斯洛特被梅林视为坏人；B 牌堆与全部技能规则与 12 人局一致。",
    sections,
  };
})();
// 扩展板优先查技能；完整技能保留在展开说明中。
module.exports["classic-11"].sections = module.exports["classic-11"].sections
  .map(sec => sec.title === "目标与胜负"
    ? { ...sec, title: "逆仆结算" }
    : sec);
for (const id of ["knights", "knights-10", "knights-11"]) {
  const detail = module.exports[id];
  const specialKnife = detail.sections.find(s => s.title === "目标与胜负").items[2];
  detail.sections.find(s => s.title === "补充约定").items.push(specialKnife);
  const kept = detail.sections.filter(s => !["目标与胜负", "组队与表决"].includes(s.title));
  detail.sections = [
    ...kept.filter(s => s.kind === "roles" && s.title.includes("B牌")),
    ...kept.filter(s => s.kind === "roles" && s.title.includes("A牌")),
    ...kept.filter(s => s.kind !== "roles"),
  ];
  detail.summary = "B 牌技能速查 · 点角色展开完整规则。新抽 B 牌的行动从下一轮开始，自动效果见角色说明。";
  for (const sec of detail.sections) {
    sec.navTitle = sec.title.replace("角色技能 · ", "").replace("（好人）", "").replace("（坏人）", "");
  }
}
// 阵营徽标色调：roles 卡按 meta 推导 tone（渲染器可选用，不影响通用文本渲染）。
for (const board of Object.values(module.exports)) {
  for (const sec of board.sections) {
    if (sec.kind !== "roles") continue;
    for (const item of sec.items)
      if (item.tone === undefined)
        item.tone =
          item.meta === "红方"
            ? "evil"
            : item.meta === "蓝方"
              ? "good"
              : item.meta?.includes("第三方")
                ? "third"
                : undefined;
  }
}
// 湖仙是按人数配置的通用道具，所有板子共用。
const startingFairyRule = "湖仙开局由首车长持有。同一房间连续两局发牌时都启用湖仙，首车长从上一局起始湖仙座号以外的座位中等概率抽取。其余情况从全部座位中等概率抽取。";
const fairyTransferRule = "公共座位显示「湖仙」。持有者查验后将仙女传给目标，不能自验或查验历任持有者。";
for (const detail of Object.values(module.exports)) {
  detail.sections.push({
    title: "湖中仙女",
    kind: "lines",
    items: [
      "5、6 人局不支持；7 人局默认关闭，8 人及以上默认开启。房主可在房间设置中开启或禁用，同房重开保留选择。",
      startingFairyRule,
      fairyTransferRule,
      "查验结果仅本人可见，显示目标当前真实阵营。关闭后保留本局传递记录；正在查验时须先完成或作废才能修改开关。",
    ],
  });
}

// 从加工完成的 12 人局详情独立复制，仅改 A 牌构成，避免影响原板子。
module.exports["knights-13"] = JSON.parse(JSON.stringify(module.exports.knights));
module.exports["knights-13"].sections
  .find((sec) => sec.title === "AB 牌堆与身份构成").items[0] =
  "A 牌 13 张（初始身份）：蓝方 8 张——蓝刀客×3（加雷斯、加赫雷斯、兰斯洛特）、忠臣×3、派西维尔、梅林；红方 5 张——红刀客×2（奥伯伦、兰斯洛特）、刺客、莫德雷德、莫甘娜。仅比 12 人局增加一名忠臣，其余规则完全一致。";

// 多人数板按当前公开配置生成独立正文；小程序与 Web 共用同一份规则数据。
const { BOARDS, TEAMS } = require("./engine");
const classicTemplate = module.exports.classic;
function formationDescription(board, capacity) {
  return `${capacity} 人：${board.roleConfigurations[capacity]
    .map(
      (side) =>
        `${side.count} ${{ good: "好", evil: "坏", third: board.id === "camlann" ? "第三方" : "盗贼" }[side.faction]}（${side.roles.replaceAll("，", "、")}）`,
    )
    .join("、")}`;
}
function taskDescription(capacity) {
  return `五轮任务人数为 ${TEAMS[capacity].join(" / ")}；${
    capacity >= 7
      ? "第 4 轮需两张失败才算任务失败，其余轮次一张失败即任务失败。"
      : "每轮一张失败即任务失败。"
  }`;
}
function capacityDetail(board, capacity) {
  const configuration = board.roleConfigurations[capacity];
  const hasRole = (name) =>
    configuration.some((side) => side.roles.includes(name));
  const formation = formationDescription(board, capacity);
  const tasks = taskDescription(capacity);
  const reverse = hasRole("逆仆");
  const vision = [
    `梅林看见所有坏人${reverse ? "及逆仆" : ""}${hasRole("莫德雷德") ? "，但看不到莫德雷德" : ""}；派西维尔看到梅林与莫甘娜的座位，不区分身份。`,
    hasRole("奥伯伦")
      ? `除奥伯伦外，坏人互见同伴的座位与具体身份；${hasRole("奥伯伦×") ? "奥伯伦彼此之间、与其他坏人之间均不互认" : "奥伯伦与其他坏人互不认识"}。`
      : "坏人互见同伴的座位与具体身份。",
    ...(reverse
      ? ["逆仆只能投成功，能看到刺客的确切座位；其他坏人看不到逆仆。"]
      : []),
  ];
  const template = module.exports[board.id];
  if (board.id === "lancelot")
    return {
      ...template,
      summary: `${capacity} 人红蓝兰斯：${configuration[0].count} 好 ${configuration[1].count} 坏，支持兰斯阵营转换。`,
      sections: template.sections.map((section) => {
        if (section.title === "阵容")
          return { ...section, items: [formation + "。"] };
        if (section.title === "组队与任务")
          return { ...section, items: [tasks, ...section.items.slice(1)] };
        if (section.title === "初始视野")
          return {
            ...section,
            items: [
              `梅林看见莫甘娜、刺客、红兰斯洛特${hasRole("奥伯伦") ? "和奥伯伦" : ""}，看不到莫德雷德和蓝兰斯洛特；派西维尔看到梅林与莫甘娜，但无法区分身份。`,
              `红蓝兰斯洛特均没有初始视野；红兰斯洛特${hasRole("奥伯伦") ? "和奥伯伦均" : ""}不与其他坏人互认。莫德雷德、莫甘娜、刺客互见同伴座位与具体角色。`,
            ],
          };
        return section;
      }),
    };
  if (board.id === "classic-11") {
    const sections = template.sections.map((section) => {
      if (section.title === "阵容与逆仆")
        return {
          ...section,
          items: [formation + "。", ...section.items.slice(1)],
        };
      if (section.title === "组队与任务")
        return {
          ...section,
          items: [
            tasks,
            ...section.items.slice(1),
            classicTemplate.sections.find((s) => s.title === "组队与任务")
              .items[1],
          ],
        };
      return section;
    });
    sections.splice(
      sections.findIndex((s) => s.title === "湖中仙女"),
      0,
      {
        title: "初始视野",
        kind: "lines",
        items: vision,
      },
    );
    return { ...template, sections };
  }
  return {
    summary: reverse
      ? `${capacity} 人逆仆：组队、表决、任务，最终先指认逆仆再刺梅林。`
      : `经典阿瓦隆：${capacity} 人配置，组队、表决、任务，最终在线下刺梅林。`,
    sections: classicTemplate.sections.map((section) => {
      if (section.title === "目标与胜负")
        return {
          ...section,
          items: [
            "三次任务失败：坏人胜。",
            reverse
              ? "三次任务成功：先指认逆仆，命中则逆仆转入坏人阵营，未命中保留原阵营；无论是否命中，都再由刺客在线下指认梅林，命中坏人胜，未命中好人胜。房主在结束本局中依次填写逆仆刀与梅林刀目标，其他玩家无需确认；逆仆刀目标与命中结果不向其他玩家公开。"
              : `三次任务成功：进入最终行刺；${hasRole("刺客") ? "刺客" : "莫德雷德"}在线下指认梅林，命中坏人胜，未命中好人胜。`,
          ],
        };
      if (section.title === "组队与任务")
        return {
          ...section,
          items: [formation + "；" + tasks, ...section.items],
        };
      if (section.title === "初始视野") return { ...section, items: vision };
      return section;
    }),
  };
}
function fairySection(capacity, knights) {
  return {
    title: "湖中仙女",
    kind: "lines",
    items:
      capacity < 7
        ? [`${capacity} 人局不使用湖中仙女。`]
        : [
            `${capacity} 人局默认${capacity === 7 ? "关闭，可由房主在房间设置中开启" : "开启，可由房主在房间设置中禁用"}；同房重开保留选择。`,
            startingFairyRule,
            fairyTransferRule,
            ...(knights
              ? ["只能查验在场玩家；已出局的仙女持有者仍可传递。"]
              : []),
            "查验结果仅本人可见，显示目标当前真实阵营。关闭后保留本局传递记录；正在查验时须先完成或作废才能修改开关。",
          ],
  };
}

function knightVision(capacity) {
  const hasBlue = capacity !== 10,
    hasRed = capacity >= 12;
  const visible = [
    "刺客",
    "莫甘娜",
    "红刀客·奥伯伦",
    ...(hasRed ? ["红兰斯洛特"] : []),
    ...(capacity === 11 ? ["蓝兰斯洛特（视为坏人）"] : []),
  ];
  const closed = [
    "蓝刀客·加雷斯",
    "蓝刀客·加赫雷斯",
    "红刀客·奥伯伦",
    ...(hasBlue ? ["蓝兰斯洛特"] : []),
    ...(hasRed ? ["红兰斯洛特"] : []),
    "忠臣",
  ];
  return {
    title: "初始视野",
    kind: "lines",
    items: [
      `梅林看见${visible.join("、")}，看不到莫德雷德${hasRed ? "和蓝兰斯洛特" : ""}；派西维尔看到梅林与莫甘娜的座位，不区分身份。`,
      "刺客、莫德雷德、莫甘娜互见同伴座位与具体身份。",
      `${closed.join("、")}没有初始视野。红刀客·奥伯伦${hasRed ? "和红兰斯洛特" : ""}不与其他坏人互认。`,
    ],
  };
}

// 每种已开放配置都使用独立正文，避免派生板之间共享数组或角色卡对象。
const capacityBoards = new Set([
  "classic",
  "classic-court",
  "classic-11",
  "lancelot",
]);
for (const board of BOARDS.filter((b) => b.available)) {
  const source = module.exports[board.id];
  const byCapacity = Object.fromEntries(
    board.counts.map((capacity) => {
      const detail = structuredClone(
        capacityBoards.has(board.id) ? capacityDetail(board, capacity) : source,
      );
      if (board.id === "queens") {
        const [blue, red] = board.roleConfigurations[capacity];
        detail.summary = `${capacity} 人，${blue.count} 蓝 ${red.count} 红。${detail.summary}`;
        const vision = detail.sections.find(section => section.title === "初始视野").items;
        if (capacity === 11) {
          vision[0] = "梅林看见莫甘娜、刺客、红兰斯洛特和逆仆的座位，无法分辨具体身份。";
          vision.push("逆仆开局属蓝方，只认出刺客，上车只能出成功。");
          detail.sections.find(section => section.title === "目标与胜负").items.push(
            "三绿后，房主依次登记逆仆刀和梅林刀。第一刀命中逆仆，逆仆转为红方，随红方结算；未命中则随蓝方结算。"
          );
        } else if (capacity === 12) {
          vision[0] = "梅林看见莫甘娜、刺客、红兰斯洛特和奥伯伦的座位，无法分辨具体身份。";
          vision.push("莫甘娜还知道奥伯伦的座位与身份。奥伯伦看不到任何红方队友。");
        }
      }
      const knights = board.id.startsWith("knights");
      detail.sections = detail.sections.map((section) => {
        if (section.title === "湖中仙女") {
          const fairy = fairySection(capacity, knights);
          if (board.id === "camlann") fairy.items[fairy.items.length - 1] =
            "查验结果仅本人可见。细作显示为好人，行者显示为第三方，其余人显示真实阵营。";
          return fairy;
        }
        if (section.title === "身份构成")
          return {
            ...section,
            items: [formationDescription(board, capacity) + "。"],
          };
        if (section.title === "出牌限制")
          return {
            ...section,
            items: [taskDescription(capacity), ...section.items],
          };
        if (knights && section.kind === "roles")
          return {
            ...section,
            items: section.items.flatMap(role => require("./knight-role-help").boardRoles(role, capacity)),
          };
        if (knights && section.title === "B 牌、复活与转换")
          return {
            ...section,
            items: [
              ...section.items.filter(
                (line) => capacity !== 10 || !line.startsWith("身份转换："),
              ),
              capacity === 10
                ? "本配置没有兰斯洛特，无需进行兰斯阵营转换。"
                : capacity === 11
                  ? "抽到转换时，蓝兰斯洛特切换阵营；角色和初始视野保持不变。"
                  : "抽到转换时，红蓝兰斯洛特互换阵营；角色和初始视野保持不变。",
            ],
          };
        if (knights && capacity === 10 && section.title === "流程顺序")
          return {
            ...section,
            items: section.items.map((line) =>
              line.replace("身份转换与仙女查验", "仙女查验"),
            ),
          };
        return section;
      });
      if (knights) {
        const deckIndex = detail.sections.findIndex(
          (s) => s.title === "AB 牌堆与身份构成",
        );
        detail.sections.splice(
          deckIndex + 1,
          0,
          {
            title: "任务配置",
            kind: "lines",
            items: [
              taskDescription(capacity),
              `好人只能投成功；红刀客·奥伯伦${capacity === 10 ? "" : "及当前坏人阵营的兰斯洛特"}必须投失败；其余坏人可投成功或失败。`,
            ],
          },
          knightVision(capacity),
        );
      }
      return [capacity, detail];
    }),
  );
  module.exports[board.id] = { ...byCapacity[board.counts[0]], byCapacity };
}
// A previously saved room can still open the rules matching its original deal.
const legacyQueens = module.exports.legacyQueens;
legacyQueens.name = "阿瓦隆 · 红蓝王后";
legacyQueens.sections.find(section => section.title === "出牌限制").items.unshift(taskDescription(12));
module.exports.queens.archivedByCapacity = { 12: legacyQueens };
delete module.exports.legacyQueens;
