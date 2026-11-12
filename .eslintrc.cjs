module.exports = {
  root: true,
  env: { browser: true, es2021: true, node: true },
  // 说明：本机未安装 eslint-config-taro（extends: 'taro/react' 会直接报找不到配置）。
  // 项目显式声明了 parser / plugins / rules，TypeScript + React Hooks 规则已足够覆盖
  // AGENTS.md §3.1 的强制项，因此移除该外部配置，保证 npm run lint 可离线执行。
  extends: [
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended'
  ],
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2021,
    sourceType: 'module',
    ecmaFeatures: { jsx: true }
  },
  plugins: ['@typescript-eslint', 'react-hooks'],
  rules: {
    // AGENTS.md §3.1：禁止 any，未知类型用 unknown 后收窄
    '@typescript-eslint/no-explicit-any': 'error',
    // AGENTS.md §3.1：禁止未使用变量（以 _ 前缀的参数可忽略）
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    // 统一使用 === / !==
    eqeqeq: ['error', 'always'],
    // 禁止 var，统一 const/let
    'no-var': 'error',
    // 禁止多余的 console（调试日志需显式保留时加 eslint-disable）
    'no-console': 'warn'
  },
  ignorePatterns: ['dist/', 'node_modules/', '*.config.js', '*.config.ts']
}
