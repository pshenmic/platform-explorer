import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getTransaction } from 'src/util/Api'
import { Transaction } from './components/Transaction'

interface TransactionPageParams {
  hash: string
}

export async function generateMetadata(props: { params: Promise<TransactionPageParams> }) {
  const params = await props.params
  return pageMetadata(
    `/transaction/${encodeURIComponent(params.hash)}`,
    `Transaction ${params.hash} — Dash Platform Explorer`,
    `Check the status, block, fee and details of Dash Platform transaction ${params.hash}.`
  )
}

async function TransactionRoute(props: { params: Promise<TransactionPageParams> }) {
  const { hash } = await props.params
  return (
    <EntityData queryKey={['transaction', hash]} load={() => getTransaction(hash)}>
      <Transaction />
    </EntityData>
  )
}

export default TransactionRoute
