/*
Auto Bio, and the tools that share its helpers, keep what they're working on in window. So they run one at a time. A run
that never ends, such as one waiting for a server that doesn't answer, holds the next one up for LONGEST at most.
*/
export const LONGEST = 120000;

let last = Promise.resolve();
let current = null; // {cleanUp} for the run that has its turn, until it ends

function end(turn) {
  if (current !== turn) return;
  current = null;
  turn.cleanUp?.();
}

/** Whether something is running now, so that the next run has to wait. */
export const isBusy = () => current !== null;

/**
 * Runs something once the run before it has ended.
 * @param {(turn: {isOver: () => boolean, cleanUp?: () => void}) => Promise} run isOver() says whether it took too long
 * and another run has begun, so it has to leave everything alone. It can set cleanUp, which is called once: when it ends,
 * or before that other run begins.
 */
export function takeTurn(run) {
  const turn = {};
  turn.isOver = () => current !== turn;
  const result = last.then(async () => {
    if (current) end(current);
    current = turn;
    try {
      return await run(turn);
    } finally {
      end(turn);
    }
  });
  const ended = result.catch(() => {});
  last = last.then(() => {
    let timer;
    const tooLong = new Promise((resolve) => (timer = setTimeout(resolve, LONGEST)));
    return Promise.race([ended, tooLong]).then(() => clearTimeout(timer));
  });
  return result;
}

/** Stops a run that took too long from using what another run has put in window since. */
export function stopIfOver(turn) {
  if (turn.isOver()) throw new Error("This took too long, and something else has been started since.");
}
