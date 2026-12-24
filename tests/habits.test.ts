import { expect, it } from 'vitest'
import { bestHours, lengthOf, manner, roomFor } from '@shared/habits'
import { bones, fitting } from '@shared/recall'
const work = (title: string, minutes: number, hour = 9) => ({ title, minutes, hour, day: '2026-12-01' })
it('learns how long things take', () => {
  expect(lengthOf('Call Nadia', [work('Call Rahim', 30), work('Call the bank', 35), work('Call Ali', 40)])).toEqual({ minutes: 35, from: 3 })
  expect(lengthOf('Call Nadia', [work('Call Rahim', 30)])).toEqual({ minutes: 15, from: 0 })
})
it('finds the best hours and how much fits into a day', () => {
  expect(bestHours(Array.from({ length: 9 }, (_, i) => work('Write', 60, i < 6 ? 10 : 16)))).toEqual([540, 660])
  expect(roomFor([1, 2, 3, 4].map((n) => ({ day: `2026-12-0${n}`, planned: 400, done: 200 })), -1)).toBe(225)
})
it('knows how the user writes', () => expect(manner(Array(6).fill('Hello Sir,\nthank you for the message, I will send it soon.\nBest regards,\nMe'))).toMatch(/"Hello".*"Best regards"/))
it('finds facts, also across Bangla and English', () => {
  const l = ['My passport is in the blue folder', 'The office key is with Shahana', 'My landlord is called Mr Karim', 'I am allergic to peanuts', 'The printer is on floor 3', 'The brochure has version 4']
  expect(bones('পাসপোর্ট')).toBe(bones('passport'))
  for (const [q, n] of [['Where did I put my passport?', 0], ['আমার পাসপোর্ট কোথায় আছে?', 0], ['অফিসের চাবি কার কাছে?', 1], ['আমার বাড়িওয়ালার নাম কি?', 2], ['Is there any food I cannot eat?', 3]] as const) expect(fitting(q, l, (x) => x)[0], q).toBe(l[n])
})
