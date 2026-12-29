import { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { useStudents } from '../hooks/useStudents';
import { YEAR_LABELS, SESSION_TYPES, getLocalDateISO } from '../lib/constants';
import {
  SHEET_HEADERS,
  syncAttendanceToGoogleSheets,
  getSheetsConfig,
  getSpreadsheetUrl,
} from '../lib/googleSheets';
import { utils, writeFile } from 'xlsx';
import {
  ArrowLeft,
  Download,
  Table2,
  FileSpreadsheet,
  RefreshCw,
  ExternalLink,
  CalendarRange,
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function Reports() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const { user, googleAccessToken, clearGoogleToken } = useAuth();

  const todayStr = getLocalDateISO();
  const [rangeMode, setRangeMode] = useState('since_start'); // 'since_start' | 'custom'
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [sessionType, setSessionType] = useState('class');
  const [syncingSheets, setSyncingSheets] = useState(false);

  const sheetsConfig = getSheetsConfig(user?.id);
  const configuredSheetUrl = getSpreadsheetUrl(sheetsConfig.spreadsheetId);

  // Fetch assignment
  const { data: assignment, isLoading: assignmentLoading } = useQuery({
    queryKey: ['assignment', assignmentId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('faculty_assignments')
        .select(`
          id,
          subject_name,
          section:sections (
            id,
            year,
            semester,
            section_name
          )
        `)
        .eq('id', assignmentId)
        .eq('faculty_id', user.id)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!assignmentId && !!user,
  });

  const sectionId = assignment?.section?.id;

  // Fetch students
  const { data: students, isLoading: studentsLoading } = useStudents(sectionId);

  // Fetch earliest attendance session date for this class & session type
  const { data: firstSessionDate, isLoading: firstDateLoading } = useQuery({
    queryKey: ['first-session-date', sectionId, assignment?.subject_name, sessionType],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('attendance_sessions')
        .select('session_date')
        .eq('faculty_id', user.id)
        .eq('section_id', sectionId)
        .eq('subject_name', assignment.subject_name)
        .eq('session_type', sessionType)
        .order('session_date', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      return data?.session_date || null;
    },
    enabled: !!sectionId && !!assignment?.subject_name,
  });

  // Keep inputs synced when in 'since_start' mode
  useEffect(() => {
    if (rangeMode === 'since_start') {
      setStartDate(firstSessionDate || todayStr);
      setEndDate(todayStr);
    }
  }, [rangeMode, firstSessionDate, todayStr]);

  const activeStartDate = rangeMode === 'since_start' ? (firstSessionDate || todayStr) : startDate;
  const activeEndDate = rangeMode === 'since_start' ? todayStr : endDate;

  // Fetch sessions in date range
  const { data: sessions, isLoading: sessionsLoading } = useQuery({
    queryKey: [
      'report-sessions',
      sectionId,
      assignment?.subject_name,
      activeStartDate,
      activeEndDate,
      sessionType,
    ],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('attendance_sessions')
        .select('id, session_date, session_type')
        .eq('faculty_id', user.id)
        .eq('section_id', sectionId)
        .eq('subject_name', assignment.subject_name)
        .eq('session_type', sessionType)
        .gte('session_date', activeStartDate)
        .lte('session_date', activeEndDate)
        .order('session_date', { ascending: true });

      if (error) throw error;
      return data || [];
    },
    enabled:
      !!sectionId &&
      !!assignment?.subject_name &&
      !!activeStartDate &&
      !!activeEndDate &&
      (rangeMode === 'custom' || !firstDateLoading),
  });

  // Fetch all records for those sessions (with graceful fallback if `hours` column isn't migrated yet)
  const sessionIds = sessions?.map((s) => s.id) || [];
  const { data: records, isLoading: recordsLoading } = useQuery({
    queryKey: ['report-records', sessionIds],
    queryFn: async () => {
      if (sessionIds.length === 0) return [];
      const { data, error } = await supabase
        .from('attendance_records')
        .select('session_id, student_id, status, hours')
        .in('session_id', sessionIds);
      if (!error) return data || [];

      const isMissingHours =
        error.code === '42703' || error.code === 'PGRST204' || /hours/i.test(error.message || '');
      if (!isMissingHours) throw error;

      const { data: legacyData, error: legacyError } = await supabase
        .from('attendance_records')
        .select('session_id, student_id, status')
        .in('session_id', sessionIds);
      if (legacyError) throw legacyError;
      return legacyData || [];
    },
    enabled: sessionIds.length > 0,
  });

  // Build pivot table data & session record map
  const isLab = sessionType === 'lab';
  const maxHoursPerSession = isLab ? 3 : 1;

  const pivotData = useMemo(() => {
    if (!students || !sessions || !records) return null;
    if (sessions.length === 0) return { rows: [], dates: [], recordMap: {} };

    // Build a map: sessionId -> { studentId -> { status, hours } }
    const recordMap = {};
    records.forEach((r) => {
      if (!recordMap[r.session_id]) recordMap[r.session_id] = {};
      const hrs =
        r.status === 'absent'
          ? 0
          : typeof r.hours === 'number'
          ? r.hours
          : maxHoursPerSession;
      recordMap[r.session_id][r.student_id] = {
        status: hrs > 0 ? 'present' : 'absent',
        hours: hrs,
      };
    });

    const dates = sessions.map((s) => s.session_date);
    const totalPossibleHours = sessions.length * maxHoursPerSession;

    const rows = students.map((student) => {
      let presentCount = 0;
      let attendedHours = 0;
      const cellValues = sessions.map((session) => {
        const rec = recordMap[session.id]?.[student.id];
        const hrs = rec ? rec.hours : 0;
        if (hrs > 0) presentCount++;
        attendedHours += hrs;
        return hrs;
      });

      const percentage =
        totalPossibleHours > 0 ? Math.round((attendedHours / totalPossibleHours) * 100) : 0;

      return {
        id: student.id,
        roll_number: student.roll_number,
        student_id: student.student_id,
        full_name: student.full_name,
        cellValues,
        presentCount,
        attendedHours,
        totalPossibleHours,
        percentage,
      };
    });

    return { rows, dates, recordMap };
  }, [students, sessions, records, maxHoursPerSession]);

  function handleExportMatrix() {
    if (!pivotData || pivotData.rows.length === 0) {
      toast.error('No data to export.');
      return;
    }

    const header = [
      'Roll Number',
      'Student ID',
      'Name',
      ...pivotData.dates.map((d) => formatDate(d)),
      isLab ? 'Attended Hrs' : 'Present',
      isLab ? 'Total Hrs' : 'Total',
      '%',
    ];

    const sheetData = [header];
    pivotData.rows.forEach((row) => {
      sheetData.push([
        row.roll_number,
        row.student_id,
        row.full_name,
        ...row.cellValues.map((hrs) =>
          isLab ? (hrs > 0 ? `${hrs}h` : 'A') : hrs > 0 ? 'P' : 'A'
        ),
        isLab ? row.attendedHours : row.presentCount,
        isLab ? row.totalPossibleHours : sessions.length,
        row.percentage,
      ]);
    });

    const ws = utils.aoa_to_sheet(sheetData);
    ws['!cols'] = [
      { wch: 12 },
      { wch: 14 },
      { wch: 25 },
      ...pivotData.dates.map(() => ({ wch: 10 })),
      { wch: 12 },
      { wch: 9 },
      { wch: 6 },
    ];

    const wb = utils.book_new();
    utils.book_append_sheet(wb, ws, 'Attendance');

    const typeLabel = isLab ? '_Lab' : '';
    const fileName = `${assignment.section.section_name}_${assignment.subject_name}${typeLabel}_${activeStartDate}_to_${activeEndDate}.xlsx`;

    writeFile(wb, fileName);
    toast.success('Date-wise matrix Excel downloaded!');
  }

  function handleExportRowLog() {
    if (!pivotData || pivotData.rows.length === 0 || !sessions?.length) {
      toast.error('No data to export.');
      return;
    }

    const typeLabel = isLab ? 'Lab' : 'Class';
    const sheetData = [SHEET_HEADERS];
    const exportedAt = new Date().toLocaleString('en-IN');

    sessions.forEach((session) => {
      const sessMap = pivotData.recordMap[session.id] || {};
      students.forEach((student) => {
        const rec = sessMap[student.id];
        const hrs = rec ? rec.hours : 0;
        sheetData.push([
          session.session_date,
          assignment.subject_name,
          assignment.section.section_name,
          assignment.section.year,
          String(assignment.section.semester),
          typeLabel,
          student.roll_number,
          student.student_id,
          student.full_name,
          hrs > 0 ? 'Present' : 'Absent',
          exportedAt,
          hrs,
        ]);
      });
    });

    const ws = utils.aoa_to_sheet(sheetData);
    ws['!cols'] = [
      { wch: 12 },
      { wch: 24 },
      { wch: 12 },
      { wch: 6 },
      { wch: 9 },
      { wch: 12 },
      { wch: 10 },
      { wch: 14 },
      { wch: 26 },
      { wch: 10 },
      { wch: 20 },
      { wch: 8 },
    ];

    const wb = utils.book_new();
    utils.book_append_sheet(wb, ws, 'Attendance Log');

    const fileName = `${assignment.section.section_name}_${assignment.subject_name}_RowLog_${activeStartDate}_to_${activeEndDate}.xlsx`;
    writeFile(wb, fileName);
    toast.success('Daily row-log Excel downloaded!');
  }

  async function handleSyncRangeToSheets() {
    if (!sessions?.length || !students?.length || !pivotData) {
      toast.error('No sessions to sync.');
      return;
    }

    setSyncingSheets(true);
    let syncedCount = 0;
    let lastUrl = '';
    let lastError = '';

    try {
      for (const session of sessions) {
        const sessMap = {};
        const sessHoursMap = {};
        students.forEach((st) => {
          const rec = pivotData.recordMap[session.id]?.[st.id];
          const hrs = rec ? rec.hours : 0;
          sessMap[st.id] = hrs > 0 ? 'present' : 'absent';
          sessHoursMap[st.id] = hrs;
        });

        const res = await syncAttendanceToGoogleSheets({
          userId: user?.id,
          googleAccessToken,
          onTokenExpired: clearGoogleToken,
          sessionMeta: {
            sessionDate: session.session_date,
            subjectName: assignment.subject_name,
            sectionName: assignment.section.section_name,
            year: assignment.section.year,
            semester: assignment.section.semester,
            sessionType: session.session_type,
          },
          students,
          attendanceMap: sessMap,
          hoursMap: sessHoursMap,
        });

        if (res.synced) {
          syncedCount++;
          if (res.spreadsheetUrl) lastUrl = res.spreadsheetUrl;
        } else {
          lastError = res.error || res.reason || 'Sync failed';
          break;
        }
      }

      if (syncedCount === sessions.length) {
        toast.success(`Synced all ${syncedCount} session(s) to Google Sheets!`);
        if (lastUrl) window.open(lastUrl, '_blank', 'noopener,noreferrer');
      } else {
        toast.error(lastError || 'Google Sheets sync interrupted.');
      }
    } finally {
      setSyncingSheets(false);
    }
  }

  function formatDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  }

  const isLoading =
    assignmentLoading ||
    studentsLoading ||
    firstDateLoading ||
    sessionsLoading ||
    recordsLoading;

  if (assignmentLoading) {
    return (
      <div className="page-container flex items-center justify-center" style={{ minHeight: '60vh' }}>
        <div className="spinner" />
      </div>
    );
  }

  if (!assignment) {
    return (
      <div className="page-container">
        <div className="glass-card p-6 text-center">
          <p style={{ color: 'var(--color-danger)' }}>Assignment not found.</p>
          <button onClick={() => navigate('/dashboard')} className="btn-primary mt-4">
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/dashboard')}
            className="p-2 rounded-xl cursor-pointer"
            style={{
              background: 'var(--color-bg-card)',
              border: '1px solid var(--color-border-default)',
              color: 'var(--color-text-secondary)',
            }}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold" style={{ color: 'var(--color-text-primary)' }}>
              Reports & Exports
            </h1>
            <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              {assignment.subject_name} • {assignment.section.section_name} •{' '}
              {YEAR_LABELS[assignment.section.year]}
            </p>
          </div>
        </div>

        {configuredSheetUrl && (
          <a
            href={configuredSheetUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary text-xs py-2 px-3 no-underline"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            Open Google Sheet
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {/* Filters */}
      <div className="glass-card p-4 mb-6 fade-in space-y-3">
        {/* Range mode selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3" style={{ borderBottom: '1px solid var(--color-border-default)' }}>
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
            <CalendarRange className="w-4 h-4 text-indigo-400" />
            <span>Date Range Mode:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl overflow-hidden" style={{ border: '1px solid var(--color-border-default)' }}>
              <button
                type="button"
                onClick={() => {
                  setRangeMode('since_start');
                  setStartDate(firstSessionDate || todayStr);
                  setEndDate(todayStr);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold cursor-pointer transition-all"
                style={{
                  background:
                    rangeMode === 'since_start'
                      ? 'linear-gradient(135deg, var(--color-accent-start), var(--color-accent-end))'
                      : 'transparent',
                  color: rangeMode === 'since_start' ? 'white' : 'var(--color-text-secondary)',
                  border: 'none',
                }}
              >
                All Since Class Started
                {firstSessionDate ? ` (${formatDate(firstSessionDate)} → Today)` : ''}
              </button>
              <button
                type="button"
                onClick={() => setRangeMode('custom')}
                className="px-3.5 py-1.5 text-xs font-semibold cursor-pointer transition-all"
                style={{
                  background:
                    rangeMode === 'custom'
                      ? 'linear-gradient(135deg, var(--color-accent-start), var(--color-accent-end))'
                      : 'transparent',
                  color: rangeMode === 'custom' ? 'white' : 'var(--color-text-secondary)',
                  border: 'none',
                }}
              >
                Custom Date Range
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[8rem]">
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
              From {rangeMode === 'since_start' && firstSessionDate ? '(First Class)' : ''}
            </label>
            <input
              type="date"
              value={activeStartDate}
              onChange={(e) => {
                setRangeMode('custom');
                setStartDate(e.target.value);
              }}
              className="input-field"
            />
          </div>
          <div className="flex-1 min-w-[8rem]">
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
              To {rangeMode === 'since_start' ? '(Today)' : ''}
            </label>
            <input
              type="date"
              value={activeEndDate}
              onChange={(e) => {
                setRangeMode('custom');
                setEndDate(e.target.value);
              }}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
              Type
            </label>
            <div className="flex rounded-xl overflow-hidden" style={{ border: '1px solid var(--color-border-default)' }}>
              {SESSION_TYPES.map((t) => (
                <button
                  key={t.value}
                  onClick={() => setSessionType(t.value)}
                  className="px-4 py-2 text-sm font-semibold cursor-pointer transition-all"
                  style={{
                    background:
                      sessionType === t.value
                        ? 'linear-gradient(135deg, var(--color-accent-start), var(--color-accent-end))'
                        : 'transparent',
                    color: sessionType === t.value ? 'white' : 'var(--color-text-secondary)',
                    border: 'none',
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleSyncRangeToSheets}
              className="btn-secondary text-sm py-2.5 px-3.5"
              disabled={syncingSheets || !pivotData || pivotData.rows.length === 0}
              title="Push selected sessions to Google Sheets"
            >
              <RefreshCw className={`w-4 h-4 text-emerald-400 ${syncingSheets ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{syncingSheets ? 'Syncing...' : 'Sync to Google Sheet'}</span>
            </button>
            <button
              onClick={handleExportRowLog}
              className="btn-secondary text-sm py-2.5 px-3.5"
              disabled={!pivotData || pivotData.rows.length === 0}
              title="Export date-wise daily row log (.xlsx)"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Row-Log .xlsx</span>
            </button>
            <button
              onClick={handleExportMatrix}
              className="btn-primary text-sm py-2.5 px-4"
              disabled={!pivotData || pivotData.rows.length === 0}
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Matrix .xlsx</span>
            </button>
          </div>
        </div>
      </div>

      {/* Results */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="spinner" />
        </div>
      ) : !pivotData || pivotData.dates.length === 0 ? (
        <div className="glass-card p-8 text-center fade-in">
          <div
            className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center"
            style={{ background: 'var(--color-accent-soft)' }}
          >
            <Table2 className="w-7 h-7" style={{ color: 'var(--color-accent-start)' }} />
          </div>
          <h3 className="text-lg font-bold mb-1" style={{ color: 'var(--color-text-primary)' }}>
            No sessions found
          </h3>
          <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            No attendance sessions found for the selected date range and type.
          </p>
        </div>
      ) : (
        <div className="glass-card overflow-hidden fade-in">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: 'rgba(30, 41, 59, 0.8)' }}>
                  <th
                    className="text-left py-3 px-3 font-semibold sticky left-0 z-10"
                    style={{
                      color: 'var(--color-text-secondary)',
                      background: 'rgba(30, 41, 59, 0.95)',
                      minWidth: '4rem',
                    }}
                  >
                    Roll
                  </th>
                  <th
                    className="text-left py-3 px-3 font-semibold"
                    style={{ color: 'var(--color-text-secondary)', minWidth: '8rem' }}
                  >
                    Student ID
                  </th>
                  <th
                    className="text-left py-3 px-3 font-semibold"
                    style={{ color: 'var(--color-text-secondary)', minWidth: '10rem' }}
                  >
                    Name
                  </th>
                  {pivotData.dates.map((date) => (
                    <th
                      key={date}
                      className="text-center py-3 px-2 font-semibold"
                      style={{ color: 'var(--color-text-secondary)', minWidth: '4rem' }}
                    >
                      {formatDate(date)}
                    </th>
                  ))}
                  <th
                    className="text-center py-3 px-3 font-semibold"
                    style={{ color: 'var(--color-accent-start)', minWidth: '3.5rem' }}
                  >
                    %
                  </th>
                </tr>
              </thead>
              <tbody>
                {pivotData.rows.map((row) => (
                  <tr key={row.id} style={{ borderBottom: '1px solid var(--color-border-default)' }}>
                    <td
                      className="py-2.5 px-3 font-mono font-medium sticky left-0 z-10"
                      style={{
                        color: 'var(--color-text-primary)',
                        background: 'var(--color-bg-secondary)',
                      }}
                    >
                      {row.roll_number}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                      {row.student_id}
                    </td>
                    <td className="py-2.5 px-3 truncate" style={{ color: 'var(--color-text-primary)' }}>
                      {row.full_name}
                    </td>
                    {row.cellValues.map((hrs, i) => (
                      <td key={i} className="text-center py-2.5 px-2">
                        <span
                          className="inline-block w-8 h-7 rounded-lg text-xs font-bold leading-7"
                          style={{
                            background:
                              hrs === 0
                                ? 'rgba(239, 68, 68, 0.1)'
                                : isLab && hrs === 2
                                ? 'rgba(99, 102, 241, 0.18)'
                                : isLab && hrs === 1
                                ? 'rgba(245, 158, 11, 0.18)'
                                : 'rgba(16, 185, 129, 0.15)',
                            color:
                              hrs === 0
                                ? 'var(--color-danger)'
                                : isLab && hrs === 2
                                ? '#a5b4fc'
                                : isLab && hrs === 1
                                ? 'var(--color-warning)'
                                : 'var(--color-success)',
                          }}
                        >
                          {isLab ? (hrs > 0 ? `${hrs}h` : 'A') : hrs > 0 ? 'P' : 'A'}
                        </span>
                      </td>
                    ))}
                    <td
                      className="text-center py-2.5 px-3 font-bold"
                      style={{
                        color:
                          row.percentage >= 75
                            ? 'var(--color-success)'
                            : row.percentage >= 50
                            ? 'var(--color-warning)'
                            : 'var(--color-danger)',
                      }}
                    >
                      {row.percentage}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Summary */}
          <div
            className="p-4 flex flex-wrap items-center justify-between gap-2 text-sm"
            style={{
              borderTop: '1px solid var(--color-border-default)',
              background: 'rgba(30, 41, 59, 0.5)',
            }}
          >
            <span style={{ color: 'var(--color-text-secondary)' }}>
              {pivotData.rows.length} students • {pivotData.dates.length} sessions
            </span>
            <div className="flex gap-2">
              <button onClick={handleExportRowLog} className="btn-secondary text-sm py-2">
                <Download className="w-4 h-4" />
                Row-Log .xlsx
              </button>
              <button onClick={handleExportMatrix} className="btn-primary text-sm py-2">
                <Download className="w-4 h-4" />
                Matrix .xlsx
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
