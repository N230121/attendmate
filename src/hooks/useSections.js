import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';

export function useSections() {
  return useQuery({
    queryKey: ['all-sections'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sections')
        .select('*')
        .order('section_name', { ascending: true });

      if (error) throw error;

      return (data || []).sort((a, b) =>
        (a.section_name || '').localeCompare(b.section_name || '', undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
    },
  });
}
