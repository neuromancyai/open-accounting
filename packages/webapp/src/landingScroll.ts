const stroke = 12;

export function createWheelStepper() {
  let lastEvent = -Infinity;
  let lastStep = -Infinity;
  let direction: -1 | 0 | 1 = 0;
  let travel = 0;
  let notch: number | undefined;
  let previous = 0;
  let penultimate = 0;

  return (delta: number, now: number, moving: boolean): -1 | 0 | 1 => {
    const gap = now - lastEvent;
    lastEvent = now;
    if (gap > 200) {
      direction = 0;
      travel = 0;
      previous = penultimate = 0;
    }

    // Bound the accumulated distance so that a long fling is as easy to
    // reverse as a short one. Opposing samples subtract instead of resetting.
    travel = Math.max(-stroke, Math.min(stroke, travel + delta));
    const magnitude = Math.abs(delta);
    const recent = Math.max(previous, penultimate);
    penultimate = previous;
    previous = magnitude;
    if (Math.abs(travel) < stroke) return 0;

    const next = travel > 0 ? 1 : -1;
    if (direction === next) {
      // Momentum can outlast the animation by seconds. A new push stands out
      // above the last two samples, even if the stream never went quiet.
      const renewed = now - lastStep >= 180 && magnitude > 2 * recent + stroke;
      if (notch !== delta) notch = undefined;
      const repeat = notch !== undefined && (gap > 120 || (!moving && now - lastStep >= 250));
      if (!renewed && !repeat) return 0;
    } else {
      // Full, identical mouse-wheel notches can repeat without accelerating.
      notch = magnitude >= 60 ? delta : undefined;
    }

    lastStep = now;
    direction = next;
    return direction;
  };
}

// Exclude the pending destination even if a fractional scroll position is
// already within a pixel of it. A reversal must also discard queued stops
// that would keep the page moving in the old direction.
export function nextSectionStop(stops: number[], y: number, destination: number | undefined, down: boolean) {
  const target = destination ?? y;
  return down
    ? stops.find((top) => top > target + 1 && top >= y - 1)
    : stops
        .slice()
        .reverse()
        .find((top) => top < target - 1 && top <= y + 1);
}
