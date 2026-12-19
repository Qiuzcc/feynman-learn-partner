ALTER TABLE "app"."user_settings" DROP CONSTRAINT "user_settings_reasoning_check";--> statement-breakpoint
ALTER TABLE "app"."user_settings" ALTER COLUMN "default_reasoning_level" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "app"."user_settings" ALTER COLUMN "default_reasoning_level" DROP NOT NULL;--> statement-breakpoint
-- Freeze the catalog at migration time. Keep existing model and connection IDs,
-- including retired models. GLM-5.1 and Step 3.5 have no effort selector.
CREATE TEMP TABLE native_efforts ON COMMIT DROP AS
WITH catalog(provider_id, model_id, levels, preferred) AS (VALUES
  ('deepseek', 'deepseek-flash', ARRAY['none','low','high','max'], 'high'),
  ('deepseek', 'deepseek-v4-pro', ARRAY['none','low','high','max'], 'high'),
  ('glm', 'glm-5.4', ARRAY['low','high','max'], 'max'),
  ('moonshot', 'kimi-k3.1-pro', ARRAY['low','high','max'], 'max'),
  ('minimax', 'MiniMax-M4', ARRAY['low','medium','high','xhigh','max'], 'max'),
  ('step', 'step-5', ARRAY['low','medium','high','xhigh','max'], 'high'),
  ('minimax', 'MiniMax-M3.1-Flash', ARRAY['low','medium','high','xhigh','max'], 'max'),
  ('glm', 'glm-5.1', ARRAY[]::text[], NULL),
  ('step', 'step-3.5-flash', ARRAY[]::text[], NULL)
)
SELECT m.id, m.user_id, c.preferred,
  CASE WHEN m.provider_id = 'custom' THEN ARRAY[]::text[]
       WHEN c.levels IS NOT NULL THEN c.levels
       ELSE ARRAY(
         SELECT effort FROM unnest(ARRAY['none','low','medium','high','xhigh','max']) AS effort
         WHERE effort IN (
           SELECT CASE value WHEN 'off' THEN 'none' WHEN 'standard' THEN 'medium'
             WHEN 'deep' THEN 'high' ELSE value END
           FROM jsonb_array_elements_text(m.reasoning_levels::jsonb)
         )
       )
  END AS levels
FROM app.model_entries m LEFT JOIN catalog c USING (provider_id, model_id);
--> statement-breakpoint
ALTER TABLE native_efforts ADD PRIMARY KEY (id);
--> statement-breakpoint
UPDATE app.model_entries m SET reasoning_levels = to_json(e.levels)::text, updated_at = now()
FROM native_efforts e WHERE e.id = m.id AND m.reasoning_levels::jsonb <> to_jsonb(e.levels);
--> statement-breakpoint
CREATE FUNCTION pg_temp.native_effort(owner_id text, entry_id text, previous text)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN previous = ANY(levels) THEN previous
    WHEN previous = 'off' AND 'none' = ANY(levels) THEN 'none'
    WHEN previous = 'deep' AND 'high' = ANY(levels) THEN 'high'
    WHEN preferred IS NULL AND 'medium' = ANY(levels) THEN 'medium'
    ELSE coalesce(preferred, levels[1])
  END
  FROM pg_temp.native_efforts WHERE id = entry_id AND user_id = owner_id
$$;
--> statement-breakpoint
CREATE FUNCTION pg_temp.native_binding(owner_id text, binding jsonb)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT (binding - 'reasoningLevel') || jsonb_strip_nulls(jsonb_build_object(
    'reasoningLevel', pg_temp.native_effort(owner_id, binding->>'modelEntryId', binding->>'reasoningLevel')
  ))
$$;
--> statement-breakpoint
UPDATE app.user_settings SET
  default_reasoning_level = pg_temp.native_effort(user_id, default_model_entry_id, default_reasoning_level),
  workflow_models = CASE WHEN workflow_models->>'mode' = 'custom' THEN
    workflow_models || jsonb_build_object(
      'outline', pg_temp.native_binding(user_id, workflow_models->'outline'),
      'document', pg_temp.native_binding(user_id, workflow_models->'document')
    ) ELSE workflow_models END,
  version = version + 1, updated_at = now();
--> statement-breakpoint
UPDATE app.knowledge_runs SET
  outline_reasoning_level = pg_temp.native_effort(user_id, model_entry_id, outline_reasoning_level),
  document_reasoning_level = pg_temp.native_effort(user_id, document_model_entry_id, document_reasoning_level)
WHERE model_entry_id IS NOT NULL OR document_model_entry_id IS NOT NULL;
--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('mastra.mastra_threads') IS NOT NULL THEN
    UPDATE mastra.mastra_threads
    SET metadata = jsonb_set(metadata, '{runtimeConfig}',
      pg_temp.native_binding("resourceId", metadata->'runtimeConfig'))
    WHERE metadata #>> '{runtimeConfig,modelEntryId}' IS NOT NULL;
  END IF;
END $$;
--> statement-breakpoint
DROP FUNCTION pg_temp.native_binding(text, jsonb);
--> statement-breakpoint
DROP FUNCTION pg_temp.native_effort(text, text, text);
--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD CONSTRAINT "user_settings_reasoning_check" CHECK ("app"."user_settings"."default_reasoning_level" in ('none','low','medium','high','xhigh','max'));
