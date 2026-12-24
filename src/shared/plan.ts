/** Takes a longer request apart. Only words that tell the assistant to do something start a new part, so "buy milk and call Rahim" stays one list. */
const DO = "add|create|make (?:a|an|me)|open|launch|start|begin|set|remind me|tell me|show me|give me|move|mark|put|play|pause|note (?:down|that)|save|schedule|look up|look for|search|find(?: out)?|check|turn|switch|close|quit|delete|remove|draft|plan|prepare|write|read|book|what(?:'s| is| are| do)|how (?:many|much|long)|who|which|when is|is there|do i have"
const SPLIT = new RegExp(`\\s*(?:[;.!?]\\s+|,?\\s+\\b(?:and then|and also|and after that|after that|and|then|also|plus)\\b\\s+|,\\s*)(?=(?:(?:and|then|also|after that|please) )*(?:${DO})\\b)`, 'i')
const ASK = /^(?:tell me|show me|give me|what|how|who|which|when|is there|do i have|look up|find|check|read)\b/i
/** The parts of a request, or an empty list when it is only one. */
export function pieces(raw: string): string[] {
  const s = raw.trim().replace(/[.!?]+$/, '')
  if (/^(?:when(?:ever)?|if|every|each|always|from now on|remember)\b/i.test(s) || /\b(?:whenever|every time|if|plan it|plan (?:this|that|the steps)|make a plan|break (?:it|this) down)\b/i.test(s)) return []
  const l = s.split(SPLIT).map((x) => x.replace(/^(?:(?:and|then|also|after that|please|so)\b[, ]*)+/i, '').trim()).filter((x) => x.split(/\s+/).length > 1)
  return l.length > 1 && l.length <= 8 ? l : []
}
export const asks = (piece: string) => ASK.test(piece)
/** Words that point back to something in another part. */
export const points = (piece: string) => /\b(?:him|her|his|them|their|it|its|that|this|these|those|there|she|he|they|what is missing|the same|one of)\b/i.test(piece.replace(/^(?:note|remember) that\b/i, ''))
