// A stand-in for an AI service on the internet. status: what it answers with. reply: the text, or a function of the request. cut: stops in the middle.
import { createServer } from 'node:http'
export async function startCloud() {
  const o = { key: 'test-key-only-for-tests', asked: [], status: 200, cut: false, redirect: '', plainOnly: false, models: ['z-ai/glm-5.3-flash', 'qwen/qwen4-35b-a3b', 'nvidia/embed-qa-4', 'slow/model-70b'], reply: 'This is an answer from the stand-in. It has two sentences.' }
  const http = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    if (o.redirect) { res.writeHead(302, { location: o.redirect }); return res.end() }
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: o.models.map((id) => ({ id })) }))
    if (req.headers.authorization !== `Bearer ${o.key}`) { res.statusCode = 401; return res.end('{}') }
    const j = JSON.parse(body)
    if (o.plainOnly && j.chat_template_kwargs) { res.statusCode = 400; return res.end('{}') }
    if (o.status !== 200) { res.statusCode = o.status; return res.end('{}') }
    if (!j.messages.at(-1).content.includes('why is the sky blue')) o.asked.push(j)
    const text = `<think>secret thoughts</think>${typeof o.reply === 'function' ? o.reply(j) : o.reply}`
    // Lines can arrive in pieces.
    const all = text.match(/[\s\S]{1,17}/g).map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join('')
    res.write(all.slice(0, 31)); await new Promise((ok) => setTimeout(ok, 5)); res.write(all.slice(31))
    if (o.cut) return res.end()
    res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise((ok) => http.listen(0, '127.0.0.1', ok))
  o.url = `http://127.0.0.1:${http.address().port}`
  o.stop = () => new Promise((ok) => { http.closeAllConnections(); http.close(ok) })
  return o
}
