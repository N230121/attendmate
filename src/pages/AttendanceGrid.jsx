import { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { useStudents } from '../hooks/useStudents';
import { useAttendanceSession } from '../hooks/useAttendanceSession';
import { useAuth } from '../context/AuthContext';
import {
  SESSION_TYPES,
  YEAR_LABELS,
  LAB_HOUR_OPTIONS,
  DEFAULT_LAB_HOURS,
  getLocalDateISO,
} from '../lib/constants';
import { syncAttendanceToGoogleSheets } from '../lib/googleSheets';
import SeatTile from '../components/SeatTile';
import GoogleSheetsModal from '../components/GoogleSheetsModal';
import {
  ArrowLeft,
  Save,
  CheckSquare,
  RotateCcw,
  Users,
  Calendar,
  Search,
  LayoutGrid,
  List,
  FileSpreadsheet,
  ExternalLink,
  AlertTriangle,
  RefreshCw,
  Clock,
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function AttendanceGrid() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const { user, googleAccessToken, clearGoogleToken, reconnectGoogleSheets } = useAuth();

  const [sessionDate, setSessionDate] = useState(() => getLocalDateISO());
  const [sessionType, setSessionType] = useState('class');
  // studentId -> numeric hours: 0 (absent), 1 (class present), or 1|2|3 (lab present)
  const [hoursMap, setHoursMap] = useState({});
  const [activeLabStudentId, setActiveLabStudentId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
  const [syncResult, setSyncResult] = useState(null);
  const [showSheetsModal, setShowSheetsModal] = useState(false);
  const [migrationWarn, setMigrationWarn] = useState(false);

  const isLab = sessionType === 'lab';

  // Fetch the assignment details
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

  // Fetch students for this section
  const { data: students, isLoading: studentsLoading } = useStudents(sectionId);

  // Fetch existing session for this date/type
  const {
    existingRecords,
    hoursColumnMissing,
    isLoading: sessionLoading,
    saveAttendance,
    isSaving,
  } = useAttendanceSession({
    sectionId,
    subjectName: assignment?.subject_name,
    sessionDate,
    sessionType,
  });

  // Initialize hours map from students (all 0 / absent by default)
  useEffect(() => {
    if (!students || students.length === 0) return;

    const map = {};
    students.forEach((s) => {
      map[s.id] = 0;
    });

    // Overlay any existing records
    if (existingRecords && existingRecords.length > 0) {
      existingRecords.forEach((rec) => {
        if (Object.prototype.hasOwnProperty.call(map, rec.student_id)) {
          if (rec.status === 'absent') {
            map[rec.student_id] = 0;
          } else if (typeof rec.hours === 'number') {
            map[rec.student_id] = rec.hours;
          } else {
            map[rec.student_id] = isLab ? DEFAULT_LAB_HOURS : 1;
          }
        }
      });
    }

    setHoursMap(map);
  }, [students, existingRecords, isLab]);

  // Clear stale sync/picker state when session switches
  useEffect(() => {
    setSyncResult(null);
    setActiveLabStudentId(null);
  }, [sessionDate, sessionType, assignmentId]);

  useEffect(() => {
    if (hoursColumnMissing && isLab) {
      setMigrationWarn(true);
    }
  }, [hoursColumnMissing, isLab]);

  // Close mobile lab picker when tapping outside any lab seat tile
  useEffect(() => {
    if (!activeLabStudentId) return;
    function handleOutsidePointerDown(e) {
      if (e.target.closest?.('[data-lab-seat="true"]')) return;
      setActiveLabStudentId(null);
    }
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => window.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [activeLabStudentId]);

  const toggleClassStudent = useCallback((studentId) => {
    setHoursMap((prev) => ({
      ...prev,
      [studentId]: (prev[studentId] || 0) > 0 ? 0 : 1,
    }));
  }, []);

  const setStudentHours = useCallback((studentId, hrs) => {
    setHoursMap((prev) => ({
      ...prev,
      [studentId]: hrs,
    }));
  }, []);

  const markAllPresent = useCallback(() => {
    const defaultHrs = isLab ? DEFAULT_LAB_HOURS : 1;
    setHoursMap((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((key) => {
        next[key] = defaultHrs;
      });
      return next;
    });
    setActiveLabStudentId(null);
  }, [isLab]);

  const resetAll = useCallback(() => {
    setHoursMap((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((key) => {
        next[key] = 0;
      });
      return next;
    });
    setActiveLabStudentId(null);
  }, []);

  const filteredStudents = useMemo(() => {
    if (!students) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        (s.roll_number || '').toLowerCase().includes(q) ||
        (s.student_id || '').toLowerCase().includes(q) ||
        (s.full_name || '').toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const stats = useMemo(() => {
    const values = Object.values(hoursMap);
    const presentCount = values.filter((h) => h > 0).length;
    const h3 = values.filter((h) => h === 3).length;
    const h2 = values.filter((h) => h === 2).length;
    const h1 = values.filter((h) => h === 1).length;
    const totalHours = values.reduce((sum, h) => sum + (Number(h) || 0), 0);
    return { presentCount, h3, h2, h1, totalHours };
  }, [hoursMap]);

  const totalCount = students?.length || 0;

  async function handleSubmit() {
    try {
      const saveRes = await saveAttendance({ hoursMap });
      if (saveRes?.hoursColumnMissing && isLab) {
        setMigrationWarn(true);
      } else {
        setMigrationWarn(false);
      }

      const attendanceStatusMap = {};
      Object.entries(hoursMap).forEach(([id, hrs]) => {
        attendanceStatusMap[id] = hrs > 0 ? 'present' : 'absent';
      });

      const result = await syncAttendanceToGoogleSheets({
        userId: user?.id,
        googleAccessToken,
        onTokenExpired: clearGoogleToken,
        sessionMeta: {
          sessionDate,
          subjectName: assignment.subject_name,
          sectionName: assignment.section.section_name,
          year: assignment.section.year,
          semester: assignment.section.semester,
          sessionType,
        },
        students,
        attendanceMap: attendanceStatusMap,
        hoursMap,
      });

      setSyncResult(result);

      if (result.synced) {
        toast.success(
          `Saved ${stats.presentCount}/${totalCount} & synced to Google Sheets (${
            result.method === 'oauth' ? 'Sheets API' : 'Webhook'
          })!`
        );
      } else if (result.skipped) {
        toast.success(`Attendance saved! ${stats.presentCount}/${totalCount} present.`);
      } else {
        toast.success(
          `Saved to database (${stats.presentCount}/${totalCount}). Google Sheets sync needs attention.`
        );
      }
    } catch (err) {
      toast.error('Failed to save attendance. Please try again.');
      console.error(err);
    }
  }

  const isLoading = assignmentLoading || studentsLoading || sessionLoading;

  if (isLoading) {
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
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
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
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold truncate" style={{ color: 'var(--color-text-primary)' }}>
              {assignment.subject_name}
            </h1>
            <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              {assignment.section.section_name} • {YEAR_LABELS[assignment.section.year]} • Sem{' '}
              {assignment.section.semester}
            </p>
          </div>
        </div>

        <button
          onClick={() => setShowSheetsModal(true)}
          className="btn-secondary text-xs py-2 px-3"
          title="Configure Google Sheets Sync"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
          Sheets Settings
        </button>
      </div>

      {/* Controls row */}
      <div className="glass-card p-4 mb-4 fade-in space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Date picker */}
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--color-text-muted)' }} />
            <input
              type="date"
              value={sessionDate}
              onChange={(e) => setSessionDate(e.target.value)}
              className="input-field"
              style={{ width: 'auto', minWidth: '9.5rem' }}
            />
          </div>

          {/* Session type toggle */}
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

          {/* View toggle */}
          <div className="flex rounded-xl overflow-hidden" style={{ border: '1px solid var(--color-border-default)' }}>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className="px-3 py-2 text-xs font-semibold cursor-pointer flex items-center gap-1"
              style={{
                background: viewMode === 'grid' ? 'var(--color-accent-soft)' : 'transparent',
                color: viewMode === 'grid' ? 'var(--color-accent-start)' : 'var(--color-text-secondary)',
                border: 'none',
              }}
              title="Ticket-booking Seat Grid"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Seats
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className="px-3 py-2 text-xs font-semibold cursor-pointer flex items-center gap-1"
              style={{
                background: viewMode === 'list' ? 'var(--color-accent-soft)' : 'transparent',
                color: viewMode === 'list' ? 'var(--color-accent-start)' : 'var(--color-text-secondary)',
                border: 'none',
              }}
              title="Mapped Roster List"
            >
              <List className="w-3.5 h-3.5" />
              List
            </button>
          </div>

          <div className="flex-1" />

          {/* Quick actions */}
          <div className="flex gap-2">
            <button onClick={markAllPresent} className="btn-secondary text-xs py-2 px-3">
              <CheckSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isLab ? 'All Present (3h)' : 'All Present'}</span>
            </button>
            <button onClick={resetAll} className="btn-secondary text-xs py-2 px-3">
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        </div>

        {/* Search + Legend */}
        {totalCount > 0 && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 pt-2"
            style={{ borderTop: '1px solid var(--color-border-default)' }}
          >
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by roll no, student ID, or name..."
                className="input-field text-xs pl-9 py-2"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-500/30 border border-emerald-500 inline-block" />
                Present ({stats.presentCount})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-600/50 border border-slate-500/50 inline-block" />
                Absent ({totalCount - stats.presentCount})
              </span>
              {isLab && (
                <span className="flex items-center gap-1 text-indigo-300 font-medium">
                  <Clock className="w-3.5 h-3.5" />
                  Hover (laptop) or tap (mobile) a roll to pick 1 / 2 / 3 hrs
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Counter */}
      <div className="glass-card p-4 mb-4 flex flex-wrap items-center justify-between gap-2 fade-in" style={{ animationDelay: '0.05s' }}>
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5" style={{ color: 'var(--color-accent-start)' }} />
          <span className="font-bold text-lg" style={{ color: 'var(--color-text-primary)' }}>
            Present:
            <span className="text-gradient ml-1.5">{stats.presentCount}</span>
            <span style={{ color: 'var(--color-text-muted)' }}> / {totalCount}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
          {isLab && (
            <span className="text-xs px-2.5 py-1 rounded-lg bg-slate-800/80 border border-slate-700/60">
              3h: <strong className="text-emerald-400">{stats.h3}</strong> • 2h:{' '}
              <strong className="text-indigo-300">{stats.h2}</strong> • 1h:{' '}
              <strong className="text-amber-300">{stats.h1}</strong>
            </span>
          )}
          <span>{totalCount > 0 ? Math.round((stats.presentCount / totalCount) * 100) : 0}%</span>
        </div>
      </div>

      {/* DB migration reminder if `hours` column not yet added in Supabase */}
      {migrationWarn && isLab && (
        <div
          className="glass-card p-3.5 mb-4 flex items-start gap-2.5 text-xs fade-in"
          style={{ borderColor: 'rgba(245, 158, 11, 0.4)' }}
        >
          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-amber-200 space-y-1">
            <p className="font-semibold">
              Add the <code>hours</code> column in Supabase SQL Editor to store 1/2/3 lab hours in the database:
            </p>
            <code className="block bg-slate-950/80 px-2.5 py-1.5 rounded text-[11px] text-slate-200">
              alter table attendance_records add column if not exists hours int not null default 1 check (hours in (0, 1, 2, 3));
            </code>
          </div>
        </div>
      )}

      {/* Google Sheets sync banner */}
      {syncResult && (
        <div
          className="glass-card p-3.5 mb-4 flex flex-wrap items-center justify-between gap-3 fade-in"
          style={{
            borderColor: syncResult.synced
              ? 'rgba(16, 185, 129, 0.35)'
              : 'rgba(245, 158, 11, 0.35)',
          }}
        >
          <div className="flex items-center gap-2.5 text-xs">
            {syncResult.synced ? (
              <>
                <FileSpreadsheet className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span className="text-emerald-300 font-medium">
                  Uploaded {syncResult.rowsSynced} date-wise rows to Google Sheets (
                  {syncResult.method === 'oauth' ? 'Sheets API' : 'Apps Script Webhook'}).
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span className="text-amber-300">
                  Attendance saved in database, but Google Sheets sync failed: {syncResult.error || syncResult.reason}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {syncResult.spreadsheetUrl && (
              <a
                href={syncResult.spreadsheetUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary text-xs py-1.5 px-3 no-underline"
              >
                Open Google Sheet
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {!syncResult.synced && syncResult.tokenExpired && (
              <button
                type="button"
                onClick={() => reconnectGoogleSheets()}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reconnect Google
              </button>
            )}
          </div>
        </div>
      )}

      {/* Seat grid or List */}
      {totalCount === 0 ? (
        <div className="glass-card p-8 text-center fade-in">
          <p className="text-lg font-bold mb-2" style={{ color: 'var(--color-text-primary)' }}>
            No students found in {assignment.section.section_name}
          </p>
          <p className="text-sm mb-4" style={{ color: 'var(--color-text-secondary)' }}>
            Upload the student Excel / CSV roster (Roll No, Student ID, Name) for this section first.
          </p>
          <button onClick={() => navigate(`/roster/${sectionId}`)} className="btn-primary">
            Upload Roster
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="space-y-3 mb-6 fade-in">
          {/* Classroom podium indicator (ticket-booking style) */}
          <div className="text-center">
            <div
              className="mx-auto max-w-lg py-1.5 px-4 rounded-b-xl text-[11px] font-bold uppercase tracking-widest"
              style={{
                background:
                  'linear-gradient(90deg, rgba(99,102,241,0.12), rgba(168,85,247,0.2), rgba(99,102,241,0.12))',
                border: '1px solid rgba(99, 102, 241, 0.25)',
                color: 'var(--color-text-secondary)',
              }}
            >
              {isLab
                ? 'Lab Session • Hover (Laptop) or Tap (Mobile) Roll to Select 1 / 2 / 3 Hours'
                : 'Classroom Front / Faculty Podium • Tap Seats to Mark Present'}
            </div>
          </div>

          <div
            className="grid gap-3 px-2"
            style={{
              gridTemplateColumns: 'repeat(auto-fill, minmax(4.75rem, 1fr))',
            }}
          >
            {filteredStudents.map((student) => (
              <SeatTile
                key={student.id}
                rollNumber={student.roll_number}
                studentId={student.student_id}
                studentName={student.full_name}
                sessionType={sessionType}
                hours={hoursMap[student.id] || 0}
                isPickerOpen={activeLabStudentId === student.id}
                onOpenPicker={() => setActiveLabStudentId(student.id)}
                onClosePicker={() => setActiveLabStudentId(null)}
                onToggleClass={() => toggleClassStudent(student.id)}
                onSelectHours={(hrs) => setStudentHours(student.id, hrs)}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="glass-card overflow-hidden mb-6 fade-in">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: 'rgba(30, 41, 59, 0.8)' }}>
                  <th className="text-left py-2.5 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Roll No
                  </th>
                  <th className="text-left py-2.5 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Student ID
                  </th>
                  <th className="text-left py-2.5 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Name
                  </th>
                  <th className="text-right py-2.5 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    {isLab ? 'Hours (0–3)' : 'Status'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map((student) => {
                  const hrs = hoursMap[student.id] || 0;
                  const isPresent = hrs > 0;
                  return (
                    <tr
                      key={student.id}
                      onClick={() => !isLab && toggleClassStudent(student.id)}
                      className={`${!isLab ? 'cursor-pointer' : ''} hover:bg-slate-800/40 transition-colors`}
                      style={{ borderBottom: '1px solid var(--color-border-default)' }}
                    >
                      <td className="py-2.5 px-3 font-mono font-bold" style={{ color: 'var(--color-text-primary)' }}>
                        {student.roll_number}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                        {student.student_id}
                      </td>
                      <td className="py-2.5 px-3" style={{ color: 'var(--color-text-primary)' }}>
                        {student.full_name}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {isLab ? (
                          <div className="inline-flex items-center gap-1">
                            {[0, ...LAB_HOUR_OPTIONS].map((optionHrs) => {
                              const active = hrs === optionHrs;
                              return (
                                <button
                                  key={optionHrs}
                                  type="button"
                                  onClick={() => setStudentHours(student.id, optionHrs)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer border-none transition-all"
                                  style={{
                                    background: active
                                      ? optionHrs === 0
                                        ? 'rgba(239, 68, 68, 0.25)'
                                        : 'linear-gradient(135deg, var(--color-accent-start), var(--color-accent-end))'
                                      : 'rgba(51, 65, 85, 0.5)',
                                    color: active
                                      ? optionHrs === 0
                                        ? '#fca5a5'
                                        : '#ffffff'
                                      : 'var(--color-text-secondary)',
                                  }}
                                >
                                  {optionHrs === 0 ? 'Abs' : `${optionHrs}h`}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <span className={`badge ${isPresent ? 'badge-success' : 'badge-warning'}`}>
                            {isPresent ? 'Present' : 'Absent'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Submit button */}
      {totalCount > 0 && (
        <div className="sticky bottom-4 z-10">
          <button
            onClick={handleSubmit}
            disabled={isSaving}
            className="btn-primary w-full py-4 text-base"
            style={{
              boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.4)',
            }}
          >
            {isSaving ? (
              <div className="spinner" style={{ width: '1.25rem', height: '1.25rem', borderWidth: '2px' }} />
            ) : (
              <>
                <Save className="w-5 h-5" />
                Submit Attendance & Sync Sheet ({stats.presentCount}/{totalCount}
                {isLab ? ` • ${stats.totalHours} hrs` : ''})
              </>
            )}
          </button>
        </div>
      )}

      <GoogleSheetsModal isOpen={showSheetsModal} onClose={() => setShowSheetsModal(false)} />
    </div>
  );
}
