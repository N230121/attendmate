import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  getSheetsConfig,
  saveSheetsConfig,
  getSpreadsheetUrl,
  APPS_SCRIPT_TEMPLATE,
  DEFAULT_SHEET_TAB,
} from '../lib/googleSheets';
import {
  X,
  FileSpreadsheet,
  RefreshCw,
  ExternalLink,
  Copy,
  Check,
  Link2,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function GoogleSheetsModal({ isOpen, onClose }) {
  const { user, googleAccessToken, reconnectGoogleSheets } = useAuth();
  const [spreadsheetId, setSpreadsheetId] = useState('');
  const [sheetTabName, setSheetTabName] = useState(DEFAULT_SHEET_TAB);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [showScript, setShowScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  useEffect(() => {
    if (!isOpen || !user?.id) return;
    const cfg = getSheetsConfig(user.id);
    setSpreadsheetId(cfg.spreadsheetId);
    setSheetTabName(cfg.sheetTabName);
    setWebhookUrl(cfg.webhookUrl);
    setAutoSync(cfg.autoSync);
  }, [isOpen, user?.id]);

  if (!isOpen) return null;

  const sheetUrl = getSpreadsheetUrl(spreadsheetId);

  function handleSave() {
    saveSheetsConfig(user?.id, {
      spreadsheetId,
      sheetTabName,
      webhookUrl,
      autoSync,
    });
    toast.success('Google Sheets sync settings saved!');
    onClose();
  }

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      toast.success('Apps Script copied to clipboard!');
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      toast.error('Unable to copy automatically. Select and copy manually.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(2, 6, 23, 0.75)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="glass-card w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5 fade-in"
        style={{ background: '#111827' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3" style={{ borderBottom: '1px solid var(--color-border-default)' }}>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>
                Google Sheets Auto-Sync
              </h2>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Daily row-log upload (Date, Subject, Section, Roll No, ID, Name, Status)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--color-text-muted)', background: 'transparent', border: 'none' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* OAuth connection status */}
        <div
          className="p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3"
          style={{
            background: googleAccessToken ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)',
            border: `1px solid ${googleAccessToken ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.25)'}`,
          }}
        >
          <div className="flex items-center gap-2.5 text-xs">
            {googleAccessToken ? (
              <>
                <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <div>
                  <p className="font-semibold text-emerald-300">Google OAuth Sheets Connected</p>
                  <p className="text-slate-400">Direct Google Sheets API upload is active for this session.</p>
                </div>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <div>
                  <p className="font-semibold text-amber-300">OAuth Sheets Token Needed / Expired</p>
                  <p className="text-slate-400">Reconnect Google or use the Apps Script Webhook fallback below.</p>
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => reconnectGoogleSheets()}
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {googleAccessToken ? 'Refresh Consent' : 'Reconnect Google'}
          </button>
        </div>

        {/* Auto-sync toggle */}
        <label className="flex items-center justify-between gap-3 cursor-pointer p-3 rounded-xl" style={{ background: 'rgba(30, 41, 59, 0.45)' }}>
          <div>
            <p className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              Auto-upload on Attendance Submit
            </p>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              Automatically updates Google Sheets whenever you submit daily attendance.
            </p>
          </div>
          <input
            type="checkbox"
            checked={autoSync}
            onChange={(e) => setAutoSync(e.target.checked)}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>

        {/* Spreadsheet ID / URL */}
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                Target Google Sheet URL or ID (leave blank to auto-create via OAuth)
              </label>
              {sheetUrl && (
                <a
                  href={sheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1 no-underline"
                >
                  Open Sheet <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <input
              type="text"
              value={spreadsheetId}
              onChange={(e) => setSpreadsheetId(e.target.value)}
              placeholder="Paste Google Sheet URL or Spreadsheet ID (optional)"
              className="input-field text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
              Sheet Tab Name
            </label>
            <input
              type="text"
              value={sheetTabName}
              onChange={(e) => setSheetTabName(e.target.value)}
              placeholder="Attendance Log"
              className="input-field text-sm"
            />
          </div>

          {/* Apps Script Webhook fallback */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>
              <Link2 className="w-3.5 h-3.5 text-indigo-400" />
              Google Apps Script Webhook URL (Fallback / Token-Free Sync)
            </label>
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="input-field text-sm"
            />
            <button
              type="button"
              onClick={() => setShowScript(!showScript)}
              className="mt-2 text-xs text-indigo-400 hover:text-indigo-300 bg-transparent border-none cursor-pointer p-0"
            >
              {showScript ? 'Hide Apps Script code' : 'Show Apps Script Web App setup code'}
            </button>

            {showScript && (
              <div className="mt-2 p-3 rounded-xl space-y-2" style={{ background: '#0b0f1a', border: '1px solid var(--color-border-default)' }}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    In Google Sheet → Extensions → Apps Script → Deploy as Web App (Anyone)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    className="btn-secondary text-[11px] py-1 px-2"
                  >
                    {copiedScript ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedScript ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="text-[11px] text-slate-300 overflow-x-auto max-h-44 m-0">
                  {APPS_SCRIPT_TEMPLATE}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--color-border-default)' }}>
          <button type="button" onClick={onClose} className="btn-secondary text-sm py-2 px-4">
            Cancel
          </button>
          <button type="button" onClick={handleSave} className="btn-primary text-sm py-2 px-5">
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
