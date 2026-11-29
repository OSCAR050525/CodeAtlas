import type { DiagramGraph } from "~/features/diagram/graph";

export const demoRepository = {
  name: "atlas-commerce",
  owner: "workspace",
  description: "A sample storefront, API and data layer",
};

/** Fictional fixture in the unmodified GitDiagram schema. No repository was analyzed. */
export const mockGraph: DiagramGraph = {
  groups: [
    {
      id: "web",
      label: "Storefront",
      description: "User experience and checkout.",
    },
    {
      id: "api",
      label: "Application API",
      description: "Order orchestration.",
    },
    {
      id: "data",
      label: "Data layer",
      description: "Persistence and messaging.",
    },
  ],
  nodes: [
    {
      id: "web_module",
      label: "Storefront",
      type: "module",
      description:
        "The customer-facing Next.js application. Owns product browsing, the cart and checkout.",
      groupId: "web",
      path: "src/app",
      shape: "box",
    },
    {
      id: "checkout_page",
      label: "CheckoutPage",
      type: "file",
      description:
        "Composes the checkout screen and connects the cart to the order submission flow.",
      groupId: "web",
      path: "src/app/checkout/page.tsx",
      shape: "document",
    },
    {
      id: "cart_panel",
      label: "CartPanel",
      type: "file",
      description:
        "Renders cart items, quantities and the order summary. Reads the cart store.",
      groupId: "web",
      path: "src/components/cart-panel.tsx",
      shape: "document",
    },
    {
      id: "cart_store",
      label: "cart-store.ts",
      type: "file",
      description:
        "Holds the current cart and calculates the total sent to checkout.",
      groupId: "web",
      path: "src/lib/cart-store.ts",
      shape: "document",
    },
    {
      id: "submit_order",
      label: "submitOrder()",
      type: "function",
      description:
        "Sends the cart to the order endpoint, handles errors and returns the created order.",
      groupId: "web",
      path: "src/lib/submit-order.ts",
      shape: "box",
    },
    {
      id: "api_module",
      label: "Application API",
      type: "module",
      description:
        "The server boundary for order requests. Validates input and coordinates business logic.",
      groupId: "api",
      path: "src/server",
      shape: "box",
    },
    {
      id: "order_route",
      label: "orders/route.ts",
      type: "file",
      description:
        "Accepts POST /api/orders and passes validated requests to the order service.",
      groupId: "api",
      path: "src/app/api/orders/route.ts",
      shape: "document",
    },
    {
      id: "order_service",
      label: "order-service.ts",
      type: "file",
      description:
        "Owns order creation and coordinates inventory checks, persistence and confirmation.",
      groupId: "api",
      path: "src/server/order-service.ts",
      shape: "document",
    },
    {
      id: "order_schema",
      label: "order-schema.ts",
      type: "file",
      description:
        "Defines the input contract for checkout and validates requested quantities.",
      groupId: "api",
      path: "src/server/order-schema.ts",
      shape: "document",
    },
    {
      id: "create_order",
      label: "createOrder()",
      type: "function",
      description:
        "Checks available stock, saves an order and queues its confirmation.",
      groupId: "api",
      path: "src/server/order-service.ts",
      shape: "box",
    },
    {
      id: "data_module",
      label: "Data layer",
      type: "module",
      description:
        "Adapters for storing orders, reading inventory and delivering confirmations.",
      groupId: "data",
      path: "src/data",
      shape: "database",
    },
    {
      id: "order_repository",
      label: "order-repository.ts",
      type: "file",
      description:
        "Provides the persistence boundary for inserting and retrieving orders.",
      groupId: "data",
      path: "src/data/order-repository.ts",
      shape: "document",
    },
    {
      id: "inventory",
      label: "inventory.ts",
      type: "file",
      description:
        "Reads available stock and rejects requests for unavailable items.",
      groupId: "data",
      path: "src/data/inventory.ts",
      shape: "document",
    },
    {
      id: "confirmation",
      label: "confirmation.ts",
      type: "file",
      description:
        "Queues confirmation messages after an order has been persisted.",
      groupId: "data",
      path: "src/data/confirmation.ts",
      shape: "document",
    },
    {
      id: "save_order",
      label: "saveOrder()",
      type: "function",
      description:
        "Writes the order and its line items within a single database transaction.",
      groupId: "data",
      path: "src/data/order-repository.ts",
      shape: "box",
    },
  ],
  edges: [
    {
      from: "web_module",
      to: "checkout_page",
      label: "contains",
      description: "Checkout is an entry point in the storefront.",
      style: "dashed",
      evidencePath: "src/app/checkout/page.tsx",
    },
    {
      from: "web_module",
      to: "cart_panel",
      label: "contains",
      description: "The storefront includes the cart UI.",
      style: "dashed",
      evidencePath: "src/components/cart-panel.tsx",
    },
    {
      from: "web_module",
      to: "cart_store",
      label: "contains",
      description: "Cart state is part of the storefront.",
      style: "dashed",
      evidencePath: "src/lib/cart-store.ts",
    },
    {
      from: "checkout_page",
      to: "cart_panel",
      label: "imports",
      description: "Checkout renders the CartPanel component.",
      style: "solid",
      evidencePath: "src/app/checkout/page.tsx",
    },
    {
      from: "cart_panel",
      to: "cart_store",
      label: "depends_on",
      description: "CartPanel reads items and totals from the cart store.",
      style: "solid",
      evidencePath: "src/components/cart-panel.tsx",
    },
    {
      from: "checkout_page",
      to: "submit_order",
      label: "calls",
      description: "Checkout invokes submitOrder when the form is submitted.",
      style: "solid",
      evidencePath: "src/app/checkout/page.tsx",
    },
    {
      from: "submit_order",
      to: "order_route",
      label: "calls",
      description: "The client posts the cart to /api/orders over HTTP.",
      style: "solid",
      evidencePath: "src/lib/submit-order.ts",
    },
    {
      from: "api_module",
      to: "order_route",
      label: "contains",
      description: "The order route is an API entry point.",
      style: "dashed",
      evidencePath: "src/app/api/orders/route.ts",
    },
    {
      from: "api_module",
      to: "order_service",
      label: "contains",
      description: "Order orchestration belongs to the application layer.",
      style: "dashed",
      evidencePath: "src/server/order-service.ts",
    },
    {
      from: "api_module",
      to: "order_schema",
      label: "contains",
      description: "The API owns its request validation schema.",
      style: "dashed",
      evidencePath: "src/server/order-schema.ts",
    },
    {
      from: "order_route",
      to: "order_schema",
      label: "imports",
      description: "The route parses incoming JSON with orderSchema.",
      style: "solid",
      evidencePath: "src/app/api/orders/route.ts",
    },
    {
      from: "order_route",
      to: "create_order",
      label: "calls",
      description: "A validated payload is passed to createOrder.",
      style: "solid",
      evidencePath: "src/app/api/orders/route.ts",
    },
    {
      from: "order_service",
      to: "create_order",
      label: "contains",
      description: "The service exports the createOrder function.",
      style: "dashed",
      evidencePath: "src/server/order-service.ts",
    },
    {
      from: "create_order",
      to: "inventory",
      label: "depends_on",
      description: "Inventory must be available before an order can be saved.",
      style: "solid",
      evidencePath: "src/server/order-service.ts",
    },
    {
      from: "create_order",
      to: "save_order",
      label: "calls",
      description: "Validated orders are persisted using saveOrder.",
      style: "solid",
      evidencePath: "src/server/order-service.ts",
    },
    {
      from: "create_order",
      to: "confirmation",
      label: "calls",
      description: "After persistence the service queues a confirmation.",
      style: "solid",
      evidencePath: "src/server/order-service.ts",
    },
    {
      from: "data_module",
      to: "order_repository",
      label: "contains",
      description: "The data layer owns the order repository.",
      style: "dashed",
      evidencePath: "src/data/order-repository.ts",
    },
    {
      from: "data_module",
      to: "inventory",
      label: "contains",
      description: "Inventory is exposed through a data adapter.",
      style: "dashed",
      evidencePath: "src/data/inventory.ts",
    },
    {
      from: "data_module",
      to: "confirmation",
      label: "contains",
      description: "Confirmation delivery is an infrastructure adapter.",
      style: "dashed",
      evidencePath: "src/data/confirmation.ts",
    },
    {
      from: "order_repository",
      to: "save_order",
      label: "contains",
      description: "The repository exports saveOrder.",
      style: "dashed",
      evidencePath: "src/data/order-repository.ts",
    },
  ],
};

/** Illustrative snippets only. These are not fetched from GitHub or this repository. */
export const mockSources: Record<string, string> = {
  "src/app/checkout/page.tsx": `import { CartPanel } from "@/components/cart-panel";\nimport { submitOrder } from "@/lib/submit-order";\n\nexport default function CheckoutPage() {\n  return <CartPanel onSubmit={submitOrder} />;\n}`,
  "src/components/cart-panel.tsx": `import { useCart } from "@/lib/cart-store";\n\nexport function CartPanel({ onSubmit }) {\n  const { items, total } = useCart();\n  return <CheckoutForm items={items} total={total}\n    onSubmit={() => onSubmit(items)} />;\n}`,
  "src/lib/cart-store.ts": `export function useCart() {\n  const items = useCartItems();\n  const total = items.reduce(\n    (sum, item) => sum + item.price * item.quantity, 0\n  );\n  return { items, total };\n}`,
  "src/lib/submit-order.ts": `export async function submitOrder(items) {\n  const response = await fetch("/api/orders", {\n    method: "POST",\n    body: JSON.stringify({ items }),\n  });\n  if (!response.ok) throw new Error("Order failed");\n  return response.json();\n}`,
  "src/app/api/orders/route.ts": `import { orderSchema } from "@/server/order-schema";\nimport { createOrder } from "@/server/order-service";\n\nexport async function POST(request) {\n  const input = orderSchema.parse(await request.json());\n  const order = await createOrder(input);\n  return Response.json(order, { status: 201 });\n}`,
  "src/server/order-service.ts": `import { checkStock } from "@/data/inventory";\nimport { saveOrder } from "@/data/order-repository";\nimport { queueConfirmation } from "@/data/confirmation";\n\nexport async function createOrder(input) {\n  await checkStock(input.items);\n  const order = await saveOrder(input);\n  await queueConfirmation(order);\n  return order;\n}`,
  "src/server/order-schema.ts": `import { z } from "zod";\n\nexport const orderSchema = z.object({\n  items: z.array(z.object({\n    productId: z.string(),\n    quantity: z.number().int().positive(),\n  })).min(1),\n});`,
  "src/data/order-repository.ts": `export async function saveOrder(input) {\n  return db.transaction(async (tx) => {\n    const order = await tx.orders.insert(input);\n    await tx.orderItems.insertMany(order.id, input.items);\n    return order;\n  });\n}`,
  "src/data/inventory.ts": `export async function checkStock(items) {\n  for (const item of items) {\n    const stock = await db.inventory.find(item.productId);\n    if (stock.available < item.quantity) {\n      throw new Error("Insufficient stock");\n    }\n  }\n}`,
  "src/data/confirmation.ts": `export async function queueConfirmation(order) {\n  await outbox.enqueue({\n    type: "order.confirmed",\n    orderId: order.id,\n  });\n}`,
};

/** Only this fictional fixture declares module nodes to be group aliases. */
export const demoMapOptions = {
  moduleNodeGroups: {
    web_module: "web",
    api_module: "api",
    data_module: "data",
  },
} as const;
