import { useEffect, useState } from 'react';

export type ViewportTier = 'phone' | 'tablet' | 'desktop';

const PHONE_QUERY = '(max-width: 640px)';
const TABLET_QUERY = '(min-width: 641px) and (max-width: 960px)';

const getTier = (): ViewportTier => {
  if (typeof window === 'undefined' || !window.matchMedia) return 'desktop';
  if (window.matchMedia(PHONE_QUERY).matches) return 'phone';
  if (window.matchMedia(TABLET_QUERY).matches) return 'tablet';
  return 'desktop';
};

/**
 * Returns the active landing-page device tier so components can adapt their
 * rendered content and controls for phones, tablets, and desktops.
 */
export const useViewportTier = (): ViewportTier => {
  const [tier, setTier] = useState<ViewportTier>(getTier);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;

    const phoneMq = window.matchMedia(PHONE_QUERY);
    const tabletMq = window.matchMedia(TABLET_QUERY);

    const handleChange = () => setTier(getTier());
    handleChange();

    phoneMq.addEventListener('change', handleChange);
    tabletMq.addEventListener('change', handleChange);

    return () => {
      phoneMq.removeEventListener('change', handleChange);
      tabletMq.removeEventListener('change', handleChange);
    };
  }, []);

  return tier;
};
