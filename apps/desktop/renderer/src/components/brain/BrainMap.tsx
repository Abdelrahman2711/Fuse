import { Maximize, Minus, Pause, Play, Plus } from 'lucide-react';
import { type CSSProperties, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { type BrainShape, buildBrainShape, layoutBrain, type Rgb, type Vec3 } from '../../lib/brain.ts';
import { type BrainGraph, type BrainNode, type BrainRegionId, relatedTo } from '../../lib/brainGraph.ts';
import { type BrainCamera, type BrainRenderer, createBrainRenderer, viewOf } from '../../lib/brainRenderer.ts';
import { formatNumber } from '../../lib/format.ts';
import { KIND_LABELS, KindMark } from './KindMark.tsx';

export interface BrainRegionInfo {
  id: BrainRegionId;
  label: string;
  /** The CSS color of its items. */
  color: string;
  /** The same color for the small dots, a little lighter. */
  dots: Rgb;
}

const HOME: BrainCamera = { yaw: -1.05, pitch: 0.2, zoom: 1 };
const ANGLES = [
  { label: 'Side', yaw: -Math.PI / 2, pitch: 0.04 },
  { label: 'Top', yaw: 0, pitch: 1.57 },
  { label: 'Front', yaw: 0, pitch: 0.05 },
];
const PITCH_LIMITS = [-1.2, 1.57] as const;
const ZOOM_LIMITS = [0.6, 3] as const;
/** A full turn takes about 50 seconds. */
const TURN_PER_MS = 0.00012;
const DRAG_THRESHOLD = 5;

const clamp = ([low, high]: readonly [number, number], value: number) => Math.min(high, Math.max(low, value));
const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let builtShape: BrainShape | null = null;

/** Measuring makes the browser lay the page out again, which is too slow for every name in every frame. */
const widths = new WeakMap<Element, { text: string | null; width: number }>();
function widthOf(element: HTMLElement): number {
  const known = widths.get(element);
  if (known && known.text === element.textContent) return known.width;
  const width = element.offsetWidth;
  if (width > 0) widths.set(element, { text: element.textContent, width });
  return width;
}

/** What changes with every frame. React does not draw these, so they stay out of its state. */
interface Scene {
  camera: BrainCamera;
  /** The angle it turns to, or null when it is there. */
  target: { yaw: number; pitch: number } | null;
  held: boolean;
  frame: number;
  lastFrame: number;
  renderer: BrainRenderer | null;
  /** Where the visible items are, for a click next to one. */
  onScreen: { id: string; x: number; y: number }[];
}

interface BrainMapProps {
  graph: BrainGraph;
  regions: BrainRegionInfo[];
  /** The items that stand out, or null when nothing was picked. */
  lit: ReadonlySet<string> | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPickRegion: (id: BrainRegionId) => void;
  /** This computer cannot draw it. The page then shows its list only. */
  onUnavailable: () => void;
}

export function BrainMap({ graph, regions, lit, selectedId, onSelect, onPickRegion, onUnavailable }: BrainMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const lines = useRef<HTMLCanvasElement>(null);
  const itemElements = useRef(new Map<string, HTMLButtonElement>());
  const nameElements = useRef(new Map<number, HTMLButtonElement>());
  const scene = useRef<Scene>({
    camera: { ...HOME },
    target: null,
    held: false,
    frame: 0,
    lastFrame: 0,
    renderer: null,
    onScreen: [],
  });
  const [shape, setShape] = useState(builtShape);
  const [turning, setTurning] = useState(() => !prefersStill());
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const layout = useMemo(
    () =>
      shape &&
      layoutBrain(
        shape,
        regions.map(({ id, dots }) => ({
          id,
          color: dots,
          lower: id === 'workspaces',
          itemIds: graph.nodes.filter(({ regionId }) => regionId === id).map((node) => node.id),
        })),
      ),
    [shape, regions, graph],
  );
  const nodeOf = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph]);
  const shown = useMemo(
    () => (hoveredId !== null && nodeOf.has(hoveredId) ? relatedTo(hoveredId, graph.links) : lit),
    [hoveredId, nodeOf, graph, lit],
  );
  const hovered = hoveredId === null ? undefined : nodeOf.get(hoveredId);

  /** Draws one frame, and asks for the next one while something moves. */
  const drawFrame = useRef<(time: number) => void>(() => {});
  drawFrame.current = (time) => {
    const current = scene.current;
    current.frame = 0;
    const [width, height] = [host.current?.clientWidth ?? 0, host.current?.clientHeight ?? 0];
    if (!layout || !current.renderer || width === 0 || height === 0) return;
    const elapsed = Math.min(50, time - current.lastFrame);
    current.lastFrame = time;

    let moves = false;
    const { camera, target } = current;
    if (target) {
      const turn = Math.atan2(Math.sin(target.yaw - camera.yaw), Math.cos(target.yaw - camera.yaw));
      const tilt = target.pitch - camera.pitch;
      const part = prefersStill() ? 1 : 1 - Math.exp(-elapsed / 110);
      camera.yaw += turn * part;
      camera.pitch += tilt * part;
      if (Math.abs(turn) + Math.abs(tilt) < 0.004) current.target = null;
      moves = true;
    } else if (turning && !current.held && selectedId === null && hoveredId === null && !document.hidden) {
      camera.yaw += elapsed * TURN_PER_MS;
      moves = true;
    }

    const pixels = Math.min(devicePixelRatio || 1, 2);
    const view = viewOf(camera, width, height);
    current.renderer.draw(view, width, height, pixels);
    drawLines(view, width, height, pixels);
    placeNames(view, width, height);
    placeItems(view);
    if (moves) requestFrame();
  };

  function requestFrame() {
    scene.current.frame ||= requestAnimationFrame((time) => drawFrame.current(time));
  }

  type View = ReturnType<typeof viewOf>;

  /** The links of the picked item, as arcs outside the brain. */
  function drawLines({ project }: View, width: number, height: number, pixels: number) {
    const canvas = lines.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !layout) return;
    if (canvas.width !== Math.round(width * pixels)) canvas.width = Math.round(width * pixels);
    if (canvas.height !== Math.round(height * pixels)) canvas.height = Math.round(height * pixels);
    context.setTransform(pixels, 0, 0, pixels, 0, 0);
    context.clearRect(0, 0, width, height);
    if (hoveredId === null && selectedId === null) return;
    const places = new Map(layout.items.map((item) => [item.id, item]));
    const colors = new Map(regions.map(({ id, color }) => [id as string, color]));
    context.lineWidth = 2;
    context.lineCap = 'round';
    for (const [fromId, toId] of graph.links) {
      const [from, to] = [places.get(fromId), places.get(toId)];
      if (!from || !to || !shown?.has(fromId) || !shown.has(toId)) continue;
      const [a, b] = [from.position, to.position];
      const middle: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const length = Math.hypot(...middle) || 1;
      const lift = (length + 0.25 + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 0.55) / length;
      const mix = (t: number, k: 0 | 1 | 2) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * middle[k] * lift + t * t * b[k];
      context.strokeStyle = colors.get(from.regionId) ?? '';
      let last = project(a);
      for (let step = 1; step <= 22; step++) {
        const next = project([mix(step / 22, 0), mix(step / 22, 1), mix(step / 22, 2)]);
        context.globalAlpha = (last[2] + next[2]) / 2 > 0 ? 0.95 : 0.22;
        context.beginPath();
        context.moveTo(last[0], last[1]);
        context.lineTo(next[0], next[1]);
        context.stroke();
        last = next;
      }
    }
    context.globalAlpha = 1;
  }

  const taken = useRef<[number, number, number, number][]>([]);
  const covers = (x: number, y: number, w: number, h: number) =>
    taken.current.some(([tx, ty, tw, th]) => x < tx + tw && x + w > tx && y < ty + th && y + h > ty);

  /** The name of a region stands outside the brain, on the half that faces the viewer. */
  function placeNames({ project, facing }: View, width: number, height: number) {
    taken.current = [];
    layout?.anchors.forEach((anchor, index) => {
      const element = nameElements.current.get(index);
      if (!element) return;
      const front = facing(anchor.normal);
      const twin = layout.anchors.some(
        (other) => other !== anchor && other.regionId === anchor.regionId && facing(other.normal) > front,
      );
      const w = widthOf(element);
      const [px, py] = project(anchor.position);
      const [dx, dy] = [px - width / 2, py - height / 2];
      const away = Math.hypot(dx, dy) || 1;
      const x = Math.min(width - w / 2 - 6, Math.max(w / 2 + 6, px + (dx / away) * (18 + w * 0.3)));
      const y = Math.min(height - 20, Math.max(16, py + (dy / away) * 22));
      const visible = front > 0.12 && !twin && !covers(x - w / 2 - 4, y - 14, w + 8, 28);
      element.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) return;
      taken.current.push([x - w / 2 - 4, y - 14, w + 8, 28]);
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    });
  }

  function placeItems({ project, facing, scale }: View) {
    const current = scene.current;
    current.onScreen = [];
    const size = Math.max(0.8, Math.min(1.5, scale / 330));
    const visible = (layout?.items ?? []).flatMap((item) => {
      const element = itemElements.current.get(item.id);
      if (!element) return [];
      const front = facing(item.normal);
      element.style.visibility = front > 0.02 ? 'visible' : 'hidden';
      if (front <= 0.02) return [];
      const [x, y, depth] = project(item.position);
      const on = shown === null || shown.has(item.id);
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${Math.min(1, 0.55 + front * 0.6) * size})`;
      element.style.opacity = on ? '1' : '0.12';
      element.style.zIndex = String(10 + Math.round(depth * 20));
      if (on) current.onScreen.push({ id: item.id, x, y });
      return [{ item, element, front, x, y, on }];
    });
    // The picked item gets its name first. The others get theirs where there is room.
    visible.sort((a, b) => Number(b.item.id === selectedId) - Number(a.item.id === selectedId) || b.front - a.front);
    for (const { item, element, front, x, y, on } of visible) {
      const name = element.lastElementChild as HTMLElement | null;
      if (!name) continue;
      let fits = shown !== null && on && front > 0.3;
      if (fits) {
        const w = widthOf(name);
        fits = item.id === selectedId || !covers(x - w / 2 - 3, y + 9, w + 6, 17);
        if (fits) taken.current.push([x - w / 2 - 3, y + 9, w + 6, 17]);
      }
      name.style.visibility = fits ? 'visible' : 'hidden';
    }
  }

  // The shape takes a moment, so "Loading" is on the screen before it starts.
  useEffect(() => {
    if (shape) return;
    const timer = setTimeout(() => {
      builtShape ??= buildBrainShape();
      setShape(builtShape);
    }, 30);
    return () => clearTimeout(timer);
  }, [shape]);

  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;

  useEffect(() => {
    const element = host.current;
    if (!shape || !element) return;
    const current = scene.current;
    // A context cannot come back to life, so every mount gets a canvas of its own.
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 size-full';
    canvas.setAttribute('aria-hidden', 'true');
    element.prepend(canvas);
    let gone = false;
    const lost = () => {
      if (!gone) unavailable.current();
    };
    canvas.addEventListener('webglcontextlost', lost);
    try {
      current.renderer = createBrainRenderer(canvas, shape);
    } catch {
      current.renderer = null;
    }
    if (!current.renderer) lost();
    const zoomWithWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(Math.exp(-Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 60) * 0.0025));
    };
    // React listens to the wheel passively, and then the page could not keep it from scrolling.
    element.addEventListener('wheel', zoomWithWheel, { passive: false });
    const size = new ResizeObserver(requestFrame);
    size.observe(element);
    document.addEventListener('visibilitychange', requestFrame);
    return () => {
      gone = true;
      size.disconnect();
      document.removeEventListener('visibilitychange', requestFrame);
      element.removeEventListener('wheel', zoomWithWheel);
      cancelAnimationFrame(current.frame);
      current.frame = 0;
      current.renderer?.dispose();
      current.renderer = null;
      canvas.remove();
    };
  }, [shape]);

  useEffect(() => {
    if (layout) scene.current.renderer?.setColors(layout);
  }, [layout]);
  useEffect(() => {
    if (layout) scene.current.renderer?.setLights(layout, shown);
    requestFrame();
  }, [layout, shown, turning, selectedId]);

  function zoomBy(factor: number) {
    scene.current.camera.zoom = clamp(ZOOM_LIMITS, scene.current.camera.zoom * factor);
    requestFrame();
  }

  function turnTo(yaw: number, pitch: number) {
    scene.current.target = { yaw, pitch: clamp(PITCH_LIMITS, pitch) };
    requestFrame();
  }

  /** Turns the brain so that a place faces the viewer. */
  const face = ([x, y, z]: Vec3) => turnTo(Math.atan2(-x, z), Math.min(1.2, Math.max(-0.5, Math.asin(clamp([-1, 1], y)) * 0.8)));

  // An item that was picked in the list can be on the far side.
  useEffect(() => {
    const item = layout?.items.find(({ id }) => id === selectedId);
    if (item) face(item.normal);
  }, [selectedId, layout]);

  function positionOf(event: PointerEvent) {
    const box = host.current?.getBoundingClientRect();
    return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
  }

  function nearest({ x, y }: { x: number; y: number }, reach: number): string | null {
    let best: string | null = null;
    let distance = reach;
    for (const item of scene.current.onScreen) {
      const away = Math.hypot(item.x - x, item.y - y);
      if (away >= distance) continue;
      distance = away;
      best = item.id;
    }
    return best;
  }

  function handleMove(event: PointerEvent) {
    const here = positionOf(event);
    // A button that was let go outside the brain sends nothing here.
    if (event.buttons === 0) drag.current = null;
    const from = drag.current;
    if (!from) {
      if (event.pointerType !== 'mouse') return;
      const onItem = (event.target as Element).closest<HTMLElement>('[data-item]')?.dataset.item;
      const onName = (event.target as Element).closest('[data-region]') !== null;
      setHoveredId(onName ? null : (onItem ?? nearest(here, 16)));
      setPointer(here);
      return;
    }
    if (!from.moved) {
      if (Math.hypot(here.x - from.x, here.y - from.y) < DRAG_THRESHOLD) return;
      from.moved = true;
      setHoveredId(null);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const { camera } = scene.current;
    scene.current.target = null;
    camera.yaw += (here.x - from.x) * 0.0085;
    camera.pitch = clamp(PITCH_LIMITS, camera.pitch + (here.y - from.y) * 0.0085);
    from.x = here.x;
    from.y = here.y;
    requestFrame();
  }

  function release() {
    scene.current.held = false;
    requestFrame();
  }

  return (
    <div className="absolute inset-0">
      <div
        ref={host}
        role="group"
        tabIndex={0}
        aria-label="Brain. The arrow keys turn it. Everything on it is in the list next to it"
        className="absolute inset-0 cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          drag.current = { ...positionOf(event), moved: false };
          scene.current.held = true;
        }}
        onPointerMove={handleMove}
        onPointerUp={release}
        onPointerCancel={() => {
          drag.current = null;
          release();
        }}
        onPointerLeave={() => setHoveredId(null)}
        // After a drag the browser still sends a click, which is not meant for the item under the pointer.
        onClickCapture={(event) => {
          const moved = drag.current?.moved ?? false;
          drag.current = null;
          if (moved) event.stopPropagation();
        }}
        onClick={(event) => {
          if ((event.target as Element).closest('button')) return;
          const box = event.currentTarget.getBoundingClientRect();
          onSelect(nearest({ x: event.clientX - box.left, y: event.clientY - box.top }, 26));
        }}
        onKeyDown={(event) => {
          const step = { ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0], ArrowUp: [0, 0.2], ArrowDown: [0, -0.2] }[event.key];
          if (event.key === 'Escape') onSelect(null);
          if (!step) return;
          event.preventDefault();
          setTurning(false);
          const from = scene.current.target ?? scene.current.camera;
          turnTo(from.yaw + (step[0] ?? 0), from.pitch + (step[1] ?? 0));
        }}
      >
        <canvas ref={lines} aria-hidden="true" className="pointer-events-none absolute inset-0 z-1 size-full" />
        {!shape && (
          <p role="status" className="absolute inset-0 grid place-items-center text-dim">
            Loading
          </p>
        )}
        <div className="absolute inset-0 z-2">
          {layout?.items.map(({ id, regionId }) => {
            const node = nodeOf.get(id);
            if (!node) return null;
            return (
              <button
                key={id}
                ref={(element) => {
                  if (element) itemElements.current.set(id, element);
                  else itemElements.current.delete(id);
                }}
                type="button"
                tabIndex={-1}
                data-item={id}
                aria-label={`${KIND_LABELS[node.kind]}: ${node.label}`}
                aria-pressed={id === selectedId}
                onClick={() => onSelect(id === selectedId ? null : id)}
                className="brain-item"
                style={{ '--item': regions.find((region) => region.id === regionId)?.color } as CSSProperties}
              >
                <KindMark kind={node.kind} onMap />
                <span className="brain-item-name">{node.label}</span>
              </button>
            );
          })}
          {layout?.anchors.map(({ regionId }, index) => {
            const region = regions.find(({ id }) => id === regionId);
            if (!region) return null;
            return (
              <button
                key={index}
                ref={(element) => {
                  if (element) nameElements.current.set(index, element);
                  else nameElements.current.delete(index);
                }}
                type="button"
                data-region={regionId}
                onClick={() => onPickRegion(region.id)}
                className="btn invisible absolute top-0 left-0 z-60 h-7 gap-2 border-line-strong bg-card px-3 text-xs"
              >
                <span aria-hidden="true" className="size-2 rounded-full" style={{ background: region.color }} />
                {region.label}
                <span className="text-dim">{formatNumber(countIn(graph.nodes, region.id))}</span>
              </button>
            );
          })}
        </div>
        {hovered && (
          <div
            className="pointer-events-none absolute z-70 max-w-64 rounded-[10px] border border-line-strong bg-raised px-3 py-2 text-xs"
            style={
              pointer.x > (host.current?.clientWidth ?? 0) - 270
                ? { right: (host.current?.clientWidth ?? 0) - pointer.x + 14, top: pointer.y + 18 }
                : { left: pointer.x + 16, top: pointer.y + 18 }
            }
          >
            <span className="block font-medium break-words">{hovered.label}</span>
            <span className="text-dim">{KIND_LABELS[hovered.kind]}</span>
          </div>
        )}
      </div>

      <div className="absolute top-4 left-4 z-10 flex items-center gap-2">
        <div role="group" aria-label="Angle" className="segments">
          {ANGLES.map(({ label, yaw, pitch }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setTurning(false);
                turnTo(yaw, pitch);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setTurning(!turning)}
          aria-label={turning ? 'Stop turning' : 'Turn slowly'}
          title={turning ? 'Stop turning' : 'Turn slowly'}
          className="icon-btn"
        >
          {turning ? <Pause /> : <Play />}
        </button>
      </div>
      <div className="absolute right-4 bottom-4 z-10 flex gap-0.5 rounded-xl border border-line bg-card p-0.5">
        <button type="button" aria-label="Zoom out" title="Zoom out" className="icon-btn" onClick={() => zoomBy(1 / 1.25)}>
          <Minus />
        </button>
        <button type="button" aria-label="Zoom in" title="Zoom in" className="icon-btn" onClick={() => zoomBy(1.25)}>
          <Plus />
        </button>
        <button
          type="button"
          aria-label="Show all of it"
          title="Show all of it"
          className="icon-btn"
          onClick={() => {
            scene.current.camera.zoom = HOME.zoom;
            turnTo(HOME.yaw, HOME.pitch);
          }}
        >
          <Maximize />
        </button>
      </div>
    </div>
  );
}

const countIn = (nodes: BrainNode[], region: BrainRegionId): number => nodes.filter(({ regionId }) => regionId === region).length;
