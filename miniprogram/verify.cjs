const achievements = [
  {
    id: 'first_kill',
    name: '首杀',
    description: '击败首个赏金猎人',
    check: (state) => state.killedFirstHunter,
  },
  {
    id: 'sharpshooter',
    name: '神射手',
    description: '单局得分 ≥ 55',
    check: (state) => state.score >= 55,
  },
  {
    id: 'combo_king',
    name: '连击之王',
    description: '单局最高连击 ≥ 4',
    check: (state) => state.maxCombo >= 4,
  },
  {
    id: 'perfect_duel',
    name: '完美决斗',
    description: '单局 0 失误击败猎人',
    check: (state) => state.perfectDuel,
  },
  {
    id: 'tough_guy',
    name: '硬汉',
    description: '同一关原地复活 ≥ 2 次',
    check: (state) => state.revives >= 2,
  },
  {
    id: 'dusk_pioneer',
    name: '黄昏先锋',
    description: '首次通过第 4 关·傍晚',
    check: (state) => state.completedLevel4Evening,
  },
  {
    id: 'multiplication_king',
    name: '乘法格斗王',
    description: '首次通关全部 7 关',
    check: (state) => state.completedAllLevels,
  },
];

function verifyAchievements(state) {
  const results = achievements.map(ach => ({
    ...ach,
    achieved: ach.check(state),
  }));

  const allPassed = results.every(ach => ach.achieved);
  return {
    results,
    passed: allPassed,
    total: achievements.length,
  };
}

module.exports = {
  verifyAchievements,
};