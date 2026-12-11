import { DetailLine, EntityLine, ProofDetails } from '@components/transactions/TransactionDetails'
import { AmountInfoLine } from '../ShieldedCommon'
import type { DecodedStateTransition, WithRate } from '../../types'

export const PrivateDocumentCreateFromShieldedPool = ({
  dataContractId,
  documentTypeName,
  entryCount,
  valueBalance,
  rate,
  actions,
  anchor,
  proof,
  bindingSignature
}: DecodedStateTransition & WithRate) => (
  <>
    <EntityLine title="Data Contract" identifier={dataContractId} entity="dataContract" />
    <DetailLine title="Document Type">{documentTypeName}</DetailLine>
    <DetailLine title="Entries">{entryCount}</DetailLine>
    <AmountInfoLine title="Value Balance" amount={valueBalance} rate={rate} />
    <ProofDetails
      actions={actions}
      anchor={anchor}
      proof={proof}
      bindingsSignature={bindingSignature}
    />
  </>
)
