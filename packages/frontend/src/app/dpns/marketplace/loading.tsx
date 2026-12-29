import DataListSkeleton from '../../../components/ui/lists/DataList/DataListSkeleton'
import { columnLayout } from './Marketplace.columns'

export default function Loading() {
  return (
    <div className={'ListPage'}>
      <div className={'InfoBlock'}>
        <DataListSkeleton title={'DPNS Marketplace'} columns={Object.values(columnLayout)} />
      </div>
    </div>
  )
}
