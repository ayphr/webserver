import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconPlayerPause,
  IconPlayerPlay,
  IconRotateClockwise,
  IconShare,
  IconX,
} from '@tabler/icons-react';
import { api } from '../../lib/api';
import { useTemperatureUnit } from '../../context';
import {
  buildYearInReviewShareText,
  formatMonthLabel,
  formatMonthShort,
  renderYearInReviewPoster,
} from '../../lib/yearInReview';
import './YearInReviewModal.css';

const SLIDE_COUNT = 8;
const AUTO_ADVANCE_MS = 6500;

type YearInReviewModalProps = {
  isOpen: boolean;
  year: number;
  onClose: () => void;
};

function detectNativeShareSupport(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare === 'function') {
    try {
      return navigator.canShare({ title: 'Ayphr', text: 'Year in Review' });
    } catch {
      return false;
    }
  }
  return true;
}

export function YearInReviewModal({ isOpen, year, onClose }: YearInReviewModalProps) {
  const { format: formatTemp } = useTemperatureUnit();
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [canShare] = useState<boolean>(() => detectNativeShareSupport());
  const remainingMsRef = useRef<number>(AUTO_ADVANCE_MS);
  const startedAtRef = useRef<number | null>(null);
  const lastSlideRef = useRef<number>(0);

  const timezone = typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    : 'UTC';

  const reviewQuery = useQuery({
    queryKey: ['teams', 'yearInReview', year, timezone],
    queryFn: () => api.teams.yearInReview(year, timezone),
    enabled: isOpen,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  useEffect(() => {
    if (!isOpen) return;
    setSlide(0);
    setPaused(false);
    setShareStatus(null);
    remainingMsRef.current = AUTO_ADVANCE_MS;
    startedAtRef.current = null;
    lastSlideRef.current = 0;
  }, [isOpen, year]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !reviewQuery.data || slide >= SLIDE_COUNT - 1) return;
    if (lastSlideRef.current !== slide) {
      remainingMsRef.current = AUTO_ADVANCE_MS;
      lastSlideRef.current = slide;
    }
    if (paused) {
      if (startedAtRef.current !== null) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
        startedAtRef.current = null;
      }
      return;
    }
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      startedAtRef.current = null;
      remainingMsRef.current = AUTO_ADVANCE_MS;
      setSlide((current) => Math.min(SLIDE_COUNT - 1, current + 1));
    }, remainingMsRef.current);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, paused, slide, reviewQuery.data]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') setSlide((s) => Math.min(SLIDE_COUNT - 1, s + 1));
      if (event.key === 'ArrowLeft') setSlide((s) => Math.max(0, s - 1));
      if (event.key === ' ') {
        event.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const data = reviewQuery.data;
  const isLastSlide = slide >= SLIDE_COUNT - 1;

  const handleDownload = async () => {
    if (!data) return;
    setIsExporting(true);
    setShareStatus(null);
    try {
      const blob = await renderYearInReviewPoster(data, formatTemp);
      if (!blob) {
        setShareStatus('Could not generate image.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `ayphr-${data.year}-year-in-review.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setShareStatus('Saved PNG poster.');
    } catch {
      setShareStatus('Download failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleShare = async () => {
    if (!data || !canShare) return;
    setIsExporting(true);
    setShareStatus(null);
    const shareText = buildYearInReviewShareText(data, formatTemp);
    try {
      const blob = await renderYearInReviewPoster(data, formatTemp);
      const file = blob
        ? new File([blob], `ayphr-${data.year}-year-in-review.png`, { type: 'image/png' })
        : null;

      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: `${data.teamName} — ${data.year} Year in Review`,
          text: shareText,
          files: [file],
        });
      } else {
        await navigator.share({
          title: `${data.teamName} — ${data.year} Year in Review`,
          text: shareText,
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setShareStatus('Could not open share sheet.');
    } finally {
      setIsExporting(false);
    }
  };

  const maxMonthCount = data
    ? Math.max(1, ...data.monthlyCounts.map((m) => m.count))
    : 1;

  const renderChapter = () => {
    if (!data) return null;
    const coverageNote = data.coverage.monthsActive > 0
      ? `Covering ${data.coverage.monthsActive} ${data.coverage.monthsActive === 1 ? 'month' : 'months'} (${formatMonthShort(data.coverage.monthsCovered[0]!)}–${formatMonthShort(data.coverage.monthsCovered[data.coverage.monthsCovered.length - 1]!)})`
      : `No readings recorded for ${data.year} yet.`;

    switch (slide) {
      case 0:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">01 / {String(SLIDE_COUNT).padStart(2, '0')} · Year in Review</span>
              <h2 className="yir-display">{data.year}</h2>
              <p className="yir-headline">{data.teamName}</p>
              <p className="yir-lead">{coverageNote}</p>
            </div>
          </div>
        );
      case 1:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">02 / {String(SLIDE_COUNT).padStart(2, '0')} · Data collected</span>
              <h2 className="yir-display">{data.totalDataPoints.toLocaleString()}</h2>
              <p className="yir-lead">readings logged across {data.activeDays} active {data.activeDays === 1 ? 'day' : 'days'}.</p>
            </div>
            <div className="yir-metrics">
              <div className="yir-metric">
                <span className="yir-metric__label">Daily average</span>
                <span className="yir-metric__value">{data.avgPerDay.toLocaleString()}</span>
                <span className="yir-metric__meta">per active day</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Busiest day</span>
                <span className="yir-metric__value">{data.busiestDay ? data.busiestDay.count.toLocaleString() : '—'}</span>
                <span className="yir-metric__meta">{data.busiestDay ? data.busiestDay.date : 'No readings yet'}</span>
              </div>
            </div>
          </div>
        );
      case 2:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">03 / {String(SLIDE_COUNT).padStart(2, '0')} · Temperature</span>
              <h2 className="yir-headline">The highs and lows of {data.year}</h2>
            </div>
            <div className="yir-metrics">
              <div className="yir-metric">
                <span className="yir-metric__label">Highest</span>
                <span className="yir-metric__value">{data.metrics.temperature.max ? formatTemp(data.metrics.temperature.max.value) : '—'}</span>
                {data.metrics.temperature.max && (
                  <span className="yir-metric__meta">{data.metrics.temperature.max.deviceName ?? `#${data.metrics.temperature.max.deviceSerial}`}</span>
                )}
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Lowest</span>
                <span className="yir-metric__value">{data.metrics.temperature.min ? formatTemp(data.metrics.temperature.min.value) : '—'}</span>
                {data.metrics.temperature.min && (
                  <span className="yir-metric__meta">{data.metrics.temperature.min.deviceName ?? `#${data.metrics.temperature.min.deviceSerial}`}</span>
                )}
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Warmest month</span>
                <span className="yir-metric__value">{data.warmestMonth ? formatMonthShort(data.warmestMonth.month) : '—'}</span>
                {data.warmestMonth && <span className="yir-metric__meta">{formatTemp(data.warmestMonth.average)} avg</span>}
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Coolest month</span>
                <span className="yir-metric__value">{data.coolestMonth ? formatMonthShort(data.coolestMonth.month) : '—'}</span>
                {data.coolestMonth && <span className="yir-metric__meta">{formatTemp(data.coolestMonth.average)} avg</span>}
              </div>
            </div>
          </div>
        );
      case 3:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">04 / {String(SLIDE_COUNT).padStart(2, '0')} · Atmosphere</span>
              <h2 className="yir-headline">Humidity &amp; barometric range</h2>
            </div>
            <div className="yir-metrics">
              <div className="yir-metric">
                <span className="yir-metric__label">Highest humidity</span>
                <span className="yir-metric__value">{data.metrics.humidity.max ? `${data.metrics.humidity.max.value.toFixed(0)}%` : '—'}</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Lowest humidity</span>
                <span className="yir-metric__value">{data.metrics.humidity.min ? `${data.metrics.humidity.min.value.toFixed(0)}%` : '—'}</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Highest pressure</span>
                <span className="yir-metric__value">{data.metrics.airPressure.max ? `${data.metrics.airPressure.max.value.toFixed(1)} hPa` : '—'}</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Lowest pressure</span>
                <span className="yir-metric__value">{data.metrics.airPressure.min ? `${data.metrics.airPressure.min.value.toFixed(1)} hPa` : '—'}</span>
              </div>
            </div>
          </div>
        );
      case 4:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">05 / {String(SLIDE_COUNT).padStart(2, '0')} · Top device</span>
              <h2 className="yir-display">{data.topDevice ? (data.topDevice.name ?? `#${data.topDevice.serial}`) : '—'}</h2>
              <p className="yir-lead">
                {data.topDevice
                  ? `Logged ${data.topDevice.count.toLocaleString()} readings — ${data.topDevice.sharePct}% of your team’s data in ${data.year}.`
                  : 'No device readings recorded yet.'}
              </p>
            </div>
            {data.topDevice?.locationName && (
              <div className="yir-metrics">
                <div className="yir-metric">
                  <span className="yir-metric__label">Location</span>
                  <span className="yir-metric__value">{data.topDevice.locationName}</span>
                </div>
              </div>
            )}
          </div>
        );
      case 5:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">06 / {String(SLIDE_COUNT).padStart(2, '0')} · Top location</span>
              <h2 className="yir-display">{data.topLocation ? data.topLocation.name : 'Unassigned'}</h2>
              <p className="yir-lead">
                {data.topLocation
                  ? `${data.topLocation.count.toLocaleString()} readings (${data.topLocation.sharePct}% share)${data.topLocation.avgTemp !== null ? ` · ${formatTemp(data.topLocation.avgTemp)} average` : ''}.`
                  : 'Assign devices to locations to unlock location highlights.'}
              </p>
            </div>
          </div>
        );
      case 6:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">07 / {String(SLIDE_COUNT).padStart(2, '0')} · Momentum</span>
              <h2 className="yir-headline">By the months &amp; team activity</h2>
            </div>
            {data.monthlyCounts.length > 0 && (
              <div className="yir-timeline" aria-label="Monthly readings">
                {data.monthlyCounts.map((m) => (
                  <div
                    key={m.month}
                    className="yir-timeline__col"
                    title={`${formatMonthLabel(m.month)}: ${m.count.toLocaleString()}`}
                  >
                    <div
                      className="yir-timeline__bar"
                      style={{ height: `${Math.max(8, (m.count / maxMonthCount) * 100)}%` }}
                    />
                    <span className="yir-timeline__label">{formatMonthShort(m.month)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="yir-metrics">
              <div className="yir-metric">
                <span className="yir-metric__label">Saved queries</span>
                <span className="yir-metric__value">{data.activity.savedQueries.toLocaleString()}</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Saved forecasts</span>
                <span className="yir-metric__value">{data.activity.savedForecasts.toLocaleString()}</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Alerts</span>
                <span className="yir-metric__value">{data.activity.alertsConfigured.toLocaleString()}</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Credits used</span>
                <span className="yir-metric__value">{data.activity.creditsSpent.toLocaleString()}</span>
              </div>
            </div>
          </div>
        );
      default:
        return (
          <div key={slide} className="yir-chapter">
            <div className="yir-chapter__head">
              <span className="yir-kicker">08 / {String(SLIDE_COUNT).padStart(2, '0')} · Summary</span>
              <h2 className="yir-headline">{data.teamName} · {data.year}</h2>
              <p className="yir-lead">{data.activeDays} active days across {data.activity.devicesCount} devices and {data.activity.membersCount} team members.</p>
            </div>
            <div className="yir-metrics">
              <div className="yir-metric">
                <span className="yir-metric__label">Total readings</span>
                <span className="yir-metric__value">{data.totalDataPoints.toLocaleString()}</span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Temperature range</span>
                <span className="yir-metric__value">
                  {data.metrics.temperature.min && data.metrics.temperature.max
                    ? `${formatTemp(data.metrics.temperature.min.value, { short: true })} – ${formatTemp(data.metrics.temperature.max.value, { short: true })}`
                    : '—'}
                </span>
              </div>
              <div className="yir-metric">
                <span className="yir-metric__label">Top device</span>
                <span className="yir-metric__value">{data.topDevice ? (data.topDevice.name ?? `#${data.topDevice.serial}`) : '—'}</span>
              </div>
            </div>
            <div className="yir-exports">
              <button
                type="button"
                className="yir-btn yir-btn--primary"
                disabled={isExporting}
                onClick={() => void handleDownload()}
              >
                <IconDownload size={16} strokeWidth={1.5} aria-hidden="true" />
                Download PNG
              </button>
              {canShare && (
                <button
                  type="button"
                  className="yir-btn"
                  disabled={isExporting}
                  onClick={() => void handleShare()}
                >
                  <IconShare size={16} strokeWidth={1.5} aria-hidden="true" />
                  Share
                </button>
              )}
            </div>
            {shareStatus && <p className="yir-status" role="status">{shareStatus}</p>}
          </div>
        );
    }
  };

  return (
    <section
      className="yir-screen"
      role="region"
      aria-label={`${year} Year in Review`}
    >
      <div className="yir-screen__ambient" aria-hidden="true" />
      <div className="yir-screen__inner">
        <header className="yir-header">
          <div className="yir-header__brand">
            <span className="yir-header__dot" aria-hidden="true" />
            <span>ayphr · {year}</span>
          </div>
          <div className="yir-header__actions">
            {data && !isLastSlide && (
              <button
                type="button"
                className="yir-icon-btn"
                aria-label={paused ? 'Resume auto-advance' : 'Pause auto-advance'}
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? <IconPlayerPlay size={16} strokeWidth={1.5} /> : <IconPlayerPause size={16} strokeWidth={1.5} />}
              </button>
            )}
            <button
              type="button"
              className="yir-icon-btn"
              aria-label="Close Year in Review"
              onClick={onClose}
            >
              <IconX size={18} strokeWidth={1.5} />
            </button>
          </div>
        </header>

        <main className="yir-stage">
          {reviewQuery.isPending ? (
            <div className="yir-state">
              <h2 className="yir-headline">Loading {year}</h2>
              <p className="yir-lead">Gathering your team’s readings and highlights.</p>
            </div>
          ) : reviewQuery.error ? (
            <div className="yir-state">
              <h2 className="yir-headline">Could not load {year}</h2>
              <p className="yir-lead">{reviewQuery.error instanceof Error ? reviewQuery.error.message : 'Try again in a moment.'}</p>
              <button
                type="button"
                className="yir-btn yir-btn--primary"
                onClick={() => void reviewQuery.refetch()}
              >
                Retry
              </button>
            </div>
          ) : renderChapter()}
        </main>

        <footer className="yir-footer">
          <button
            type="button"
            className="yir-btn"
            disabled={!data || slide === 0}
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
          >
            <IconChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>Back</span>
          </button>

          <div className="yir-chapters" role="tablist" aria-label="Chapters">
            {Array.from({ length: SLIDE_COUNT }).map((_, index) => (
              <button
                key={index}
                type="button"
                role="tab"
                disabled={!data}
                aria-selected={slide === index}
                aria-label={`Chapter ${index + 1}`}
                className={`yir-chapters__seg ${index < slide ? 'is-done' : ''} ${index === slide ? 'is-active' : ''}`}
                onClick={() => setSlide(index)}
              />
            ))}
          </div>

          {!isLastSlide ? (
            <button
              type="button"
              className="yir-btn yir-btn--next"
              disabled={!data}
              onClick={() => setSlide((s) => Math.min(SLIDE_COUNT - 1, s + 1))}
            >
              {data && (
                <span
                  key={slide}
                  className={`yir-btn__progress ${paused ? 'is-paused' : ''}`}
                  style={{ animationDuration: `${AUTO_ADVANCE_MS}ms` }}
                  aria-hidden="true"
                />
              )}
              <span className="yir-btn__content">
                <span>Next</span>
                <IconChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="yir-btn"
              disabled={!data}
              onClick={() => {
                remainingMsRef.current = AUTO_ADVANCE_MS;
                startedAtRef.current = null;
                lastSlideRef.current = 0;
                setSlide(0);
                setPaused(false);
              }}
            >
              <IconRotateClockwise size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>Replay</span>
            </button>
          )}
        </footer>
      </div>
    </section>
  );
}
