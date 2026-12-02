import { useState, useEffect } from 'react';
import { YEARS, SEMESTERS } from '../lib/constants';
import { Plus, X, BookOpen, Layers } from 'lucide-react';

function createEmptySection() {
  return {
    id: Date.now() + Math.random(),
    year: '',
    semester: '',
    sectionName: '',
  };
}

export default function AssignmentPicker({
  onAdd,
  loading,
  initialSubject = '',
  existingSubjects = [],
}) {
  const [subjectName, setSubjectName] = useState(initialSubject);
  const [sections, setSections] = useState([createEmptySection()]);

  useEffect(() => {
    if (initialSubject) {
      setSubjectName(initialSubject);
    }
  }, [initialSubject]);

  function updateSection(index, field, value) {
    setSections((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  }

  function addSectionRow() {
    setSections((prev) => [...prev, createEmptySection()]);
  }

  function removeSectionRow(index) {
    if (sections.length <= 1) return;
    setSections((prev) => prev.filter((_, i) => i !== index));
  }

  function isSectionValid(sec) {
    return sec.year && sec.semester && sec.sectionName.trim();
  }

  function canSubmit() {
    return subjectName.trim() && sections.every(isSectionValid) && !loading;
  }

  async function handleSubmit(e) {
    e?.preventDefault();
    if (!canSubmit()) return;

    const trimmedSubject = subjectName.trim();
    let savedAny = false;

    for (const sec of sections) {
      if (isSectionValid(sec)) {
        try {
          await onAdd({
            year: sec.year,
            semester: parseInt(sec.semester, 10),
            sectionName: sec.sectionName.trim().toUpperCase(),
            subjectName: trimmedSubject,
          });
          savedAny = true;
        } catch {
          // Error toast is handled by caller
        }
      }
    }

    if (savedAny) {
      if (!initialSubject) setSubjectName('');
      setSections([createEmptySection()]);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="glass-card p-5 space-y-5 fade-in">
      {/* Step 1: Subject */}
      <div>
        <label
          className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider mb-2"
          style={{ color: 'var(--color-accent-start)' }}
        >
          <BookOpen className="w-3.5 h-3.5" />
          1. Subject Name
        </label>
        <input
          type="text"
          value={subjectName}
          onChange={(e) => setSubjectName(e.target.value)}
          placeholder="e.g. Database Management Systems, Operating Systems"
          className="input-field"
          list="existing-subjects-list"
        />
        {existingSubjects.length > 0 && (
          <datalist id="existing-subjects-list">
            {existingSubjects.map((sub) => (
              <option key={sub} value={sub} />
            ))}
          </datalist>
        )}
      </div>

      {/* Step 2: Classes / Sections under this Subject */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label
            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            <Layers className="w-3.5 h-3.5" />
            2. Classes / Sections Handled Under This Subject
          </label>
          <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
            {sections.length} section{sections.length !== 1 ? 's' : ''}
          </span>
        </div>

        {sections.map((sec, index) => (
          <div
            key={sec.id}
            className="p-3.5 rounded-xl space-y-3 fade-in"
            style={{
              background: 'rgba(15, 23, 42, 0.5)',
              border: '1px solid var(--color-border-default)',
            }}
          >
            {sections.length > 1 && (
              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold" style={{ color: 'var(--color-text-muted)' }}>
                  SECTION {index + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removeSectionRow(index)}
                  className="p-1 rounded-lg cursor-pointer"
                  style={{ color: 'var(--color-text-muted)', background: 'transparent', border: 'none' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Year */}
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Year
                </label>
                <select
                  value={sec.year}
                  onChange={(e) => updateSection(index, 'year', e.target.value)}
                  className="input-field"
                >
                  <option value="">Select year</option>
                  {YEARS.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>

              {/* Semester */}
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Semester
                </label>
                <select
                  value={sec.semester}
                  onChange={(e) => updateSection(index, 'semester', e.target.value)}
                  className="input-field"
                >
                  <option value="">Select sem</option>
                  {SEMESTERS.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>

              {/* Section Name */}
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Class / Section Name
                </label>
                <input
                  type="text"
                  value={sec.sectionName}
                  onChange={(e) => updateSection(index, 'sectionName', e.target.value)}
                  placeholder="e.g. CSE 3, CSE 4"
                  className="input-field"
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={addSectionRow}
          className="btn-secondary flex-1 text-sm"
        >
          <Plus className="w-4 h-4" />
          Add Another Section
        </button>

        <button
          type="submit"
          disabled={!canSubmit()}
          className="btn-primary flex-1 text-sm"
        >
          {loading ? (
            <div className="spinner" style={{ width: '1.25rem', height: '1.25rem', borderWidth: '2px' }} />
          ) : (
            `Save ${sections.length === 1 ? 'Class Under Subject' : `${sections.length} Classes Under Subject`}`
          )}
        </button>
      </div>
    </form>
  );
}
