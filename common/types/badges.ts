export type Badge = {
  id: BadgeId;
  name: string;
  iconId: IconId;
};

export type IconId = 'plus' | 'star' | 'stars' | '3-stars' | 'staff';

export type BadgeId =
  | 'plus'
  | 'pro'
  | 'business'
  | 'staff';

export const BADGES: Badge[] = [
  // Subscriptions
  {
    id: 'plus',
    name: 'Plus',
    iconId: 'plus',
  },
  {
    id: 'pro',
    name: 'Pro',
    iconId: 'star',
  },
  {
    id: 'business',
    name: 'Business',
    iconId: 'stars',
  },

  // Roles
  {
    id: 'staff',
    name: 'Staff',
    iconId: 'staff',
  },
];
