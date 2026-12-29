import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';

function isMissingHoursColumnError(error) {
  if (!error) return false;
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /hours/i.test(error.message || '')
  );
}

export function useAttendanceSession({ sectionId, subjectName, sessionDate, sessionType }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // Fetch existing session + records for this date/section/subject/type
  const sessionQuery = useQuery({
    queryKey: ['attendance-session', sectionId, subjectName, sessionDate, sessionType],
    queryFn: async () => {
      // Get the session
      const { data: session, error: sessionError } = await supabase
        .from('attendance_sessions')
        .select('id')
        .eq('faculty_id', user.id)
        .eq('section_id', sectionId)
        .eq('subject_name', subjectName)
        .eq('session_date', sessionDate)
        .eq('session_type', sessionType)
        .maybeSingle();

      if (sessionError) throw sessionError;
      if (!session) return { session: null, records: [], hoursColumnMissing: false };

      // Try fetching with `hours` column first
      const { data: records, error: recordsError } = await supabase
        .from('attendance_records')
        .select('student_id, status, hours')
        .eq('session_id', session.id);

      if (!recordsError) {
        return { session, records: records || [], hoursColumnMissing: false };
      }

      if (!isMissingHoursColumnError(recordsError)) {
        throw recordsError;
      }

      // Fallback if `hours` column hasn't been added to Supabase yet
      const { data: legacyRecords, error: legacyError } = await supabase
        .from('attendance_records')
        .select('student_id, status')
        .eq('session_id', session.id);

      if (legacyError) throw legacyError;
      return { session, records: legacyRecords || [], hoursColumnMissing: true };
    },
    enabled: !!user && !!sectionId && !!subjectName && !!sessionDate && !!sessionType,
  });

  // Save attendance: upsert session + upsert all records
  const saveMutation = useMutation({
    mutationFn: async ({ hoursMap, attendanceMap }) => {
      // 1. Upsert the session
      const { data: session, error: sessionError } = await supabase
        .from('attendance_sessions')
        .upsert(
          {
            faculty_id: user.id,
            section_id: sectionId,
            subject_name: subjectName,
            session_date: sessionDate,
            session_type: sessionType,
          },
          { onConflict: 'faculty_id,section_id,subject_name,session_date,session_type' }
        )
        .select('id')
        .single();

      if (sessionError) throw sessionError;

      // 2. Prepare records (supports hoursMap: { id: 0|1|2|3 } or legacy attendanceMap)
      const sourceEntries = hoursMap
        ? Object.entries(hoursMap).map(([studentId, hrs]) => {
            const numericHours = Number(hrs) || 0;
            return {
              session_id: session.id,
              student_id: studentId,
              status: numericHours > 0 ? 'present' : 'absent',
              hours: numericHours,
            };
          })
        : Object.entries(attendanceMap || {}).map(([studentId, status]) => ({
            session_id: session.id,
            student_id: studentId,
            status,
            hours: status === 'present' ? (sessionType === 'lab' ? 3 : 1) : 0,
          }));

      // 3. Upsert with `hours` column
      const { error: recordsError } = await supabase
        .from('attendance_records')
        .upsert(sourceEntries, { onConflict: 'session_id,student_id' });

      if (!recordsError) {
        return { session, hoursColumnMissing: false };
      }

      if (!isMissingHoursColumnError(recordsError)) {
        throw recordsError;
      }

      // Fallback if `hours` column hasn't been added yet
      const legacyEntries = sourceEntries.map(({ session_id, student_id, status }) => ({
        session_id,
        student_id,
        status,
      }));

      const { error: legacySaveErr } = await supabase
        .from('attendance_records')
        .upsert(legacyEntries, { onConflict: 'session_id,student_id' });

      if (legacySaveErr) throw legacySaveErr;
      return { session, hoursColumnMissing: true };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['attendance-session', sectionId, subjectName, sessionDate, sessionType],
      });
      queryClient.invalidateQueries({ queryKey: ['today-status'] });
      queryClient.invalidateQueries({ queryKey: ['report-sessions'] });
      queryClient.invalidateQueries({ queryKey: ['report-records'] });
    },
  });

  return {
    existingSession: sessionQuery.data?.session ?? null,
    existingRecords: sessionQuery.data?.records ?? [],
    hoursColumnMissing: sessionQuery.data?.hoursColumnMissing ?? false,
    isLoading: sessionQuery.isLoading,
    saveAttendance: saveMutation.mutateAsync,
    isSaving: saveMutation.isPending,
  };
}
