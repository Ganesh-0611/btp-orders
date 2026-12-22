import cds from '@sap/cds'
import { validateItems, nextNumber, recomputeOrder, boundKey } from './lib/order-logic.js'
import { draftOrderFromText } from './ai/order-drafting.js'

const LOG = cds.log('orders')

/** Reads the active instance of a draft-enabled entity, including its draft key */
const readActive = async (entity, ID) => {
  const row = await SELECT.one.from(entity).where({ ID })
  return row && { ...row, IsActiveEntity: true, HasActiveEntity: false, HasDraftEntity: false }
}

export default class DeveloperService extends cds.ApplicationService {
  init () {
    const { Orders, OrderItems } = this.entities
    const db = cds.entities('btp.orders')

    // ───────────── Draft defaults ─────────────

    // A new order draft: default the sold-to party to the logged-in developer
    this.before('NEW', Orders.drafts, async req => {
      const dev = await SELECT.one.from(db.Developers).where({ userId: req.user.id })
      if (dev && !req.data.soldToParty_code) req.data.soldToParty_code = dev.code
      if (!req.data.orderType_code) req.data.orderType_code = 'STD'
      req.data.status_code = 'DRAFT'
    })

    // A new item draft: next item number (10, 20, 30 ...) within the order
    this.before('NEW', OrderItems.drafts, async req => {
      const orderID = req.data.order_ID
      const row = await SELECT.one.from(OrderItems.drafts).columns('max(itemNumber) as maxNo').where({ order_ID: orderID })
      req.data.itemNumber = (row?.maxNo || 0) + 10
      req.data.status_code = 'NEW'
      req.data.fieldControl = 3
    })

    // ───────────── Editing rules ─────────────

    // Orders can only be edited while in Draft or Correction
    this.before('EDIT', Orders, async req => {
      const ID = req.data.ID ?? boundKey(req)
      const order = await SELECT.one.from(db.Orders).columns('status_code', 'orderNumber').where({ ID })
      if (order && !['DRAFT', 'CORRECTION'].includes(order.status_code)) {
        req.reject(409, `Order ${order.orderNumber} is ${order.status_code} and can't be edited`)
      }
    })

    // Only unsubmitted orders can be deleted; submitted orders are withdrawn instead
    this.before('DELETE', Orders, async req => {
      const ID = req.data.ID ?? boundKey(req)
      const order = await SELECT.one.from(db.Orders).columns('status_code', 'orderNumber').where({ ID })
      if (order && order.status_code !== 'DRAFT') {
        req.reject(409, `Order ${order.orderNumber} was submitted; use Withdraw instead of Delete`)
      }
    })

    // Validation when the draft is saved (activated)
    this.before('SAVE', Orders, async req => {
      const order = req.data
      const items = order.items || []
      const active = await SELECT.one.from(db.Orders).columns('status_code').where({ ID: order.ID })

      if (!items.length) req.error(400, 'Add at least one item', 'in/items')

      const today = new Date().toISOString().slice(0, 10)
      if (order.requestedDeliveryDate && order.requestedDeliveryDate < today && (!active || active.status_code === 'DRAFT')) {
        req.error(400, 'Requested delivery date cannot be in the past', 'in/requestedDeliveryDate')
      }

      if (active?.status_code === 'CORRECTION') {
        // In correction, only rejected items may change; nothing may be added or removed
        const activeItems = await SELECT.from(db.OrderItems).where({ order_ID: order.ID })
        const byId = Object.fromEntries(activeItems.map(i => [i.ID, i]))
        const editable = ['repository', 'sourceBranch', 'targetBranch', 'transportPackage', 'targetSystem', 'accessScope', 'reviewScope', 'notes', 'itemType_code']
        for (const item of items) {
          const before = byId[item.ID]
          if (!before) { req.error(400, 'New items cannot be added while the order is in correction'); continue }
          if (before.status_code !== 'REJECTED' && editable.some(f => (item[f] ?? null) !== (before[f] ?? null))) {
            req.error(400, `Item ${before.itemNumber} is ${before.status_code} and can't be changed`)
          }
        }
        if (items.length < activeItems.length) req.error(400, 'Items cannot be removed while the order is in correction')
        validateItems(req, items.filter(i => byId[i.ID]?.status_code === 'REJECTED'))
      } else {
        validateItems(req, items)
      }

      if (!order.orderNumber) order.orderNumber = await nextNumber(db.Orders, 'orderNumber', 'ORD')
    })

    this.after('SAVE', Orders, async order => {
      await recomputeOrder(order.ID)
    })

    // ───────────── Actions ─────────────

    this.on('submit', Orders, async req => {
      const ID = boundKey(req)
      const order = await SELECT.one.from(db.Orders).where({ ID })
      if (!order) return req.reject(400, 'Save the order before submitting it')
      if (order.status_code !== 'DRAFT') return req.reject(409, `Order ${order.orderNumber} was already submitted`)
      const items = await SELECT.from(db.OrderItems).where({ order_ID: ID })
      if (!items.length) return req.reject(400, 'Add at least one item before submitting')
      validateItems(req, items, false)
      if (req.errors) return

      await UPDATE(db.OrderItems).set({ status_code: 'SUBMITTED' }).where({ order_ID: ID, status_code: 'NEW' })
      await UPDATE(db.Orders, ID).with({ submittedAt: new Date().toISOString() })
      await recomputeOrder(ID)
      LOG.info(`Order ${order.orderNumber} submitted by ${req.user.id}`)
      return readActive(Orders, ID)
    })

    this.on('resubmit', Orders, async req => {
      const ID = boundKey(req)
      const order = await SELECT.one.from(db.Orders).where({ ID })
      if (!order) return req.reject(400, 'Save your corrections first')
      if (order.status_code !== 'CORRECTION') return req.reject(409, 'Only orders in correction can be resubmitted')
      const rejected = await SELECT.from(db.OrderItems).where({ order_ID: ID, status_code: 'REJECTED' })
      validateItems(req, rejected, false)
      if (req.errors) return

      await UPDATE(db.OrderItems)
        .set({ status_code: 'SUBMITTED', rejectionReason_code: null, rejectionComment: null, rejectedAt: null, aiRecommendation: null, aiReasonCode: null, aiExplanation: null })
        .where({ order_ID: ID, status_code: 'REJECTED' })
      await UPDATE(db.Orders, ID).with({ submittedAt: new Date().toISOString() })
      await recomputeOrder(ID)
      return readActive(Orders, ID)
    })

    this.on('withdraw', Orders, async req => {
      const ID = boundKey(req)
      const order = await SELECT.one.from(db.Orders).where({ ID })
      if (!order) return req.reject(400, 'Save the order first')
      if (order.deliveredCount > 0) return req.reject(409, 'Orders with delivered items cannot be withdrawn')
      if (!['SUBMITTED', 'PARTIAL', 'CORRECTION'].includes(order.status_code)) return req.reject(409, `Order is ${order.status_code}`)
      await UPDATE(db.OrderItems).set({ status_code: 'WITHDRAWN' })
        .where({ order_ID: ID, status_code: { in: ['NEW', 'SUBMITTED', 'REJECTED'] } })
      await recomputeOrder(ID)
      return readActive(Orders, ID)
    })

    this.on('withdrawItem', OrderItems, async req => {
      const ID = boundKey(req)
      const item = await SELECT.one.from(db.OrderItems).where({ ID })
      if (item.status_code !== 'REJECTED') return req.reject(409, 'Only rejected items can be withdrawn')
      const order = await SELECT.one.from(db.Orders).columns('createdBy').where({ ID: item.order_ID })
      if (order.createdBy !== req.user.id) return req.reject(403, 'Not your order')
      await UPDATE(db.OrderItems, ID).with({ status_code: 'WITHDRAWN' })
      await recomputeOrder(item.order_ID)
      return readActive(OrderItems, ID)
    })

    // ───────────── AI ─────────────

    this.on('draftOrderFromText', Orders, async req => {
      const ID = await draftOrderFromText(req.data.text, req.user.id)
      return readActive(Orders, ID)
    })

    return super.init()
  }
}
