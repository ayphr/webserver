import { IconSparkle, IconSparkle2, IconSparkles2, IconSparkles, IconTool } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { BADGES, normalizePlanTier, type BadgeId, type IconId } from '@common';

export const ICONS: Record<IconId, ReactNode> = {
  plus: <IconSparkle size={16} strokeWidth={1.5} />,
  star: <IconSparkle2 size={16} strokeWidth={1.5} />,
  stars: <IconSparkles2 size={16} strokeWidth={1.5} />,
  '3-stars': <IconSparkles size={16} strokeWidth={1.5} />,
  staff: <IconTool size={16} strokeWidth={1.5} />,
};

export function getBadgeIcon(badgeId: BadgeId | string): ReactNode {
  const direct = BADGES.find((badge) => badge.id === badgeId)?.iconId;
  const fallback = !direct ? BADGES.find((badge) => badge.id === normalizePlanTier(badgeId))?.iconId : undefined;
  const iconId = direct ?? fallback;
  return iconId ? ICONS[iconId] : null;
}
