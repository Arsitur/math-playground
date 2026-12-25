interface Scheduling {
  isInputPending?(options: { includeContinuous: boolean }): boolean;
}

/**
 * Whether somebody has done something that the page has not seen yet, because it was busy. With
 * `orMoves` it is enough that the pointer moves. Only some browsers can tell.
 */
export function isInputPending(orMoves = true): boolean {
  const { scheduling } = navigator as Navigator & { scheduling?: Scheduling };
  return scheduling?.isInputPending?.({ includeContinuous: orMoves }) ?? false;
}
