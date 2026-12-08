// 校园杯三轮淘汰赛进度、Cup Points 积分与球队解锁存档

import { CLUBS } from './config.js';

const STORAGE_KEY = 'sunbelt_cup_profile_v1';
const ROUND_NAMES = ['QUARTER-FINAL', 'SEMI-FINAL', 'SUNBELT CUP FINAL'];

export function loadProfile() {
  const defaults = {
    cupPoints: 140,
    cupsWon: 0,
    matchesPlayed: 0,
    goalsScored: 0,
    unlockedClubIds: CLUBS.filter((c) => c.unlockCost === 0).map((c) => c.id),
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      unlockedClubIds: Array.isArray(parsed.unlockedClubIds)
        ? Array.from(new Set([...defaults.unlockedClubIds, ...parsed.unlockedClubIds]))
        : defaults.unlockedClubIds,
    };
  } catch {
    return defaults;
  }
}

export function saveProfile(profile) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // 离线无存储权限时静默忽略
  }
}

export function unlockClub(profile, clubId) {
  const club = CLUBS.find((c) => c.id === clubId);
  if (!club) return false;
  if (profile.unlockedClubIds.includes(clubId)) return true;
  if (profile.cupPoints < club.unlockCost) return false;
  profile.cupPoints -= club.unlockCost;
  profile.unlockedClubIds.push(clubId);
  saveProfile(profile);
  return true;
}

export function createCupRun(homeClubId) {
  const others = CLUBS.filter((c) => c.id !== homeClubId).sort((a, b) => a.rating - b.rating);
  return {
    homeClubId,
    roundIndex: 0,
    opponents: [others[1], others[3], others[others.length - 1]],
    results: [],
    completed: false,
    champion: false,
  };
}

export function getCurrentCupRound(cup) {
  return {
    roundIndex: cup.roundIndex,
    roundName: ROUND_NAMES[cup.roundIndex] || 'SUNBELT CUP FINAL',
    opponent: cup.opponents[cup.roundIndex] || CLUBS[1],
  };
}

export function recordMatchReward(profile, homeScore, awayScore, cup) {
  profile.matchesPlayed += 1;
  profile.goalsScored += homeScore;
  const won = homeScore > awayScore;
  const draw = homeScore === awayScore;
  let earned = won ? 85 : draw ? 40 : 25;
  earned += homeScore * 12;

  if (cup) {
    cup.results.push({ homeScore, awayScore, won });
    if (won) {
      if (cup.roundIndex >= 2) {
        cup.completed = true;
        cup.champion = true;
        profile.cupsWon += 1;
        earned += 150;
      } else {
        cup.roundIndex += 1;
      }
    } else if (!draw) {
      cup.completed = true;
      cup.champion = false;
    }
  }

  profile.cupPoints += earned;
  saveProfile(profile);
  return earned;
}
