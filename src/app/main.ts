/** 入口：加载配置 → 存档 → 状态 → 页面循环 */
import type { Action, GameState, Screen } from '../config/types';
import { buildContext, type GameContext } from '../config';
import { loadConfig } from '../config/loader';
import { createBus } from '../util/events';
import { createGameState, reduce } from '../state/reducer';
import { loadSave, writeSave, defaultSave, lastLoadNotice } from '../persist/save';
import { mountBattle, type BattleView } from '../render/battle';
import { renderCodex, renderLoadout, renderMenu, renderSelect, screenRoot } from '../render/screens';

const STEP = 1 / 30;
let game: GameState;
let ctx: GameContext;
let view: BattleView | null = null;
let mounted: Screen | '' = '';

function bootError(message: string): void {
  const boot = document.getElementById('boot');
  if (!boot) return;
  boot.innerHTML = `<div class="boot-seal">!</div><div class="boot-text">${message}</div>`;
}

function mountScreen(): void {
  view = null;
  const root = screenRoot();
  switch (game.screen) {
    case 'menu':
      renderMenu(root, game, ctx, dispatch);
      break;
    case 'select':
      renderSelect(root, game, ctx, dispatch);
      break;
    case 'loadout':
      renderLoadout(root, game, ctx, dispatch);
      break;
    case 'codex':
      renderCodex(root, game, ctx, dispatch);
      break;
    case 'battle': {
      if (!game.battle) { dispatch({ type: 'GO_SELECT' }); return; }
      view = mountBattle(root, game, ctx, dispatch, () => undefined);
      break;
    }
    default:
      renderMenu(root, game, ctx, dispatch);
  }
  mounted = game.screen;
}

function dispatch(action: Action): void {
  const prevScreen = game.screen;
  game = reduce(game, action, ctx);
  const remount = game.screen !== prevScreen || action.type === 'RESTART_LEVEL' || action.type === 'NEXT_LEVEL' || action.type === 'CONFIRM_LOADOUT' || action.type === 'START_LEVEL';
  if (remount) {
    mountScreen();
    return;
  }
  if (game.screen === 'battle' && view) view.update(game);
  else { mountScreen(); if (game.ui.toast) showGlobalToast(game.ui.toast.text); }
}

function frame(now: number): void {
  const dt = Math.min(0.25, (now - lastFrame) / 1000);
  lastFrame = now;
  if (game && game.screen === 'battle' && view && !view.paused && game.ui.modal !== 'result' && game.ui.modal !== 'defeat') {
    accumulator += dt * game.speed;
    let steps = 0;
    while (accumulator >= STEP && steps < 5) {
      game = reduce(game, { type: 'SIM_STEP' }, ctx);
      accumulator -= STEP;
      steps += 1;
      if (game.ui.modal === 'result' || game.ui.modal === 'defeat') break;
    }
  } else {
    accumulator = 0;
  }
  if (game && game.screen === 'battle' && view) {
    view.update(game);
    view.draw(now);
  }
  requestAnimationFrame(frame);
}

function showGlobalToast(text: string): void {
  let wrap = document.querySelector<HTMLElement>('.toast-wrap.global');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'toast-wrap global';
    document.body.appendChild(wrap);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

let lastFrame = performance.now();
let accumulator = 0;

async function bootstrap(): Promise<void> {
  try {
    const raw = await loadConfig('./');
    const bus = createBus();
    let save = loadSave();
    if (save.ownedWeapons.length === 0) {
      save = defaultSave(save.saveSeed);
      save.ownedWeapons = [...raw.weapons.initialWeaponIds];
    }
    // 补齐配置中新增的初始武器（旧存档迁移）
    for (const id of raw.weapons.initialWeaponIds) if (!save.ownedWeapons.includes(id)) save.ownedWeapons.push(id);

    ctx = buildContext(raw, bus, (s) => writeSave(s));
    game = createGameState(ctx, save);
    writeSave(save);
    mountScreen();
    document.getElementById('boot')?.classList.add('hide');
    if (lastLoadNotice) showGlobalToast(lastLoadNotice);
    requestAnimationFrame(frame);
  } catch (err) {
    bootError(`加载失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

window.addEventListener('beforeunload', () => {
  if (game) writeSave(game.save);
});

window.addEventListener('keydown', (ev) => {
  if (!game || game.screen !== 'battle' || !view) return;
  // v7：字库优先（K 开合、Esc 先关字库、Tab 面板内循环）
  if (view.handleLibraryKey(ev)) return;
  if (ev.key === ' ') { ev.preventDefault(); view.togglePause(); }
  if (ev.key === 'd' || ev.key === 'D') dispatch({ type: 'DRAW' });
  if (ev.key === '1') dispatch({ type: 'SET_SPEED', value: 1 });
  if (ev.key === '2') dispatch({ type: 'SET_SPEED', value: 2 });
  if (ev.key === 'Escape') dispatch({ type: 'CLOSE_MODAL' });
});

void bootstrap();
