CREATE TABLE IF NOT EXISTS "documents" (
  "id" BIGSERIAL PRIMARY KEY,
  "docId" TEXT NOT NULL UNIQUE,
  "fileName" TEXT,
  "displayName" TEXT,
  "category" TEXT,
  "fileID" TEXT,
  "status" TEXT NOT NULL DEFAULT 'uploaded',
  "questionCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" BIGINT,
  "updatedAt" BIGINT,
  "lastReport" JSONB,
  "lastError" TEXT
);

CREATE TABLE IF NOT EXISTS "questions" (
  "id" TEXT PRIMARY KEY,
  "docId" TEXT NOT NULL,
  "sourceFile" TEXT,
  "jobRole" TEXT,
  "part" TEXT,
  "partOrder" INTEGER,
  "section" TEXT,
  "type" TEXT,
  "kind" TEXT,
  "title" TEXT,
  "content" TEXT,
  "answer" TEXT,
  "options" JSONB,
  "answerKeys" JSONB,
  "tags" JSONB,
  "difficulty" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "q_order" INTEGER,
  "createdAt" BIGINT
);
CREATE INDEX IF NOT EXISTS "idx_questions_docId" ON "questions" ("docId");
CREATE INDEX IF NOT EXISTS "idx_questions_status" ON "questions" ("status");

CREATE TABLE IF NOT EXISTS "admin_audit" (
  "id" BIGSERIAL PRIMARY KEY,
  "action" TEXT,
  "openid" TEXT,
  "ts" BIGINT
);
