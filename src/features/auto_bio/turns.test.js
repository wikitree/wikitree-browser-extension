import { isBusy, LONGEST, stopIfOver, takeTurn } from "./turns";

const settle = () => jest.advanceTimersByTimeAsync(0);

beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  await jest.advanceTimersByTimeAsync(LONGEST * 3);
  jest.useRealTimers();
});

test("runs go one at a time, and one that fails doesn't stop the next", async () => {
  const order = [];
  let finish;
  const first = takeTurn(async () => {
    order.push("first");
    await new Promise((resolve) => (finish = resolve));
    throw new Error("no");
  });
  const failed = expect(first).rejects.toThrow("no");
  const second = takeTurn(async () => {
    order.push("second");
    return 2;
  });
  await settle();
  expect(order).toEqual(["first"]);
  expect(isBusy()).toBe(true);
  finish();
  await failed;
  await expect(second).resolves.toBe(2);
  expect(isBusy()).toBe(false);
});

test("a run that never ends holds up the next one only for a while, and is cleaned up first", async () => {
  const order = [];
  takeTurn((turn) => {
    turn.cleanUp = () => order.push("cleaned up");
    return new Promise(() => {});
  });
  const next = takeTurn(async () => order.push("next"));
  await jest.advanceTimersByTimeAsync(LONGEST - 1);
  expect(order).toEqual([]);
  await jest.advanceTimersByTimeAsync(1);
  await next;
  expect(order).toEqual(["cleaned up", "next"]);
});

test("a run that ends too late can tell, and doesn't clean up under the one that has begun", async () => {
  const cleanUp = jest.fn();
  let finishLate;
  let finishNext;
  const late = takeTurn(async (turn) => {
    turn.cleanUp = cleanUp;
    await new Promise((resolve) => (finishLate = resolve));
    stopIfOver(turn);
  });
  const stopped = expect(late).rejects.toThrow("took too long");
  const next = takeTurn(async (turn) => {
    await new Promise((resolve) => (finishNext = resolve));
    return turn.isOver();
  });
  await jest.advanceTimersByTimeAsync(LONGEST);
  expect(cleanUp).toHaveBeenCalledTimes(1);
  finishLate();
  await stopped;
  expect(cleanUp).toHaveBeenCalledTimes(1);
  expect(isBusy()).toBe(true);
  finishNext();
  await expect(next).resolves.toBe(false);
});

test("a slow run with nothing waiting behind it isn't stopped", async () => {
  let finish;
  const slow = takeTurn(async (turn) => {
    await new Promise((resolve) => (finish = resolve));
    return turn.isOver();
  });
  await jest.advanceTimersByTimeAsync(LONGEST * 2);
  finish();
  await expect(slow).resolves.toBe(false);
});
