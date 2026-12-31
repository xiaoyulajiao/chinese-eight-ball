import cue01 from '../assets/cues/cue-01.png?inline';
import cue02 from '../assets/cues/cue-02.png?inline';
import cue03 from '../assets/cues/cue-03.png?inline';
import cue04 from '../assets/cues/cue-04.png?inline';
import cue05 from '../assets/cues/cue-05.png?inline';
import cue06 from '../assets/cues/cue-06.png?inline';
import cue07 from '../assets/cues/cue-07.png?inline';
import cue08 from '../assets/cues/cue-08.png?inline';
import cue09 from '../assets/cues/cue-09.png?inline';
import cue10 from '../assets/cues/cue-10.png?inline';
import cue11 from '../assets/cues/cue-11.png?inline';
import cue12 from '../assets/cues/cue-12.png?inline';
import thumb01 from '../assets/cues/cue-thumb-01.png?inline';
import thumb02 from '../assets/cues/cue-thumb-02.png?inline';
import thumb03 from '../assets/cues/cue-thumb-03.png?inline';
import thumb04 from '../assets/cues/cue-thumb-04.png?inline';
import thumb05 from '../assets/cues/cue-thumb-05.png?inline';
import thumb06 from '../assets/cues/cue-thumb-06.png?inline';
import thumb07 from '../assets/cues/cue-thumb-07.png?inline';
import thumb08 from '../assets/cues/cue-thumb-08.png?inline';
import thumb09 from '../assets/cues/cue-thumb-09.png?inline';
import thumb10 from '../assets/cues/cue-thumb-10.png?inline';
import thumb11 from '../assets/cues/cue-thumb-11.png?inline';
import thumb12 from '../assets/cues/cue-thumb-12.png?inline';

export interface CueStyle {
  id: number;
  name: string;
  /** 握把主色，用于界面点缀 */
  color: string;
  /** 水平球杆贴图（杆头朝右，data URL） */
  url: string;
  /** 竖向缩略图（data URL） */
  thumb: string;
}

export const CUE_STYLES: CueStyle[] = [
  { id: 1, name: '玄黑·素面', color: '#23262b', url: cue01, thumb: thumb01 },
  { id: 2, name: '玄黑·蜜金', color: '#b07a2c', url: cue02, thumb: thumb02 },
  { id: 3, name: '玄黑·星徽', color: '#2b2f36', url: cue03, thumb: thumb03 },
  { id: 4, name: '玄黑·金星', color: '#8f5f24', url: cue04, thumb: thumb04 },
  { id: 5, name: '湛蓝·菱纹', color: '#174a8c', url: cue05, thumb: thumb05 },
  { id: 6, name: '湛蓝·条环', color: '#1a4f96', url: cue06, thumb: thumb06 },
  { id: 7, name: '绯红·箭纹', color: '#8e1f17', url: cue07, thumb: thumb07 },
  { id: 8, name: '绯红·菱纹', color: '#9a1f17', url: cue08, thumb: thumb08 },
  { id: 9, name: '胡桃·菱纹', color: '#7b3a17', url: cue09, thumb: thumb09 },
  { id: 10, name: '胡桃·十字', color: '#7f3d17', url: cue10, thumb: thumb10 },
  { id: 11, name: '墨绿·十字', color: '#0d5a17', url: cue11, thumb: thumb11 },
  { id: 12, name: '墨绿·箭纹', color: '#0f5c18', url: cue12, thumb: thumb12 },
];

const STORAGE_KEY = 'blk8.cueStyle';
let selectedId = CUE_STYLES[0].id;

function loadCueSelection(): void {
  try {
    const v = Number(localStorage.getItem(STORAGE_KEY));
    if (CUE_STYLES.some((s) => s.id === v)) selectedId = v;
  } catch {
    /* file:// 或隐私模式下忽略读取失败 */
  }
}
loadCueSelection();

export function getCueStyleId(): number {
  return selectedId;
}

export function getCueStyle(id = selectedId): CueStyle {
  return CUE_STYLES.find((s) => s.id === id) ?? CUE_STYLES[0];
}

export function setCueStyleId(id: number): boolean {
  if (!CUE_STYLES.some((s) => s.id === id) || id === selectedId) return false;
  selectedId = id;
  try {
    localStorage.setItem(STORAGE_KEY, String(id));
  } catch {
    /* 忽略持久化失败 */
  }
  return true;
}

export function cueTextureKey(id: number): string {
  return `cue-${id}`;
}
