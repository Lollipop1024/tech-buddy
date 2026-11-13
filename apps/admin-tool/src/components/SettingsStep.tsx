import React, { useEffect, useState } from 'react'
import { useApp } from '../state/store'
import { Card, Button, Field, Tag } from './ui'
import { isLLMConfigured } from '../llm/settings'
import { testConnection, type ConnectionTestResult } from '../llm/client'

export function SettingsStep() {
  const { settings, updateSettings } = useApp()
  const [local, setLocal] = useState(settings)
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => setLocal(settings), [settings])

  const set = (k: keyof typeof local, v: string | number) => setLocal((p) => ({ ...p, [k]: v }))
  const save = () => updateSettings(local)

  // 用当前表单值（local）测试，允许在未保存时先验证配置是否可用
  const onTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const r = await testConnection(local)
      setTestResult(r)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="step">
      <Card
        title="LLM 配置"
        desc="baseURL / API Key / 模型等可配置项，持久化于浏览器本地（localStorage），方便后续替换与扩展任意 OpenAI 兼容端点。"
        actions={
          <div className="row gap">
            <Button variant="ghost" onClick={onTest} disabled={testing}>
              {testing ? '测试中…' : '测试连接'}
            </Button>
            <Button onClick={save}>保存</Button>
          </div>
        }
      >
        <div className="grid2">
          <Field label="Base URL">
            <input
              className="input"
              value={local.baseURL}
              onChange={(e) => set('baseURL', e.target.value)}
              placeholder="https://api.openai.com/v1"
            />
          </Field>
          <Field label="模型">
            <input
              className="input"
              value={local.model}
              onChange={(e) => set('model', e.target.value)}
              placeholder="gpt-4o-mini"
            />
          </Field>
          <Field label="API Key">
            <input
              className="input"
              type="password"
              value={local.apiKey}
              onChange={(e) => set('apiKey', e.target.value)}
              placeholder="sk-..."
            />
          </Field>
          <Field label="Temperature">
            <input
              className="input"
              type="number"
              step="0.1"
              min="0"
              max="1"
              value={local.temperature}
              onChange={(e) => set('temperature', Number(e.target.value))}
            />
          </Field>
          <Field label="Max Tokens">
            <input
              className="input"
              type="number"
              step="256"
              min="256"
              value={local.maxTokens}
              onChange={(e) => set('maxTokens', Number(e.target.value))}
            />
          </Field>
          <Field label="并发上限（生成，1–16，默认 6）">
            <input
              className="input"
              type="number"
              step="1"
              min="1"
              max="16"
              value={local.concurrency ?? 6}
              onChange={(e) => set('concurrency', Number(e.target.value))}
            />
          </Field>
          <Field label="多选题占比（生成，0–100%，默认 30%）">
            <input
              className="input"
              type="number"
              step="5"
              min="0"
              max="100"
              value={Math.round((local.multipleRatio ?? 0.3) * 100)}
              onChange={(e) => set('multipleRatio', Number(e.target.value) / 100)}
            />
          </Field>
        </div>
        <div className="row gap">
          {isLLMConfigured(local) ? (
            <Tag tone="pass">已配置，将使用 LLM 生成 / 审核</Tag>
          ) : (
            <Tag tone="warn">未配置，生成将回退规则版、审核将跳过</Tag>
          )}
        </div>
        {testResult &&
          (testResult.ok ? (
            <div className="okbox">
              <Tag tone="pass">连接成功</Tag>
              <span>{testResult.message}</span>
              {testResult.model && <span className="muted">（{testResult.model}）</span>}
              {testResult.raw && <div className="muted">模型回复：{testResult.raw}</div>}
            </div>
          ) : (
            <div className="errorbox">
              <div className="errorbox__head">
                <Tag tone="fail">连接失败</Tag>
                <span>{testResult.message}</span>
              </div>
              <div className="errorbox__row muted">
                类型：{testResult.kind}
                {testResult.status ? ` · HTTP ${testResult.status}` : ''}
              </div>
              {testResult.raw && <pre className="codeblock">{testResult.raw}</pre>}
            </div>
          ))}
        <div className="infobox">
          调用路径：<code>{local.baseURL.replace(/\/+$/, '')}/chat/completions</code>
          。需端点支持 CORS（或经本地代理）以便浏览器直接请求；API Key 仅存于本地，不上传。
        </div>
      </Card>
    </div>
  )
}
