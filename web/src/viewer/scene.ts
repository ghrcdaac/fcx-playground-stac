// Everything that talks to CesiumJS lives here, so React components stay simple.

import {
  BoundingSphere,
  CallbackProperty,
  Cartesian2,
  Cartesian3,
  HeadingPitchRange,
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
import { footprintShape, type FootprintShape } from "./footprint";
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
  // The haze Cesium adds near the ground washes out a flat street map; keep its colors crisp.
  viewer.scene.globe.showGroundAtmosphere = false;
  // With render-on-demand, keep drawing until the map tiles have arrived, or the globe stays
  // blank until the mouse moves.
  viewer.scene.globe.tileLoadProgressEvent.addEventListener(() => viewer.scene.requestRender());
  viewer.scene.postRender.addEventListener((scene) => {
    if (!scene.globe.tilesLoaded) scene.requestRender();
  });
  // Playback stops (and the button shows Play again) when the flight ends.
  viewer.clock.onStop.addEventListener((clock) => {
    clock.shouldAnimate = false;
  });
  return viewer;
}

/** The [west, south, east, north] that covers all the items' bboxes (2D or 3D). */
export function unionBbox(items: Item[]): [number, number, number, number] | undefined {
  const boxes = items.map((i) => i.bbox).filter((b): b is number[] => !!b && b.length >= 4);
  if (!boxes.length) return undefined;
  const flat = (b: number[]): number[] => (b.length === 6 ? [b[0]!, b[1]!, b[3]!, b[4]!] : b);
  return boxes.map(flat).reduce<[number, number, number, number]>(
    (acc, b) => [Math.min(acc[0], b[0]!), Math.min(acc[1], b[1]!), Math.max(acc[2], b[2]!), Math.max(acc[3], b[3]!)],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
}

/** Fly so the whole area is in view, looking down at an angle (better for 3D curtains than straight down). */
export function flyToArea(viewer: Viewer, bbox: [number, number, number, number], height = 0): Promise<boolean> {
  const sphere = BoundingSphere.fromRectangle3D(Rectangle.fromDegrees(...bbox), undefined, height);
  return new Promise((resolve) =>
    viewer.camera.flyToBoundingSphere(sphere, {
      offset: new HeadingPitchRange(0, CesiumMath.toRadians(-50), Math.max(sphere.radius * 2.6, 60_000)),
      duration: 1.8,
      complete: () => resolve(true),
      cancel: () => resolve(false),
    }),
  );
}

const FILL = BLUE.withAlpha(0.1);
const FILL_WIDE = BLUE.withAlpha(0); // outline only until hovered
const FILL_HOT = Color.fromCssColorString("#ffb000").withAlpha(0.35);
const LINE_HOT = Color.fromCssColorString("#ff8a00");

/** Draw item footprints; report clicks and hovers on them by item id. */
export class FootprintLayer {
  private source = new GeoJsonDataSource("footprints");
  private handler: ScreenSpaceEventHandler;
  private hovered?: string;

  constructor(
    private viewer: Viewer,
    onPick: (itemId: string) => void,
    onHover: (itemId: string | undefined) => void,
  ) {
    void viewer.dataSources.add(this.source);
    const idAt = (position: Cartesian2) => {
      const picked = viewer.scene.pick(position);
      const id = defined(picked) ? picked.id?.properties?.stacId?.getValue() : undefined;
      return typeof id === "string" ? id : undefined;
    };
    this.handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    this.handler.setInputAction((click: ScreenSpaceEventHandler.PositionedEvent) => {
      const id = idAt(click.position);
      if (id) onPick(id);
    }, ScreenSpaceEventType.LEFT_CLICK);
    this.handler.setInputAction((move: ScreenSpaceEventHandler.MotionEvent) => {
      if (!this.source.entities.values.length) return;
      const id = idAt(move.endPosition);
      if (id !== this.hovered) {
        this.hovered = id;
        viewer.canvas.style.cursor = id ? "pointer" : "";
        onHover(id);
      }
    }, ScreenSpaceEventType.MOUSE_MOVE);
  }

  async show(items: Item[]): Promise<void> {
    // Footprints near a pole or spanning most of the globe would crash Cesium's outline
    // drawing, so those become rectangles (see footprint.ts); the rest load as GeoJSON.
    const features: GeoJSON.Feature[] = [];
    const rectangles: { id: string; shape: Extract<FootprintShape, { kind: "rectangle" }> }[] = [];
    for (const item of items) {
      const shape = item.geometry ? footprintShape(item.geometry) : undefined;
      if (shape?.kind === "geojson") {
        features.push({ type: "Feature", geometry: shape.geometry, properties: { stacId: item.id } });
      } else if (shape?.kind === "rectangle") {
        rectangles.push({ id: item.id, shape });
      }
    }
    await this.source.load({ type: "FeatureCollection", features }, { clampToGround: false });
    for (const { id, shape } of rectangles) {
      this.source.entities.add({
        rectangle: {
          coordinates: Rectangle.fromDegrees(shape.west, shape.south, shape.east, shape.north),
          material: FILL_WIDE,
          outline: true,
          outlineColor: BLUE,
          height: 0,
        },
        properties: { stacId: id },
      });
    }
    this.highlight(undefined);
  }

  /** Make one item's footprint stand out (a row hovered in the list, or the selected result). */
  highlight(itemId: string | undefined): void {
    for (const entity of this.source.entities.values) {
      const area = entity.polygon ?? entity.rectangle;
      if (!area) continue;
      const hot = itemId !== undefined && entity.properties?.stacId?.getValue() === itemId;
      // Large rectangles (global records) often stack many deep, so at rest they show only an outline.
      area.material = new ColorMaterialProperty(hot ? FILL_HOT : entity.rectangle ? FILL_WIDE : FILL);
      area.outlineColor = new ConstantProperty(hot ? LINE_HOT : BLUE);
    }
    this.viewer.scene.requestRender();
  }

  flyTo(items: Item[]): void {
    const bbox = unionBbox(items);
    if (bbox) void flyToArea(this.viewer, bbox);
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

  async load(
    url: string,
    span: TimeSpan | undefined,
    colorProperty: string | undefined,
    bbox: number[] | undefined,
    signal: AbortSignal,
  ) {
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
    // Frame the item's own bbox (its footprint and height range) rather than the tileset's
    // bounding sphere, which sits low and off-center for long, thin flight curtains.
    if (bbox && bbox.length >= 4) {
      const area = (bbox.length === 6 ? [bbox[0], bbox[1], bbox[3], bbox[4]] : bbox) as [number, number, number, number];
      await flyToArea(this.viewer, area, bbox.length === 6 ? bbox[5]! / 2 : 0);
    } else {
      await this.viewer.flyTo(tileset, { duration: 2 });
    }
  }

  setVisible(show: boolean): void {
    if (this.tileset) this.tileset.show = show;
    this.viewer.scene.requestRender();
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

  setVisible(show: boolean): void {
    if (this.source) this.source.show = show;
    if (!show) this.follow(false);
    this.viewer.scene.requestRender();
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
