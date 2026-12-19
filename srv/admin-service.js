import cds from '@sap/cds'
import { nextNumber, recomputeOrder, boundKey } from './lib/order-logic.js'
import { runTriage } from './ai/triage-graph.js'
import { summarizeOrder } from './ai/summary.js'

const LOG = cds.log('admin')

export default class AdminService extends cds.ApplicationService {
  init () {
    const { Orders, Worklist, OrderItems, Deliveries, DeliveryItems } = this.entities
    const db = cds.entities('btp.orders')

    // ───────────── Rejection ─────────────

    const rejectItem = async (req, ID, reason, comment) => {
      const item = await SELECT.one.from(db.OrderItems).where({ ID })
      if (!item) return req.reject(404, 'Item not found')
      if (item.status_code !== 'SUBMITTED') return req.reject(409, `Item ${item.itemNumber} is ${item.status_code}; only submitted items can be rejected`)
      const known = await SELECT.one.from(db.RejectionReasons).where({ code: reason })
      if (!known) return req.reject(400, `Unknown rejection reason ${reason}`)
      await UPDATE(db.OrderItems, ID).with({
        status_code: 'REJECTED',
        rejectionReason_code: reason,
        rejectionComment: comment,
        rejectedAt: new Date().toISOString()
      })
      await recomputeOrder(item.order_ID)
      LOG.info(`Item ${ID} rejected by ${req.user.id} (${reason})`)
      return SELECT.one.from(OrderItems).where({ ID })
    }

    this.on('rejectItem', OrderItems, req => rejectItem(req, boundKey(req), req.data.reason, req.data.comment))

    // Human-in-the-loop: the administrator confirms the AI's rejection proposal
    this.on('acceptAiRejection', OrderItems, async req => {
      const ID = boundKey(req)
      const item = await SELECT.one.from(db.OrderItems).where({ ID })
      if (item?.aiRecommendation !== 'REJECT') return req.reject(409, 'No AI rejection proposal for this item')
      return rejectItem(req, ID, item.aiReasonCode || 'OTHER', `${item.aiExplanation} (confirmed by ${req.user.id})`.slice(0, 500))
    })

    // ───────────── Deliveries ─────────────

    this.before('NEW', Deliveries.drafts, req => {
      req.data.status = 'DRAFT'
    })

    this.before('NEW', DeliveryItems.drafts, async req => {
      const row = await SELECT.one.from(DeliveryItems.drafts).columns('max(itemNumber) as maxNo').where({ delivery_ID: req.data.delivery_ID })
      req.data.itemNumber = (row?.maxNo || 0) + 1
    })

    // Copies all still-open items of the reference order into the delivery draft ("delivery preview")
    this.on('fillOpenItems', Deliveries.drafts, async req => {
      const ID = boundKey(req)
      const draft = await SELECT.one.from(Deliveries.drafts).where({ ID })
      if (!draft) return req.reject(409, 'Use this action while creating or editing a delivery')
      if (!draft.referenceOrder_ID) return req.reject(400, 'Select a reference order first', 'in/referenceOrder_ID')

      const open = await SELECT.from(db.OrderItems).columns('ID').where({ order_ID: draft.referenceOrder_ID, status_code: 'SUBMITTED' })
      const existing = await SELECT.from(DeliveryItems.drafts).columns('referenceOrderItem_ID', 'itemNumber').where({ delivery_ID: ID })
      const already = new Set(existing.map(e => e.referenceOrderItem_ID))
      let next = Math.max(0, ...existing.map(e => e.itemNumber || 0))
      const rows = open.filter(o => !already.has(o.ID)).map(o => ({
        ID: cds.utils.uuid(),
        delivery_ID: ID,
        itemNumber: ++next,
        referenceOrderItem_ID: o.ID,
        IsActiveEntity: false,
        HasActiveEntity: false,
        HasDraftEntity: false,
        DraftAdministrativeData_DraftUUID: draft.DraftAdministrativeData_DraftUUID
      }))
      if (rows.length) await INSERT.into(DeliveryItems.drafts).entries(rows)
      if (!rows.length) req.info('No further open items for this order')
      return SELECT.one.from(Deliveries.drafts).where({ ID })
    })

    // Delivered is final: a saved delivery can't be edited or deleted
    this.before('EDIT', Deliveries, req => req.reject(409, 'Deliveries are final and cannot be edited'))
    this.before('DELETE', Deliveries, req => req.reject(409, 'Deliveries are final and cannot be deleted'))

    // Re-validate everything at save time: the data may have changed since the draft was created
    this.before('SAVE', Deliveries, async req => {
      const d = req.data
      const items = d.items || []
      if (!d.referenceOrder_ID) return req.reject(400, 'Reference order is required', 'in/referenceOrder_ID')
      if (!items.length) return req.reject(400, 'Add at least one item to deliver', 'in/items')

      const ids = items.map(i => i.referenceOrderItem_ID)
      if (new Set(ids).size !== ids.length) return req.reject(400, 'The same order item appears twice in this delivery')

      // Lock the referenced order items for the rest of this transaction
      const orderItems = await SELECT.from(db.OrderItems).where({ ID: { in: ids } }).forUpdate()
      const byId = Object.fromEntries(orderItems.map(o => [o.ID, o]))

      for (const it of items) {
        const target = `in/items(ID=${it.ID},IsActiveEntity=false)/referenceOrderItem_ID`
        const oi = byId[it.referenceOrderItem_ID]
        if (!oi) { req.error(400, `Item ${it.itemNumber}: order item not found`, target); continue }
        if (oi.order_ID !== d.referenceOrder_ID) req.error(400, `Item ${it.itemNumber}: belongs to a different order`, target)
        else if (oi.status_code !== 'SUBMITTED') req.error(409, `Item ${it.itemNumber}: order item ${oi.itemNumber} is already ${oi.status_code}`, target)
        if (oi?.itemType_code === 'TR_GENERATION' && !it.trNumber) {
          req.error(400, `Item ${it.itemNumber}: enter the generated TR number`, `in/items(ID=${it.ID},IsActiveEntity=false)/trNumber`)
        }
      }
      if (req.errors) return

      d.deliveryNumber = await nextNumber(db.Deliveries, 'deliveryNumber', 'DLV')
      d.deliveredBy = req.user.id
      d.deliveredAt = new Date().toISOString()
      d.status = 'COMPLETED'
      d.itemCount = items.length
    })

    // Same transaction as the save: either everything is stored, or nothing
    this.after('SAVE', Deliveries, async (d, req) => {
      const ids = (req.data.items || []).map(i => i.referenceOrderItem_ID)
      await UPDATE(db.OrderItems).set({ status_code: 'DELIVERED' }).where({ ID: { in: ids } })
      await recomputeOrder(req.data.referenceOrder_ID)
      LOG.info(`Delivery ${req.data.deliveryNumber} created by ${req.user.id} for ${ids.length} item(s)`)
    })

    // ───────────── AI ─────────────

    this.on('generateSummary', [Orders, Worklist], async req => {
      const ID = boundKey(req)
      const summary = await summarizeOrder(ID)
      await UPDATE(db.Orders, ID).with({ aiSummary: summary })
      return SELECT.one.from(req.target).where({ ID })
    })

    this.on('runTriage', [Orders, Worklist], async req => {
      const ID = boundKey(req)
      const result = await runTriage(ID)
      req.info(`AI reviewed ${result.length} open item(s). Recommendations are proposals only; you decide.`)
      return SELECT.one.from(req.target).where({ ID })
    })

    // ───────────── Master data from the (mocked) S/4 API ─────────────

    this.on('syncMasterData', async () => {
      const s4 = await cds.connect.to('S4MasterData')
      const devs = await s4.run(SELECT.from('S4MasterData.A_Developer').where({ IsBlocked: false }))
      const streams = await s4.run(SELECT.from('S4MasterData.A_Stream').where({ IsActive: true }))
      await UPSERT.into(db.Developers).entries(devs.map(d => ({ code: d.DeveloperCode, name: d.FullName, email: d.EmailAddress, userId: d.LoginUser })))
      await UPSERT.into(db.Streams).entries(streams.map(s => ({ code: s.StreamCode, name: s.StreamName })))
      return `Synchronised ${devs.length} developers and ${streams.length} streams from S/4`
    })

    return super.init()
  }
}
