import {
  forecastFromHistory,
  type DataPoint,
  type ForecastOutput,
} from '@common';

type WorkerRequest = {
  id: number;
  points: Array<{
    timestamp: number;
    temperature: number;
    humidity: number;
    airPressure: number;
  }>;
  horizons: number[];
  coords?: { latitude: number; longitude: number } | null;
};

type WorkerResponse =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'done'; output: ForecastOutput | null }
  | { id: number; type: 'error'; message: string };

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const { id, points, horizons, coords } = event.data;
  try {
    const hydrated: DataPoint[] = points.map((p) => ({
      timestamp: new Date(p.timestamp),
      temperature: p.temperature,
      humidity: p.humidity,
      airPressure: p.airPressure,
    }));
    const output = await forecastFromHistory(hydrated, {
      horizons,
      coords,
      onProgress: (progress) => {
        const msg: WorkerResponse = { id, type: 'progress', progress };
        self.postMessage(msg);
      },
    });
    const done: WorkerResponse = { id, type: 'done', output };
    self.postMessage(done);
  } catch (err) {
    const msg: WorkerResponse = {
      id,
      type: 'error',
      message: err instanceof Error ? err.message : 'Forecast worker failed.',
    };
    self.postMessage(msg);
  }
});
