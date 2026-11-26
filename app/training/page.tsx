'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { ArrowLeft, CheckCircle2, Circle, Clock, Dumbbell, Tag, Play, Star } from 'lucide-react';

type ClientProgram   = { id: number; name: string; is_main: boolean; status: string | null };
type TrainingPhase   = { id: number; name: string; start_date: string | null; end_date: string | null; order_index: number | null };
type WorkoutDef      = { id: number; name: string; description: string | null; est_duration_min: number | null };
type WorkoutExercise = {
  id: number; exercise_name: string; sets: number | null;
  reps_min: number | null; reps_max: number | null; rest_seconds: number | null;
  notes: string | null; order_index: number | null; video_url: string | null; thumbnail_url: string | null;
  exercise_id: number | null;
};

type SetLog = {
  set_number: number;
  reps_completed: number | null;
  weight_kg: number | null;
};

type LastSetData = {
  sets: SetLog[];
  completed_at: string;
};

export default function TrainingPage() {
  const { clientId } = useAuth();

  const [programs, setPrograms]             = useState<ClientProgram[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<number | null>(null);
  const [phases, setPhases]                 = useState<TrainingPhase[]>([]);
  const [selectedPhaseId, setSelectedPhaseId]     = useState<number | null>(null);
  const [workouts, setWorkouts]             = useState<WorkoutDef[]>([]);
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<number | null>(null);
  const [exercises, setExercises]           = useState<WorkoutExercise[]>([]);
  const [completedIds, setCompletedIds]     = useState<Set<number>>(new Set());
  const [rpeMap, setRpeMap]                 = useState<Map<number, number>>(new Map());
  const [workoutLogIdMap, setWorkoutLogIdMap] = useState<Map<number, number>>(new Map());
  const [loading, setLoading]               = useState(true);
  const [exercisesLoading, setExercisesLoading] = useState(false);
  const [togglingComplete, setTogglingComplete] = useState(false);
  const [expandedExId, setExpandedExId]     = useState<number | null>(null);

  // RPE rating
  const [pendingRpeWorkoutId, setPendingRpeWorkoutId] = useState<number | null>(null);
  const [savingRpe, setSavingRpe]           = useState(false);

  // Set logging: exerciseId → array of { weight_kg, reps_completed } inputs per set
  const [setInputs, setSetInputs]           = useState<Map<number, { weight: string; reps: string }[]>>(new Map());
  const [lastSetsMap, setLastSetsMap]       = useState<Map<number, LastSetData>>(new Map());
  const [savingSets, setSavingSets]         = useState<number | null>(null); // exerciseId being saved

  // ── Data loading ──────────────────────────────────────────────────────────

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    setLoading(true);
    supabase
      .from('client_programs')
      .select('id, name, is_main, status')
      .eq('client_id', clientId)
      .eq('status', 'active')
      .order('is_main', { ascending: false })
      .order('id', { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        const list = data ?? [];
        setPrograms(list);
        const main = list.find(p => p.is_main) ?? list[0];
        if (main) setSelectedProgramId(main.id);
        setLoading(false);
      });
    return () => { cancelled = true };
  }, [clientId]);

  useEffect(() => {
    if (!selectedProgramId) return;
    let cancelled = false;
    supabase
      .from('training_phases')
      .select('id, name, start_date, end_date, order_index')
      .eq('client_program_id', selectedProgramId)
      .order('order_index', { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        const list = data ?? [];
        setPhases(list);
        const today = new Date().toISOString().slice(0, 10);
        const current = list.find(p => p.start_date && p.end_date && p.start_date <= today && p.end_date >= today);
        setSelectedPhaseId((current ?? list[0])?.id ?? null);
      });
    return () => { cancelled = true };
  }, [selectedProgramId]);

  useEffect(() => {
    if (!selectedPhaseId) { setWorkouts([]); setSelectedWorkoutId(null); return; }
    let cancelled = false;
    supabase
      .from('workout_definitions')
      .select('id, name, description, est_duration_min')
      .eq('training_phase_id', selectedPhaseId)
      .order('id', { ascending: true })
      .then(async ({ data }) => {
        if (cancelled) return;
        const list = data ?? [];
        setWorkouts(list);
        setSelectedWorkoutId(null);
        const ids = list.map(w => w.id);
        if (ids.length > 0) {
          const { data: logs } = await supabase
            .from('workout_logs')
            .select('id, workout_def_id, rpe_rating')
            .eq('client_id', clientId)
            .in('workout_def_id', ids);
          if (!cancelled && logs) {
            setCompletedIds(new Set(logs.map(l => l.workout_def_id)));
            const rpe = new Map<number, number>();
            const logIds = new Map<number, number>();
            logs.forEach(l => {
              if (l.rpe_rating) rpe.set(l.workout_def_id, l.rpe_rating);
              logIds.set(l.workout_def_id, l.id);
            });
            setRpeMap(rpe);
            setWorkoutLogIdMap(logIds);
          }
        } else {
          setCompletedIds(new Set());
          setRpeMap(new Map());
          setWorkoutLogIdMap(new Map());
        }
      });
    return () => { cancelled = true };
  }, [selectedPhaseId, clientId]);

  useEffect(() => {
    if (!selectedWorkoutId) { setExercises([]); setSetInputs(new Map()); setLastSetsMap(new Map()); return; }
    let cancelled = false;
    setExercisesLoading(true);
    setExpandedExId(null);
    supabase
      .from('workout_exercises')
      .select('id, exercise_name, sets, reps_min, reps_max, rest_seconds, notes, order_index, exercise_id, exercises(video_url, thumbnail_url)')
      .eq('workout_def_id', selectedWorkoutId)
      .order('order_index', { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        const list = (data ?? []).map((row: any) => ({
          id: row.id, exercise_name: row.exercise_name, sets: row.sets,
          reps_min: row.reps_min, reps_max: row.reps_max, rest_seconds: row.rest_seconds,
          notes: row.notes, order_index: row.order_index,
          exercise_id: row.exercise_id ?? null,
          video_url: row.exercises?.video_url ?? null,
          thumbnail_url: row.exercises?.thumbnail_url ?? null,
        }));
        setExercises(list);

        // Pre-fill set inputs based on prescribed sets
        const inputs = new Map<number, { weight: string; reps: string }[]>();
        list.forEach(ex => {
          const count = ex.sets ?? 1;
          inputs.set(ex.exercise_id ?? ex.id, Array.from({ length: count }, () => ({ weight: '', reps: '' })));
        });
        setSetInputs(inputs);

        setExercisesLoading(false);
      });
    return () => { cancelled = true };
  }, [selectedWorkoutId]);

  // Load last sets when an exercise is expanded
  useEffect(() => {
    if (!expandedExId || !clientId) return;
    const ex = exercises.find(e => e.id === expandedExId);
    if (!ex?.exercise_id) return;
    const exId = ex.exercise_id;
    if (lastSetsMap.has(exId)) return; // already loaded

    supabase
      .from('workout_log_sets')
      .select('set_number, reps_completed, weight_kg, workout_logs!inner(client_id, completed_at)')
      .eq('exercise_id', exId)
      .eq('workout_logs.client_id', clientId)
      .order('workout_logs(completed_at)', { ascending: false })
      .limit(10)
      .then(({ data }) => {
        if (!data || data.length === 0) return;
        const rows = data as any[];
        const latestDate = rows[0].workout_logs.completed_at as string;
        const setsFromLatest = rows
          .filter(r => r.workout_logs.completed_at === latestDate)
          .map(r => ({ set_number: r.set_number, reps_completed: r.reps_completed, weight_kg: r.weight_kg }))
          .sort((a, b) => a.set_number - b.set_number);
        setLastSetsMap(prev => new Map(prev).set(exId, { sets: setsFromLatest, completed_at: latestDate }));
      });
  }, [expandedExId, exercises, clientId, lastSetsMap]);

  // ── Actions ───────────────────────────────────────────────────────────────

  async function toggleComplete(workoutId: number, durationMin: number | null) {
    if (togglingComplete) return;
    setTogglingComplete(true);
    const wasCompleted = completedIds.has(workoutId);
    setCompletedIds(prev => {
      const next = new Set(prev);
      wasCompleted ? next.delete(workoutId) : next.add(workoutId);
      return next;
    });
    if (wasCompleted) {
      await supabase.from('workout_logs').delete().eq('client_id', clientId).eq('workout_def_id', workoutId);
      setRpeMap(prev => { const m = new Map(prev); m.delete(workoutId); return m; });
      setWorkoutLogIdMap(prev => { const m = new Map(prev); m.delete(workoutId); return m; });
    } else {
      const { data } = await supabase
        .from('workout_logs')
        .insert({ client_id: clientId, workout_def_id: workoutId, completed_at: new Date().toISOString(), duration_min: durationMin })
        .select('id')
        .single();
      if (data) setWorkoutLogIdMap(prev => new Map(prev).set(workoutId, data.id));
      setPendingRpeWorkoutId(workoutId);
    }
    setTogglingComplete(false);
  }

  async function saveRpe(workoutId: number, rating: number) {
    setSavingRpe(true);
    setRpeMap(prev => new Map(prev).set(workoutId, rating));
    setPendingRpeWorkoutId(null);
    await supabase
      .from('workout_logs')
      .update({ rpe_rating: rating })
      .eq('client_id', clientId)
      .eq('workout_def_id', workoutId);
    setSavingRpe(false);
  }

  async function saveSets(ex: WorkoutExercise) {
    if (!ex.exercise_id) return;
    const logId = workoutLogIdMap.get(selectedWorkoutId!);
    if (!logId) return;
    const inputs = setInputs.get(ex.exercise_id) ?? [];
    const rows = inputs
      .map((inp, i) => ({
        workout_log_id: logId,
        exercise_id: ex.exercise_id,
        set_number: i + 1,
        reps_completed: inp.reps ? parseInt(inp.reps) : null,
        weight_kg: inp.weight ? parseFloat(inp.weight) : null,
      }))
      .filter(r => r.reps_completed != null || r.weight_kg != null);
    if (rows.length === 0) return;

    setSavingSets(ex.exercise_id);
    // delete existing sets for this exercise + log, then re-insert
    await supabase
      .from('workout_log_sets')
      .delete()
      .eq('workout_log_id', logId)
      .eq('exercise_id', ex.exercise_id);
    await supabase.from('workout_log_sets').insert(rows);
    // Clear cached last-sets so it reloads on next expand
    setLastSetsMap(prev => { const m = new Map(prev); m.delete(ex.exercise_id!); return m; });
    setSavingSets(null);
  }

  // ── Derived ───────────────────────────────────────────────────────────────

  const selectedWorkout = workouts.find(w => w.id === selectedWorkoutId) ?? null;
  const selectedPhase   = phases.find(p => p.id === selectedPhaseId) ?? null;
  const isCompleted     = selectedWorkoutId ? completedIds.has(selectedWorkoutId) : false;
  const currentRpe      = selectedWorkoutId ? (rpeMap.get(selectedWorkoutId) ?? null) : null;

  // ── Pill style helpers ────────────────────────────────────────────────────

  const pillActive = 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-semibold';
  const pillIdle   = 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700';

  // ── Loading ───────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="p-4 space-y-3">
        <div className="h-8 bg-gray-100 dark:bg-gray-800 rounded-full w-48 animate-pulse" />
        <div className="h-8 bg-gray-100 dark:bg-gray-800 rounded-full w-32 animate-pulse" />
        {[1,2,3,4].map(i => <div key={i} className="h-16 bg-gray-100 dark:bg-gray-800 rounded-2xl animate-pulse" />)}
      </div>
    );
  }

  if (programs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-8 min-h-[60vh] text-center">
        <Dumbbell size={40} className="text-gray-200 dark:text-gray-700 mb-4" />
        <p className="text-gray-500 dark:text-gray-400 font-medium">No active training program</p>
        <p className="text-sm text-gray-400 dark:text-gray-600 mt-1">Your trainer will assign one shortly.</p>
      </div>
    );
  }

  // ── Workout detail view (mobile full-screen) ───────────────────────────────

  if (selectedWorkout) {
    return (
      <div className="flex flex-col bg-jj-neutral dark:bg-gray-950 min-h-full">

        {/* Header */}
        <div className="bg-white dark:bg-gray-900 px-4 py-3 flex items-center gap-3 border-b border-gray-100 dark:border-gray-800 sticky top-0 z-10">
          <button
            onClick={() => setSelectedWorkoutId(null)}
            className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="font-semibold text-gray-900 dark:text-white truncate">{selectedWorkout.name}</h1>
            {selectedPhase && <p className="text-xs text-gray-400 truncate">{selectedPhase.name}</p>}
          </div>
          <button
            onClick={() => toggleComplete(selectedWorkout.id, selectedWorkout.est_duration_min)}
            disabled={togglingComplete}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-semibold shrink-0 ${
              isCompleted
                ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                : 'bg-jj-blue text-white'
            }`}
          >
            <CheckCircle2 size={15} />
            {isCompleted ? `Done${currentRpe ? ` · RPE ${currentRpe}` : ''}` : 'Mark done'}
          </button>
        </div>

        {/* Meta */}
        <div className="px-4 py-3 flex items-center gap-4 text-xs text-gray-400 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800">
          {selectedWorkout.est_duration_min && (
            <span className="flex items-center gap-1"><Clock size={13} /> {selectedWorkout.est_duration_min} min</span>
          )}
          <span className="flex items-center gap-1"><Dumbbell size={13} /> {exercises.length} exercise{exercises.length === 1 ? '' : 's'}</span>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-8">

          {selectedWorkout.description && (
            <div className="bg-white dark:bg-gray-900 rounded-2xl p-4">
              <p className="text-xs font-medium text-gray-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
                <Tag size={12} /> Instructions
              </p>
              <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line leading-relaxed">
                {selectedWorkout.description}
              </p>
            </div>
          )}

          <div className="bg-white dark:bg-gray-900 rounded-2xl overflow-hidden">
            <p className="text-xs font-medium text-gray-400 uppercase tracking-widest px-4 pt-4 pb-2">Exercises</p>
            {exercisesLoading ? (
              <div className="p-4 space-y-2">
                {[1,2,3].map(i => <div key={i} className="h-14 bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" />)}
              </div>
            ) : exercises.length === 0 ? (
              <div className="px-4 pb-4 text-center py-6">
                <p className="text-sm text-gray-400">No exercises added for this workout yet.</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-50 dark:divide-gray-800">
                {exercises.map((ex) => {
                  const exKey = ex.exercise_id ?? ex.id;
                  const lastData = ex.exercise_id ? lastSetsMap.get(ex.exercise_id) : null;
                  const inputs = setInputs.get(exKey) ?? [];

                  return (
                    <div key={ex.id}>
                      <button
                        onClick={() => setExpandedExId(expandedExId === ex.id ? null : ex.id)}
                        className="w-full flex items-center gap-3 px-4 py-3.5 text-left"
                      >
                        <div className="w-8 h-8 rounded-lg bg-jj-blue/10 flex items-center justify-center shrink-0">
                          <Dumbbell size={15} className="text-jj-blue" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{ex.exercise_name}</p>
                          <p className="text-xs text-gray-400 mt-0.5">
                            {ex.sets ?? '–'} sets × {ex.reps_min ?? '–'}{ex.reps_max && ex.reps_max !== ex.reps_min ? `–${ex.reps_max}` : ''} reps
                            {ex.rest_seconds ? ` · ${ex.rest_seconds}s rest` : ''}
                          </p>
                        </div>
                        <span className={`text-gray-300 dark:text-gray-600 transition-transform ${expandedExId === ex.id ? 'rotate-90' : ''}`}>
                          ›
                        </span>
                      </button>

                      {expandedExId === ex.id && (
                        <div className="px-4 pb-4 bg-gray-50 dark:bg-gray-800/50 space-y-4">

                          {/* Video placeholder */}
                          <div className="bg-gray-200 dark:bg-gray-800 rounded-xl aspect-video flex items-center justify-center">
                            <Play size={28} className="text-gray-400" />
                          </div>

                          {/* Notes */}
                          {ex.notes && (
                            <p className="text-sm text-gray-600 dark:text-gray-300">{ex.notes}</p>
                          )}

                          {/* Last time */}
                          {lastData ? (
                            <div>
                              <p className="text-xs font-medium text-gray-400 uppercase tracking-widest mb-2">Last time</p>
                              <div className="space-y-1">
                                {lastData.sets.map(s => (
                                  <div key={s.set_number} className="flex items-center gap-3 text-sm">
                                    <span className="text-xs text-gray-400 w-10 shrink-0">Set {s.set_number}</span>
                                    <span className="text-gray-700 dark:text-gray-300">
                                      {s.weight_kg != null ? `${s.weight_kg}kg` : '—'}
                                      {s.reps_completed != null ? ` × ${s.reps_completed} reps` : ''}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : ex.exercise_id ? (
                            <p className="text-xs text-gray-400 italic">No previous data logged.</p>
                          ) : null}

                          {/* Log sets */}
                          {isCompleted && ex.exercise_id && (
                            <div>
                              <p className="text-xs font-medium text-gray-400 uppercase tracking-widest mb-2">Log sets</p>
                              <div className="space-y-2">
                                {inputs.map((inp, i) => (
                                  <div key={i} className="flex items-center gap-2">
                                    <span className="text-xs text-gray-400 w-10 shrink-0">Set {i + 1}</span>
                                    <input
                                      type="number"
                                      placeholder="kg"
                                      value={inp.weight}
                                      onChange={e => {
                                        const updated = [...inputs];
                                        updated[i] = { ...updated[i], weight: e.target.value };
                                        setSetInputs(prev => new Map(prev).set(exKey, updated));
                                      }}
                                      className="w-20 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-jj-blue"
                                    />
                                    <span className="text-gray-400 text-xs">×</span>
                                    <input
                                      type="number"
                                      placeholder="reps"
                                      value={inp.reps}
                                      onChange={e => {
                                        const updated = [...inputs];
                                        updated[i] = { ...updated[i], reps: e.target.value };
                                        setSetInputs(prev => new Map(prev).set(exKey, updated));
                                      }}
                                      className="w-20 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-jj-blue"
                                    />
                                  </div>
                                ))}
                              </div>
                              <button
                                onClick={() => saveSets(ex)}
                                disabled={savingSets === ex.exercise_id}
                                className="mt-3 px-4 py-2 bg-jj-blue text-white text-sm font-medium rounded-xl disabled:opacity-50"
                              >
                                {savingSets === ex.exercise_id ? 'Saving…' : 'Save sets'}
                              </button>
                            </div>
                          )}

                          {!isCompleted && ex.exercise_id && (
                            <p className="text-xs text-gray-400 italic">Mark workout done to log your sets.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RPE Rating bottom sheet */}
        {pendingRpeWorkoutId && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40">
            <div className="w-full max-w-lg bg-white dark:bg-gray-900 rounded-t-2xl px-6 pt-6 pb-10 shadow-2xl">
              <div className="w-10 h-1 bg-gray-200 dark:bg-gray-700 rounded-full mx-auto mb-5" />
              <div className="flex items-center gap-2 justify-center mb-1">
                <Star size={18} className="text-yellow-400 fill-yellow-400" />
                <p className="text-base font-semibold text-gray-900 dark:text-white">How hard was that?</p>
              </div>
              <p className="text-center text-xs text-gray-400 mb-5">Rate your effort — 1 is easy, 10 is max</p>
              <div className="grid grid-cols-5 gap-2 mb-5">
                {[1,2,3,4,5,6,7,8,9,10].map(r => (
                  <button
                    key={r}
                    onClick={() => saveRpe(pendingRpeWorkoutId, r)}
                    disabled={savingRpe}
                    className={`py-3 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 ${
                      r <= 3 ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                      : r <= 6 ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                      : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setPendingRpeWorkoutId(null)}
                className="w-full text-sm text-gray-400 dark:text-gray-500 py-2"
              >
                Skip
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Workout list view ──────────────────────────────────────────────────────

  return (
    <div className="flex flex-col bg-jj-neutral dark:bg-gray-950 min-h-full">

      {/* Program pills */}
      {programs.length > 1 && (
        <div className="px-4 pt-4 pb-2">
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {programs.map(p => (
              <button
                key={p.id}
                onClick={() => setSelectedProgramId(p.id)}
                className={`shrink-0 px-4 py-2 rounded-full text-sm transition-colors ${p.id === selectedProgramId ? pillActive : pillIdle}`}
              >
                {p.name}
                {p.is_main && <span className="ml-1.5 text-[10px] opacity-60">Main</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Phase pills */}
      {phases.length > 0 && (
        <div className="px-4 py-2">
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {phases.map(p => (
              <button
                key={p.id}
                onClick={() => setSelectedPhaseId(p.id)}
                className={`shrink-0 px-4 py-1.5 rounded-full text-sm transition-colors ${p.id === selectedPhaseId ? pillActive : pillIdle}`}
              >
                {p.name}
              </button>
            ))}
          </div>
          {/* Phase progress */}
          {workouts.length > 0 && (
            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-green-500 rounded-full transition-all"
                  style={{ width: `${Math.round((completedIds.size / workouts.length) * 100)}%` }}
                />
              </div>
              <span className="text-xs text-gray-400 shrink-0">
                {completedIds.size}/{workouts.length} done
              </span>
            </div>
          )}
        </div>
      )}

      {/* Workout list */}
      <div className="flex-1 overflow-y-auto px-4 pb-4 pt-2 space-y-2">
        {workouts.length === 0 ? (
          <div className="bg-white dark:bg-gray-900 rounded-2xl p-8 text-center mt-2">
            <Dumbbell size={32} className="mx-auto text-gray-200 dark:text-gray-700 mb-3" />
            <p className="text-sm text-gray-400">No workouts in this phase yet.</p>
          </div>
        ) : (
          workouts.map((w) => {
            const done = completedIds.has(w.id);
            const rpe = rpeMap.get(w.id);
            return (
              <button
                key={w.id}
                onClick={() => setSelectedWorkoutId(w.id)}
                className="w-full bg-white dark:bg-gray-900 rounded-2xl p-4 flex items-center gap-4 text-left active:opacity-80"
              >
                {/* Number / check */}
                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${done ? 'bg-green-100 dark:bg-green-900/30' : 'bg-gray-100 dark:bg-gray-800'}`}>
                  {done
                    ? <CheckCircle2 size={20} className="text-green-600 dark:text-green-400" />
                    : <Circle size={20} className="text-gray-300 dark:text-gray-600" />
                  }
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`font-medium text-sm truncate ${done ? 'text-gray-400 dark:text-gray-500 line-through' : 'text-gray-900 dark:text-white'}`}>
                    {w.name}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    {w.est_duration_min && (
                      <p className="text-xs text-gray-400 flex items-center gap-1">
                        <Clock size={11} /> {w.est_duration_min} min
                      </p>
                    )}
                    {done && rpe && (
                      <p className="text-xs text-gray-400 flex items-center gap-1">
                        <Star size={11} className="fill-yellow-400 text-yellow-400" /> RPE {rpe}
                      </p>
                    )}
                  </div>
                </div>
                <span className="text-gray-300 dark:text-gray-600 text-xl">›</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
