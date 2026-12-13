import { useState } from 'react';
import { Upload, Download, FileSpreadsheet } from 'lucide-react';
import api from '../../api/client';
import { downloadFile } from '../../lib/download';
import { Button, Modal, Alert, apiError } from './index';

/** Export button: streams the server-side CSV (all rows, not just the visible page). */
export function ExportButton({ entity, params, label = 'Export CSV' }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button variant="secondary" disabled={busy} onClick={async () => {
      setBusy(true);
      try { await downloadFile(`/data/export/${entity}`, params, `${entity}.csv`); } finally { setBusy(false); }
    }}>
      <Download size={15} /> {busy ? 'Exporting…' : label}
    </Button>
  );
}

/** CSV import with dry-run validation before anything is written. */
export function ImportButton({ entity, onDone }) {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reset = () => { setCsv(''); setFileName(''); setReport(null); setError(''); };

  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFileName(f.name); setReport(null); setError('');
    const reader = new FileReader();
    reader.onload = () => setCsv(String(reader.result));
    reader.readAsText(f);
  };

  const run = async (dryRun) => {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/data/import/${entity}`, { csv }, { params: { dryRun } });
      setReport(data);
      if (!dryRun && data.imported) { onDone?.(); }
    } catch (err) {
      if (err.response?.data?.errors && err.response.data.total) setReport(err.response.data);
      else setError(apiError(err));
    } finally { setBusy(false); }
  };

  return (
    <>
      <Button variant="secondary" onClick={() => { reset(); setOpen(true); }}><Upload size={15} /> Import CSV</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Import ${entity}`} width="max-w-2xl">
        <div className="space-y-4">
          <p className="text-sm text-zinc-400">
            Upload a CSV with the template columns. Existing records are matched by{' '}
            <span className="font-mono text-amber-400">{entity === 'vehicles' ? 'registrationNo' : 'licenseNo'}</span> and updated.
            Nothing is written unless every row is valid.
          </p>
          <div className="flex items-center gap-3">
            <label className="flex-1 input-field cursor-pointer flex items-center gap-2 text-zinc-400 hover:border-amber-500/50">
              <FileSpreadsheet size={16} /> {fileName || 'Choose a .csv file…'}
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
            </label>
            <Button variant="ghost" onClick={() => downloadFile(`/data/import/${entity}/template`, {}, `${entity}-template.csv`)}>
              <Download size={14} /> Template
            </Button>
          </div>

          <Alert>{error}</Alert>
          {report && (
            <div className="space-y-2">
              <Alert type={report.invalid ? 'warning' : 'success'}>
                {report.imported != null
                  ? `Imported ${report.imported} ${entity}.`
                  : `${report.valid} of ${report.total} rows valid${report.invalid ? ` · ${report.invalid} with errors` : ' — ready to import'}.`}
              </Alert>
              {report.errors?.length > 0 && (
                <div className="max-h-48 overflow-y-auto text-xs space-y-1">
                  {report.errors.map((e) => (
                    <p key={e.line} className="text-zinc-400"><span className="font-mono text-red-400">Line {e.line}</span> {e.key && <span className="font-mono">({e.key})</span>}: {e.errors.join('; ')}</p>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
            <Button variant="secondary" disabled={!csv || busy} onClick={() => run(true)}>Validate</Button>
            <Button disabled={!csv || busy || !report || report.invalid > 0 || report.imported != null} onClick={() => run(false)}>
              {busy ? 'Working…' : 'Import'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
