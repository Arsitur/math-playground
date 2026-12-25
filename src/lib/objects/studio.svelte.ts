import type { Draft, Wanted } from '../draw/draft';
import { best, type Sight } from '../draw/sight';
import { isAsking, Sketch, soon, type Craft } from '../draw/sketch';
import type { View } from '../math/world-types';
import { atOnce, easel, SLOW } from './easel';

/** A picture that was made, and what for. */
interface Made<Setting, Picture> {
  view: View;
  setting: Setting;
  /** Everything it depends on, apart from where it is. */
  key: string;
  picture: Picture;
  /** It was drawn bit by bit, and there may be a better one by now. */
  isDraft: boolean;
}

/** What there is to show of something. */
export interface Shown<Setting extends Wanted, Picture> {
  picture: Picture;
  /** What draws it, when that takes a while. */
  draft?: Draft<Setting, Picture>;
  /** This is how it was before something has changed. */
  isOld: boolean;
}

/**
 * Makes the pictures of one object: in one go when that is quick, and else bit by bit. Meanwhile
 * there is the one from before, right where it belongs now.
 */
export class Studio<Setting extends Wanted, Picture extends object> {
  readonly #craft: Craft<Setting, Picture>;
  readonly #nothing: Picture;
  /** The last picture in every place: of which row, and which of its views. */
  readonly #made = new Map<string, Made<Setting, Picture>>();
  readonly #drafts = new Map<string, Draft<Setting, Picture>>();
  /** Rows that took too long to be drawn in one go, and how long one value of theirs takes (ms). */
  readonly #slow = new Map<string, number>();
  readonly #used = new Set<string>();
  #news = $state(0);

  constructor(craft: Craft<Setting, Picture>, nothing: Picture) {
    this.#craft = craft;
    this.#nothing = nothing;
  }

  /** Shows everything that `all` asks for, again and again when there is something new to see. */
  open<T>(rows: readonly { readonly id: string }[], all: () => T): T {
    void this.#news;
    this.#used.clear();
    const result = all();
    for (const [place, draft] of this.#drafts) {
      if (this.#used.has(place)) continue;
      easel.drop(draft);
      this.#drafts.delete(place);
    }
    const ids = new Set(rows.map(({ id }) => id));
    for (const place of this.#made.keys()) if (!ids.has(rowOf(place))) this.#made.delete(place);
    for (const row of this.#slow.keys()) if (!ids.has(row)) this.#slow.delete(row);
    return result;
  }

  /** The picture of a view, the `i`th one of its row, and of what was there before as long as there is none. */
  show(view: View, row: string, i: number, setting: Setting, key: string): Shown<Setting, Picture> {
    const craft = this.#craft;
    const { quick = false } = setting;
    const place = `${row} ${i}`;
    const before = this.#made.get(place);
    const isSame = before?.view === view && craft.isSamePlace(before.setting, setting) && before.key === key;
    if (isSame && !before.isDraft && (quick || !before.setting.quick)) return { picture: before.picture, isOld: false };
    const keep = (picture: Picture, isDraft: boolean) =>
      this.#made.set(place, { view, setting, key, picture, isDraft });

    const known = this.#drafts.get(place);
    let draft = known?.view === view ? known : craft.begin?.(view, this.#slow.get(row) ?? 0);
    if (!draft) {
      const isQuick = !isAsking(craft, view, setting);
      if (isQuick || !this.#slow.has(row)) {
        const picture = isQuick
          ? craft.draw(view, setting, 1)
          : atOnce(craft.atOnce(quick), (ms) => soon(craft, view, setting, ms));
        if (picture) {
          keep(picture, false);
          return { picture, isOld: false };
        }
        this.#slow.set(row, 0);
      }
      draft = new Sketch(craft, view, this.#slow.get(row));
    }
    if (known && known !== draft) easel.drop(known);
    this.#drafts.set(place, draft);
    this.#used.add(place);

    if (draft.aim(setting, key)) {
      const own = draft;
      if (own.pace <= SLOW) atOnce(own.first(quick), (ms) => own.work(ms, true));
      if (own.state === 'open') {
        this.#slow.set(row, 0);
        easel.begin(own, this.#tell, quick);
      } else if (own.state === 'done' && !quick) this.#slow.delete(row);
    }
    if (this.#slow.has(row)) this.#slow.set(row, draft.pace);
    const { picture, drawnFor } = draft;
    if (picture && draft.isThere) keep(picture, true);
    // the same thing, right where it is now
    if (picture && drawnFor) return { picture: craft.moved(picture, drawnFor, setting), draft, isOld: false };
    if (!before || draft.state === 'stopped') return { picture: this.#nothing, draft, isOld: false };
    const isOld = before.view !== view;
    const old = isOld ? craft.silent(before.picture) : before.picture;
    return { picture: craft.moved(old, before.setting, setting), draft, isOld };
  }

  /**
   * The last picture in a place, right where it belongs now: for as long as the view itself is from
   * before, and must not be asked for anything.
   */
  last(row: string, i: number, setting: Setting): Picture {
    const { silent, moved } = this.#craft;
    const before = this.made(row, i);
    return before ? moved(silent(before.picture), before.setting, setting) : this.#nothing;
  }

  /** What was drawn last in a place, and how. */
  made(row: string, i: number): Readonly<Pick<Made<Setting, Picture>, 'picture' | 'setting'>> | undefined {
    return this.#made.get(`${row} ${i}`);
  }

  /** Nobody looks at it any more. */
  stop(): void {
    for (const draft of this.#drafts.values()) easel.drop(draft);
    this.#drafts.clear();
  }

  readonly #tell = (): void => {
    this.#news++;
  };
}

const rowOf = (place: string): string => place.slice(0, place.lastIndexOf(' '));

/** What there is to say about something that is not finished, or never will be. */
export type Unfinished = Extract<Sight, 'soon' | 'never' | 'partly' | 'roughly'>;

type HowFar = Pick<Draft<Wanted, unknown>, 'state' | 'isFine' | 'isPoor' | 'isThere' | 'hasGaps'>;

function unfinishedOf(draft: HowFar | undefined): Unfinished | undefined {
  if (!draft) return undefined;
  if (draft.state === 'open') return draft.isFine ? undefined : 'soon';
  if (!draft.isPoor) return undefined;
  if (!draft.isThere) return 'never';
  return draft.hasGaps ? 'partly' : 'roughly';
}

/** The first thing to say about several of them. */
export function unfinishedIn(all: readonly { draft?: HowFar }[]): Unfinished | undefined {
  const states = all.map(({ draft }) => unfinishedOf(draft));
  return (['soon', 'never', 'partly', 'roughly'] as const).find((one) => states.includes(one));
}

/**
 * What can be seen of some things that belong together. `look` is for those that were drawn in one
 * go. Undefined when there are none.
 */
export const sightIn = <T extends { draft?: HowFar & { sight?: Sight } }>(
  all: readonly T[],
  look: (one: T) => Sight | undefined
): Sight | undefined => unfinishedIn(all) ?? best(all.map((one) => (one.draft ? one.draft.sight : look(one))));
