import { View, Text } from '@tarojs/components'

interface QuestionProps {
  title: string
  order: number
}

export default function Question({ title, order }: QuestionProps) {
  return (
    <View className='interview-question'>
      <Text className='interview-question__order'>{order}.</Text>
      <Text className='interview-question__title'>{title}</Text>
    </View>
  )
}
