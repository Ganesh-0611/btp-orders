import cds from '@sap/cds'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

/**
 * End-to-end tests of the BTP Orders process through the real OData services.
 * Run with:  npm test
 */
const { GET, POST, PATCH } = cds.test('serve', '--project', import.meta.dirname + '/..', '--with-mocks', '--in-memory')

const as = user => ({ auth: { username: user, password: user } })
const ORDER1 = '7f3c2a10-5b1e-4c8a-9d2e-1a2b3c4d5e01'
const items = n => `a1000000-0000-4000-8000-0000000000${n}`
const expectError = async (promise, status, text) => {
  await assert.rejects(promise, e => {
    assert.equal(e.response?.status ?? e.status, status)
    if (text) assert.match(JSON.stringify(e.response?.data ?? e.message), new RegExp(text))
    return true
  })
}

describe('Authorization', () => {
  it('developers only see their own orders', async () => {
    const { data } = await GET('/odata/v4/orders/Orders?$select=orderNumber', as('ajay'))
    assert.deepEqual(data.value.map(o => o.orderNumber), ['ORD-000001'])
  })
  it('developers cannot use the admin service', async () => {
    await expectError(GET('/odata/v4/admin/Worklist', as('ajay')), 403)
  })
  it('the worklist shows only orders with submitted items', async () => {
    const { data } = await GET('/odata/v4/admin/Worklist?$select=orderNumber', as('admin'))
    assert.equal(data.value.length, 2)
  })
})

describe('Developer: draft, validation, submit', () => {
  let ID, itemID
  it('creates a draft with defaults from the logged-in developer', async () => {
    const { data } = await POST('/odata/v4/orders/Orders', { description: 'Test order', shipToStream_code: 'R2D', requestedDeliveryDate: '2099-01-01' }, as('ravi'))
    ID = data.ID
    assert.equal(data.soldToParty_code, 'RAVI')
    assert.equal(data.orderType_code, 'STD')
  })
  it('numbers items 10, 20 ...', async () => {
    const { data: i1 } = await POST(`/odata/v4/orders/Orders(ID=${ID},IsActiveEntity=false)/items`, { itemType_code: 'MERGE', repository: 'repo', sourceBranch: 'feature/a' }, as('ravi'))
    const { data: i2 } = await POST(`/odata/v4/orders/Orders(ID=${ID},IsActiveEntity=false)/items`, { itemType_code: 'REVIEW', reviewScope: 'service' }, as('ravi'))
    itemID = i1.ID
    assert.deepEqual([i1.itemNumber, i2.itemNumber], [10, 20])
  })
  it('rejects saving when item-type details are missing', async () => {
    await expectError(POST(`/odata/v4/orders/Orders(ID=${ID},IsActiveEntity=false)/DeveloperService.draftActivate`, {}, as('ravi')), 400, 'Target Branch is required')
  })
  it('saves, assigns an order number, and submits', async () => {
    await PATCH(`/odata/v4/orders/OrderItems(ID=${itemID},IsActiveEntity=false)`, { targetBranch: 'main' }, as('ravi'))
    const { data: saved } = await POST(`/odata/v4/orders/Orders(ID=${ID},IsActiveEntity=false)/DeveloperService.draftActivate`, {}, as('ravi'))
    assert.match(saved.orderNumber, /^ORD-\d{6}$/)
    const { data } = await POST(`/odata/v4/orders/Orders(ID=${ID},IsActiveEntity=true)/DeveloperService.submit`, {}, as('ravi'))
    assert.equal(data.status_code, 'SUBMITTED')
    assert.equal(data.progress, '0/2')
  })
  it('locks submitted orders against editing', async () => {
    await expectError(POST(`/odata/v4/orders/Orders(ID=${ID},IsActiveEntity=true)/DeveloperService.draftEdit`, { PreserveChanges: true }, as('ravi')), 409)
  })
  it('protects other developers\' orders', async () => {
    await expectError(POST(`/odata/v4/orders/Orders(ID=${ID},IsActiveEntity=true)/DeveloperService.withdraw`, {}, as('priya')), 403)
  })
})

describe('Administrator: reject, deliver, correct, complete', () => {
  it('runs the AI triage without changing any status', async () => {
    await POST(`/odata/v4/admin/Orders(${ORDER1})/AdminService.runTriage`, {}, as('admin'))
    const { data } = await GET(`/odata/v4/admin/Orders(${ORDER1})/items?$select=status_code,aiRecommendation`, as('admin'))
    assert.ok(data.value.every(i => i.status_code === 'SUBMITTED' && i.aiRecommendation))
  })
  it('rejects an item with a reason', async () => {
    const { data } = await POST(`/odata/v4/admin/OrderItems(${items(30)})/AdminService.rejectItem`, { reason: 'DUPLICATE', comment: 'exists' }, as('admin'))
    assert.equal(data.status_code, 'REJECTED')
  })
  it('creates a delivery for the other items in one transaction', async () => {
    const { data: d } = await POST('/odata/v4/admin/Deliveries', { referenceOrder_ID: ORDER1 }, as('admin'))
    await POST(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/AdminService.fillOpenItems`, {}, as('admin'))
    const { data: di } = await GET(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/items`, as('admin'))
    assert.equal(di.value.length, 2)
    const tr = di.value.find(i => i.referenceOrderItem_ID === items(20))
    await expectError(POST(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/AdminService.draftActivate`, {}, as('admin')), 400, 'TR number')
    await PATCH(`/odata/v4/admin/DeliveryItems(ID=${tr.ID},IsActiveEntity=false)`, { trNumber: 'QASK900001' }, as('admin'))
    const { data: saved } = await POST(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/AdminService.draftActivate`, {}, as('admin'))
    assert.match(saved.deliveryNumber, /^DLV-\d{6}$/)
    const { data: o } = await GET(`/odata/v4/admin/Orders(${ORDER1})?$select=status_code,progress`, as('admin'))
    assert.deepEqual([o.status_code, o.progress], ['CORRECTION', '2/3'])
  })
  it('prevents delivering an item twice', async () => {
    const { data: d } = await POST('/odata/v4/admin/Deliveries', { referenceOrder_ID: ORDER1 }, as('admin'))
    await POST(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/items`, { referenceOrderItem_ID: items(10) }, as('admin'))
    await expectError(POST(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/AdminService.draftActivate`, {}, as('admin')), 409, 'already DELIVERED')
  })
  it('lets the developer correct only the rejected item and resubmit', async () => {
    await POST(`/odata/v4/orders/Orders(ID=${ORDER1},IsActiveEntity=true)/DeveloperService.draftEdit`, { PreserveChanges: true }, as('ajay'))
    await PATCH(`/odata/v4/orders/OrderItems(ID=${items(10)},IsActiveEntity=false)`, { targetBranch: 'develop' }, as('ajay'))
    await expectError(POST(`/odata/v4/orders/Orders(ID=${ORDER1},IsActiveEntity=false)/DeveloperService.draftActivate`, {}, as('ajay')), 400, 'DELIVERED')
    await PATCH(`/odata/v4/orders/OrderItems(ID=${items(10)},IsActiveEntity=false)`, { targetBranch: 'main' }, as('ajay'))
    await PATCH(`/odata/v4/orders/OrderItems(ID=${items(30)},IsActiveEntity=false)`, { transportPackage: 'ZBTP_WZ_NEW' }, as('ajay'))
    await POST(`/odata/v4/orders/Orders(ID=${ORDER1},IsActiveEntity=false)/DeveloperService.draftActivate`, {}, as('ajay'))
    const { data } = await POST(`/odata/v4/orders/Orders(ID=${ORDER1},IsActiveEntity=true)/DeveloperService.resubmit`, {}, as('ajay'))
    assert.equal(data.status_code, 'PARTIAL')
  })
  it('completes and locks the order when the last item is delivered', async () => {
    const { data: d } = await POST('/odata/v4/admin/Deliveries', { referenceOrder_ID: ORDER1 }, as('admin'))
    await POST(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/items`, { referenceOrderItem_ID: items(30), trNumber: 'QASK900002' }, as('admin'))
    await POST(`/odata/v4/admin/Deliveries(ID=${d.ID},IsActiveEntity=false)/AdminService.draftActivate`, {}, as('admin'))
    const { data: o } = await GET(`/odata/v4/orders/Orders(ID=${ORDER1},IsActiveEntity=true)?$select=status_code,editLocked`, as('ajay'))
    assert.deepEqual([o.status_code, o.editLocked], ['COMPLETED', true])
  })
})

describe('AI and integration', () => {
  it('drafts an order from plain English (rules mode, no API key)', async () => {
    const { data } = await POST('/odata/v4/orders/Orders/DeveloperService.draftOrderFromText', { text: 'Urgent: merge feature/x into main in repo demo for stream C2C' }, as('ajay'))
    assert.equal(data.status_code, 'DRAFT')
    assert.equal(data.orderType_code, 'EMG')
  })
  it('synchronises master data from the mocked S/4 service', async () => {
    const { data } = await POST('/odata/v4/admin/syncMasterData', {}, as('admin'))
    assert.match(data.value, /4 developers/)
  })
})
