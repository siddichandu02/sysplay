/**
 * Tells the learner about an achievement the moment they earn it, wherever on
 * the site that happens. Mount once, inside the router. Renders nothing.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { earnedAchievements } from '../../lessons/achievements';
import { getProgress, subscribeProgress } from '../../lessons/progress';
import { PROGRESS_PATH } from '../../shell/routes';
import { showToast } from '../../ui/toast';

/** Watches the saved progress for new achievements. */
export function AchievementNews() {
  const navigate = useNavigate();
  useEffect(() => {
    let known = new Set(earnedAchievements(getProgress()).map(({ id }) => id));
    return subscribeProgress(() => {
      const earned = earnedAchievements(getProgress());
      for (const { id, title, task } of earned) {
        if (known.has(id)) continue;
        showToast({
          title: `Achievement: ${title}`,
          description: task,
          tone: 'success',
          action: { label: 'See all', onClick: () => void navigate(PROGRESS_PATH) },
        });
      }
      known = new Set(earned.map(({ id }) => id));
    });
  }, [navigate]);
  return null;
}
