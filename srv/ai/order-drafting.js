import cds from '@sap/cds'
import { generateJSON } from './llm.js'
import { nextNumber, recomputeOrder } from '../lib/order-logic.js'

const ITEM_TYPES = ['MERGE', 'GET_ACCESS', 'REVIEW', 'TR_GENERATION']

const SYSTEM = `You turn a developer's plain-English request into a structured BTP order.
Return JSON only, with this shape:
{
  "description": string (max 120 chars),
  "orderType": "STD" | "EMG"  (EMG only if the text says urgent/emergency/asap),
  "stream": one of the given stream codes, or null,
  "requestedDeliveryDate": "YYYY-MM-DD" or null,
  "items": [ {
    "itemType": "MERGE" | "GET_ACCESS" | "REVIEW" | "TR_GENERATION",
    "repository": string|null, "sourceBranch": string|null, "targetBranch": string|null,
    "transportPackage": string|null, "targetSystem": string|null,
    "accessScope": string|null, "reviewScope": string|null, "notes": string|null
  } ]
}
Never invent values that are not in the text; use null instead.`

/** Deterministic parser used offline and as a safety net */
export function parseWithRules (text, streams) {
  const t = text.toLowerCase()
  const items = []
  const merge = text.match(/merge[^.]*?from\s+([\w/.-]+)\s+(?:in)?to\s+([\w/.-]+)/i) ||
    text.match(/merge\s+(?:branch\s+)?([\w/.-]+)\s+(?:in)?to\s+([\w/.-]+)/i)
  if (/\bmerge\b/i.test(text)) {
    const repo = text.match(/(?:repo|repository)\s+([\w.-]+)/i)
    items.push({ itemType: 'MERGE', repository: repo?.[1] || null, sourceBranch: merge?.[1] || null, targetBranch: merge?.[2] || null })
  }
  const trMentions = [...text.matchAll(/\b(?:TR|transport)s?\b[^.,;]*?(?:for|of)\s+(?:the\s+)?([\w\s/-]+?)(?=\s+and\b|[.,;]|$)/gi)]
  if (trMentions.length) {
    const target = text.match(/\b(QAS|PRD|DEV|quality|production)\b/i)?.[1]
    const sys = target ? ({ quality: 'QAS', production: 'PRD' }[target.toLowerCase()] || target.toUpperCase()) : null
    for (const m of trMentions) items.push({ itemType: 'TR_GENERATION', transportPackage: null, targetSystem: sys, notes: `TR for ${m[1].trim()}` })
  } else if (/\b(?:TR|transport request)\b/i.test(text)) {
    items.push({ itemType: 'TR_GENERATION', transportPackage: null, targetSystem: null })
  }
  if (/\baccess\b/i.test(text)) items.push({ itemType: 'GET_ACCESS', accessScope: text.match(/access\s+(?:to|for)\s+([^.,;]+)/i)?.[1]?.trim() || null })
  if (/\breview\b/i.test(text)) items.push({ itemType: 'REVIEW', reviewScope: text.match(/review\s+(?:of\s+)?([^.,;]+)/i)?.[1]?.trim() || null })

  const stream = streams.find(s => new RegExp(`\\b${s.code}\\b`, 'i').test(text))?.code || null
  return {
    description: text.length > 120 ? text.slice(0, 117) + '...' : text,
    orderType: /\b(urgent|emergency|asap)\b/i.test(t) ? 'EMG' : 'STD',
    stream,
    requestedDeliveryDate: text.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1] || null,
    items
  }
}

/**
 * Creates an order in status Draft from free text and returns its ID.
 * The developer then reviews it, completes missing details and submits it,
 * so the AI never submits anything on its own.
 */
export async function draftOrderFromText (text, userId) {
  if (!text || text.trim().length < 10) cds.error(400, 'Describe your request in at least one sentence')
  const db = cds.entities('btp.orders')
  const streams = await SELECT.from(db.Streams)
  const dev = await SELECT.one.from(db.Developers).where({ userId })
  if (!dev) cds.error(403, `No developer master record for user ${userId}`)

  const ai = await generateJSON({
    system: SYSTEM,
    prompt: `Known stream codes: ${streams.map(s => `${s.code} (${s.name})`).join(', ')}.\nToday: ${new Date().toISOString().slice(0, 10)}.\nRequest: ${text}`,
    fallback: () => parseWithRules(text, streams)
  })

  // Never trust model output blindly: whitelist codes, clip lengths
  const clip = (v, n) => (v == null ? null : String(v).slice(0, n))
  const items = (ai.items || []).filter(i => ITEM_TYPES.includes(i.itemType)).slice(0, 10)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(ai.requestedDeliveryDate || '') ? ai.requestedDeliveryDate
    : new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)

  const ID = cds.utils.uuid()
  await INSERT.into(db.Orders).entries({
    ID,
    orderNumber: await nextNumber(db.Orders, 'orderNumber', 'ORD'),
    description: clip(ai.description, 255) || 'Order drafted by AI',
    orderType_code: ai.orderType === 'EMG' ? 'EMG' : 'STD',
    soldToParty_code: dev.code,
    shipToStream_code: streams.some(s => s.code === ai.stream) ? ai.stream : streams[0]?.code,
    requestedDeliveryDate: date,
    status_code: 'DRAFT',
    createdBy: userId,
    modifiedBy: userId,
    items: items.map((i, n) => ({
      ID: cds.utils.uuid(),
      itemNumber: (n + 1) * 10,
      itemType_code: i.itemType,
      status_code: 'NEW',
      repository: clip(i.repository, 255),
      sourceBranch: clip(i.sourceBranch, 100),
      targetBranch: clip(i.targetBranch, 100),
      transportPackage: clip(i.transportPackage, 40),
      targetSystem: clip(i.targetSystem, 20),
      accessScope: clip(i.accessScope, 255),
      reviewScope: clip(i.reviewScope, 255),
      notes: clip(i.notes, 2000),
      createdBy: userId,
      modifiedBy: userId
    }))
  })
  await recomputeOrder(ID)
  return ID
}
