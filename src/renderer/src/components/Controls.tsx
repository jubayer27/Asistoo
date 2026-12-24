import { useEffect, useState } from 'react'
import { api, useUi } from '../lib'

/** Whether the system lets the app click and type, and what can be said. */
export function Controls() {
  const ui = useUi(), [ok, setOk] = useState<boolean | null | undefined>(undefined)
  useEffect(() => {
    let on = true
    const look = () => void api.handsAllowed().then((x) => { if (on) setOk(x) }, () => { if (on) setOk(null) })
    look(); const t = setInterval(() => { if (!document.hidden) look() }, 3000)
    return () => { on = false; clearInterval(t) }
  }, [])
  if (ok === null) return null
  return <section><h2>Controlling the computer</h2>
    <p>Say "keep listening", then click, scroll, type and open things with your voice in any app. Say "stop listening" to end. Say "start typing" to dictate, and "stop typing" to end.</p>
    {ok === undefined ? null : ok ? <p className="soft" role="status">Clicking and typing is allowed.</p>
      : <><p>macOS has to allow this once: turn on Asistoo under Privacy &amp; Security, Accessibility. If it is already on after an update, remove it from the list with the minus button and add it again.</p>
        <button className="btn small" onClick={() => ui.run(async () => { setOk(await api.handsAllowed(true)) })}>Allow clicking and typing</button></>}
    <p className="soft">Examples: "click Send", "press command S", "scroll down", "show numbers", then "click 7", "select all", "go back", "type good morning and press enter", "make this shorter". Passwords are never typed.</p>
  </section>
}
