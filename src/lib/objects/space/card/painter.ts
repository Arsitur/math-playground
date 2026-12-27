import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  ClampToEdgeWrapping,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  FloatType,
  GLSL3,
  GreaterDepth,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  NearestFilter,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type IUniform
} from 'three';
import { isIPad } from '../../../ui/keys';
import type { FloorGrid } from '../axes';
import { FAR, plus, unit, type Lens, type Part, type V3 } from '../lens';
import { backToFront, type Blocks, type Dots, type Piece, type Strokes, type Word } from '../model';
import { Atlas, RIM } from './atlas';
import * as shaders from './shaders';

/** More pixels than this are not worth what they cost: the picture is stretched a little instead. */
const MOST = isIPad() ? 3.5e6 : 7e6;

/** What one picture of a space looks like, apart from what is in it. */
export interface Shot {
  lens: Lens;
  /** Which part of the picture, and on how many pixels. */
  part: Part;
  width: number;
  height: number;
  /** Lines on the floor with their colours, from 0 to 1, or no lines. */
  floor: { grid: FloorGrid; strong: Ink; weak: Ink } | null;
  paper: Ink;
  /** The thin lines on surfaces. */
  thread: Ink;
  /** How much of a colour is left where no light falls. */
  shade: number;
  words: readonly Word[];
}
export type Ink = readonly [r: number, g: number, b: number, a: number];

const uniforms = {
  lens: { value: new Matrix4() },
  size: { value: new Vector3() },
  light: { value: new Vector3() },
  back: { value: new Vector3() },
  thread: { value: new Vector3() },
  paper: { value: new Vector3() },
  pixels: { value: new Vector2() },
  fine: { value: 1 },
  shade: { value: 0.4 },
  far: { value: FAR },
  words: { value: null },
  level: { value: 0 },
  strong: { value: new Vector4() },
  weak: { value: new Vector4() },
  strongInk: { value: new Vector4() },
  weakInk: { value: new Vector4() }
} satisfies Record<string, IUniform>;

type Shader = keyof typeof shaders;
function material(name: Shader, more: Partial<RawShaderMaterial> = {}): RawShaderMaterial {
  const { vertex, fragment } = shaders[name];
  return new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
    transparent: true,
    side: DoubleSide,
    ...more
  });
}

/** The one renderer that all spaces share. Throws when the browser has no WebGL. */
export class Painter {
  readonly #renderer: WebGLRenderer;
  readonly #camera = new Camera();
  isLost = false;
  readonly atlas = new Atlas();
  #domain: {
    scene: Scene;
    material: RawShaderMaterial;
    geometry: BufferGeometry;
    texture: DataTexture | null;
    cols: number;
    rows: number;
  } | null = null;

  readonly materials = {
    skin: material('skin'),
    stroke: material('stroke'),
    tip: material('tip'),
    dot: material('dot'),
    word: material('word', { depthWrite: false }),
    ghost: material('word', { depthWrite: false, depthFunc: GreaterDepth, defines: { GHOST: 1 } }),
    block: material('block'),
    // only how far away they are, so that one sees through columns but not into them
    hull: material('block', { colorWrite: false }),
    floor: material('floor', { depthWrite: false })
  };

  /** `onchange` is called when everything has to be painted again. */
  constructor(onchange: () => void) {
    const canvas = document.createElement('canvas');
    this.#renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.#renderer.setPixelRatio(1);
    this.#renderer.setClearColor(0x000000, 0);
    this.#renderer.setScissorTest(true);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.isLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.isLost = false;
      onchange();
    });
    uniforms.words.value = this.atlas.texture as never;
    document.fonts.addEventListener('loadingdone', () => {
      this.atlas.clear();
      onchange();
    });
  }

  /** On how many pixels this picture is really painted. */
  sizeOf({ width, height }: Shot): readonly [width: number, height: number] {
    const much = Math.min(1, Math.sqrt(MOST / (width * height)));
    return [Math.max(1, Math.round(width * much)), Math.max(1, Math.round(height * much))];
  }

  /** What the card holds for one space. */
  open(): Bundle {
    return new Bundle(this);
  }

  /** Paints a space, and puts it onto a canvas whose units are those of the picture. */
  paint(to: CanvasRenderingContext2D, scene: Scene, shot: Shot): void {
    if (this.isLost) return;
    const { lens, part, floor, paper, thread } = shot;
    const [width, height] = this.sizeOf(shot);
    this.#makeRoom(width, height);

    const { right, up, back } = lens;
    const light = unit(plus(plus(back, right, -0.62), up, 0.78));
    uniforms.lens.value.fromArray(lens.matrix(part));
    uniforms.size.value.set(...lens.room.size);
    uniforms.light.value.set(...light);
    uniforms.back.value.set(...back);
    uniforms.pixels.value.set(width, height);
    uniforms.fine.value = width / part.w;
    uniforms.paper.value.set(paper[0], paper[1], paper[2]);
    uniforms.thread.value.set(thread[0], thread[1], thread[2]);
    uniforms.shade.value = shot.shade;
    uniforms.level.value = lens.room.base[2];
    if (floor) {
      uniforms.strong.value.set(...floor.grid.strong);
      uniforms.weak.value.set(...floor.grid.fine);
      uniforms.strongInk.value.set(...floor.strong);
      uniforms.weakInk.value.set(...floor.weak);
    }

    const renderer = this.#renderer;
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.render(scene, this.#camera);
    const { domElement: from } = renderer;
    to.drawImage(from, 0, from.height - height, width, height, part.x, part.y, part.w, part.h);
  }

  /**
   * Paints a complex domain coloring grid onto a 2D canvas reusing this renderer (zero extra WebGL
   * contexts). Returns `false` when the WebGL context is lost or the target box is empty.
   */
  paintDomain(
    to: CanvasRenderingContext2D,
    data: Float32Array,
    cols: number,
    rows: number,
    rect: { x: number; y: number; w: number; h: number },
    opacity = 1
  ): boolean {
    if (this.isLost || cols < 1 || rows < 1 || rect.w <= 0 || rect.h <= 0) return false;
    const t = to.getTransform();
    const scaleX = Math.hypot(t.a, t.b) || 1;
    const scaleY = Math.hypot(t.c, t.d) || 1;
    const wantW = Math.max(1, Math.round(rect.w * scaleX));
    const wantH = Math.max(1, Math.round(rect.h * scaleY));
    const cap = Math.min(1, Math.sqrt(MOST / (wantW * wantH)));
    const width = Math.max(1, Math.round(wantW * cap));
    const height = Math.max(1, Math.round(wantH * cap));
    this.#makeRoom(width, height);

    let d = this.#domain;
    if (!d) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('corner', new BufferAttribute(Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1), 2));
      geometry.setIndex(QUAD);
      const material = new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: shaders.domain.vertex,
        fragmentShader: shaders.domain.fragment,
        uniforms: {
          field: { value: null },
          grid: { value: new Vector2(cols, rows) },
          opacity: { value: opacity }
        },
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: DoubleSide
      });
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      const scene = new Scene();
      scene.add(mesh);
      d = this.#domain = { scene, material, geometry, texture: null, cols: 0, rows: 0 };
    }

    if (!d.texture || d.cols !== cols || d.rows !== rows) {
      d.texture?.dispose();
      const copy = new Float32Array(data.length);
      copy.set(data);
      const texture = new DataTexture(copy, cols, rows, RGBAFormat, FloatType);
      texture.minFilter = NearestFilter;
      texture.magFilter = NearestFilter;
      texture.wrapS = ClampToEdgeWrapping;
      texture.wrapT = ClampToEdgeWrapping;
      texture.generateMipmaps = false;
      texture.flipY = false;
      texture.needsUpdate = true;
      d.texture = texture;
      d.cols = cols;
      d.rows = rows;
      d.material.uniforms.field.value = texture;
    } else {
      (d.texture.image.data as Float32Array).set(data);
      d.texture.needsUpdate = true;
    }

    d.material.uniforms.grid.value.set(cols, rows);
    d.material.uniforms.opacity.value = opacity;

    const renderer = this.#renderer;
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.render(d.scene, this.#camera);
    const { domElement: from } = renderer;
    to.drawImage(from, 0, from.height - height, width, height, rect.x, rect.y, rect.w, rect.h);
    return true;
  }

  /** Resizes the renderer strictly to exact `(width, height)` buffers (no max×max square bloat). */
  #makeRoom(width: number, height: number): void {
    const { domElement: canvas } = this.#renderer;
    if (canvas.width !== width || canvas.height !== height) {
      this.#renderer.setSize(width, height, false);
    }
  }
}

type Layout = Readonly<Record<string, number>>;

/** Numbers on the card, so many for each thing. There is room for more than are used. */
class Table {
  readonly #on: readonly BufferGeometry[];
  readonly #layout: Layout;
  #room = 0;

  constructor(on: readonly BufferGeometry[], layout: Layout) {
    this.#on = on;
    this.#layout = layout;
  }

  /** Makes room for `n`. What was there is gone. */
  open(n: number): void {
    if (n <= this.#room && this.#room < 4 * n + 4096) return;
    this.#room = Math.ceil(n * 1.25) + 64;
    // the old ones are given back before new ones take their place
    for (const geometry of this.#on) geometry.dispose();
    for (const [name, size] of Object.entries(this.#layout)) {
      const isInk = name === 'ink';
      const array = isInk ? new Uint8Array(4 * this.#room) : new Float32Array(size * this.#room);
      const isInstanced = this.#on[0] instanceof InstancedBufferGeometry;
      const attribute = new (isInstanced ? InstancedBufferAttribute : BufferAttribute)(array, size, isInk);
      attribute.setUsage(DynamicDrawUsage);
      for (const geometry of this.#on) geometry.setAttribute(name, attribute);
    }
  }

  numbers(name: string): Float32Array {
    return this.#attribute(name).array as Float32Array;
  }
  get ink(): Uint32Array {
    return new Uint32Array(this.#attribute('ink').array.buffer);
  }

  /** The first `n` are new. */
  close(n: number): void {
    for (const name of Object.keys(this.#layout)) {
      const attribute = this.#attribute(name);
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  #attribute(name: string): BufferAttribute {
    return this.#on[0].getAttribute(name) as BufferAttribute;
  }
}

/** The same little form many times, with a few numbers for each of them. */
class Many {
  readonly geometries: readonly InstancedBufferGeometry[];
  readonly #table: Table;

  constructor(forms: readonly Form[], layout: Layout) {
    this.geometries = forms.map(({ index, ...attributes }) => {
      const geometry = new InstancedBufferGeometry();
      for (const [name, { size, numbers }] of Object.entries(attributes as Record<string, Column>)) {
        geometry.setAttribute(name, new BufferAttribute(Float32Array.from(numbers), size));
      }
      geometry.setIndex([...index]);
      geometry.instanceCount = 0;
      return geometry;
    });
    this.#table = new Table(this.geometries, layout);
  }

  /** Puts all of these one after the other. */
  fill<T extends { n: number; ink: Uint32Array }>(all: readonly T[], names: Readonly<Record<string, keyof T>>): void {
    const n = all.reduce((sum, one) => sum + one.n, 0);
    for (const geometry of this.geometries) geometry.instanceCount = n;
    if (!n) return;
    this.#table.open(n);
    let at = 0;
    const ink = this.#table.ink;
    for (const one of all) {
      ink.set(one.ink, at);
      for (const [name, from] of Object.entries(names)) {
        const numbers = one[from] as Float32Array;
        this.#table.numbers(name).set(numbers, (at * numbers.length) / one.n);
      }
      at += one.n;
    }
    this.#table.close(n);
  }

  free(): void {
    for (const geometry of this.geometries) geometry.dispose();
  }
}

interface Column {
  size: number;
  numbers: readonly number[];
}
type Form = { index: readonly number[] } & Readonly<Record<string, Column | readonly number[]>>;

const QUAD = [0, 1, 2, 0, 2, 3];
const STROKE: Form = { corner: { size: 2, numbers: [0, -1, 1, -1, 1, 1, 0, 1] }, index: QUAD };
const TIP: Form = { corner: { size: 2, numbers: [0, 0, 1, 1, 1, -1] }, index: [0, 1, 2] };

const PATCH: Form = { corner: { size: 2, numbers: [0, 0, 1, 0, 1, 1, 0, 1] }, index: QUAD };
/** Words are a little closer than what they stand next to. */
const LIFT = 0.012;

const ROUND = 26;
const DOT: Form = {
  corner: {
    size: 2,
    numbers: Array.from({ length: ROUND }, (_, k) => {
      const turn = (2 * Math.PI * k) / ROUND;
      return [Math.cos(turn), Math.sin(turn)];
    }).flat()
  },
  index: Array.from({ length: ROUND - 2 }, (_, k) => [0, k + 1, k + 2]).flat()
};

/** A cube from 0 to 1 whose sides each have their own corners. */
const BLOCK: Form = (() => {
  const [corner, side, face, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (let axis = 0; axis < 3; axis++) {
    for (const end of [0, 1]) {
      const first = corner.length / 3;
      for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const at = [0, 0, 0];
        at[axis] = end;
        at[(axis + 1) % 3] = s;
        at[(axis + 2) % 3] = t;
        corner.push(...at);
        side.push(...[0, 1, 2].map((k) => (k === axis ? 2 * end - 1 : 0)));
        face.push(s, t);
      }
      index.push(...QUAD.map((k) => first + k));
    }
  }
  return {
    corner: { size: 3, numbers: corner },
    side: { size: 3, numbers: side },
    face: { size: 2, numbers: face },
    index
  };
})();

/** From a place on the picture to the middle of the word next to it, which is this large (half). */
function besides(lens: Lens, { at, off, from }: Word, w: number, h: number): readonly [dx: number, dy: number] {
  if (off) return off;
  if (!from) return [0, 0];
  const [[ax, ay], [bx, by]] = [lens.project(from), lens.project(at)];
  const long = Math.hypot(bx - ax, by - ay);
  // it points at whoever looks: any side is good
  const [ux, uy] = long > 1 ? [(bx - ax) / long, (by - ay) / long] : [Math.SQRT1_2, -Math.SQRT1_2];
  return [ux * (BESIDE + w), uy * (BESIDE + h)];
}
/** From a place to its name, in board units. */
const BESIDE = 13;

/** In which order things are painted: what one cannot see through first. */
const ORDER = { hull: 0, block: 1, stroke: 2, tip: 3, dot: 4, behind: 5, floor: 6, before: 7, word: 8 };

/** What the card holds for one space. */
export class Bundle {
  readonly #scene = new Scene();
  readonly #blocks = new Many([BLOCK], { start: 3, far: 3, ink: 4 });
  readonly #strokes = new Many([STROKE, TIP], { a: 3, b: 3, form: 2, ink: 4 });
  readonly #dots = new Many([DOT], { at: 3, wide: 1, ink: 4 });
  readonly #words = new Many([PATCH], { spot: 4, stamp: 2, deep: 1, ink: 4 });
  readonly #floor: Mesh;
  readonly #hull: Mesh;

  /** Surfaces: all of them are one, or they could not be sorted from back to front. */
  readonly #behind = new BufferGeometry();
  readonly #before = new BufferGeometry();
  readonly #skins = new Table([this.#behind, this.#before], { at: 3, normal: 3, net: 3, bold: 1, ink: 4 });
  #index = new Uint32Array(0);
  #triangles = 0;
  /** From where they were sorted. */
  #sorted: readonly [V3, number] | null = null;
  #shown: readonly Piece[] | null = null;
  readonly #painter: Painter;

  constructor(painter: Painter) {
    this.#painter = painter;
    const { materials } = painter;
    const add = (geometry: BufferGeometry, name: keyof typeof materials, order: number): Mesh => {
      const mesh = new Mesh(geometry, materials[name]);
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.#scene.add(mesh);
      return mesh;
    };
    this.#hull = add(this.#blocks.geometries[0], 'hull', ORDER.hull);
    add(this.#blocks.geometries[0], 'block', ORDER.block);
    add(this.#strokes.geometries[0], 'stroke', ORDER.stroke);
    add(this.#strokes.geometries[1], 'tip', ORDER.tip);
    add(this.#dots.geometries[0], 'dot', ORDER.dot);
    add(this.#words.geometries[0], 'word', ORDER.word);
    add(this.#words.geometries[0], 'ghost', ORDER.word);
    add(this.#behind, 'skin', ORDER.behind);
    add(this.#before, 'skin', ORDER.before);
    const quad = new BufferGeometry();
    quad.setAttribute('corner', new BufferAttribute(Float32Array.of(-1, -1, 1, -1, 1, 1, -1, 1), 2));
    quad.setIndex(QUAD);
    this.#floor = add(quad, 'floor', ORDER.floor);
  }

  /** Gives the card what it needs for these. The same list again costs nothing. */
  hold(pieces: readonly Piece[]): void {
    if (pieces === this.#shown) return;
    const before = this.#shown;
    this.#shown = pieces;
    const of = <K extends keyof Piece>(all: readonly Piece[] | null, kind: K) =>
      (all ?? []).flatMap((piece) => (piece[kind] ? [piece[kind]] : [])) as NonNullable<Piece[K]>[];
    /** Only what is not the same as last time. */
    const has = <K extends keyof Piece>(kind: K, use: (now: NonNullable<Piece[K]>[]) => void) => {
      const [was, now] = [of(before, kind), of(pieces, kind)];
      if (before && was.length === now.length && was.every((one, k) => one === now[k])) return;
      use(now);
    };
    has('blocks', (all) => {
      this.#blocks.fill<Blocks>(all, { start: 'from', far: 'size' });
      this.#hull.visible = all.some(({ ink }) => ink.some((c) => c >>> 24 < 255));
    });
    has('strokes', (all) => this.#fillStrokes(all));
    has('dots', (all) => this.#dots.fill<Dots>(all, { at: 'at', wide: 'size' }));
    has('skins', (all) => this.#fillSkins(all.flat()));
  }

  /** Paints what it holds. */
  paint(to: CanvasRenderingContext2D, shot: Shot): void {
    const { back } = shot.lens.scaled;
    const floor = shot.lens.room.base[2];
    const known = this.#sorted;
    if (this.#triangles && !(known && known[1] === floor && known[0].every((x, k) => x === back[k]))) {
      const index = this.#behind.index!;
      const at = this.#skins.numbers('at');
      const behind = backToFront(at, this.#index, this.#triangles, back, floor, index.array as Uint32Array);
      this.#behind.setDrawRange(0, 3 * behind);
      this.#before.setDrawRange(3 * behind, 3 * (this.#triangles - behind));
      index.clearUpdateRanges();
      index.addUpdateRange(0, 3 * this.#triangles);
      index.needsUpdate = true;
      this.#sorted = [back, floor];
    }
    this.#floor.visible = shot.floor !== null;
    this.#fillWords(shot);
    this.#painter.paint(to, this.#scene, shot);
  }

  free(): void {
    for (const many of [this.#blocks, this.#strokes, this.#dots, this.#words]) many.free();
    for (const geometry of [this.#behind, this.#before, this.#floor.geometry]) geometry.dispose();
    this.#scene.clear();
  }

  /** Words stand on whole pixels, or their letters would be blurred. */
  #fillWords(shot: Shot): void {
    const { lens, part, words } = shot;
    const [width, height] = this.#painter.sizeOf(shot);
    const [kx, ky] = [width / part.w, height / part.h];
    const stamps = this.#painter.atlas.stamps(words, kx);
    const n = words.length;
    const [spot, stamp, deep] = [new Float32Array(4 * n), new Float32Array(2 * n), new Float32Array(n)];
    words.forEach((word, i) => {
      const [x, y, near] = lens.project(word.at);
      const { x: u, y: v, w, h } = stamps[i];
      const [dx, dy] = besides(lens, word, (w / 2 - RIM) / kx, (h / 2 - RIM) / ky);
      spot[4 * i] = Math.round((x + dx - part.x) * kx - w / 2);
      spot[4 * i + 1] = Math.round((y + dy - part.y) * ky - h / 2);
      spot[4 * i + 2] = w;
      spot[4 * i + 3] = h;
      stamp[2 * i] = u;
      stamp[2 * i + 1] = v;
      deep[i] = lens.depth(near) - LIFT;
    });
    const ink = Uint32Array.from(words, (word) => word.ink);
    this.#words.fill([{ n, spot, stamp, deep, ink }], { spot: 'spot', stamp: 'stamp', deep: 'deep' });
  }

  #fillStrokes(all: readonly Strokes[]): void {
    // from where to where, as two columns
    const split = all.map(({ n, ends, form, ink }) => {
      const [a, b] = [new Float32Array(3 * n), new Float32Array(3 * n)];
      for (let i = 0; i < 3 * n; i += 3) {
        for (let k = 0; k < 3; k++) {
          a[i + k] = ends[2 * i + k];
          b[i + k] = ends[2 * i + 3 + k];
        }
      }
      return { n, a, b, form, ink };
    });
    this.#strokes.fill(split, { a: 'a', b: 'b', form: 'form' });
  }

  #fillSkins(all: NonNullable<Piece['skins']>): void {
    let [corners, triangles] = [0, 0];
    for (const { skin } of all) {
      corners += skin.at.length / 3;
      triangles += skin.index.length / 3;
    }
    this.#triangles = triangles;
    this.#sorted = null;
    this.#behind.setDrawRange(0, 0);
    this.#before.setDrawRange(0, 0);
    if (!triangles) return;
    this.#skins.open(corners);
    if (3 * triangles > this.#index.length || !this.#behind.index) {
      this.#index = new Uint32Array(Math.ceil(3.6 * triangles) + 192);
      this.#behind.dispose();
      this.#before.dispose();
      const index = new BufferAttribute(new Uint32Array(this.#index.length), 1);
      index.setUsage(DynamicDrawUsage);
      this.#behind.setIndex(index);
      this.#before.setIndex(index);
    }
    const [at, normal, net] = ['at', 'normal', 'net'].map((name) => this.#skins.numbers(name));
    const bold = this.#skins.numbers('bold');
    const ink = this.#skins.ink;
    let [corner, used] = [0, 0];
    for (const { skin, ink: own, net: strength } of all) {
      const n = skin.at.length / 3;
      at.set(skin.at, 3 * corner);
      normal.set(skin.normal, 3 * corner);
      net.set(skin.net, 3 * corner);
      ink.set(own, corner);
      bold.fill(strength, corner, corner + n);
      const { index } = skin;
      for (let i = 0; i < index.length; i++) this.#index[used + i] = index[i] + corner;
      used += index.length;
      corner += n;
    }
    this.#skins.close(corners);
  }
}
