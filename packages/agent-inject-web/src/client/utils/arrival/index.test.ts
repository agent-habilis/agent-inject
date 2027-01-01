import { expect, test } from 'bun:test'

import { arrivalSteps } from './index.ts'

/** These numbers, one after the other, and then 0. */
function numbers(...all: number[]): () => number {
  return () => all.shift() ?? 0
}

/** A fixed row of numbers that look random. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 48_271) % 2_147_483_647
    return state / 2_147_483_647
  }
}

/** The boxes in the order in which they come. */
const order = (steps: number[]) => steps.map((_, at) => at).sort((a, b) => steps[a]! - steps[b]!)

test('the numbers decide the order, and how far each box is off its step', () => {
  expect(arrivalSteps(3, numbers(0, 0, 0, 0.5, 0.9))).toEqual([1, 2 + 0.5 / 3, 0.9 / 3])
})

test('the order of the page is mixed again', () => {
  // 0.99 leaves each box where it is.
  expect(order(arrivalSteps(3, numbers(0.99, 0.99, 0, 0)))).toEqual([2, 0, 1])
})

test('of 2 boxes either one can be the first', () => {
  expect(order(arrivalSteps(2, numbers(0.99)))).toEqual([0, 1])
  expect(order(arrivalSteps(2, numbers(0)))).toEqual([1, 0])
  expect(arrivalSteps(1, numbers())).toEqual([0])
  expect(arrivalSteps(0, numbers())).toEqual([])
})

test('5 boxes: each has a step of its own, never as on the page, and the order changes', () => {
  const random = seeded(7)
  const orders = new Set<string>()
  for (let opening = 0; opening < 500; opening += 1) {
    const steps = arrivalSteps(5, random)
    expect(steps.map(Math.floor).sort()).toEqual([0, 1, 2, 3, 4])
    expect(Math.max(...steps)).toBeLessThan(4 + 1 / 3)
    orders.add(order(steps).join(''))
  }
  expect(orders.has('01234')).toBe(false)
  expect(orders.size).toBeGreaterThan(100)
})
