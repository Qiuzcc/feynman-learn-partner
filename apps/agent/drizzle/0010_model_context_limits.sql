ALTER TABLE "app"."user_settings" DROP CONSTRAINT "user_settings_context_check";--> statement-breakpoint
-- Only replace the previous preset values. Keep edited windows, custom providers
-- and retired models (including their conversation and workflow references).
WITH changed_models AS (
  UPDATE app.model_entries AS m
  SET context_window = preset.new_window, updated_at = now()
  FROM (VALUES
    ('deepseek', 'deepseek-flash', 1024000, 1048576),
    ('deepseek', 'deepseek-v4-pro', 1024000, 1048576),
    ('moonshot', 'kimi-k3.1-pro', 1024000, 1048576),
    ('glm', 'glm-5.4', 200000, 1000000)
  ) AS preset(provider_id, model_id, old_window, new_window)
  WHERE m.provider_id = preset.provider_id AND m.model_id = preset.model_id
    AND m.context_window = preset.old_window
  RETURNING m.user_id
)
UPDATE app.user_settings
SET context_usage_limit = CASE WHEN context_usage_limit = 1024000 THEN 1000000 ELSE context_usage_limit END,
    version = version + 1, updated_at = now()
WHERE context_usage_limit = 1024000 OR user_id IN (SELECT user_id FROM changed_models);
--> statement-breakpoint
-- Mastra creates its storage on first startup, after migrations on a fresh DB.
DO $$
BEGIN
  IF to_regclass('mastra.mastra_threads') IS NOT NULL THEN
    UPDATE mastra.mastra_threads
    SET metadata = jsonb_set(metadata, '{runtimeConfig,contextUsageLimit}', '1000000'::jsonb)
    WHERE metadata #> '{runtimeConfig,contextUsageLimit}' = '1024000'::jsonb;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD CONSTRAINT "user_settings_context_check" CHECK ("app"."user_settings"."context_usage_limit" in (200000,400000,1000000));
