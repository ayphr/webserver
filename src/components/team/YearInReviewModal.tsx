import { useEffect, useState } from 'react';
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

export function YearInReviewModal({ isOpen, year, onClose }: YearInReviewModalProps) {
  const { format: formatTemp } = useTemperatureUnit();
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const timezone = typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    : 'UTC';

  const reviewQuery = useQuery({
    queryKey: ['teams', 'yearInReview', year, timezone],
    queryFn: () => api.teams.yearInReview(year, timezone),
    enabled: isOpen,
  });

  useEffect(() => {
    if (!isOpen) return;
    setSlide(0);
    setPaused(false);
    setShareStatus(null);
  }, [isOpen, year]);

  useEffect(() => {
    if (!isOpen || paused || !reviewQuery.data || slide >= SLIDE_COUNT - 1) return;
    const timer = window.setTimeout(() => {
      setSlide((current) => Math.min(SLIDE_COUNT - 1, current + 1));
    }, AUTO_ADVANCE_MS);
    return () => window.clearTimeout(timer);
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

  const handleDownload = async () => {
    if (!data) return;
    setIsExporting(true);
    setShareStatus(null);
    try {
      const blob = await renderYearInReviewPoster(data, formatTemp);
      if (!blob) {
        setShareStatus('Could not generate image');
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
      setShareStatus('Saved PNG poster');
    } catch {
      setShareStatus('Download failed');
    } finally {
      setIsExporting(false);
    }
  };

  const handleShare = async () => {
    if (!data) return;
    setIsExporting(true);
    setShareStatus(null);
    const shareText = buildYearInReviewShareText(data, formatTemp);
    try {
      const blob = await renderYearInReviewPoster(data, formatTemp);
      const file = blob
        ? new File([blob], `ayphr-${data.year}-year-in-review.png`, { type: 'image/png' })
        : null;

      if (navigator.share) {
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
        setShareStatus('Shared');
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        setShareStatus('Summary copied to clipboard');
      } else {
        setShareStatus('Sharing not supported in this browser');
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setShareStatus('Could not share');
    } finally {
      setIsExporting(false);
    }
  };

  const maxMonthCount = data
    ? Math.max(1, ...data.monthlyCounts.map((m) => m.count))
    : 1;

  const renderSlide = () => {
    if (!data) return null;
    const coverageNote = data.coverage.monthsActive > 0
      ? `Based on ${data.coverage.monthsActive} ${data.coverage.monthsActive === 1 ? 'month' : 'months'} of data (${formatMonthShort(data.coverage.monthsCovered[0]!)}–${formatMonthShort(data.coverage.monthsCovered[data.coverage.monthsCovered.length - 1]!)})`
      : `No readings recorded for ${data.year} yet.`;

    switch (slide) {
      case 0:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">Year in Review</span>
            <h2 className="yir-hero">{data.year}</h2>
            <p className="yir-title">{data.teamName}</p>
            <p className="yir-sub">{coverageNote}</p>
          </div>
        );
      case 1:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">Data collected</span>
            <h2 className="yir-hero">{data.totalDataPoints.toLocaleString()}</h2>
            <p className="yir-sub">readings logged across {data.activeDays} active days.</p>
            <div className="yir-cards">
              <div className="yir-card">
                <span className="yir-card__label">Daily average</span>
                <span className="yir-card__value">{data.avgPerDay.toLocaleString()}</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Busiest day</span>
                <span className="yir-card__value">{data.busiestDay ? data.busiestDay.count.toLocaleString() : '—'}</span>
                {data.busiestDay && <span className="yir-card__meta">{data.busiestDay.date}</span>}
              </div>
            </div>
          </div>
        );
      case 2:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">Temperature story</span>
            <h2 className="yir-title">The highs and lows of {data.year}</h2>
            <div className="yir-cards">
              <div className="yir-card">
                <span className="yir-card__label">Highest</span>
                <span className="yir-card__value">{data.metrics.temperature.max ? formatTemp(data.metrics.temperature.max.value) : '—'}</span>
                {data.metrics.temperature.max && (
                  <span className="yir-card__meta">{data.metrics.temperature.max.deviceName ?? `#${data.metrics.temperature.max.deviceSerial}`}</span>
                )}
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Lowest</span>
                <span className="yir-card__value">{data.metrics.temperature.min ? formatTemp(data.metrics.temperature.min.value) : '—'}</span>
                {data.metrics.temperature.min && (
                  <span className="yir-card__meta">{data.metrics.temperature.min.deviceName ?? `#${data.metrics.temperature.min.deviceSerial}`}</span>
                )}
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Warmest month</span>
                <span className="yir-card__value">{data.warmestMonth ? formatMonthShort(data.warmestMonth.month) : '—'}</span>
                {data.warmestMonth && <span className="yir-card__meta">{formatTemp(data.warmestMonth.average)} avg</span>}
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Coolest month</span>
                <span className="yir-card__value">{data.coolestMonth ? formatMonthShort(data.coolestMonth.month) : '—'}</span>
                {data.coolestMonth && <span className="yir-card__meta">{formatTemp(data.coolestMonth.average)} avg</span>}
              </div>
            </div>
          </div>
        );
      case 3:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">Humidity &amp; pressure</span>
            <h2 className="yir-title">Atmosphere in numbers</h2>
            <div className="yir-cards">
              <div className="yir-card">
                <span className="yir-card__label">Highest humidity</span>
                <span className="yir-card__value">{data.metrics.humidity.max ? `${data.metrics.humidity.max.value.toFixed(0)}%` : '—'}</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Lowest humidity</span>
                <span className="yir-card__value">{data.metrics.humidity.min ? `${data.metrics.humidity.min.value.toFixed(0)}%` : '—'}</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Highest pressure</span>
                <span className="yir-card__value">{data.metrics.airPressure.max ? `${data.metrics.airPressure.max.value.toFixed(1)} hPa` : '—'}</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Lowest pressure</span>
                <span className="yir-card__value">{data.metrics.airPressure.min ? `${data.metrics.airPressure.min.value.toFixed(1)} hPa` : '—'}</span>
              </div>
            </div>
          </div>
        );
      case 4:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">Top device</span>
            <h2 className="yir-hero">{data.topDevice ? (data.topDevice.name ?? `Device ${data.topDevice.serial}`) : '—'}</h2>
            <p className="yir-sub">
              {data.topDevice
                ? `Logged ${data.topDevice.count.toLocaleString()} readings — ${data.topDevice.sharePct}% of your team’s data in ${data.year}.`
                : 'No device readings recorded yet.'}
            </p>
            {data.topDevice?.locationName && (
              <div className="yir-card">
                <span className="yir-card__label">Location</span>
                <span className="yir-card__value">{data.topDevice.locationName}</span>
              </div>
            )}
          </div>
        );
      case 5:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">Top location</span>
            <h2 className="yir-hero">{data.topLocation ? data.topLocation.name : 'Unassigned'}</h2>
            <p className="yir-sub">
              {data.topLocation
                ? `${data.topLocation.count.toLocaleString()} readings (${data.topLocation.sharePct}% share)${data.topLocation.avgTemp !== null ? ` · ${formatTemp(data.topLocation.avgTemp)} average` : ''}.`
                : 'Assign devices to locations to unlock location highlights.'}
            </p>
          </div>
        );
      case 6:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">By the months &amp; activity</span>
            <h2 className="yir-title">How your team stayed active</h2>
            {data.monthlyCounts.length > 0 && (
              <div className="yir-bars" aria-label="Monthly readings">
                {data.monthlyCounts.map((m) => (
                  <div key={m.month} className="yir-bar" title={`${formatMonthLabel(m.month)}: ${m.count.toLocaleString()}`}>
                    <div className="yir-bar__col" style={{ height: `${Math.max(8, (m.count / maxMonthCount) * 100)}%` }} />
                    <span className="yir-bar__label">{formatMonthShort(m.month)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="yir-cards">
              <div className="yir-card">
                <span className="yir-card__label">Saved queries</span>
                <span className="yir-card__value">{data.activity.savedQueries.toLocaleString()}</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Saved forecasts</span>
                <span className="yir-card__value">{data.activity.savedForecasts.toLocaleString()}</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Alerts</span>
                <span className="yir-card__value">{data.activity.alertsConfigured.toLocaleString()}</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Credits used</span>
                <span className="yir-card__value">{data.activity.creditsSpent.toLocaleString()}</span>
              </div>
            </div>
          </div>
        );
      default:
        return (
          <div className="yir-body">
            <span className="yir-eyebrow">{data.year} wrapped</span>
            <h2 className="yir-title">{data.teamName}</h2>
            <div className="yir-cards">
              <div className="yir-card yir-card--wide">
                <span className="yir-card__label">Total readings</span>
                <span className="yir-card__value">{data.totalDataPoints.toLocaleString()}</span>
                <span className="yir-card__meta">{data.activeDays} active days · {data.activity.devicesCount} devices · {data.activity.membersCount} members</span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Temp range</span>
                <span className="yir-card__value">
                  {data.metrics.temperature.min && data.metrics.temperature.max
                    ? `${formatTemp(data.metrics.temperature.min.value, { short: true })} – ${formatTemp(data.metrics.temperature.max.value, { short: true })}`
                    : '—'}
                </span>
              </div>
              <div className="yir-card">
                <span className="yir-card__label">Top device</span>
                <span className="yir-card__value">{data.topDevice ? (data.topDevice.name ?? `#${data.topDevice.serial}`) : '—'}</span>
              </div>
            </div>
            <div className="yir-nav-group" style={{ justifyContent: 'center', marginTop: 8 }}>
              <button
                type="button"
                className="yir-action-btn yir-action-btn--primary"
                disabled={isExporting}
                onClick={() => void handleDownload()}
              >
                <IconDownload size={16} />
                Download PNG
              </button>
              <button
                type="button"
                className="yir-action-btn"
                disabled={isExporting}
                onClick={() => void handleShare()}
              >
                <IconShare size={16} />
                Share
              </button>
            </div>
            {shareStatus && <p className="yir-share-status" role="status">{shareStatus}</p>}
          </div>
        );
    }
  };

  return (
    <div
      className="yir-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${year} Year in Review`}
      onClick={onClose}
    >
      <div
        className={`yir-story yir-story--slide-${slide}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="yir-progress" role="tablist" aria-label="Year in Review slides">
          {Array.from({ length: SLIDE_COUNT }).map((_, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              aria-selected={slide === index}
              aria-label={`Slide ${index + 1}`}
              className={`yir-progress__seg ${index < slide ? 'is-done' : ''} ${index === slide ? 'is-active' : ''}`}
              onClick={() => setSlide(index)}
            >
              <span className="yir-progress__fill" />
            </button>
          ))}
        </div>

        <div className="yir-top">
          <span className="yir-top__brand">Ayphr · {year}</span>
          <div className="yir-top__actions">
            {slide < SLIDE_COUNT - 1 && (
              <button
                type="button"
                className="yir-icon-btn"
                aria-label={paused ? 'Resume auto-advance' : 'Pause auto-advance'}
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? <IconPlayerPlay size={16} /> : <IconPlayerPause size={16} />}
              </button>
            )}
            <button type="button" className="yir-icon-btn" aria-label="Close Year in Review" onClick={onClose}>
              <IconX size={18} />
            </button>
          </div>
        </div>

        {reviewQuery.isPending ? (
          <div className="yir-loading">
            <p className="yir-title">Loading {year}...</p>
            <p className="yir-sub">Crunching your team’s numbers.</p>
          </div>
        ) : reviewQuery.error ? (
          <div className="yir-error">
            <p className="yir-title">Could not load {year}</p>
            <p className="yir-sub">{reviewQuery.error instanceof Error ? reviewQuery.error.message : 'Try again later.'}</p>
          </div>
        ) : renderSlide()}

        <div className="yir-footer">
          <button
            type="button"
            className="yir-action-btn"
            disabled={slide === 0}
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
          >
            <IconChevronLeft size={16} />
            Back
          </button>

          {slide < SLIDE_COUNT - 1 ? (
            <button
              type="button"
              className="yir-action-btn yir-action-btn--primary"
              onClick={() => setSlide((s) => Math.min(SLIDE_COUNT - 1, s + 1))}
            >
              Next
              <IconChevronRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="yir-action-btn"
              onClick={() => {
                setSlide(0);
                setPaused(false);
              }}
            >
              <IconRotateClockwise size={16} />
              Replay
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
