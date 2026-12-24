import { describe, expect, it } from 'vitest'
import { blanks, fixing, sameWords, skillTalk, started, teach, type Skill } from '@shared/skills'
const now = new Date(2026, 11, 17, 10, 0)
const skill = (say: string, steps: string[]): Skill => ({ id: say, name: say, say, steps, on: true, from: 'told', at: '' })
describe('teaching a skill', () => {
  it('takes the sentence of the plan', () => {
    const t = teach('When I say new student, create a contact, add a passport task for tomorrow and open WhatsApp.', now) as { say: string; steps: string[] }
    expect(t.say).toBe('new student'); expect(t.steps).toHaveLength(3)
    expect(t.steps[0]).toBe('create a contact called {name}'); expect(t.steps[1]).toMatch(/passport.*for \{name\}.*tomorrow/i); expect(t.steps[2]).toBe('open WhatsApp')
  })
  it('works without commas and with named blanks', () => {
    const t = teach('when I say new student name from country create a contact then add a task check the passport tomorrow then open whatsapp', now) as { say: string; steps: string[] }
    expect(t.say).toBe('new student {name} from {country}'); expect(t.steps[0]).toBe('create a contact called {name} from {country}')
    expect(blanks(t)).toEqual(['name', 'country'])
  })
  it('keeps words that already mean something', () => { expect(teach('when I say stop, open Notes')).toHaveProperty('problem'); expect(teach('what do I say to Nadia')).toBeNull() })
  it.each([
    ['new student Nadia Rahman from Nepal', { name: 'Nadia Rahman', country: 'Nepal' }], ['new student', {}], ['run new student, name Nadia, country Nepal', { name: 'Nadia', country: 'Nepal' }],
    ['New students nadia from Nepal', { name: 'Nadia', country: 'Nepal' }], ['new student for Nadia and Nepal', { name: 'Nadia', country: 'Nepal' }], ['please new student called Nadia', { name: 'Nadia' }]
  ])('%s', (said, v) => expect(started(said, [skill('new student {name} from {country}', ['x'])])?.values).toEqual(v))
  it('does not start by accident', () => { for (const s of ['what is new', 'new students are coming', 'is there a new student']) expect(started(s, [skill('new student', ['open Notes'])]), s).toBeNull() })
  it('reads dates into blanks', () => expect(started('book visa Nadia on 5 January', [skill('book visa {name} {date}', [])])?.values).toEqual({ name: 'Nadia', date: '5 January' }))
})
describe('talking about skills', () => {
  it.each([
    ['save that as a skill called new lead', { do: 'save', name: 'new lead', last: 0 }], ['Save that as a skill', { do: 'save', name: '', last: 0 }], ['save the last three steps as a skill', { do: 'save', name: '', last: 3 }],
    ['what does the new student skill do?', { do: 'tell', name: 'new student' }], ['turn off the new student skill', { do: 'off', name: 'new student' }], ['switch the skill new student on', { do: 'on', name: 'new student' }], ['delete the skill new student', { do: 'delete', name: 'new student' }],
    ['add a step to new student: open the calendar', { do: 'add', name: 'new student', step: 'open the calendar' }], ['remove the last step from new student', { do: 'drop', name: 'new student', n: -1 }], ['change step two of new student to open Notes', { do: 'change', name: 'new student', n: 2, step: 'open Notes' }],
    ['what have you learned', { do: 'list' }], ['watch me', { do: 'watch' }], ['forget that lesson', { do: 'unlearn', about: '' }]
  ])('%s', (s, want) => expect(skillTalk(s)).toEqual(want))
})
describe('corrections', () => {
  it.each([['No, I meant Friday', '', 'Friday'], ['wrong person', 'person', ''], ['wrong person, I meant Rahima', 'person', 'Rahima'], ['not Rahim, Rahima', '', 'Rahima'], ["that's not what I meant", '', ''], ['wrong day', 'day', ''], ['no, Friday', '', 'Friday'], ['I said open the calendar', '', 'open the calendar']])('%s', (s, what, value) => expect(fixing(s)).toMatchObject({ what, value }))
  it('leaves other sentences alone', () => { for (const s of ['no', 'I have nothing', 'what is wrong with my Mac', 'not now', 'add a task']) expect(fixing(s), s).toBeNull() })
  it('knows the same request in nearly the same words', () => { expect(sameWords('please open the leads sheet', 'Open the lead sheet.')).toBe(true); expect(sameWords('wake me at 7', 'wake me at 8')).toBe(false) })
})
