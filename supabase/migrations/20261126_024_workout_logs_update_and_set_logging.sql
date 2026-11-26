-- ─────────────────────────────────────────────────────────────────────────────
-- Allow clients to update their own workout_logs (for saving RPE rating).
-- Add RLS policies for workout_log_sets (set-level performance logging).
-- ─────────────────────────────────────────────────────────────────────────────

-- workout_logs: allow clients to update their own rows (e.g. save rpe_rating)
CREATE POLICY "clients update own workout logs"
  ON workout_logs FOR UPDATE
  TO authenticated
  USING (client_id = (SELECT id FROM clients WHERE auth_user_id = auth.uid()))
  WITH CHECK (client_id = (SELECT id FROM clients WHERE auth_user_id = auth.uid()));

-- workout_log_sets: RLS so clients can only access their own set logs
ALTER TABLE workout_log_sets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "clients view own workout log sets"
  ON workout_log_sets FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM workout_logs wl
      WHERE wl.id = workout_log_sets.workout_log_id
        AND wl.client_id = (SELECT id FROM clients WHERE auth_user_id = auth.uid())
    )
  );

CREATE POLICY "clients insert own workout log sets"
  ON workout_log_sets FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM workout_logs wl
      WHERE wl.id = workout_log_sets.workout_log_id
        AND wl.client_id = (SELECT id FROM clients WHERE auth_user_id = auth.uid())
    )
  );

CREATE POLICY "clients delete own workout log sets"
  ON workout_log_sets FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM workout_logs wl
      WHERE wl.id = workout_log_sets.workout_log_id
        AND wl.client_id = (SELECT id FROM clients WHERE auth_user_id = auth.uid())
    )
  );
