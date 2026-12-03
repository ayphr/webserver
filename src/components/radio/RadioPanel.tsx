import { useEffect, useRef } from 'react';
import { IconPlayerPause, IconPlayerPlay, IconVolume, IconVolume2 } from '@tabler/icons-react';
import { Slider } from '../common';
import { useRadio } from '../../context';
import './RadioPanel.css';

export const RadioPanel = () => {
  const { isPlaying, isLoading, error, volume, getAnalyserNode, toggle, setVolume } = useRadio();
  const visualizerRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = visualizerRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    let frame = 0;
    const syncCanvasSize = (width: number, height: number) => {
      const ratio = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width === pixelWidth && canvas.height === pixelHeight) return;
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const drawIdleLine = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      syncCanvasSize(width, height);
      context.clearRect(0, 0, width, height);
      context.fillStyle = 'rgba(255, 255, 255, 0.18)';
      context.fillRect(0, Math.floor(height / 2), width, 1);
    };

    if (!isPlaying) {
      drawIdleLine();
      return;
    }

    const analyser = getAnalyserNode();
    if (!analyser) {
      drawIdleLine();
      return;
    }

    const spectrum = new Uint8Array(analyser.frequencyBinCount);
    const barCount = 32;
    const sampleRate = analyser.context.sampleRate;
    const binWidth = sampleRate / analyser.fftSize;
    const minBin = Math.max(1, Math.floor(55 / binWidth));
    const maxBin = Math.min(spectrum.length, Math.ceil(9000 / binWidth));
    const draw = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) {
        frame = requestAnimationFrame(draw);
        return;
      }

      syncCanvasSize(width, height);
      context.clearRect(0, 0, width, height);
      analyser.getByteFrequencyData(spectrum);

      const slotWidth = width / barCount;
      const barWidth = Math.max(1, slotWidth * 0.48);
      const center = height / 2;
      for (let index = 0; index < barCount; index++) {
        const low = Math.max(1, Math.floor(minBin * (maxBin / minBin) ** (index / barCount)));
        const high = Math.max(
          low + 1,
          Math.floor(minBin * (maxBin / minBin) ** ((index + 1) / barCount)),
        );
        let energy = 0;
        for (let bin = low; bin < high; bin++) energy += spectrum[bin] ?? 0;
        const magnitude = energy / Math.max(1, high - low) / 255;
        const barHeight = 1 + magnitude * (height * 0.46);
        context.fillStyle = `rgba(255, 255, 255, ${0.24 + magnitude * 0.7})`;
        context.fillRect(
          index * slotWidth + (slotWidth - barWidth) / 2,
          center - barHeight,
          barWidth,
          barHeight * 2,
        );
      }

      frame = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(frame);
  }, [getAnalyserNode, isPlaying]);

  return (
    <section className="radio" aria-label="Lofi radio player">
      <div className="radio__card">
        <div className="radio__art" aria-hidden="true">
          <canvas className="radio__visualizer" ref={visualizerRef} />
        </div>

        <div className="radio__program">
          <button
            type="button"
            className={`radio__play ${isPlaying ? 'radio__play--active' : ''}`}
            onClick={() => { void toggle(); }}
            aria-label={isLoading ? 'Loading radio' : isPlaying ? 'Pause radio' : 'Play radio'}
            aria-pressed={isPlaying}
            disabled={isLoading}
          >
            {isPlaying
              ? <IconPlayerPause size={24} strokeWidth={1.75} />
              : <IconPlayerPlay size={24} strokeWidth={1.75} />}
          </button>
        </div>

        <div className="radio__volume">
          <div className="radio__volume-heading">
            <span>Volume</span>
            <span>{Math.round(volume * 100)}%</span>
          </div>
          <Slider
            value={volume}
            onChange={setVolume}
            ariaLabel="Radio volume"
            leadingIcon={volume === 0 ? <IconVolume size={18} /> : <IconVolume2 size={18} />}
          />
        </div>

        {error && <p className="radio__error" role="alert">{error}</p>}
      </div>
    </section>
  );
};

export default RadioPanel;
