export type Badge = {
  id: BadgeId;
  name: string;
  iconId: IconId;
};

export type IconId = 'plus' | 'star' | 'stars' | '3-stars' | 'staff';

export type BadgeId =
  | 'plus'
  | 'ultra'
  | 'staff';

export const BADGES: Badge[] = [
  // Subscriptions
  {
    id: 'plus',
    name: 'Plus',
    iconId: 'star',
  },
  {
    id: 'ultra',
    name: 'Ultra',
    iconId: 'stars',
  },

  // Roles
  {
    id: 'staff',
    name: 'Staff',
    iconId: 'staff',
  },
];
