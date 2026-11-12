import { View, Text } from '@tarojs/components'

interface AnswerProps {
  content: string
}

export default function Answer({ content }: AnswerProps) {
  return (
    <View className='interview-answer'>
      <Text>{content}</Text>
    </View>
  )
}
