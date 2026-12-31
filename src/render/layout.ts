// 场景视图尺寸与球台在画布中的摆放
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const OX = 140; // 台面左上角（世界 0,0）在画布中的位置
export const OY = 126;
export const RAIL = 42; // 木框宽度
export const FRAME_X = OX - RAIL; // 98
export const FRAME_Y = OY - RAIL; // 84
export const FRAME_W = 1000 + RAIL * 2; // 1084
export const FRAME_H = 500 + RAIL * 2; // 584

export function toScreenX(wx: number): number {
  return wx + OX;
}

export function toScreenY(wy: number): number {
  return wy + OY;
}

export function toWorldX(sx: number): number {
  return sx - OX;
}

export function toWorldY(sy: number): number {
  return sy - OY;
}
