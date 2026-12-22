#!/usr/bin/env node
/**
 * MCP server for BTP Orders.
 *
 * Exposes the CAP services as tools that any MCP-capable AI assistant or agent can call
 * (for example Claude Desktop, VS Code agents, or a LangGraph agent).
 * It talks to the running CAP app over OData, so all authorization and business
 * rules still apply: the AI can only do what the configured user may do.
 *
 * Start CAP first (cds watch), then:  npm run mcp
 * Environment: CAP_URL (default http://localhost:4004),
 *              MCP_ADMIN_USER (default admin:admin), MCP_DEV_USER (default ajay:ajay)
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const CAP = process.env.CAP_URL || 'http://localhost:4004'
const ADMIN = process.env.MCP_ADMIN_USER || 'admin:admin'
const DEV = process.env.MCP_DEV_USER || 'ajay:ajay'

async function odata (path, { user = ADMIN, method = 'GET', body } = {}) {
  const res = await fetch(`${CAP}/odata/v4/${path}`, {
    method,
    headers: {
      Authorization: 'Basic ' + Buffer.from(user).toString('base64'),
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : {}
  if (!res.ok) throw new Error(data.error?.message || `${res.status} ${res.statusText}`)
  return data
}

/** Builds an OData query string (spaces as %20; CAP doesn't accept '+') */
const qs = params => Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')

const asText = data => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] })

async function findOrder (orderNumber) {
  const q = qs({ $filter: `orderNumber eq '${orderNumber.replace(/'/g, "''")}'`, $select: 'ID,orderNumber' })
  const r = await odata(`admin/Orders?${q}`)
  if (!r.value?.length) throw new Error(`Order ${orderNumber} not found`)
  return r.value[0].ID
}

const server = new McpServer({ name: 'btp-orders', version: '1.0.0' })

server.registerTool('list_open_orders', {
  title: 'List open orders',
  description: 'Lists orders that still have submitted items waiting for an administrator (the worklist).',
  inputSchema: {}
}, async () => {
  const q = qs({ $select: 'orderNumber,description,orderType_code,shipToStream_code,status_code,openItemCount,submittedAt', $orderby: 'submittedAt' })
  return asText((await odata(`admin/Worklist?${q}`)).value)
})

server.registerTool('get_order', {
  title: 'Get order details',
  description: 'Returns one order with its items, statuses, rejection reasons and AI recommendations.',
  inputSchema: { orderNumber: z.string().describe('e.g. ORD-000001') }
}, async ({ orderNumber }) => {
  const ID = await findOrder(orderNumber)
  const q = qs({ $expand: 'items($orderby=itemNumber),deliveries($select=deliveryNumber,deliveredBy,deliveredAt,itemCount)' })
  return asText(await odata(`admin/Orders(${ID})?${q}`))
})

server.registerTool('triage_order', {
  title: 'Run AI triage on an order',
  description: 'Runs the triage agent and stores a DELIVER/REJECT recommendation per open item. It changes no status; an administrator decides.',
  inputSchema: { orderNumber: z.string() }
}, async ({ orderNumber }) => {
  const ID = await findOrder(orderNumber)
  await odata(`admin/Orders(${ID})/AdminService.runTriage`, { method: 'POST', body: {} })
  const q = qs({ $select: 'itemNumber,itemType_code,status_code,aiRecommendation,aiReasonCode,aiExplanation', $orderby: 'itemNumber' })
  return asText((await odata(`admin/Orders(${ID})/items?${q}`)).value)
})

server.registerTool('draft_order', {
  title: 'Draft an order from text',
  description: 'Creates an order in status Draft (not submitted) for the configured developer from a plain-English request.',
  inputSchema: { text: z.string().min(10).describe('What the developer needs, e.g. "merge feature/x into main in repo y and a TR to QAS"') }
}, async ({ text }) => {
  const o = await odata('orders/Orders/DeveloperService.draftOrderFromText', { user: DEV, method: 'POST', body: { text } })
  return asText({ orderNumber: o.orderNumber, status: o.status_code, items: o.itemCount, note: 'Draft created. The developer reviews, completes details and submits it in Manage BTP Orders.' })
})

await server.connect(new StdioServerTransport())
