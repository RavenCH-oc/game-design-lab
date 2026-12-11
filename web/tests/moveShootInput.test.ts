import { describe, expect, it, vi } from 'vitest';
import { createMoveShootInput } from '../src/moveShootInput.ts';

const map = { width: 11, height: 11, spawnPoints: { A: { x: 0, y: 5 }, B: { x: 10, y: 5 } }, walls: [{ x: 4, y: 4 }] };
const frame = { position: { x: 4, y: 5 }, map, team: 'A' as const, blocked: null as string | null, expired: false };
const compound = { type: 'moveShoot', moveDirection: 'right', shootDirection: 'down' };

function setup() {
  let state: typeof frame | null = { ...frame };
  const sent = vi.fn(), change = vi.fn();
  const input = createMoveShootInput(() => state, change, sent);
  return { input, sent, change, set: (value: typeof frame | null) => { state = value; } };
}

describe('快速移動射擊', () => {
  it('普通按鍵由原流程處理，Shift 選落點後只送一項完整動作', () => {
    const { input, sent } = setup();
    expect(input.key('d', false)).toBe(false);
    expect(input.key('ArrowDown', false)).toBe(false);
    expect(input.key('d', true)).toBe(true);
    expect(input.landing).toEqual({ x: 5, y: 5 });
    expect(sent).not.toHaveBeenCalled();
    expect(input.key('ArrowDown', false)).toBe(true);
    expect(sent).toHaveBeenCalledExactlyOnceWith(compound);
    expect(input.active).toBe(false);
  });

  it('右鍵只選合法鄰格，右鍵後的左鍵與按鈕模式都直接送出', () => {
    const { input, sent } = setup();
    expect(input.rightClick({ x: 4, y: 4 })).toBe(false);
    expect(input.rightClick({ x: 6, y: 5 })).toBe(false);
    expect(input.rightClick({ x: 5, y: 5 })).toBe(true);
    expect(input.click({ x: 7, y: 6 })).toBe(true);
    expect(sent).not.toHaveBeenCalled();
    expect(input.click({ x: 5, y: 6 })).toBe(true);
    expect(input.click({ x: 5, y: 6 })).toBe(false);
    expect(sent).toHaveBeenCalledExactlyOnceWith(compound);
    input.toggle();
    input.click({ x: 5, y: 5 });
    expect(sent).toHaveBeenCalledTimes(1);
    input.click({ x: 5, y: 6 });
    expect(sent).toHaveBeenLastCalledWith(compound);
  });

  it('X 可取消或重選。逾時或房間狀態作廢時不送出任何半套動作', () => {
    const { input, sent, set } = setup();
    input.key('x', false);
    input.key('w', false);
    expect(input.landing).toBeNull();
    input.key('d', false);
    input.key('a', false);
    expect(input.landing).toEqual({ x: 3, y: 5 });
    expect(input.key('Escape', false)).toBe(true);
    input.key('d', true);
    set({ ...frame, expired: true });
    expect(input.key('ArrowDown', false)).toBe(true);
    expect(input.active).toBe(false);
    set(frame);
    input.key('d', true);
    input.clear(); // 新回合、離開、重連與重賽的共用清除動作。
    expect(input.landing).toBeNull();
    expect(input.key('ArrowDown', false)).toBe(false);
    input.key('d', true);
    set(null);
    expect(input.click({ x: 5, y: 6 })).toBe(true);
    expect(input.active).toBe(false);
    expect(sent).not.toHaveBeenCalled();
  });

  it('Shift 指向牆時留在選落腳模式，接下來的方向鍵不會誤射', () => {
    const { input, sent } = setup();
    expect(input.key('w', true)).toBe(true);
    expect(input.active).toBe(true);
    expect(input.landing).toBeNull();
    expect(input.key('ArrowUp', false)).toBe(true);
    expect(sent).not.toHaveBeenCalled();
  });

  it.each(['持旗', '過熱', '冷卻'])('停止 %s 時的複合輸入並提供原因', blocked => {
    const { input, sent, change, set } = setup();
    input.key('d', true);
    set({ ...frame, blocked });
    expect(input.key('ArrowDown', false)).toBe(true);
    expect(input.rightClick({ x: 5, y: 5 })).toBe(false);
    expect(input.key('d', true)).toBe(true);
    expect(input.active).toBe(false);
    expect(sent).not.toHaveBeenCalled();
    expect(change).toHaveBeenLastCalledWith(blocked);
  });
});
