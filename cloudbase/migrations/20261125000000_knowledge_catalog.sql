-- 知识库重构初始化脚本（微信云开发 NoSQL 集合的等价 SQL 表示，供本地/文档对齐使用）
-- 旧的 documents / questions 集合已停用，删除后由 knowledge_catalog（骨架）与 knowledge_entries（正文分片）承接。

CREATE TABLE IF NOT EXISTS "knowledge_catalog" (
  "id" TEXT PRIMARY KEY,
  "meta" JSONB NOT NULL,
  "categories" JSONB NOT NULL,
  "entries" JSONB NOT NULL,
  "directions" JSONB,
  "sections" JSONB,
  "publishedAt" BIGINT
);

-- 正文按方向分片：_id 即方向 ID（frontend / backend / ai / scenario）
CREATE TABLE IF NOT EXISTS "knowledge_entries" (
  "id" TEXT PRIMARY KEY,
  "directionId" TEXT NOT NULL,
  "entries" JSONB NOT NULL,
  "publishedAt" BIGINT
);

CREATE TABLE IF NOT EXISTS "admin_audit" (
  "id" BIGSERIAL PRIMARY KEY,
  "action" TEXT,
  "openid" TEXT,
  "ts" BIGINT
);
