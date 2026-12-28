import { test } from "node:test";
import assert from "node:assert/strict";
import { createWheelStepper, nextSectionStop } from "../src/landingScroll.js";

// Equal, rounded deltas can occur late in a trackpad swipe, after the page lands.
const up = [
  -4, -10, -15, -30, -70, -105, -132, -120, -106, -93, -85, -65, -46, -38, -30, -29, -23, -20, -20, -18, -15, -10, -6,
  -2,
];

function gestures(deltas: number[], interval: number) {
  const wheel = createWheelStepper();
  return deltas.map((delta, i) => wheel(delta, i * interval, i * interval < 340)).filter(Boolean);
}

test("one trackpad swipe stays one step through a long or rounded momentum tail", () => {
  for (const ms of [4, 12, 24, 45]) {
    assert.deepEqual(gestures(up, ms), [-1]);
    assert.deepEqual(
      gestures(
        up.map((d) => -d),
        ms,
      ),
      [1],
    );
  }
});

test("a quick opposite swipe cancels the first even with a small rebound", () => {
  const down = [6, 14, 27, 60, 55, 33, 12, 6, 3, 1, -2, -4, -7, -4, -2, -1];
  for (const ms of [4, 12, 24, 45]) {
    assert.deepEqual(gestures(down, ms), [1]);
    assert.deepEqual(gestures([...up, 2, 3, 4, 5, 6, 7], ms), [-1, 1]);
    assert.deepEqual(gestures([...up, ...down], ms), [-1, 1]);
    assert.deepEqual(gestures([...up, ...up.map((d) => -d), ...up], ms), [-1, 1, -1]);
  }
});

test("small opposing packets do not erase the rest of a reversal", () => {
  for (const sign of [-1, 1]) {
    for (const deltas of [
      [-48, -30, 18, -13, 8, 8, 7],
      [-45, 11, 11, -1, 11, 11],
    ]) {
      const input = deltas.map((d) => sign * d);
      assert.deepEqual(gestures(input, 12), [-sign, sign]);
    }
  }
});

test("a fresh swipe during momentum advances once without an idle gap", () => {
  // Synthetic 30 Hz flings, each with a diminishing tail. The second and
  // third swipes arrive before the first one's inertia would have ended.
  const fling = (size: number, length: number) => Array.from({ length }, (_, i) => Math.round(size * 0.9 ** i));
  const three = [...fling(220, 18), ...fling(350, 12), ...fling(320, 38)];
  assert.deepEqual(gestures(three, 33), [1, 1, 1]);
  assert.deepEqual(
    gestures(
      three.map((d) => -d),
      33,
    ),
    [-1, -1, -1],
  );
  assert.deepEqual(gestures([...three, ...fling(-250, 40)], 33), [1, 1, 1, -1]);
});

test("a brief dip within a single decaying swipe does not count as a second push", () => {
  const one = [270, 240, 200, 190, 160, 140, 115, 100, 92, 75, 4, 60, 44, 44, 41, 38, 21, 12];
  assert.deepEqual(gestures(one, 40), [1]);
});

test("distinct gestures and held mouse wheel notches can still advance", () => {
  const wheel = createWheelStepper();
  assert.equal(wheel(-120, 0, false), -1);
  for (let t = 45; t < 360; t += 45) assert.equal(wheel(-120, t, true), 0);
  assert.equal(wheel(-120, 360, false), -1);
  assert.equal(wheel(120, 390, true), 1);
  assert.equal(wheel(120, 540, true), 1);
  assert.equal(wheel(40, 820, false), 1);
});

test("up then down and down then up return to the exact original anchor at every animation phase", () => {
  const stops = [0, 683.2, 1366.4, 2049.6];
  for (const origin of stops) {
    for (const down of [true, false]) {
      const target = nextSectionStop(stops, origin, undefined, down);
      if (target === undefined) continue;
      for (let pixel = 0; pixel <= 854; pixel++) {
        const y = origin + (down ? 1 : -1) * pixel * 0.8;
        assert.equal(nextSectionStop(stops, y, target, !down), origin);
      }
    }
  }
});
