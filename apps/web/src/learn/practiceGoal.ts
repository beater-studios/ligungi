import type { PracticeGoal } from '@ligungi/content';
import type { Messages } from '../i18n/index.ts';

export const practiceGoalText = (t: Messages, goal: PracticeGoal): string =>
  goal.kind === 'mate' ? t.practice.goalMate(goal.moves) : goal.kind === 'win' ? t.practice.goalWin(goal.moves) : t.practice.goalSurvive(goal.moves);
