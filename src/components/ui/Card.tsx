import { View } from '@tarojs/components'
import { PropsWithChildren } from 'react'

export default function Card({ children }: PropsWithChildren) {
  return <View className='ui-card'>{children}</View>
}
