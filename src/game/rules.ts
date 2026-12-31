import { groupLabel, groupOfBall } from './types.ts';
import type { Group, MatchState, ShotResult, ShotTracker } from './types.ts';

/**
 * 中式黑八单杆规则判定（纯函数，不修改 state）。
 * 依据 tracker 中记录的击球前状态与本杆事件，得出犯规 / 换人 / 球组归属 / 胜负。
 */
export function resolveShot(before: MatchState, tracker: ShotTracker): ShotResult {
  const shooter = before.current;
  const other = (1 - shooter) as 0 | 1;
  const objs = tracker.potted.filter((id) => id !== 0);
  const scratch = tracker.scratch;
  const eightPotted = objs.includes(8);

  const base: ShotResult = {
    foul: false,
    foulReason: '',
    scratch,
    pottedObjects: objs,
    respotEight: false,
    assignedGroup: null,
    continueTurn: false,
    gameOver: false,
    winner: null,
    winReason: '',
    nextBallInHand: false,
    headline: '',
    detail: '',
    tone: 'neutral',
  };

  // ---------- 开球杆 ----------
  if (!before.breakDone) {
    const respotEight = eightPotted; // 开球打进黑八不判负，重新摆放
    const scored = objs.filter((id) => id !== 8);
    let foulReason = '';
    if (tracker.firstContact === null) foulReason = '开球未击中任何球';
    else if (scratch) foulReason = '开球时白球落袋';
    else if (!tracker.railAfterContact && objs.length === 0) foulReason = '开球后无球碰库';

    if (foulReason) {
      return {
        ...base,
        foul: true,
        foulReason,
        respotEight,
        nextBallInHand: true,
        headline: '开球犯规',
        detail: `${foulReason} · 对手获得自由球`,
        tone: 'bad',
      };
    }
    const cont = scored.length > 0;
    return {
      ...base,
      respotEight,
      continueTurn: cont,
      headline: cont ? '开球进球' : '开球完成',
      detail: respotEight
        ? '黑八重新摆放，继续比赛'
        : cont
          ? '球台开放，下一杆进球将决定球组'
          : '球台开放，轮到对手击球',
      tone: cont ? 'good' : 'neutral',
    };
  }

  // ---------- 常规杆 ----------
  const shooterGroup = before.groups[shooter];
  const onEight = tracker.beforeOnEight;
  let foulReason = '';

  if (tracker.firstContact === null) {
    foulReason = '白球未碰到任何球';
  } else if (scratch) {
    foulReason = '白球落袋';
  } else if (onEight) {
    if (tracker.firstContact !== 8) foulReason = '清台后应先击打黑八';
  } else if (shooterGroup) {
    if (groupOfBall(tracker.firstContact) !== shooterGroup) foulReason = '先碰到了对方的球';
  } else if (before.openTable && tracker.firstContact === 8) {
    foulReason = '开放球台不可先碰黑八';
  }

  if (!foulReason && !tracker.railAfterContact && objs.length === 0) {
    foulReason = '击球后无球碰库';
  }

  // 开放球台：本杆第一个合法落袋的目标球决定球组
  let assignedGroup: Group | null = null;
  if (before.openTable && !foulReason) {
    const firstObj = objs.find((id) => groupOfBall(id) !== null);
    if (firstObj !== undefined) assignedGroup = groupOfBall(firstObj);
  }

  // 黑八去向
  if (eightPotted) {
    const legalWin = onEight && !foulReason && tracker.firstContact === 8;
    if (legalWin) {
      return {
        ...base,
        assignedGroup,
        gameOver: true,
        winner: shooter,
        winReason: '清台后合法打进黑八',
        headline: '黑八入袋！',
        detail: '清台后合法打进黑八',
        tone: 'good',
      };
    }
    const reason = !onEight
      ? '提前打进黑八'
      : foulReason
        ? `打进黑八但犯规：${foulReason}`
        : '黑八犯规';
    return {
      ...base,
      foul: true,
      foulReason: reason,
      assignedGroup,
      gameOver: true,
      winner: other,
      winReason: reason,
      headline: '黑八入袋',
      detail: reason,
      tone: 'bad',
    };
  }

  if (foulReason) {
    return {
      ...base,
      foul: true,
      foulReason,
      assignedGroup,
      nextBallInHand: true,
      headline: '犯规',
      detail: `${foulReason} · 对手获得自由球`,
      tone: 'bad',
    };
  }

  // 是否继续出杆：本杆打进了己方球（开放球台则以新确定的球组为准）
  const groupForShooter = assignedGroup ?? shooterGroup;
  const pottedOwn = onEight
    ? objs.filter((id) => id === 8)
    : groupForShooter
      ? objs.filter((id) => groupOfBall(id) === groupForShooter)
      : [];
  const cont = pottedOwn.length > 0;

  if (assignedGroup) {
    return {
      ...base,
      assignedGroup,
      continueTurn: cont,
      headline: '球组确定',
      detail: `本局你的球组：${groupLabel(assignedGroup)} · 继续击球`,
      tone: 'good',
    };
  }
  return {
    ...base,
    continueTurn: cont,
    headline: cont ? '进球！继续击球' : '未进球',
    detail: cont ? '手感不错，继续出杆' : '轮到对手出杆',
    tone: cont ? 'good' : 'neutral',
  };
}
