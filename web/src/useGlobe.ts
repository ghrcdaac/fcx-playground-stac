import type { Viewer } from "cesium";
import { useEffect, useRef, useState } from "react";

import { config } from "./config";
import { FootprintLayer, PointCloudLayer, createViewer } from "./viewer/scene";

export interface Globe {
  viewer: Viewer;
  footprints: FootprintLayer;
  cloud: PointCloudLayer;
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
    setGlobe({ viewer, footprints, cloud });
    return () => {
      cloud.destroy();
      footprints.destroy();
      viewer.destroy();
      setGlobe(undefined);
    };
  }, []);

  return { containerRef, globe };
}
