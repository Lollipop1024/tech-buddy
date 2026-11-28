// 防回归测试：前端与云函数中不得重新引入任何出题/刷题概念。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const FORBIDDEN = [
  'QuizItem',
  'QuizKind',
  'answerKeys',
  'DailyQuiz',
  'PracticeSession',
  'practiceSession',
  'dailyQuizCount',
  '单选题',
  '多选题',
  '判断题',
  'quiz-gen',
  'replaceBundle',
  'listQuestions',
  'updateQuestion'
]

function walk(dir) {
  const files = []
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const stat = fs.statSync(full)
    if (stat.isDirectory()) files.push(...walk(full))
    else if (/\.(ts|tsx|js|cjs|mjs|json|scss)$/.test(name)) files.push(full)
  }
  return files
}

test('src 与 cloudfunctions 不含出题功能标识', () => {
  const files = [
    ...walk(path.join(root, 'src')),
    ...walk(path.join(root, 'cloudfunctions')),
    ...walk(path.join(root, 'scripts')).filter((file) => !file.includes(path.join('_gen')))
  ]
  assert.ok(files.length > 0)
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8')
    for (const token of FORBIDDEN) {
      assert.ok(
        !content.includes(token),
        `${path.relative(root, file)} 仍包含出题标识：${token}`
      )
    }
  }
})

test('package.json 不含出题流水线脚本', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  for (const script of ['parse', 'sync:parser', 'verify:parsing', 'build:shared']) {
    assert.ok(!(script in pkg.scripts), `脚本 ${script} 未移除`)
  }
  assert.ok(!pkg.workspaces, 'workspaces 不应再引用已删除的 apps/shared')
})
