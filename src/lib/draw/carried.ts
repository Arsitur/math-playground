import type { Frame } from './frame';
import type { Brush, Ctx, Picture } from './picture';

type Paint = (ctx: Ctx, brush: Brush) => void;

/**
 * A picture where it belongs in another frame. Lines are as wide as before, everything is as fine
 * as it was, and what was outside of the first frame is missing.
 */
export function carried(picture: Picture, from: Frame, to: Frame): Picture {
  const [a, b] = [from.window, to.window];
  if (from === to || (a.x0 === b.x0 && a.x1 === b.x1 && a.y0 === b.y0 && a.y1 === b.y1 && from.w === to.w && from.h === to.h)) {
    return picture;
  }
  const [kx, ky] = [to.kx / from.kx, to.ky / from.ky];
  const [dx, dy] = [to.x(a.x0), to.y(a.y1)];
  const paint = (how: Paint | undefined): Paint | undefined =>
    how &&
    ((ctx, brush) => {
      ctx.save();
      ctx.transform(kx, 0, 0, ky, dx, dy);
      how(ctx, { ...brush, width: brush.width / Math.sqrt(kx * ky) });
      ctx.restore();
    });
  const { ground, fill, line, near, over, spots, paths } = picture;
  return {
    ground: paint(ground),
    fill: paint(fill),
    line: paint(line),
    near:
      near &&
      ((x, y) => {
        const place = near((x - dx) / kx, (y - dy) / ky);
        if (!place) return null;
        const [px, py] = [dx + place.x * kx, dy + place.y * ky];
        const off = place.off === Infinity ? Infinity : Math.hypot(px - x, py - y);
        return { x: px, y: py, off, says: place.says };
      }),
    // a value over a place has nothing to do with frames
    over,
    spots: spots?.map((spot) => ({ ...spot, x: dx + spot.x * kx, y: dy + spot.y * ky })),
    paths: paths?.map((path) => path.map((p, k) => (k % 2 ? dy + p * ky : dx + p * kx)))
  };
}

/** Only what there is to see: nobody may ask it anything, the math behind it is gone. */
export const silent = ({ ground, fill, line, spots, paths }: Picture): Picture => ({ ground, fill, line, spots, paths });
