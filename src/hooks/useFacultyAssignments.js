import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { getLocalDateISO } from '../lib/constants';

export function useFacultyAssignments() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ['faculty-assignments', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('faculty_assignments')
        .select(`
          id,
          subject_name,
          created_at,
          section:sections (
            id,
            year,
            semester,
            section_name
          )
        `)
        .eq('faculty_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    },
    enabled: !!user,
  });
}

export function useAddAssignment() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ year, semester, sectionName, subjectName }) => {
      const normalizedSection = sectionName.trim().toUpperCase();
      const normalizedSubject = subjectName.trim();

      // 1. Find or create the section
      let { data: section, error: sectionError } = await supabase
        .from('sections')
        .select('id')
        .eq('year', year)
        .eq('semester', semester)
        .eq('section_name', normalizedSection)
        .maybeSingle();

      if (sectionError) throw sectionError;

      if (!section) {
        const { data: newSection, error: createError } = await supabase
          .from('sections')
          .insert({ year, semester, section_name: normalizedSection })
          .select('id')
          .single();

        if (createError) throw createError;
        section = newSection;
      }

      // 2. Create the assignment
      const { data: assignment, error: assignError } = await supabase
        .from('faculty_assignments')
        .insert({
          faculty_id: user.id,
          section_id: section.id,
          subject_name: normalizedSubject,
        })
        .select(`
          id,
          subject_name,
          created_at,
          section:sections (
            id,
            year,
            semester,
            section_name
          )
        `)
        .single();

      if (assignError) throw assignError;
      return assignment;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faculty-assignments'] });
      queryClient.invalidateQueries({ queryKey: ['all-sections'] });
    },
  });
}

export function useDeleteAssignment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (assignmentId) => {
      const { error } = await supabase
        .from('faculty_assignments')
        .delete()
        .eq('id', assignmentId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faculty-assignments'] });
    },
  });
}

export function useTodayStatus(assignments) {
  const { user } = useAuth();
  const today = getLocalDateISO();

  return useQuery({
    queryKey: ['today-status', user?.id, today],
    queryFn: async () => {
      if (!assignments || assignments.length === 0) return {};

      const { data, error } = await supabase
        .from('attendance_sessions')
        .select('id, section_id, subject_name, session_type')
        .eq('faculty_id', user.id)
        .eq('session_date', today);

      if (error) throw error;

      // Map: `${section_id}_${subject_name}` -> true
      const statusMap = {};
      data?.forEach((session) => {
        const key = `${session.section_id}_${session.subject_name}`;
        statusMap[key] = true;
      });
      return statusMap;
    },
    enabled: !!user && !!assignments && assignments.length > 0,
  });
}
