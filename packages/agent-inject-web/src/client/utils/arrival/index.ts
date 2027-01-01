/** The most that a box starts after its step, as a part of a step: 30 of the 90 ms in app.css. */
const SPREAD = 1 / 3

/**
 * When each of `count` boxes comes, in steps (`--arrive-step` in app.css): a
 * mixed order, and each a little off its step, so that no 2 come together. More
 * than 2 never come in the order of the page. `random` is as `Math.random`.
 */
export function arrivalSteps(count: number, random: () => number): number[] {
  const steps = Array.from({ length: count }, (_, at) => at)
  do {
    for (let at = count - 1; at > 0; at -= 1) {
      const other = Math.floor(random() * (at + 1))
      ;[steps[at], steps[other]] = [steps[other]!, steps[at]!]
    }
  } while (count > 2 && steps.every((step, at) => step === at))
  return steps.map((step) => step + random() * SPREAD)
}
