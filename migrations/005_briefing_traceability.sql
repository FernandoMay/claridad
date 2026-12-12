-- 005: briefing + trazabilidad
-- Aplicar en bases existentes:
--   wrangler d1 execute claridad-db --local --file=./migrations/005_briefing_traceability.sql

-- Por qué un tema tiene su prioridad (motor de priorización del pipeline).
ALTER TABLE topics ADD COLUMN priority_reason TEXT;

-- Distingue hechos curados a mano de los generados por el pipeline de ingesta.
ALTER TABLE topic_facts ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'ingest'));
