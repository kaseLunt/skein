import * as THREE from 'three';
import type { MarkKind, Marks } from './marks';
import { BOX_PX } from './symbolGeometry';

/**
 * Writes one frame of symbol instances and records where each pickable one lands on screen.
 * Created once with its buffers; each frame `begin`, then `put` every symbol in draw order (later
 * draws on top), and `mark` each anchor that draws nothing, then `finish`. Allocates nothing per frame.
 */
export class SymbolWriter {
  /** World anchor (three.js coordinates). */
  readonly anchor: THREE.InstancedBufferAttribute;
  /** Atlas cell. */
  readonly cell: THREE.InstancedBufferAttribute;
  /** Frame colour, linear RGB. */
  readonly tint: THREE.InstancedBufferAttribute;
  /** Quad size, CSS px. */
  readonly size: THREE.InstancedBufferAttribute;
  /** Opacity multiplier. */
  readonly alpha: THREE.InstancedBufferAttribute;
  /** Every attribute, for the sprite geometry and the upload flags. */
  readonly attributes: readonly THREE.InstancedBufferAttribute[];
  /** Most instances per frame. */
  readonly capacity: number;
  /** Instances written this frame. */
  count = 0;
  private readonly marks: Marks;
  private camera: THREE.Camera | null = null;
  /** Whether the camera is a perspective one, which has a behind. */
  private perspective = false;
  private width = 1;
  private height = 1;
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();

  constructor(capacity: number, marks: Marks) {
    this.capacity = capacity;
    this.marks = marks;
    const attr = (size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.anchor = attr(3);
    this.cell = attr(1);
    this.tint = attr(3);
    this.size = attr(1);
    this.alpha = attr(1);
    this.attributes = [this.anchor, this.cell, this.tint, this.size, this.alpha];
  }

  /** Start a frame seen through `camera` (matrices current) on a `width × height` CSS px stage. */
  begin(camera: THREE.Camera, width: number, height: number): void {
    this.camera = camera;
    this.perspective = (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
    this.width = width;
    this.height = height;
    this.count = 0;
    this.marks.count = 0;
  }

  /**
   * Draw atlas cell `cell` at world (x, y, z) in `color` at opacity `alpha`. A symbol of `kind`
   * (not 0) is also recorded in the marks, identified by (a, b), with its cell and its label data
   * (`state`, `value`, and a track's station number `num`: see `marks`). Beyond the capacity, nothing.
   */
  put(
    x: number,
    y: number,
    z: number,
    cell: number,
    color: THREE.Color,
    alpha: number,
    kind: MarkKind | 0,
    a = 0,
    b = 0,
    state = 0,
    value = 0,
    num = 0,
  ): void {
    const k = this.count;
    if (k >= this.capacity) return;
    this.anchor.setXYZ(k, x, y, z);
    this.cell.setX(k, cell);
    this.tint.setXYZ(k, color.r, color.g, color.b);
    this.size.setX(k, BOX_PX);
    this.alpha.setX(k, alpha);
    this.count = k + 1;
    const m = this.marks;
    if (kind === 0 || !this.camera || m.count >= m.kind.length) return;
    const i = m.count++;
    const v = this.v.set(x, y, z).project(this.camera);
    m.kind[i] = kind;
    m.a[i] = a;
    m.b[i] = b;
    m.cell[i] = cell;
    m.state[i] = state;
    m.value[i] = value;
    m.num[i] = num;
    m.x[i] = ((v.x + 1) / 2) * this.width;
    m.y[i] = ((1 - v.y) / 2) * this.height;
    m.visible[i] = Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) <= 1 ? 1 : 0;
    // Behind a perspective camera its view-space z is positive (the camera looks down −z), and the projection mirrored.
    const e = this.camera.matrixWorldInverse.elements;
    m.behind[i] = this.perspective && e[2] * x + e[6] * y + e[10] * z + e[14] > 0 ? 1 : 0;
  }

  /**
   * Record a mark that draws nothing (a group's label anchor): picking skips it, the labels place by it. Its `num`, as `put`'s:
   * a group anchor's member, the one it stands above (Task 16), 0 for none.
   */
  mark(x: number, y: number, z: number, cell: number, kind: MarkKind, a: number, b: number, value: number, num = 0): void {
    const m = this.marks;
    if (!this.camera || m.count >= m.kind.length) return;
    const i = m.count++;
    const v = this.v.set(x, y, z).project(this.camera);
    m.kind[i] = kind;
    m.a[i] = a;
    m.b[i] = b;
    m.cell[i] = cell;
    m.state[i] = 0;
    m.value[i] = value;
    m.num[i] = num;
    m.x[i] = ((v.x + 1) / 2) * this.width;
    m.y[i] = ((1 - v.y) / 2) * this.height;
    m.visible[i] = Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) <= 1 ? 1 : 0;
    m.behind[i] = 0;
  }

  /** Draw atlas cell `cell` at `scale` × its size, unrecorded in the marks: a pulse's ring (design §4.12). */
  pulse(x: number, y: number, z: number, cell: number, color: THREE.Color, alpha: number, scale: number): void {
    const k = this.count;
    if (k >= this.capacity) return;
    this.put(x, y, z, cell, color, alpha, 0);
    this.size.setX(k, BOX_PX * scale);
  }

  /**
   * The screen y the latest `within` projected, CSS px from the stage's top (meaningful only while it answered true): where
   * the point stands, so a caller can take the screen-topmost of several without projecting again.
   */
  withinY = 0;

  /**
   * Whether world (x, y, z) lands in the view and in front of the camera, as a `visible` mark does, and within `r`, CSS px
   * from the stage's top-left (its edges included), at least `topInset` px below its top: inside the visible stage when `r`
   * is it. Its screen y is left in `withinY`. False before `begin`.
   */
  within(x: number, y: number, z: number, r: Readonly<{ left: number; top: number; right: number; bottom: number }>, topInset = 0): boolean {
    if (!this.camera) return false;
    const v = this.v.set(x, y, z).project(this.camera);
    if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || Math.abs(v.z) > 1) return false;
    const px = ((v.x + 1) / 2) * this.width;
    const py = ((1 - v.y) / 2) * this.height;
    this.withinY = py;
    return px >= r.left && px <= r.right && py >= r.top + topInset && py <= r.bottom;
  }

  /** How far apart two world points stand on screen this frame, CSS px (0 before `begin`). */
  screenDistance(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): number {
    if (!this.camera) return 0;
    const p = this.v.set(x1, y1, z1).project(this.camera);
    const q = this.w.set(x2, y2, z2).project(this.camera);
    return Math.hypot(((p.x - q.x) / 2) * this.width, ((p.y - q.y) / 2) * this.height);
  }

  /** End the frame: flag every attribute for upload and return the instance count. */
  finish(): number {
    for (let i = 0; i < this.attributes.length; i++) this.attributes[i].needsUpdate = true;
    return this.count;
  }
}
