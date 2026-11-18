// Everything that talks to CesiumJS lives here, so React components stay simple.

import {
  Cesium3DTileStyle,
  Cesium3DTileset,
  ClockRange,
  Color,
  GeoJsonDataSource,
  ImageryLayer,
  Ion,
  JulianDate,
  Math as CesiumMath,
  OpenStreetMapImageryProvider,
  Rectangle,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Terrain,
  Viewer,
  defined,
} from "cesium";

import { colorExpression, type ColorRange, type TimeSpan } from "../stac/pointcloud";
import type { Item } from "../stac/types";

export function createViewer(container: HTMLElement, ionToken?: string): Viewer {
  // A Cesium ion token is optional: it only unlocks ion-hosted terrain and imagery.
  if (ionToken) Ion.defaultAccessToken = ionToken;
  const viewer = new Viewer(container, {
    baseLayer: ionToken
      ? ImageryLayer.fromWorldImagery({})
      : new ImageryLayer(new OpenStreetMapImageryProvider({ url: "https://tile.openstreetmap.org/" })),
    terrain: ionToken ? Terrain.fromWorldTerrain() : undefined,
    baseLayerPicker: false,
    geocoder: false, // the default geocoder needs a Cesium ion token
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
  });
  viewer.scene.globe.depthTestAgainstTerrain = false; // keep low points visible above terrain
  return viewer;
}

/** Draw item footprints and report clicks on them by item id. */
export class FootprintLayer {
  private source = new GeoJsonDataSource("footprints");
  private handler: ScreenSpaceEventHandler;

  constructor(
    private viewer: Viewer,
    onPick: (itemId: string) => void,
  ) {
    void viewer.dataSources.add(this.source);
    this.handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    this.handler.setInputAction((click: ScreenSpaceEventHandler.PositionedEvent) => {
      const picked = viewer.scene.pick(click.position);
      const id = defined(picked) ? picked.id?.properties?.stacId?.getValue() : undefined;
      if (typeof id === "string") onPick(id);
    }, ScreenSpaceEventType.LEFT_CLICK);
  }

  async show(items: Item[], selectedId?: string): Promise<void> {
    const features = items
      .filter((item) => item.geometry)
      .map((item) => ({
        type: "Feature" as const,
        geometry: item.geometry,
        properties: { stacId: item.id, title: item.properties.title ?? item.id },
      }));
    await this.source.load({ type: "FeatureCollection", features }, { clampToGround: false });
    for (const entity of this.source.entities.values) {
      const selected = entity.properties?.stacId?.getValue() === selectedId;
      if (entity.polygon) {
        entity.polygon.material = (selected ? Color.YELLOW : Color.CYAN).withAlpha(selected ? 0.12 : 0.08) as never;
        entity.polygon.outlineColor = (selected ? Color.YELLOW : Color.CYAN) as never;
      }
    }
  }

  flyTo(items: Item[]): void {
    const boxes = items.map((i) => i.bbox).filter((b): b is number[] => !!b && b.length >= 4);
    if (!boxes.length) return;
    const flat = (b: number[]) => (b.length === 6 ? [b[0]!, b[1]!, b[3]!, b[4]!] : b);
    const [w, s, e, n] = boxes.map(flat).reduce((acc, b) => [
      Math.min(acc[0]!, b[0]!), Math.min(acc[1]!, b[1]!), Math.max(acc[2]!, b[2]!), Math.max(acc[3]!, b[3]!),
    ]);
    void this.viewer.camera.flyTo({ destination: Rectangle.fromDegrees(w!, s!, e!, n!), duration: 1.5 });
  }

  destroy(): void {
    this.handler.destroy();
    this.viewer.dataSources.remove(this.source, true);
  }
}

export interface StyleOptions {
  color?: ColorRange; // color by a property (omit to keep colors baked into the points)
  threshold?: number; // hide points whose color property is below this value
  timeProperty?: string;
  showUntilSeconds?: number; // hide points recorded after this many seconds past the epoch
  pointSize: number;
}

export function buildStyle(options: StyleOptions): Cesium3DTileStyle {
  const conditions: string[] = [];
  if (options.color && options.threshold !== undefined) {
    conditions.push(`\${${options.color.property}} >= ${options.threshold}`);
  }
  if (options.timeProperty && options.showUntilSeconds !== undefined) {
    conditions.push(`\${${options.timeProperty}} <= ${options.showUntilSeconds.toFixed(0)}`);
  }
  return new Cesium3DTileStyle({
    ...(options.color ? { color: colorExpression(options.color) } : {}),
    ...(conditions.length ? { show: conditions.join(" && ") } : {}),
    pointSize: options.pointSize,
  });
}

/** Holds the one point cloud on screen and keeps its style in sync with the clock. */
export class PointCloudLayer {
  private tileset?: Cesium3DTileset;
  private span?: TimeSpan;
  private style: Omit<StyleOptions, "showUntilSeconds"> = { pointSize: 3 };
  private playback = false;
  private lastStyledSeconds?: number;
  private removeTick: () => void;

  constructor(private viewer: Viewer) {
    this.removeTick = viewer.clock.onTick.addEventListener(() => this.onTick());
  }

  async load(url: string, span: TimeSpan | undefined, signal: AbortSignal): Promise<Cesium3DTileset> {
    this.clear();
    this.playback = false;
    const tileset = await Cesium3DTileset.fromUrl(url, { maximumScreenSpaceError: 8 });
    if (signal.aborted || this.viewer.isDestroyed()) {
      tileset.destroy();
      throw new DOMException("Load cancelled", "AbortError");
    }
    this.tileset = this.viewer.scene.primitives.add(tileset);
    this.span = span;
    if (span) this.setClock(span);
    this.applyStyle();
    await this.viewer.flyTo(tileset, { duration: 2 });
    return tileset;
  }

  setStyle(style: Omit<StyleOptions, "showUntilSeconds">): void {
    this.style = style;
    this.applyStyle();
  }

  /** Playback: reveal points as the clock passes the moment each one was recorded. */
  setPlayback(enabled: boolean): void {
    this.playback = enabled;
    if (enabled && this.span) this.viewer.clock.currentTime = JulianDate.fromDate(this.span.start);
    this.viewer.clock.shouldAnimate = enabled;
    this.applyStyle();
  }

  clear(): void {
    if (this.tileset) this.viewer.scene.primitives.remove(this.tileset); // also destroys it
    this.tileset = undefined;
    this.span = undefined;
    this.lastStyledSeconds = undefined;
  }

  destroy(): void {
    this.removeTick();
    this.clear();
  }

  private setClock(span: TimeSpan): void {
    const clock = this.viewer.clock;
    clock.startTime = JulianDate.fromDate(span.start);
    clock.stopTime = JulianDate.fromDate(span.end);
    clock.currentTime = clock.startTime.clone();
    clock.clockRange = ClockRange.LOOP_STOP;
    clock.multiplier = 120; // two minutes of flight per second
    clock.shouldAnimate = false;
    this.viewer.timeline?.zoomTo(clock.startTime, clock.stopTime);
  }

  private secondsSinceEpoch(): number | undefined {
    if (!this.span?.epoch) return undefined;
    return JulianDate.secondsDifference(this.viewer.clock.currentTime, JulianDate.fromDate(this.span.epoch));
  }

  private onTick(): void {
    if (!this.playback || !this.tileset) return;
    const seconds = this.secondsSinceEpoch();
    // Re-styling recompiles the point shader, so only do it every 30 s of flight time.
    if (seconds !== undefined && Math.abs(seconds - (this.lastStyledSeconds ?? -Infinity)) >= 30) {
      this.applyStyle();
    }
  }

  private applyStyle(): void {
    if (!this.tileset) return;
    const seconds = this.playback ? this.secondsSinceEpoch() : undefined;
    this.lastStyledSeconds = seconds;
    this.tileset.style = buildStyle({
      ...this.style,
      timeProperty: this.span?.property,
      showUntilSeconds: seconds,
    });
  }
}

/** The camera's current view as a STAC bbox, for "search this area". */
export function viewBbox(viewer: Viewer): [number, number, number, number] | undefined {
  const rect = viewer.camera.computeViewRectangle();
  if (!rect) return undefined;
  const deg = CesiumMath.toDegrees;
  return [deg(rect.west), deg(rect.south), deg(rect.east), deg(rect.north)];
}
