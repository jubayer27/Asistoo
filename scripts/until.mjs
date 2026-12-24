/** Waits until an asynchronous check in the page is true. Playwright's waitForFunction takes the promise itself for a yes. */
export async function until(page, check, arg, timeout = 8000) {
  const end = Date.now() + timeout
  while (!(await page.evaluate(check, arg))) { if (Date.now() > end) throw new Error(`Did not become true: ${String(check).slice(0, 200)}`); await new Promise((ok) => setTimeout(ok, 100)) }
}
