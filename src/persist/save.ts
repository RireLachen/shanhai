/** localStorage 存档 v3；版本不符重置并提示（存档 v2 结构不兼容） */
import type { SaveData } from '../config/types';

export const SAVE_KEY = 'zss.save.v3';
export const LOADOUT_KEY = 'zss.loadout.v3';

export function defaultSave(seed = 20261220): SaveData {
  return {
    schemaVersion: 3,
    saveSeed: seed,
    unlockedLevels: 1,
    levelStars: {},
    levelSeeds: {},
    clearedLevels: [],
    ownedWeapons: ['w_sword_common_taomu', 'w_axe_common_tiefu', 'w_bow_common_liegong', 'w_spear_common_muqiang', 'w_talisman_common_ruyi', 'w_music_common_zhudi'],
    obtainedHeroes: [],
    chapterCleared: [],
    totals: { clears: 0, kills: 0, draws: 0 },
    settings: { autoSkill: true, sound: false, effect: 'on', emergencyDraw: true },
  };
}

/** 最近一次读档是否发生旧档重置（供 UI 提示，AC-129） */
export let lastLoadNotice: string | null = null;

export function loadSave(): SaveData {
  lastLoadNotice = null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (parsed.schemaVersion !== 3) {
      lastLoadNotice = '检测到旧版本存档，已重置为 v3 存档';
      return defaultSave();
    }
    return { ...defaultSave(), ...parsed, settings: { ...defaultSave().settings, ...parsed.settings } };
  } catch {
    lastLoadNotice = '存档解析失败，已重置为 v3 存档';
    return defaultSave();
  }
}

export function writeSave(save: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // 存储不可用时静默（隐私模式）
  }
}

export function resetSave(): SaveData {
  try {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(LOADOUT_KEY);
  } catch {
    // ignore
  }
  return defaultSave();
}

/** 跨关/跨会话携带持久化（不写入 SaveData，避免改存档 schema） */
export function loadCarried(owned: string[]): string[] {
  try {
    const raw = localStorage.getItem(LOADOUT_KEY);
    if (!raw) return owned.slice(0, 6);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return owned.slice(0, 6);
    const list = parsed.filter((x): x is string => typeof x === 'string' && owned.includes(x));
    return (list.length > 0 ? list : owned.slice(0, 6)).slice(0, 6);
  } catch {
    return owned.slice(0, 6);
  }
}

export function saveCarried(carried: string[]): void {
  try {
    localStorage.setItem(LOADOUT_KEY, JSON.stringify(carried.slice(0, 6)));
  } catch {
    // ignore
  }
}
