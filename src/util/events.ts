/** 轻量事件总线：引导、音效（P1）、测试观察共用（设计附录 C） */

export type GameEventName =
  | 'board.charPlaced'
  | 'board.charSwapped'
  | 'merge.success'
  | 'merge.merged'
  | 'hero.spawned'
  | 'skill.cast'
  | 'enemy.killed'
  | 'enemy.leaked'
  | 'wave.started'
  | 'wave.cleared'
  | 'level.victory'
  | 'level.defeat'
  | 'shop.used'
  | 'hero.detail';

export interface GameEvent {
  name: GameEventName;
  payload: Record<string, unknown>;
}

export type Listener = (evt: GameEvent) => void;

export interface EventBus {
  emit(name: GameEventName, payload?: Record<string, unknown>): void;
  on(name: GameEventName | '*', fn: Listener): () => void;
  onAny(fn: Listener): () => void;
  clear(): void;
}

export function createBus(): EventBus {
  const map = new Map<string, Set<Listener>>();
  return {
    emit(name, payload = {}) {
      const evt: GameEvent = { name, payload };
      map.get(name)?.forEach((fn) => fn(evt));
      map.get('*')?.forEach((fn) => fn(evt));
    },
    on(name, fn) {
      const set = map.get(name) ?? new Set<Listener>();
      set.add(fn);
      map.set(name, set);
      return () => {
        set.delete(fn);
      };
    },
    onAny(fn) {
      return this.on('*', fn);
    },
    clear() {
      map.clear();
    },
  };
}
