import cds from '@sap/cds'

/**
 * Shared business rules for orders and items.
 * Kept in one place so the Developer and Admin services apply exactly the same logic.
 */

/** Fields each item type must provide before it can be submitted */
export const REQUIRED_DETAILS = {
  MERGE: ['repository', 'sourceBranch', 'targetBranch'],
  TR_GENERATION: ['transportPackage', 'targetSystem'],
  GET_ACCESS: ['accessScope'],
  REVIEW: ['reviewScope']
}

const LABELS = {
  repository: 'Repository',
  sourceBranch: 'Source Branch',
  targetBranch: 'Target Branch',
  transportPackage: 'Transport Package',
  targetSystem: 'Target System',
  accessScope: 'Access Scope',
  reviewScope: 'Review Scope'
}

/** Returns the missing required fields of one item (empty array = complete) */
export function missingDetails (item) {
  const required = REQUIRED_DETAILS[item.itemType_code] || []
  return required.filter(f => !item[f] || String(item[f]).trim() === '')
}

/**
 * Validates items and reports field-level messages to the UI.
 * @param req      the CAP request (messages are collected with req.error)
 * @param items    the items to check
 * @param isDraft  true when the items are draft rows (affects the message target path)
 */
export function validateItems (req, items, isDraft = true) {
  for (const item of items) {
    const keyPart = isDraft ? `ID=${item.ID},IsActiveEntity=false` : `ID=${item.ID},IsActiveEntity=true`
    if (!item.itemType_code) {
      req.error({ status: 400, message: `Item ${item.itemNumber ?? ''}: select an item type`, target: `in/items(${keyPart})/itemType_code` })
      continue
    }
    for (const field of missingDetails(item)) {
      req.error({
        status: 400,
        message: `Item ${item.itemNumber ?? ''}: ${LABELS[field]} is required for ${item.itemType_code}`,
        target: `in/items(${keyPart})/${field}`
      })
    }
  }
}

/** Next human-readable number, e.g. ORD-000004. The unique constraint guards against races. */
export async function nextNumber (entity, field, prefix) {
  const row = await SELECT.one.from(entity).columns(`max(${field}) as maxNo`)
  const current = row?.maxNo ? parseInt(String(row.maxNo).replace(`${prefix}-`, ''), 10) : 0
  return `${prefix}-${String(current + 1).padStart(6, '0')}`
}

/**
 * Derives the order status, the processing summary and the UI flags from the item states.
 * Called after every change to item states, inside the same transaction.
 *
 *  any item Submitted                  → SUBMITTED (or PARTIAL if some items are already processed)
 *  none Submitted, any Rejected        → CORRECTION (developer must correct or withdraw)
 *  all Withdrawn                       → WITHDRAWN
 *  all Delivered/Withdrawn             → COMPLETED (order is locked)
 *  nothing submitted yet               → DRAFT
 */
export async function recomputeOrder (orderID) {
  const { Orders, OrderItems } = cds.entities('btp.orders')
  const items = await SELECT.from(OrderItems).columns('ID', 'status_code').where({ order_ID: orderID })

  const count = s => items.filter(i => i.status_code === s).length
  const total = items.length
  const submitted = count('SUBMITTED')
  const delivered = count('DELIVERED')
  const rejected = count('REJECTED')
  const withdrawn = count('WITHDRAWN')
  const processed = delivered + rejected + withdrawn

  let status
  if (submitted + processed === 0) status = 'DRAFT'
  else if (submitted > 0) status = processed > 0 ? 'PARTIAL' : 'SUBMITTED'
  else if (rejected > 0) status = 'CORRECTION'
  else if (withdrawn === total) status = 'WITHDRAWN'
  else status = 'COMPLETED'

  await UPDATE(Orders, orderID).with({
    status_code: status,
    itemCount: total,
    deliveredCount: delivered,
    rejectedCount: rejected,
    openItemCount: submitted,
    progress: `${delivered}/${total}`,
    editLocked: !['DRAFT', 'CORRECTION'].includes(status),
    canSubmit: status === 'DRAFT' && total > 0,
    canResubmit: status === 'CORRECTION',
    canWithdraw: delivered === 0 && ['SUBMITTED', 'PARTIAL', 'CORRECTION'].includes(status),
    headerFieldControl: status === 'DRAFT' ? 7 : 1
  })

  // Item-level UI control: only new and rejected items are editable
  await UPDATE(OrderItems).set({ fieldControl: 3, canWithdraw: false }).where({ order_ID: orderID, status_code: 'NEW' })
  await UPDATE(OrderItems).set({ fieldControl: 3, canWithdraw: true }).where({ order_ID: orderID, status_code: 'REJECTED' })
  await UPDATE(OrderItems).set({ fieldControl: 1, canWithdraw: false })
    .where({ order_ID: orderID, status_code: { in: ['SUBMITTED', 'DELIVERED', 'WITHDRAWN'] } })

  return status
}

/** Reads the key of a bound action's target, whatever shape CAP passes it in */
export function boundKey (req) {
  const p = req.params?.[req.params.length - 1]
  return typeof p === 'object' ? p.ID : p
}
