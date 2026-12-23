/** v7 字库入口形态：≥1280 侧栏 / 1024–1279 右抽屉 / <1024 底部 42vh（协调侧裁定 A1） */
import { describe, expect, it } from 'vitest';
import { libraryHostOf } from '../../src/render/charLibrary';

describe('v7 字库入口三形态', () => {
  it.each([
    [1920, 'side'],
    [1440, 'side'],
    [1280, 'side'],
    [1279, 'drawer'],
    [1152, 'drawer'],
    [1024, 'drawer'],
    [1023, 'bottom'],
    [768, 'bottom'],
    [375, 'bottom'],
  ] as const)('%i px → %s', (vw, host) => {
    expect(libraryHostOf(vw)).toBe(host);
  });
});
