// A stand-in for Ollama on this computer. up: whether it runs. go(): lets a download that has reached 40% finish.
import { createServer } from 'node:http'
const SIZE = { 'qwen3.5:0.8b': 1_322_069_277, 'qwen3.5:2b': 2_683_396_812, 'qwen3.5:4b': 3_324_173_934, 'qwen3.5:9b': 6_594_474_711 }
export async function startOllama() {
  const have = new Set(), o = { up: false, asked: [], fail: null, go: () => {} }
  const http = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    if (!o.up) { res.statusCode = 503; return res.end() }
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [...have].map((name) => ({ name, size: SIZE[name] })) }))
    if (req.url !== '/api/pull') { res.statusCode = 404; return res.end('{"error":"not here"}') }
    const { model } = JSON.parse(body), size = SIZE[model], line = (x) => res.write(`${JSON.stringify(x)}\n`)
    o.asked.push(model)
    line({ status: 'pulling manifest' })
    if (o.fail) { line({ error: o.fail }); return res.end() }
    // Lines can arrive in pieces.
    const text = JSON.stringify({ status: 'pulling abc', digest: 'sha256:abc', total: size, completed: Math.ceil(size * 0.4) })
    res.write(text.slice(0, 20)); setTimeout(() => res.write(`${text.slice(20)}\n`), 20)
    o.go = () => { line({ status: 'pulling abc', digest: 'sha256:abc', total: size, completed: size }); line({ status: 'verifying sha256 digest' }); have.add(model); line({ status: 'success' }); res.end() }
  })
  await new Promise((ok) => http.listen(0, '127.0.0.1', ok))
  o.url = `http://127.0.0.1:${http.address().port}`
  o.stop = () => new Promise((ok) => { http.closeAllConnections(); http.close(ok) })
  return o
}
