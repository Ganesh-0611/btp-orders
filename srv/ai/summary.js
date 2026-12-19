import cds from '@sap/cds'
import { generateJSON } from './llm.js'

const SYSTEM = `You help a BTP administrator. Summarise the order in at most 4 short sentences:
what is requested, which items are still open, anything unusual (urgency, missing details, rejections).
Return JSON: { "summary": string }`

/** Short natural-language summary of an order for the administrator */
export async function summarizeOrder (orderID) {
  const db = cds.entities('btp.orders')
  const order = await SELECT.one.from(db.Orders, o => {
    o.orderNumber, o.description, o.orderType_code, o.shipToStream_code, o.requestedDeliveryDate, o.status_code,
    o.items(i => { i.itemNumber, i.itemType_code, i.status_code, i.repository, i.sourceBranch, i.targetBranch,
      i.transportPackage, i.targetSystem, i.accessScope, i.reviewScope, i.rejectionReason_code })
  }).where({ ID: orderID })
  if (!order) cds.error(404, 'Order not found')

  const fallback = () => {
    const open = order.items.filter(i => i.status_code === 'SUBMITTED')
    const types = [...new Set(order.items.map(i => i.itemType_code))].join(', ')
    const urgent = order.orderType_code === 'EMG' ? ' This is an EMERGENCY order.' : ''
    return {
      summary: `${order.orderNumber}: "${order.description}" for stream ${order.shipToStream_code}, requested by ${order.requestedDeliveryDate}. ` +
        `${order.items.length} item(s) (${types}); ${open.length} still open.${urgent}`
    }
  }

  // Only business data is sent, no personal data (no names, no e-mails)
  const ai = await generateJSON({ system: SYSTEM, prompt: JSON.stringify(order), fallback })
  return `${ai.summary} [${ai._source}]`
}
