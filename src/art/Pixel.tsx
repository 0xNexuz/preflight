import { memo } from "react";
import { SPRITES, type SpriteName } from "./sprites";
import { buildPaths, type PixelPaths } from "./pure";

const cache = new Map<SpriteName, PixelPaths>();

export function spriteInfo(name: SpriteName): PixelPaths {
  let hit = cache.get(name);
  if (!hit) {
    hit = buildPaths(SPRITES[name]);
    cache.set(name, hit);
  }
  return hit;
}

interface Props {
  name: SpriteName;
  /** CSS pixels per sprite pixel. Omit to size it from CSS instead. */
  scale?: number;
  /** Accessible name. Without it the sprite is decorative and hidden from screen readers. */
  label?: string;
  className?: string;
}

/** A pixel sprite drawn as crisp SVG paths. */
export const Pixel = memo(function Pixel({ name, scale, label, className }: Props) {
  const { w, h, paths } = spriteInfo(name);
  return (
    <svg
      className={className}
      viewBox={`0 0 ${w} ${h}`}
      width={scale ? w * scale : undefined}
      height={scale ? h * scale : undefined}
      shapeRendering="crispEdges"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {paths.map((p) => (
        <path key={p.fill} d={p.d} fill={p.fill} />
      ))}
    </svg>
  );
});

/** The same sprite as a <g> so it can sit inside a larger SVG scene. */
export const PixelGroup = memo(function PixelGroup({ name, scale = 1 }: { name: SpriteName; scale?: number }) {
  const { paths } = spriteInfo(name);
  return (
    <g transform={`scale(${scale})`} shapeRendering="crispEdges">
      {paths.map((p) => (
        <path key={p.fill} d={p.d} fill={p.fill} />
      ))}
    </g>
  );
});
