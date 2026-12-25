export const columnLayout = {
  name: { key: 'name', header: 'Name', minWidth: 168, grow: true },
  price: { key: 'price', header: 'Price (DASH)', numeric: true, minWidth: 140 },
  owner: { key: 'owner', header: 'Owner', minWidth: 180, grow: true },
  transaction: { key: 'transaction', header: 'Transaction', minWidth: 156, grow: true },
  timestamp: { key: 'timestamp', header: 'Listed', align: 'right', minWidth: 120 }
} as const
