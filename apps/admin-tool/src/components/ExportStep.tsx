import React, { useMemo } from 'react'
import { useApp } from '../state/store'
import { Card, Button, Stat, Empty, ProgressBar } from './ui'
import { buildExports } from '../core/pipeline'
import { validateExportBundle } from '../../../../shared/src/validate'

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function ExportStep() {
  const { genResult, validation, doValidate, running } = useApp()

  if (!genResult) return <Empty hint="请先生成练习题（步骤②）。" />

  const b = genResult.bundle
  const { bankJson, quizJson } = buildExports(b)
  // 导出闸门就地校验：即使未点④「校验」也不能绕过下载按钮把占位题导出
  const gate = useMemo(() => validateExportBundle(b), [b])

  return (
    <div className="step">
      <Card
        title="④ 校验与导出"
        desc="L2 校验闸门（保真 / 题型 / 选项 / 计数一致）。可导出题库 JSON（保真阅读层）与练习题 JSON（生成层）留档；云端通过管理台小程序「导入题库 Bundle」整包接收合并 Bundle（BundleManifest），无需单独上传这两类。"
        actions={<Button onClick={doValidate} disabled={!!running}>{running || '校验'}</Button>}
      >
        {running && <ProgressBar indeterminate />}
        {validation && (
          <div className="stats">
            <Stat label="校验结果" value={validation.valid ? '通过' : '失败'} />
            <Stat label="错误数" value={validation.errors.length} />
          </div>
        )}
        {validation && !validation.valid && (
          <div className="warnbox">
            <b>校验未通过：</b>
            <ul>
              {validation.errors.slice(0, 20).map((e, i) => (
                <li key={i}>{e}</li>
              ))}
              {validation.errors.length > 20 && <li>… 其余 {validation.errors.length - 20} 项</li>}
            </ul>
          </div>
        )}
        {validation && validation.valid && <div className="okbox">校验通过，可导出。</div>}
      </Card>

      <Card title="导出 / 上传" desc="下载「合并 Bundle」JSON 后，在管理台小程序「导入题库 Bundle」选该文件即可整包上传云端（replaceBundle 落库 + 分发）；亦可单独下载题库/练习题 JSON 留档。">
        {!gate.valid && (
          <div className="warnbox">
            <b>导出已锁定（含未生成的占位题）：</b>
            <ul>
              {gate.errors.slice(0, 10).map((e, i) => (
                <li key={i}>{e}</li>
              ))}
              {gate.errors.length > 10 && <li>… 其余 {gate.errors.length - 10} 项</li>}
            </ul>
            <div>请先回到②点击「生成练习题」，占位题被替换为正式题目后才能导出 / 上传。</div>
          </div>
        )}
        <div className="row gap wrap">
          <Button disabled={!gate.valid} onClick={() => downloadJson(`bank-${b.docId}.json`, bankJson)}>下载 题库 JSON</Button>
          <Button disabled={!gate.valid} onClick={() => downloadJson(`quiz-${b.docId}.json`, quizJson)}>下载 练习题 JSON</Button>
          <Button disabled={!gate.valid} onClick={() => downloadJson(`bundle-${b.docId}.json`, b)} variant="ghost">
            下载 合并 Bundle
          </Button>
        </div>
        <div className="infobox">
          <b>云端接入说明：</b>云端已实现「replaceBundle」action（整包接收 BundleManifest 并落库 + 分发，不再解析）。
          本工具只需「下载 合并 Bundle」，再由管理员在管理台小程序「导入题库 Bundle」选文件导入即可，无需在此直传凭证。
        </div>
        <div className="muted">
          文档：docs/data-model.md §9.1（解析管线）· 取消人工审核（fidelity-spec §8）· 云端以 replaceBundle 整包接收 Bundle。
        </div>
      </Card>
    </div>
  )
}
