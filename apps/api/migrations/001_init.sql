CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- A logical document ("Employee Handbook"). Its content lives in versions.
CREATE TABLE documents (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name               text NOT NULL,
  current_version_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_user_idx ON documents(user_id);

-- One uploaded file. Only the document's current_version_id is ever searched;
-- superseded versions keep a metadata row (for history) but lose their file and chunks.
CREATE TABLE document_versions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version       int  NOT NULL,
  filename      text NOT NULL,
  mime_type     text NOT NULL,
  size_bytes    bigint NOT NULL,
  sha256        text NOT NULL,
  storage_path  text,
  status        text NOT NULL CHECK (status IN ('queued','processing','ready','failed','superseded')),
  error         text,
  page_count    int,
  chunk_count   int,
  summary       text,
  suggested_questions jsonb,
  warnings      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  UNIQUE (document_id, version)
);
CREATE INDEX document_versions_user_idx ON document_versions(user_id);

ALTER TABLE documents
  ADD CONSTRAINT documents_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES document_versions(id) ON DELETE SET NULL;

CREATE TABLE chunks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_id  uuid NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  idx         int  NOT NULL,
  page_start  int,
  page_end    int,
  content     text NOT NULL,
  tsv         tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  embedding   vector(384) NOT NULL
);
CREATE INDEX chunks_user_idx ON chunks(user_id);
CREATE INDEX chunks_version_idx ON chunks(version_id);
CREATE INDEX chunks_tsv_idx ON chunks USING gin(tsv);
CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      text NOT NULL DEFAULT 'New chat',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_user_idx ON conversations(user_id);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user','assistant')),
  -- For assistant messages: the answer as a list of segments, each with optional citation numbers.
  content         text NOT NULL,
  segments        jsonb,
  -- answered | not_found | error | redacted
  status          text NOT NULL DEFAULT 'answered',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages(conversation_id, created_at);

-- Snapshot of each passage an answer cited. Deleted with its document.
CREATE TABLE message_sources (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id    uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id   uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_id    uuid,
  version       int NOT NULL,
  document_name text NOT NULL,
  n             int NOT NULL,
  page_start    int,
  page_end      int,
  cited_text    text NOT NULL
);
CREATE INDEX message_sources_message_idx ON message_sources(message_id);
CREATE INDEX message_sources_document_idx ON message_sources(document_id);
