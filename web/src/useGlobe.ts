import { JulianDate, type Viewer } from "cesium";
import { useEffect, useRef, useState } from "react";

import { config } from "./config";
import { AircraftLayer, FootprintLayer, PointCloudLayer, createViewer } from "./viewer/scene";

export interface Globe {
  viewer: Viewer;
  footprints: FootprintLayer;
  cloud: PointCloudLayer;
  aircraft: AircraftLayer;
}

/** Creates the Cesium viewer once and tears it down on unmount. */
export function useGlobe(onPickFootprint: (itemId: string) => void) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [globe, setGlobe] = useState<Globe>();
  const pickRef = useRef(onPickFootprint);

  useEffect(() => {
    pickRef.current = onPickFootprint;
  }, [onPickFootprint]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const viewer = createViewer(container, config.ionToken);
    const footprints = new FootprintLayer(viewer, (id) => pickRef.current(id));
    const cloud = new PointCloudLayer(viewer);
    const aircraft = new AircraftLayer(viewer);
    setGlobe({ viewer, footprints, cloud, aircraft });
    return () => {
      aircraft.clear();
      cloud.destroy();
      footprints.destroy();
      viewer.destroy();
      setGlobe(undefined);
    };
  }, []);

  return { containerRef, globe };
}

export interface ClockState {
  start: Date;
  stop: Date;
  current: Date;
  playing: boolean;
  multiplier: number;
}

/** The Cesium clock as React state, refreshed a few times per second. */
export function useClock(viewer: Viewer | undefined): ClockState | undefined {
  const [state, setState] = useState<ClockState>();
  useEffect(() => {
    if (!viewer) return;
    let last = 0;
    const read = () => {
      const c = viewer.clock;
      setState({
        start: JulianDate.toDate(c.startTime),
        stop: JulianDate.toDate(c.stopTime),
        current: JulianDate.toDate(c.currentTime),
        playing: c.shouldAnimate,
        multiplier: c.multiplier,
      });
    };
    const remove = viewer.clock.onTick.addEventListener(() => {
      const now = performance.now();
      if (now - last > 200) {
        last = now;
        read();
      }
    });
    return remove;
  }, [viewer]);
  return state;
}
