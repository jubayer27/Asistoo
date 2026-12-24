import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { categoryOf, EARNED, moneyAsk, moneyFix, period, SPENT, sayMoney, span, spending } from '@shared/money'
import { openApp, type Db } from '../src/main/db/open'
import { Money } from '../src/main/services/money'

const now = new Date(2026, 11, 20, 19, 0) // a Sunday
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const short = (s: string) => spending(s, now)?.map((e) => [e.kind, e.cents / 100, e.currency ?? '', cap(e.note ?? ''), e.day ?? '']) ?? null
describe('what was spent and earned, as people say it', () => {
  it.each<[string, unknown[][]]>([
    ['I spent 50 ringgit on lunch', [['out', 50, 'MYR', 'Lunch', '']]],
    ['I spent 50 ringgit on lunch and 20 on grab yesterday', [['out', 50, 'MYR', 'Lunch', '2026-12-19'], ['out', 20, 'MYR', 'Grab', '2026-12-19']]],
    ['Maya, I paid 1,500 for rent', [['out', 1500, '', 'Rent', '']]],
    ['I bought coffee for 12.50 ringgit', [['out', 12.5, 'MYR', 'Coffee', '']]],
    ['I bought a microphone for RM 250', [['out', 250, 'MYR', 'Microphone', '']]],
    ['lunch was 15 ringgit', [['out', 15, 'MYR', 'Lunch', '']]],
    ['Add an expense of 120 for internet', [['out', 120, '', 'Internet', '']]],
    ['expenses: lunch 15, taxi 20, groceries 80', [['out', 15, '', 'Lunch', ''], ['out', 20, '', 'Taxi', ''], ['out', 80, '', 'Groceries', '']]],
    ['I earned 2000 ringgit commission from Dhaka Consult', [['in', 2000, 'MYR', 'Commission from Dhaka Consult', '']]],
    ['I received $500 from YouTube last friday', [['in', 500, 'USD', 'YouTube', '2026-12-18']]],
    ['I got paid 3000 today', [['in', 3000, '', '', '2026-12-20']]],
    ['Add income 500 for tutoring', [['in', 500, '', 'Tutoring', '']]],
    ['I earned 500 and spent 200 on food', [['in', 500, '', '', ''], ['out', 200, '', 'Food', '']]],
    ['I made 800 dollars from a website on 5 December', [['in', 800, 'USD', 'Website', '2026-12-05']]],
    ['I spent two hundred and fifty taka on books', [['out', 250, 'BDT', 'Books', '']]],
    ['I paid 5k for advertising', [['out', 5000, '', 'Advertising', '']]],
    ['my lunch today cost me fifteen ringgit, write that down please', [['out', 15, 'MYR', 'Lunch', '2026-12-20']]],
    ['I spent 40 on parking, please add it to my expenses', [['out', 40, '', 'Parking', '']]],
    ['a client just transferred eight hundred ringgit to me for the consultation', [['in', 800, 'MYR', 'Client for the consultation', '']]],
    ['Nadia paid me 500 yesterday', [['in', 500, '', 'Nadia', '2026-12-19']]],
    ['50 taka for tea', [['out', 50, 'BDT', 'Tea', '']]],
    ['I spent 30 ringgit on milk and eggs', [['out', 30, 'MYR', 'Milk and eggs', '']]],
    ['আমি লাঞ্চে ৫০ টাকা খরচ করেছি', [['out', 50, 'BDT', 'লাঞ্চে', '']]],
    ['আজ ৫০০ টাকা আয় করেছি', [['in', 500, 'BDT', '', '2026-12-20']]]
  ])('%s', (s, want) => expect(short(s)).toEqual(want))
  it.each(['I spent 2 hours on the report', 'I got 3 emails', 'I made 5 videos for YouTube', 'I have to pay 50 ringgit tomorrow', 'how much is 500 dollars in taka', 'remind me to pay 100 ringgit to Rahim', 'I paid the rent', 'I spent 20 minutes on it', '100 ringgit to taka', 'the fee was late', 'add a task to pay 20 ringgit', 'I want to spend 100 ringgit on ads', 'Did I spend 50 on lunch?', 'set a timer for 10 minutes', 'I spoke with Nadia, she paid 500 ringgit', 'I bought 3 books', 'Rahim sent me 3 emails', 'Nadia will pay me 500 tomorrow', 'remind me that Nadia paid me 500', 'open 2 windows', 'I spent 50 ringgit on lunch and remind me to call Rahim'])('not money: %s', (s) => expect(short(s)).toBeNull())
  it('finds the category', () => { expect(['Lunch', 'Grab', 'Facebook ads', 'Rent', 'Canva subscription', 'University fees', 'লাঞ্চে', 'Something odd'].map((x) => categoryOf(x, 'out'))).toEqual(['Food', 'Transport', 'Advertising', 'Rent and home', 'Software', 'Education', 'Food', 'Other']); expect(categoryOf('Commission from Dhaka Consult', 'in')).toBe('Commission') })
  it('says amounts like a person', () => expect([sayMoney(5000, 'MYR'), sayMoney(1250, 'USD'), sayMoney(125000000, 'BDT'), sayMoney(100, 'EUR')]).toEqual(['50 ringgit', '12.50 dollars', '1,250,000 taka', '1 euro']))
})
describe('questions about money', () => {
  it.each<[string, string, string]>([['give me a monthly report', 'report', ''], ['show me my expense report for last month', 'report', ''], ['weekly money report', 'report', ''], ['how much did I spend this week?', 'out', ''], ['how much did I spend on food this month', 'out', 'food'], ['how much have I earned in November', 'in', ''], ['how much did I earn from YouTube last month', 'in', 'YouTube'], ['what did I spend the most on', 'most', ''], ["what's my balance this month", 'left', ''], ['how much money do I have left', 'left', ''], ['show my expenses', 'list', ''], ['how are my finances', 'report', ''], ['এই মাসে কত টাকা খরচ করেছি', 'out', '']])('%s', (s, what, about) => expect(moneyAsk(s)).toMatchObject({ what, about }))
  it.each(['weekly report', 'how much is 500 dollars in taka', 'how much time is left', 'how many tasks do I have left', 'what did I do today', 'show my tasks', 'report a bug', 'how much did I sleep', 'how much is left', 'how much is it today'])('something else: %s', (s) => expect(moneyAsk(s)).toBeNull())
  it.each<[string, string, string]>([['last month', '2026-11-01', '2026-11-30'], ['in November', '2026-11-01', '2026-11-30'], ['in January', '2026-01-01', '2026-01-31'], ['this week', '2026-12-14', '2026-12-20'], ['last week', '2026-12-07', '2026-12-13'], ['last 30 days', '2026-11-21', '2026-12-20'], ['from 1 to 15 December', '2026-12-01', '2026-12-15'], ['this year', '2026-01-01', '2026-12-31'], ['monthly report', '2026-12-01', '2026-12-31'], ['yesterday', '2026-12-19', '2026-12-19']])('%s', (s, from, to) => expect(period(s, now)).toMatchObject({ from, to }))
})
describe('corrections', () => {
  it.each<[string, object]>([['delete my last expense', { do: 'delete', which: 'last' }], ['remove the lunch expense', { do: 'delete', which: 'lunch' }], ['change that to 60', { do: 'change', which: 'that', cents: 6000 }], ['no, it was 60 ringgit, not 50', { do: 'change', which: 'that', cents: 6000, currency: 'MYR' }], ['change the last expense to 45.50', { do: 'change', which: 'last', cents: 4550 }], ['put that under transport', { do: 'change', which: 'that', category: 'Transport' }], ['that was for travel', { do: 'change', which: 'that', category: 'Travel' }], ['move the canva expense to software', { do: 'change', which: 'canva', category: 'Software' }], ['that was income', { do: 'change', which: 'that', kind: 'in' }]])('%s', (s, want) => expect(moneyFix(s, [...SPENT, ...EARNED])).toEqual(want))
  it.each(['delete the task', 'that was great', 'it was 5 minutes late', 'move the meeting to 5', 'put that on my list'])('something else: %s', (s) => expect(moneyFix(s, [...SPENT, ...EARNED])).toBeNull())
})
describe('sums', () => {
  let dir: string, db: Db, m: Money, kept: Record<string, string>
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); kept = { currency: 'MYR' }; m = new Money(db, { get: (k) => kept[k] ?? '', set: (k, v) => { kept[k] = v } }, () => now) })
  afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  it('adds up exactly, keeps currencies apart and compares fairly', () => {
    for (let i = 0; i < 10; i++) m.add({ kind: 'out', cents: 10, note: 'Tea' })
    m.add({ kind: 'out', cents: 4900, note: 'Grab', day: '2026-12-02' }); m.add({ kind: 'in', cents: 200_000, note: 'Commission' }); m.add({ kind: 'out', cents: 70_000, currency: 'BDT', note: 'Books' })
    m.add({ kind: 'out', cents: 10_000, note: 'Rent', day: '2026-11-03' }); m.add({ kind: 'out', cents: 90_000, note: 'Camera', day: '2026-11-28' })
    const r = m.report(span('month', '2026-12-20', '2026-12-20')); expect(r).toMatchObject({ in: 200_000, out: 5000, left: 195_000, others: [{ currency: 'BDT', in: 0, out: 70_000 }], before: { in: 0, out: 10_000, label: 'by the same day in November' } })
    expect(r.spent).toEqual([{ name: 'Transport', cents: 4900, share: 0.98 }, { name: 'Food', cents: 100, share: 0.02 }]); expect(r.steps).toHaveLength(31); expect(r.steps.reduce((n, s) => n + s.out, 0)).toBe(r.out); expect(r.biggest!.note).toBe('Grab')
    expect(m.report(span('year', '2026-12-20', '2026-12-20')).steps).toHaveLength(12); expect(m.report(span('month', '2026-11-01', '2026-12-20')).out).toBe(100_000)
  })
  it('learns a category, deletes with a way back, and exports', () => {
    const e = m.add({ kind: 'out', cents: 500, note: 'Zeta club' }); expect(e.category).toBe('Other'); m.change(e.id, { category: 'Fun' }); expect(m.add({ kind: 'out', cents: 700, note: 'zeta club' }).category).toBe('Fun')
    m.remove([e.id]); expect(m.list('2026-01-01', '2026-12-31')).toHaveLength(1); m.restore([e.id]); expect(m.csv(span('month', '2026-12-20', '2026-12-20'))).toMatch(/2026-12-20,Expense,5\.00,MYR,Fun,Zeta club/)
    expect(() => m.add({ kind: 'out', cents: 0 })).toThrow('Enter an amount'); expect(() => m.add({ kind: 'out', cents: 5, day: '2026-02-31' })).toThrow('does not exist')
  })
})
