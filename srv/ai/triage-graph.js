import cds from '@sap/cds'
import { StateGraph, Annotation, START, END } from '@langchain/langgraph'
import { generateJSON } from './llm.js'
import { missingDetails } from '../lib/order-logic.js'

/**
 * AI triage agent built with LangGraph.js.
 *
 *   START → loadOrder → completenessCheck → duplicateCheck → policyCheck
 *         → (any item still undecided?) ── yes → llmAssessment ──┐
 *                                          no ──────────────────┴→ storeRecommendations → END
 *
 * Deterministic rules run first (cheap, explainable). The LLM only judges what the rules
 * could not decide. The agent never changes item status: it stores recommendations, and an
 * administrator confirms or ignores them (human-in-the-loop).
 */

const TriageState = Annotation.Root({
  orderID: Annotation(),
  order: Annotation(),
  openItems: Annotation({ default: () => [] }),
  // itemID → { recommendation, reasonCode, explanation }
  decisions: Annotation({ reducer: (a, b) => ({ ...a, ...b }), default: () => ({}) })
})

const undecided = state => state.openItems.filter(i => !state.decisions[i.ID])

async function loadOrder (state) {
  const db = cds.entities('btp.orders')
  const order = await SELECT.one.from(db.Orders).where({ ID: state.orderID })
  if (!order) cds.error(404, 'Order not found')
  const openItems = await SELECT.from(db.OrderItems).where({ order_ID: state.orderID, status_code: 'SUBMITTED' }).orderBy('itemNumber')
  return { order, openItems }
}

/** Rule 1: required details per item type */
async function completenessCheck (state) {
  const decisions = {}
  for (const item of state.openItems) {
    const missing = missingDetails(item)
    if (missing.length) {
      decisions[item.ID] = { recommendation: 'REJECT', reasonCode: 'INCOMPLETE', explanation: `Missing ${missing.join(', ')}` }
    }
  }
  return { decisions }
}

/** Rule 2: the same request already open or delivered in another order */
async function duplicateCheck (state) {
  const db = cds.entities('btp.orders')
  const decisions = {}
  for (const item of undecided(state)) {
    const where = { itemType_code: item.itemType_code, ID: { '!=': item.ID }, status_code: { in: ['SUBMITTED', 'DELIVERED'] } }
    if (item.itemType_code === 'TR_GENERATION') Object.assign(where, { transportPackage: item.transportPackage, targetSystem: item.targetSystem })
    else if (item.itemType_code === 'MERGE') Object.assign(where, { repository: item.repository, sourceBranch: item.sourceBranch, targetBranch: item.targetBranch })
    else continue
    const twin = await SELECT.one.from(db.OrderItems).columns('ID', 'order_ID', 'itemNumber', 'status_code').where(where)
    if (twin) {
      const other = await SELECT.one.from(db.Orders).columns('orderNumber').where({ ID: twin.order_ID })
      decisions[item.ID] = { recommendation: 'REJECT', reasonCode: 'DUPLICATE', explanation: `Same request as item ${twin.itemNumber} of ${other?.orderNumber} (${twin.status_code})` }
    }
  }
  return { decisions }
}

/** Rule 3: transports to production need an emergency order */
async function policyCheck (state) {
  const decisions = {}
  for (const item of undecided(state)) {
    if (item.itemType_code === 'TR_GENERATION' && item.targetSystem === 'PRD' && state.order.orderType_code !== 'EMG') {
      decisions[item.ID] = { recommendation: 'REJECT', reasonCode: 'NOT_ALLOWED', explanation: 'Transports to production require an Emergency order' }
    }
  }
  return { decisions }
}

/** LLM: judge the remaining items (offline: approve what passed all rules) */
async function llmAssessment (state) {
  const pending = undecided(state)
  const ai = await generateJSON({
    system: `You review BTP work requests for an administrator. For each item decide DELIVER or REJECT.
Reject only for a clear reason: INCOMPLETE (details make no sense), NOT_ALLOWED, DUPLICATE, OTHER.
Return JSON: { "decisions": [ { "id": string, "recommendation": "DELIVER"|"REJECT", "reasonCode": string|null, "explanation": string } ] }`,
    prompt: JSON.stringify({
      orderType: state.order.orderType_code,
      stream: state.order.shipToStream_code,
      items: pending.map(i => ({ id: i.ID, type: i.itemType_code, repository: i.repository, sourceBranch: i.sourceBranch, targetBranch: i.targetBranch, transportPackage: i.transportPackage, targetSystem: i.targetSystem, accessScope: i.accessScope, reviewScope: i.reviewScope, notes: i.notes }))
    }),
    fallback: () => ({ decisions: pending.map(i => ({ id: i.ID, recommendation: 'DELIVER', reasonCode: null, explanation: 'All rule checks passed' })) })
  })
  const decisions = {}
  for (const d of ai.decisions || []) {
    if (!pending.some(p => p.ID === d.id)) continue // ignore anything the model invented
    decisions[d.id] = {
      recommendation: d.recommendation === 'REJECT' ? 'REJECT' : 'DELIVER',
      reasonCode: ['INCOMPLETE', 'DUPLICATE', 'NOT_ALLOWED', 'OTHER'].includes(d.reasonCode) ? d.reasonCode : (d.recommendation === 'REJECT' ? 'OTHER' : null),
      explanation: `${String(d.explanation || '').slice(0, 900)} [${ai._source}]`
    }
  }
  return { decisions }
}

async function storeRecommendations (state) {
  const db = cds.entities('btp.orders')
  for (const item of state.openItems) {
    const d = state.decisions[item.ID] || { recommendation: 'DELIVER', reasonCode: null, explanation: 'No issues found' }
    await UPDATE(db.OrderItems, item.ID).with({ aiRecommendation: d.recommendation, aiReasonCode: d.reasonCode, aiExplanation: d.explanation })
  }
  return {}
}

const graph = new StateGraph(TriageState)
  .addNode('loadOrder', loadOrder)
  .addNode('completenessCheck', completenessCheck)
  .addNode('duplicateCheck', duplicateCheck)
  .addNode('policyCheck', policyCheck)
  .addNode('llmAssessment', llmAssessment)
  .addNode('storeRecommendations', storeRecommendations)
  .addEdge(START, 'loadOrder')
  .addEdge('loadOrder', 'completenessCheck')
  .addEdge('completenessCheck', 'duplicateCheck')
  .addEdge('duplicateCheck', 'policyCheck')
  .addConditionalEdges('policyCheck', state => (undecided(state).length ? 'llmAssessment' : 'storeRecommendations'))
  .addEdge('llmAssessment', 'storeRecommendations')
  .addEdge('storeRecommendations', END)
  .compile()

/** Runs the triage agent for one order and returns the decisions per item */
export async function runTriage (orderID) {
  const final = await graph.invoke({ orderID })
  return final.openItems.map(i => ({ itemNumber: i.itemNumber, ...final.decisions[i.ID] }))
}
