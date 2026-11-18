// Everything that talks to CesiumJS lives here, so React components stay simple.

import {
  CallbackProperty,
  Cartesian3,
  Cesium3DTileset,
  ClockRange,
  Color,
  ColorMaterialProperty,
  ConstantProperty,
  CustomShader,
  CzmlDataSource,
  GeoJsonDataSource,
  HeadingPitchRoll,
  ImageryLayer,
  Ion,
  JulianDate,
  LightingModel,
  Math as CesiumMath,
  OpenStreetMapImageryProvider,
  Rectangle,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Terrain,
  Transforms,
  UniformType,
  Viewer,
  defined,
  type Entity,
} from "cesium";

import type { ColorRange, TimeSpan } from "../stac/pointcloud";
import { PointCloudResource } from "./pnts";
import type { Item } from "../stac/types";

const BLUE = Color.fromCssColorString("#0b3d91");

export function createViewer(container: HTMLElement, ionToken?: string): Viewer {
  // A Cesium ion token is optional: it only unlocks ion-hosted terrain and imagery.
  if (ionToken) Ion.defaultAccessToken = ionToken;
  const viewer = new Viewer(container, {
    baseLayer: ionToken
      ? ImageryLayer.fromWorldImagery({})
      : new ImageryLayer(new OpenStreetMapImageryProvider({ url: "https://tile.openstreetmap.org/" })),
    terrain: ionToken ? Terrain.fromWorldTerrain() : undefined,
    animation: false, // the app draws its own playback bar
    timeline: false,
    baseLayerPicker: false,
    geocoder: false, // the default geocoder needs a Cesium ion token
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    // Draw a frame only when something changes (camera, data, clock): far less GPU work.
    requestRenderMode: true,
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

  async show(items: Item[]): Promise<void> {
    const features = items
      .filter((item) => item.geometry)
      .map((item) => ({ type: "Feature" as const, geometry: item.geometry, properties: { stacId: item.id } }));
    await this.source.load({ type: "FeatureCollection", features }, { clampToGround: false });
    for (const entity of this.source.entities.values) {
      if (entity.polygon) {
        entity.polygon.material = new ColorMaterialProperty(BLUE.withAlpha(0.12));
        entity.polygon.outlineColor = new ConstantProperty(BLUE);
      }
    }
    this.viewer.scene.requestRender();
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

export interface Appearance {
  color?: ColorRange; // color by a property (omit to keep colors stored in the points)
  threshold?: number; // hide points whose color property is below this value
  pointSize: number;
}

/**
 * A GPU shader for the point cloud. Colors, the "hide below" cut-off and the time reveal
 * are uniforms, so moving a slider or playing the flight never recompiles the shader.
 * Per-point properties from the tile's batch table arrive as `metadata.<name>`.
 */
export function pointCloudShader(colorProperty?: string, timeProperty?: string): CustomShader {
  const reveal = timeProperty ? `if (fsInput.metadata.${timeProperty} > u_time) discard;` : "";
  return new CustomShader({
    lightingModel: LightingModel.UNLIT,
    uniforms: {
      u_time: { type: UniformType.FLOAT, value: 3.0e38 },
      u_min: { type: UniformType.FLOAT, value: 0 },
      u_max: { type: UniformType.FLOAT, value: 1 },
      u_threshold: { type: UniformType.FLOAT, value: -3.0e38 },
      u_pointSize: { type: UniformType.FLOAT, value: 3 },
    },
    vertexShaderText: /* glsl */ `
      void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
        vsOutput.pointSize = u_pointSize;
      }`,
    // Points recorded after the current clock time are discarded, so they appear as the
    // aircraft flies past.
    fragmentShaderText: /* glsl */ `
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        ${reveal}
        ${
          colorProperty
            ? `float v = fsInput.metadata.${colorProperty};
        if (v < u_threshold) discard;
        float t = clamp((v - u_min) / max(u_max - u_min, 1e-6), 0.0, 1.0);
        material.diffuse = czm_HSLToRGB(vec3((1.0 - t) * 0.66, 1.0, 0.5));`
            : ""
        }
      }`,
  });
}

/** Holds the one point cloud on screen and reveals it in step with the clock. */
export class PointCloudLayer {
  private tileset?: Cesium3DTileset;
  private shader?: CustomShader;
  private epoch?: JulianDate;
  private removeTick: () => void;

  constructor(private viewer: Viewer) {
    this.removeTick = viewer.clock.onTick.addEventListener(() => this.syncTime());
  }

  async load(url: string, span: TimeSpan | undefined, colorProperty: string | undefined, signal: AbortSignal) {
    this.clear();
    const tileset = await Cesium3DTileset.fromUrl(new PointCloudResource({ url }));
    if (signal.aborted || this.viewer.isDestroyed()) {
      tileset.destroy();
      throw new DOMException("Load cancelled", "AbortError");
    }
    this.shader = pointCloudShader(colorProperty, span?.epoch ? span.property : undefined);
    tileset.customShader = this.shader;
    this.tileset = this.viewer.scene.primitives.add(tileset);
    this.epoch = span?.epoch ? JulianDate.fromDate(span.epoch) : undefined;
    if (span) setFlightClock(this.viewer, span);
    this.syncTime();
    await this.viewer.flyTo(tileset, { duration: 2 });
  }

  setAppearance(a: Appearance): void {
    if (!this.shader) return;
    this.shader.setUniform("u_pointSize", a.pointSize);
    if (a.color) {
      this.shader.setUniform("u_min", a.color.min);
      this.shader.setUniform("u_max", a.color.max);
    }
    this.shader.setUniform("u_threshold", a.threshold ?? -3.0e38);
    this.viewer.scene.requestRender();
  }

  clear(): void {
    if (this.tileset) this.viewer.scene.primitives.remove(this.tileset); // also destroys it
    this.tileset = undefined;
    this.shader = undefined;
    this.epoch = undefined;
    this.viewer.scene.requestRender();
  }

  destroy(): void {
    this.removeTick();
    this.clear();
  }

  private syncTime(): void {
    if (!this.shader || !this.epoch) return;
    this.shader.setUniform("u_time", JulianDate.secondsDifference(this.viewer.clock.currentTime, this.epoch));
  }
}

/** Fit the clock to a flight. It starts at the end, so the whole flight shows at first. */
function setFlightClock(viewer: Viewer, span: TimeSpan): void {
  const clock = viewer.clock;
  clock.startTime = JulianDate.fromDate(span.start);
  clock.stopTime = JulianDate.fromDate(span.end);
  clock.currentTime = clock.stopTime.clone();
  clock.clockRange = ClockRange.CLAMPED;
  clock.multiplier = 120;
  clock.shouldAnimate = false;
}

/** Playback controls. Playing from the end starts the flight over. */
export const flightClock = {
  togglePlay(viewer: Viewer): void {
    const c = viewer.clock;
    if (!c.shouldAnimate && JulianDate.secondsDifference(c.stopTime, c.currentTime) < 1) {
      c.currentTime = c.startTime.clone();
    }
    c.shouldAnimate = !c.shouldAnimate;
  },
  seek(viewer: Viewer, when: Date): void {
    viewer.clock.currentTime = JulianDate.fromDate(when);
    viewer.scene.requestRender();
  },
  setSpeed(viewer: Viewer, multiplier: number): void {
    viewer.clock.multiplier = multiplier;
  },
};

/** The aircraft: a glTF model flown along the CZML track, banking with the recorded attitude. */
export class AircraftLayer {
  private source?: CzmlDataSource;
  private entity?: Entity;

  constructor(private viewer: Viewer) {}

  get loaded(): boolean {
    return !!this.entity;
  }

  async load(trackUrl: string, modelUrl: string | undefined, signal: AbortSignal): Promise<void> {
    this.clear();
    const clock = this.viewer.clock;
    const saved = {
      start: clock.startTime,
      stop: clock.stopTime,
      current: clock.currentTime,
      multiplier: clock.multiplier,
      range: clock.clockRange,
    };
    const source = await CzmlDataSource.load(trackUrl);
    if (signal.aborted || this.viewer.isDestroyed()) throw new DOMException("Load cancelled", "AbortError");

    const entity = source.entities.getById("Flight Track") ?? source.entities.values.find((e) => e.model);
    if (!entity) return;
    if (entity.model) {
      if (modelUrl) entity.model.uri = new ConstantProperty(modelUrl);
      entity.model.scale = new ConstantProperty(40);
      entity.model.minimumPixelSize = new ConstantProperty(56);
      entity.model.maximumScale = new ConstantProperty(4000);
      // The track carries the recorded attitude; turn it into the model's orientation.
      entity.orientation = new CallbackProperty((time, result) => {
        const position = entity.position?.getValue(time);
        const p = entity.properties;
        if (!position || !p || !time) return undefined;
        const hpr = new HeadingPitchRoll(p.heading?.getValue(time), p.pitch?.getValue(time), p.roll?.getValue(time));
        return Transforms.headingPitchRollQuaternion(position, hpr, undefined, undefined, result);
      }, false) as never;
    }
    // When followed, look from behind and above, so the radar curtain shows under the track.
    entity.viewFrom = new ConstantProperty(new Cartesian3(-25000, -25000, 15000));
    if (entity.path) {
      // Draw only the part of the track already flown.
      entity.path.leadTime = new ConstantProperty(0);
      entity.path.trailTime = new ConstantProperty(24 * 3600);
      entity.path.width = new ConstantProperty(2);
      entity.path.material = new ColorMaterialProperty(Color.WHITE);
    }

    await this.viewer.dataSources.add(source);
    // A CZML file may carry its own clock; keep the flight clock the point cloud set.
    this.viewer.clockTrackedDataSource = undefined as never;
    clock.startTime = saved.start;
    clock.stopTime = saved.stop;
    clock.currentTime = saved.current;
    clock.multiplier = saved.multiplier;
    clock.clockRange = saved.range;
    this.source = source;
    this.entity = entity;
    this.viewer.scene.requestRender();
  }

  follow(on: boolean): void {
    this.viewer.trackedEntity = on ? this.entity : undefined;
  }

  clear(): void {
    if (this.viewer.isDestroyed()) return;
    this.follow(false);
    if (this.source) this.viewer.dataSources.remove(this.source, true);
    this.source = undefined;
    this.entity = undefined;
  }
}

/** The camera's current view as a STAC bbox, for "search this area". */
export function viewBbox(viewer: Viewer): [number, number, number, number] | undefined {
  const rect = viewer.camera.computeViewRectangle();
  if (!rect) return undefined;
  const deg = CesiumMath.toDegrees;
  return [deg(rect.west), deg(rect.south), deg(rect.east), deg(rect.north)];
}
