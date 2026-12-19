import cds from '@sap/cds'

const LOG = cds.log('ai')

/**
 * Minimal LLM gateway.
 *
 * - With GEMINI_API_KEY set, it calls Google Gemini and asks for a JSON answer.
 * - Without a key (or if the call fails), it uses the deterministic `fallback`,
 *   so the app and the tests work offline.
 *
 * Later this is the one place to switch to SAP's generative AI hub on BTP.
 */
export async function generateJSON ({ system, prompt, fallback }) {
  const key = process.env.GEMINI_API_KEY
  if (!key) return { ...(await fallback()), _source: 'rules' }

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: maskPII(prompt) }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
      })
    })
    if (!res.ok) throw new Error(`LLM call failed: ${res.status} ${await res.text()}`)
    const data = await res.json()
    const text = data.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '{}'
    return { ...JSON.parse(text), _source: model }
  } catch (e) {
    LOG.warn('Falling back to rules:', e.message)
    return { ...(await fallback()), _source: 'rules (LLM unavailable)' }
  }
}

/** Removes personal data before anything is sent to an external model */
export function maskPII (text = '') {
  return String(text)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[EMAIL]')
    .replace(/\+?\d[\d\s-]{8,}\d/g, '[PHONE]')
}
