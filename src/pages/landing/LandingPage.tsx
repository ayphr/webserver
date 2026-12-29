import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowRight, IconMenu, IconX } from '@tabler/icons-react';
import { Button } from '../../components/common';
import { EXTERNAL_URLS } from '../../lib/externalUrls';
import logoSvg from '../../assets/logo.svg';
import heroSceneSvg from '../../assets/hero-sensor-scene.svg';
import { GlyphScene } from './GlyphScene';
import { useViewportTier } from './useViewportTier';
import { useScrollReveal } from './useScrollReveal';
import {
  Capabilities,
  Faq,
  FinalCta,
  Hardware,
  HeroAppWindow,
  SiteFooter,
  SqlSection,
} from './LandingSections';
import { PricingSection } from './PricingSection';
import './landing-tokens.css';
import './LandingPage.css';

const NAV_LINKS = [
  { href: '#product', label: 'Product' },
  { href: '#queries', label: 'Queries' },
  { href: '#hardware', label: 'Hardware' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#faq', label: 'FAQ' },
];

const HERO_WORDS: ReadonlyArray<{ text: string; tone: 'bright' | 'muted' }> = [
  { text: 'Sensor', tone: 'bright' },
  { text: 'data,', tone: 'bright' },
  { text: 'without', tone: 'muted' },
  { text: 'the', tone: 'muted' },
  { text: 'plumbing', tone: 'bright' },
];

type IntroPhase = 'words' | 'settle' | 'done';

const Reveal = ({ children }: { children: React.ReactNode }) => {
  const { ref, revealed } = useScrollReveal();
  return (
    <div ref={ref} className={`lp-reveal ${revealed ? 'is-revealed' : ''}`}>
      {children}
    </div>
  );
};

export const LandingPage = () => {
  const tier = useViewportTier();
  const isPhone = tier === 'phone';
  const isDesktop = tier === 'desktop';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const heroCopyRef = useRef<HTMLDivElement>(null);

  const [introPhase, setIntroPhase] = useState<IntroPhase>(() => {
    if (typeof window === 'undefined') return 'done';
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'done';
    if (!window.matchMedia('(min-width: 961px)').matches) return 'done';
    if (window.scrollY > 40) return 'done';
    return 'words';
  });

  // Compute GPU transform offset so desktop hero copy begins dead-center in the viewport
  // and glides smoothly into its normal left-aligned position on 'settle'.
  useLayoutEffect(() => {
    const node = heroCopyRef.current;
    if (!node) return;
    if (!isDesktop || introPhase !== 'words') {
      node.style.removeProperty('--intro-tx');
      node.style.removeProperty('--intro-ty');
      return;
    }

    const rect = node.getBoundingClientRect();
    const tx = window.innerWidth / 2 - (rect.left + rect.width / 2);
    const ty = window.innerHeight / 2 - (rect.top + rect.height / 2);
    node.style.setProperty('--intro-tx', `${Math.round(tx)}px`);
    node.style.setProperty('--intro-ty', `${Math.round(ty)}px`);
  }, [isDesktop, introPhase]);

  useEffect(() => {
    if (introPhase === 'done') return;

    const settleTimer = window.setTimeout(() => {
      setIntroPhase('settle');
    }, 950);

    const doneTimer = window.setTimeout(() => {
      setIntroPhase('done');
    }, 2050);

    const handleScroll = () => {
      if (window.scrollY > 24) {
        setIntroPhase('done');
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      window.clearTimeout(settleTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [isDesktop, introPhase]);



  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  const glyphCell = 9;
  const heroSubtitle = isPhone
    ? 'Live readings, SQL queries and alerts in one dashboard.'
    : 'Ayphr collects live readings from your sensors, lets you query history in SQL and routes alerts from one dashboard.';

  const introClass = isDesktop ? `is-intro-${introPhase}` : 'is-intro-simple';

  return (
    <div className={`landing-page is-${tier} ${introClass}`}>
      <a className="skip-link sr-only" href="#main">
        Skip to content
      </a>

      <header className="lp-nav">
        <div className="lp-nav__inner">
          <div className="lp-nav__left">
            <Link to="/" className="lp-brand">
              <img src={logoSvg} alt="" width={22} height={22} className="lp-brand__logo" />
              <span>Ayphr</span>
            </Link>

            {isDesktop && (
              <nav className="lp-nav__links" aria-label="Page sections">
                {NAV_LINKS.map((link) => (
                  <a key={link.href} href={link.href}>
                    {link.label}
                  </a>
                ))}
              </nav>
            )}
          </div>

          <div className="lp-nav__actions">
            {!isPhone && (
              <Link to="/auth/login" className="lp-nav__signin">
                Sign in
              </Link>
            )}
            <Button to="/auth/register" variant="primary" className="lp-btn lp-btn--nav">
              {isPhone ? 'Start' : 'Get started'}
            </Button>
            {!isDesktop && (
              <button
                type="button"
                className="lp-nav__toggle"
                aria-expanded={menuOpen}
                aria-controls={menuId}
                aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                {menuOpen ? (
                  <IconX size={20} stroke={1.6} aria-hidden="true" />
                ) : (
                  <IconMenu size={20} stroke={1.6} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>

        {!isDesktop && (
          <nav
            id={menuId}
            className={`lp-nav__drawer ${menuOpen ? 'is-open' : ''}`}
            aria-label="Mobile navigation"
            aria-hidden={!menuOpen}
          >
            <div className="lp-nav__drawer-inner">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  tabIndex={menuOpen ? 0 : -1}
                  onClick={() => setMenuOpen(false)}
                >
                  {link.label}
                </a>
              ))}
              {isPhone && (
                <>
                  <a
                    href={EXTERNAL_URLS.store}
                    target="_blank"
                    rel="noopener noreferrer"
                    tabIndex={menuOpen ? 0 : -1}
                    onClick={() => setMenuOpen(false)}
                  >
                    Shop hardware
                  </a>
                  <Link
                    to="/auth/login"
                    className="lp-nav__drawer-signin"
                    tabIndex={menuOpen ? 0 : -1}
                    onClick={() => setMenuOpen(false)}
                  >
                    Sign in
                  </Link>
                </>
              )}
            </div>
          </nav>
        )}
      </header>

      <main id="main" className="lp-main">
        <section className="lp-hero" aria-labelledby="hero-title">
          {isDesktop && (
            <div className="lp-hero__backdrop" aria-hidden="true">
              <img src={heroSceneSvg} alt="" width={1600} height={900} className="lp-hero__scene-image" />
              <GlyphScene src={heroSceneSvg} cell={glyphCell} />
            </div>
          )}

          <div className="lp-hero__inner">
            <div ref={heroCopyRef} className="lp-hero__copy">
              <h1 id="hero-title" className="lp-hero__title">
                {HERO_WORDS.map((word, index) => (
                  <span
                    key={word.text}
                    className={`lp-word lp-word--${word.tone}`}
                    style={{ '--word-i': index } as React.CSSProperties}
                  >
                    {word.text}
                    {index < HERO_WORDS.length - 1 ? ' ' : ''}
                  </span>
                ))}
              </h1>
              <p className="lp-hero__subtitle">{heroSubtitle}</p>
              <div className="lp-hero__actions">
                <Button to="/auth/register" variant="primary" className="lp-btn lp-btn--primary">
                  <span>Start for free</span>
                  <IconArrowRight size={16} stroke={1.75} aria-hidden="true" />
                </Button>
                <Button
                  href={EXTERNAL_URLS.store}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="secondary"
                  className="lp-btn lp-btn--secondary"
                >
                  Shop hardware
                </Button>
              </div>
            </div>

            <HeroAppWindow tier={tier} />
          </div>
        </section>

        <Reveal>
          <Capabilities tier={tier} />
        </Reveal>
        <Reveal>
          <SqlSection tier={tier} />
        </Reveal>
        <Reveal>
          <Hardware tier={tier} />
        </Reveal>
        <Reveal>
          <PricingSection tier={tier} />
        </Reveal>
        <Reveal>
          <Faq />
        </Reveal>
        <Reveal>
          <FinalCta />
        </Reveal>
      </main>

      <Reveal>
        <SiteFooter tier={tier} />
      </Reveal>
    </div>
  );
};
