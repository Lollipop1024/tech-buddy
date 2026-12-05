/**
 * 小程序显示效果模拟：用与端上一致的受限 Markdown 渲染，模拟详情页在手机中的排版。
 * 仅做静态预览，不加载小程序运行时，也不修改任何内容。
 */
import MarkdownPreview from './MarkdownPreview'

interface PreviewBlock {
  id: string
  type: string
  body: string
  meta?: Record<string, string | number | boolean>
}

interface MiniProgramPreviewProps {
  title: string
  answer: string
  blocks?: PreviewBlock[]
  source?: string
  minutes?: number
  tags?: string[]
}

/** 移动端详情页模拟 */
export default function MiniProgramPreview(props: MiniProgramPreviewProps) {
  // 预览字段来自本地解析产物，可能缺字段；先收窄为安全值，避免单个字段缺失导致整页白屏。
  const answer = typeof props.answer === 'string' ? props.answer : ''
  const tags = Array.isArray(props.tags) ? props.tags : []
  // 解析产物的 blocks 可能缺字段或类型不对，收窄为安全值后再交给预览渲染器。
  const blocks = Array.isArray(props.blocks)
    ? props.blocks.filter((block) => block && typeof block.id === 'string' && typeof block.type === 'string' && typeof block.body === 'string')
    : undefined

  return (
    <div className='phoneFrame'>
      <div className='phoneScreen'>
        <div className='phoneNavbar'>
          <span className='phoneBack'>‹</span>
          <span className='phoneNavTitle'>知识点</span>
          <span className='phoneMore'>···</span>
        </div>
        <div className='phonePage'>
          <div className='phoneCard'>
            <div className='phoneTitleRow'>
              <strong className='phoneTitle'>{props.title || '未命名知识点'}</strong>
              <span className='phoneFavorite'>收藏</span>
            </div>
            <div className='phoneMeta'>
              <span>{props.source || '未标注来源'}</span>
              <span>约 {Number.isFinite(props.minutes) ? props.minutes : 0} 分钟</span>
            </div>
            <div className='phoneTags'>
              {tags.slice(0, 6).map((tag) => <span key={tag} className='phoneTag'>{tag}</span>)}
            </div>
          </div>

          <div className='phoneAnswerCard'>
            <MarkdownPreview content={answer} blocks={blocks} />
          </div>
        </div>
        <div className='phoneTabbar'>
          <span className='active'>知识库</span>
          <span>收藏</span>
          <span>我的</span>
        </div>
      </div>
    </div>
  )
}
