import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useFacultyAssignments,
  useAddAssignment,
  useDeleteAssignment,
  useTodayStatus,
} from '../hooks/useFacultyAssignments';
import { useAuth } from '../context/AuthContext';
import { getSheetsConfig } from '../lib/googleSheets';
import ClassCard from '../components/ClassCard';
import AssignmentPicker from '../components/AssignmentPicker';
import GoogleSheetsModal from '../components/GoogleSheetsModal';
import { Plus, X, BookOpen, Award, FileSpreadsheet, Layers } from 'lucide-react';
import toast from 'react-hot-toast';

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, googleAccessToken } = useAuth();
  const { data: assignments, isLoading, error } = useFacultyAssignments();
  const { data: todayStatus } = useTodayStatus(assignments);
  const addAssignment = useAddAssignment();
  const deleteAssignment = useDeleteAssignment();

  const [showPicker, setShowPicker] = useState(false);
  const [pickerSubject, setPickerSubject] = useState('');
  const [showSheetsModal, setShowSheetsModal] = useState(false);

  const sheetsConfig = getSheetsConfig(user?.id);
  const sheetsReady = Boolean(googleAccessToken || sheetsConfig.webhookUrl);

  // Group assignments by Subject so faculty sees Subject -> Classes/Sections hierarchy
  const groupedSubjects = useMemo(() => {
    if (!assignments || assignments.length === 0) return [];
    const groups = new Map();
    assignments.forEach((asg) => {
      const key = (asg.subject_name || 'Untitled Subject').trim();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(asg);
    });
    return Array.from(groups.entries()).map(([subjectName, items]) => ({
      subjectName,
      items: [...items].sort((a, b) =>
        (a.section?.section_name || '').localeCompare(b.section?.section_name || '', undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      ),
    }));
  }, [assignments]);

  const existingSubjects = useMemo(
    () => groupedSubjects.map((g) => g.subjectName),
    [groupedSubjects]
  );

  async function handleAdd(assignment) {
    try {
      await addAssignment.mutateAsync(assignment);
      toast.success(`Added ${assignment.subjectName} — ${assignment.sectionName}`);
    } catch (err) {
      if (err.code === '23505') {
        toast.error(`${assignment.subjectName} — ${assignment.sectionName} already exists.`);
      } else {
        toast.error('Failed to add assignment.');
        console.error(err);
      }
      throw err;
    }
  }

  async function handleDelete(assignmentId) {
    if (!confirm('Remove this class assignment?')) return;
    try {
      await deleteAssignment.mutateAsync(assignmentId);
      toast.success('Assignment removed.');
    } catch (err) {
      toast.error('Failed to remove assignment.');
      console.error(err);
    }
  }

  function openPickerForSubject(subject = '') {
    setPickerSubject(subject);
    setShowPicker(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (isLoading) {
    return (
      <div className="page-container flex items-center justify-center" style={{ minHeight: '60vh' }}>
        <div className="spinner" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-container">
        <div className="glass-card p-6 text-center">
          <p style={{ color: 'var(--color-danger)' }}>Failed to load assignments. Please refresh.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold" style={{ color: 'var(--color-text-primary)' }}>
            Dashboard
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
            {groupedSubjects.length} subject{groupedSubjects.length !== 1 ? 's' : ''} •{' '}
            {assignments?.length || 0} class{(assignments?.length || 0) !== 1 ? 'es' : ''} assigned
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowSheetsModal(true)}
            className="btn-secondary text-sm py-2.5 px-3.5 flex items-center gap-2"
            title="Configure Google Sheets Auto-Sync"
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: sheetsReady ? 'var(--color-success)' : 'var(--color-warning)' }}
            />
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span className="hidden sm:inline">Google Sheets Sync</span>
          </button>
          <button
            onClick={() => navigate('/roleplay-marks')}
            className="btn-secondary text-sm py-2.5 px-3.5 flex items-center gap-1.5"
            title="Evaluate Role-Play Marks"
          >
            <Award className="w-4 h-4 text-indigo-400" />
            <span className="hidden sm:inline">Role-Play Marks</span>
          </button>
          <button
            onClick={() => {
              if (showPicker) {
                setShowPicker(false);
                setPickerSubject('');
              } else {
                openPickerForSubject('');
              }
            }}
            className={showPicker ? 'btn-secondary' : 'btn-primary'}
          >
            {showPicker ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span className="hidden sm:inline">{showPicker ? 'Close' : 'Add Subject & Classes'}</span>
          </button>
        </div>
      </div>

      {/* Add subject & classes picker (expandable) */}
      {showPicker && (
        <div className="mb-6 fade-in">
          <AssignmentPicker
            onAdd={handleAdd}
            loading={addAssignment.isPending}
            initialSubject={pickerSubject}
            existingSubjects={existingSubjects}
          />
        </div>
      )}

      {/* Subject-grouped sections */}
      {groupedSubjects.length > 0 ? (
        <div className="space-y-8">
          {groupedSubjects.map((group) => (
            <section key={group.subjectName} className="space-y-3 fade-in">
              <div
                className="flex flex-wrap items-center justify-between gap-2 pb-2"
                style={{ borderBottom: '1px solid var(--color-border-default)' }}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: 'var(--color-accent-soft)' }}
                  >
                    <Layers className="w-4 h-4" style={{ color: 'var(--color-accent-start)' }} />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>
                      {group.subjectName}
                    </h2>
                    <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                      {group.items.length} section{group.items.length !== 1 ? 's' : ''} / class
                      {group.items.length !== 1 ? 'es' : ''}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => openPickerForSubject(group.subjectName)}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Section
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {group.items.map((assignment) => {
                  const statusKey = `${assignment.section?.id}_${assignment.subject_name}`;
                  return (
                    <ClassCard
                      key={assignment.id}
                      assignment={assignment}
                      isTodayDone={todayStatus?.[statusKey] ?? false}
                      onDelete={handleDelete}
                    />
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="glass-card p-12 text-center fade-in">
          <div
            className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center"
            style={{ background: 'var(--color-accent-soft)' }}
          >
            <BookOpen className="w-8 h-8" style={{ color: 'var(--color-accent-start)' }} />
          </div>
          <h3 className="text-lg font-bold mb-1" style={{ color: 'var(--color-text-primary)' }}>
            No subjects or classes yet
          </h3>
          <p className="text-sm mb-4" style={{ color: 'var(--color-text-secondary)' }}>
            Add your subject and the classes/sections you handle to start taking attendance.
          </p>
          <button onClick={() => openPickerForSubject('')} className="btn-primary">
            <Plus className="w-4 h-4" />
            Add Subject & Classes
          </button>
        </div>
      )}

      <GoogleSheetsModal isOpen={showSheetsModal} onClose={() => setShowSheetsModal(false)} />
    </div>
  );
}
