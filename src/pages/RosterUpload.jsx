import { useState, useRef, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { useStudents } from '../hooks/useStudents';
import { MAX_SECTION_ROLLS } from '../lib/constants';
import { read, utils, writeFile } from 'xlsx';
import {
  ArrowLeft,
  Upload,
  FileSpreadsheet,
  Check,
  AlertTriangle,
  Trash2,
  Download,
  UserPlus,
  Search,
} from 'lucide-react';
import toast from 'react-hot-toast';

const ROLL_KEYS = ['roll_number', 'roll_no', 'roll', 'rollnumber', 'rollno', 'rno'];
const ID_KEYS = ['student_id', 'id_number', 'id', 'reg_no', 'regd_no', 'university_id'];
const NAME_KEYS = ['full_name', 'student_name', 'name'];

function pickField(normalizedRow, candidates) {
  for (const key of candidates) {
    if (key in normalizedRow && normalizedRow[key] !== '') {
      return normalizedRow[key];
    }
  }
  return '';
}

export default function RosterUpload() {
  const { sectionId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef(null);

  const [parsedRows, setParsedRows] = useState(null);
  const [parseError, setParseError] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Manual add state
  const [manualRoll, setManualRoll] = useState('');
  const [manualId, setManualId] = useState('');
  const [manualName, setManualName] = useState('');
  const [addingManual, setAddingManual] = useState(false);

  // Get section info
  const { data: section } = useQuery({
    queryKey: ['section', sectionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sections')
        .select('*')
        .eq('id', sectionId)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!sectionId,
  });

  // Get existing students for this section
  const { data: existingStudents } = useStudents(sectionId);

  const existingRollSet = useMemo(() => {
    return new Set((existingStudents || []).map((s) => String(s.roll_number).trim()));
  }, [existingStudents]);

  const previewCounts = useMemo(() => {
    if (!parsedRows) return { added: 0, updated: 0 };
    let added = 0;
    let updated = 0;
    parsedRows.forEach((r) => {
      if (existingRollSet.has(String(r.roll_number).trim())) {
        updated++;
      } else {
        added++;
      }
    });
    return { added, updated };
  }, [parsedRows, existingRollSet]);

  const filteredExisting = useMemo(() => {
    if (!existingStudents) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return existingStudents;
    return existingStudents.filter(
      (s) =>
        (s.roll_number || '').toLowerCase().includes(q) ||
        (s.student_id || '').toLowerCase().includes(q) ||
        (s.full_name || '').toLowerCase().includes(q)
    );
  }, [existingStudents, searchQuery]);

  function getSampleWorksheet() {
    const sampleRows = [
      ['roll_number', 'student_id', 'full_name'],
      ['1', 'N210001', 'A. Sai Kumar'],
      ['2', 'N210002', 'B. Bhavani'],
      ['3', 'N210003', 'C. Charan Teja'],
    ];
    const ws = utils.aoa_to_sheet(sampleRows);
    ws['!cols'] = [{ wch: 14 }, { wch: 16 }, { wch: 28 }];
    return ws;
  }

  function handleDownloadExcelTemplate() {
    const ws = getSampleWorksheet();
    const wb = utils.book_new();
    utils.book_append_sheet(wb, ws, 'RosterTemplate');
    writeFile(wb, `Roster_Template_${section?.section_name || 'Section'}.xlsx`);
    toast.success('Sample Excel template downloaded!');
  }

  function handleDownloadCsvTemplate() {
    const ws = getSampleWorksheet();
    const csv = utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Roster_Template_${section?.section_name || 'Section'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success('Sample CSV template downloaded!');
  }

  function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setParseError(null);

    const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        let wb;
        if (isCsv) {
          const text = String(evt.target.result || '').replace(/^\uFEFF/, '');
          wb = read(text, { type: 'string', raw: false });
        } else {
          wb = read(evt.target.result, { type: 'array' });
        }

        const ws = wb.Sheets[wb.SheetNames[0]];
        const json = utils.sheet_to_json(ws, { defval: '' });

        if (json.length === 0) {
          setParseError('The file is empty.');
          setParsedRows(null);
          return;
        }

        // Normalize column names (case-insensitive, spaces -> underscores)
        const normalized = json.map((row) => {
          const obj = {};
          Object.keys(row).forEach((key) => {
            obj[key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')] =
              String(row[key]).trim();
          });
          return obj;
        });

        // Validate columns exist in header keys
        const headerKeys = Object.keys(normalized[0]);
        const hasRoll = ROLL_KEYS.some((k) => headerKeys.includes(k));
        const hasId = ID_KEYS.some((k) => headerKeys.includes(k));
        const hasName = NAME_KEYS.some((k) => headerKeys.includes(k));

        const missingCols = [];
        if (!hasRoll) missingCols.push('roll_number');
        if (!hasId) missingCols.push('student_id');
        if (!hasName) missingCols.push('full_name');

        if (missingCols.length > 0) {
          setParseError(
            `Missing columns: ${missingCols.join(', ')}. Expected headers like: roll_number, student_id, full_name`
          );
          setParsedRows(null);
          return;
        }

        const mapped = normalized
          .map((r) => ({
            roll_number: pickField(r, ROLL_KEYS),
            student_id: pickField(r, ID_KEYS),
            full_name: pickField(r, NAME_KEYS),
          }))
          .filter((r) => r.roll_number && r.student_id && r.full_name);

        if (mapped.length === 0) {
          setParseError('No valid rows found (all rows missing required fields).');
          setParsedRows(null);
          return;
        }

        // Check for duplicate roll numbers inside the uploaded file
        const rollSet = new Set();
        const dupes = [];
        mapped.forEach((r) => {
          if (rollSet.has(r.roll_number)) dupes.push(r.roll_number);
          rollSet.add(r.roll_number);
        });

        if (dupes.length > 0) {
          setParseError(`Duplicate roll numbers found: ${dupes.join(', ')}`);
          setParsedRows(null);
          return;
        }

        setParsedRows(mapped);
      } catch (err) {
        setParseError("Failed to parse the file. Make sure it's a valid .xlsx, .xls, or .csv file.");
        setParsedRows(null);
        console.error(err);
      }
    };

    if (isCsv) {
      reader.readAsText(file, 'UTF-8');
    } else {
      reader.readAsArrayBuffer(file);
    }
  }

  async function handleUpload() {
    if (!parsedRows || parsedRows.length === 0) return;

    setUploading(true);
    try {
      const records = parsedRows.map((r) => ({
        section_id: sectionId,
        roll_number: r.roll_number,
        student_id: r.student_id,
        full_name: r.full_name,
      }));

      const { error } = await supabase
        .from('students')
        .upsert(records, { onConflict: 'section_id,roll_number' });

      if (error) throw error;

      toast.success(
        `Roster saved! ${previewCounts.added} added, ${previewCounts.updated} updated.`
      );
      queryClient.invalidateQueries({ queryKey: ['students', sectionId] });
      setParsedRows(null);
      setFileName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      toast.error(err.message || 'Upload failed. Ensure you are assigned to this section.');
      console.error(err);
    } finally {
      setUploading(false);
    }
  }

  async function handleManualAdd(e) {
    e.preventDefault();
    if (!manualRoll.trim() || !manualId.trim() || !manualName.trim()) {
      toast.error('Please enter Roll Number, Student ID, and Full Name.');
      return;
    }
    setAddingManual(true);
    try {
      const { error } = await supabase
        .from('students')
        .upsert(
          {
            section_id: sectionId,
            roll_number: manualRoll.trim(),
            student_id: manualId.trim().toUpperCase(),
            full_name: manualName.trim(),
          },
          { onConflict: 'section_id,roll_number' }
        );

      if (error) throw error;
      toast.success(`Saved Roll ${manualRoll.trim()} (${manualName.trim()})`);
      queryClient.invalidateQueries({ queryKey: ['students', sectionId] });
      setManualRoll('');
      setManualId('');
      setManualName('');
    } catch (err) {
      toast.error(err.message || 'Failed to add student.');
      console.error(err);
    } finally {
      setAddingManual(false);
    }
  }

  async function handleDeleteStudent(student) {
    if (!confirm(`Remove Roll ${student.roll_number} — ${student.full_name} from this section?`)) return;
    try {
      const { error } = await supabase.from('students').delete().eq('id', student.id);
      if (error) throw error;
      toast.success(`Removed Roll ${student.roll_number}`);
      queryClient.invalidateQueries({ queryKey: ['students', sectionId] });
    } catch (err) {
      toast.error(err.message || 'Failed to delete student.');
      console.error(err);
    }
  }

  function handleClear() {
    setParsedRows(null);
    setParseError(null);
    setFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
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
              Section Student Roster
            </h1>
            {section && (
              <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                {section.section_name} • {section.year} • Sem {section.semester}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={handleDownloadCsvTemplate} className="btn-secondary text-xs py-2 px-3.5">
            <Download className="w-4 h-4" />
            Sample CSV Template
          </button>
          <button onClick={handleDownloadExcelTemplate} className="btn-secondary text-xs py-2 px-3.5">
            <Download className="w-4 h-4" />
            Sample Excel Template
          </button>
        </div>
      </div>

      {/* Excel / CSV Upload area */}
      <div className="glass-card p-6 mb-6 fade-in">
        <div className="flex flex-col items-center">
          <div
            className="w-16 h-16 rounded-2xl mb-4 flex items-center justify-center"
            style={{ background: 'var(--color-accent-soft)' }}
          >
            <FileSpreadsheet className="w-8 h-8" style={{ color: 'var(--color-accent-start)' }} />
          </div>

          <h3 className="text-lg font-bold mb-1" style={{ color: 'var(--color-text-primary)' }}>
            {fileName || 'Add or Update Student Roster (Excel / CSV)'}
          </h3>
          <p className="text-sm mb-4 text-center" style={{ color: 'var(--color-text-secondary)' }}>
            Upload a <code>.csv</code>, <code>.xlsx</code>, or <code>.xls</code> file (up to {MAX_SECTION_ROLLS}{' '}
            roll numbers) with columns: <strong>roll_number</strong>, <strong>student_id</strong>,{' '}
            <strong>full_name</strong>. Matching roll numbers update existing students automatically.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,text/csv"
            onChange={handleFileSelect}
            className="hidden"
            id="roster-file"
          />
          <label htmlFor="roster-file" className="btn-primary cursor-pointer">
            <Upload className="w-4 h-4" />
            Choose Excel / CSV File
          </label>
        </div>
      </div>

      {/* Parse error */}
      {parseError && (
        <div
          className="glass-card p-4 mb-6 flex items-start gap-3 fade-in"
          style={{ borderColor: 'rgba(239, 68, 68, 0.3)' }}
        >
          <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: 'var(--color-danger)' }} />
          <p className="text-sm" style={{ color: 'var(--color-danger)' }}>
            {parseError}
          </p>
        </div>
      )}

      {/* Upload Preview */}
      {parsedRows && parsedRows.length > 0 && (
        <div className="glass-card p-4 mb-6 fade-in">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="font-bold" style={{ color: 'var(--color-text-primary)' }}>
                Preview ({parsedRows.length} students — {previewCounts.added} new, {previewCounts.updated}{' '}
                update{previewCounts.updated !== 1 ? 's' : ''})
              </h3>
              {parsedRows.length > MAX_SECTION_ROLLS && (
                <p className="text-xs text-amber-400 mt-0.5">
                  Note: Standard seat grid displays up to {MAX_SECTION_ROLLS} roll numbers per class; all{' '}
                  {parsedRows.length} rows will be saved.
                </p>
              )}
            </div>
            <button onClick={handleClear} className="btn-secondary text-xs py-1.5 px-3">
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>

          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border-default)' }}>
                  <th className="text-left py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Roll No
                  </th>
                  <th className="text-left py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Student ID
                  </th>
                  <th className="text-left py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Name
                  </th>
                  <th className="text-right py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {parsedRows.map((row, i) => {
                  const isUpdate = existingRollSet.has(String(row.roll_number).trim());
                  return (
                    <tr key={i} style={{ borderBottom: '1px solid var(--color-border-default)' }}>
                      <td className="py-2 px-3 font-mono" style={{ color: 'var(--color-text-primary)' }}>
                        {row.roll_number}
                      </td>
                      <td className="py-2 px-3 font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                        {row.student_id}
                      </td>
                      <td className="py-2 px-3" style={{ color: 'var(--color-text-primary)' }}>
                        {row.full_name}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <span className={`badge ${isUpdate ? 'badge-warning' : 'badge-success'}`}>
                          {isUpdate ? 'Update' : 'New'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <button onClick={handleUpload} disabled={uploading} className="btn-primary w-full mt-4">
            {uploading ? (
              <div className="spinner" style={{ width: '1.25rem', height: '1.25rem', borderWidth: '2px' }} />
            ) : (
              <>
                <Check className="w-4 h-4" />
                Save / Update {parsedRows.length} Students
              </>
            )}
          </button>
        </div>
      )}

      {/* Manual Add Single Student */}
      <form onSubmit={handleManualAdd} className="glass-card p-4 mb-6 fade-in">
        <div className="flex items-center gap-2 mb-3">
          <UserPlus className="w-4 h-4 text-indigo-400" />
          <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>
            Add or Update Individual Student
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            value={manualRoll}
            onChange={(e) => setManualRoll(e.target.value)}
            placeholder="Roll No (1–60)"
            className="input-field text-sm"
          />
          <input
            type="text"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="Student ID (e.g. N210001)"
            className="input-field text-sm"
          />
          <input
            type="text"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder="Full Name"
            className="input-field text-sm"
          />
          <button type="submit" disabled={addingManual} className="btn-secondary text-sm py-2">
            <UserPlus className="w-4 h-4" />
            {addingManual ? 'Saving...' : 'Save Student'}
          </button>
        </div>
      </form>

      {/* Existing students */}
      {existingStudents && existingStudents.length > 0 && (
        <div className="glass-card p-4 fade-in">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="font-bold" style={{ color: 'var(--color-text-primary)' }}>
                Current Roster ({existingStudents.length} / {MAX_SECTION_ROLLS} seats)
              </h3>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search roll, ID, or name..."
                className="input-field text-xs pl-9 py-2"
              />
            </div>
          </div>

          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border-default)' }}>
                  <th className="text-left py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Roll No
                  </th>
                  <th className="text-left py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Student ID
                  </th>
                  <th className="text-left py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Name
                  </th>
                  <th className="text-right py-2 px-3 font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredExisting.map((s) => (
                  <tr key={s.id} style={{ borderBottom: '1px solid var(--color-border-default)' }}>
                    <td className="py-2 px-3 font-mono font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                      {s.roll_number}
                    </td>
                    <td className="py-2 px-3 font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                      {s.student_id}
                    </td>
                    <td className="py-2 px-3" style={{ color: 'var(--color-text-primary)' }}>
                      {s.full_name}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteStudent(s)}
                        className="p-1.5 rounded-lg cursor-pointer hover:bg-red-500/10"
                        style={{ color: 'var(--color-danger)', background: 'transparent', border: 'none' }}
                        title="Remove student"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
