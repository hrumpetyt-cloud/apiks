import React, { useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FolderOpen,
  History,
  Play,
  ShieldCheck,
  Terminal,
} from 'lucide-react';

interface CodingWorkspaceProps {
  initialFiles?: Record<string, string>;
}

const DEFAULT_FILES: Record<string, string> = {
  'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>APIK's Sandbox Preview</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="card">
    <h1>APIK's Coding Studio</h1>
    <p>Edit files on the left and click Run Preview to execute inside an isolated sandbox.</p>
    <button id="counterBtn">Clicked 0 times</button>
  </div>
  <script src="app.js"></script>
</body>
</html>`,
  'styles.css': `body {
  margin: 0;
  background: #090909;
  color: #fff;
  font-family: system-ui, sans-serif;
  display: grid;
  place-items: center;
  min-height: 100vh;
}
.card {
  background: #141414;
  border: 1px solid #ffd600;
  border-radius: 12px;
  padding: 24px;
  max-width: 420px;
}
button {
  background: #ffd600;
  color: #000;
  border: 0;
  padding: 10px 16px;
  border-radius: 8px;
  font-weight: 700;
  cursor: pointer;
}`,
  'app.js': `let count = 0;
const btn = document.getElementById('counterBtn');
btn?.addEventListener('click', () => {
  count += 1;
  btn.textContent = 'Clicked ' + count + ' times';
  console.log('Sandbox counter updated:', count);
});`,
};

export const CodingWorkspace: React.FC<CodingWorkspaceProps> = ({ initialFiles }) => {
  const [files, setFiles] = useState<Record<string, string>>(initialFiles || DEFAULT_FILES);
  const fileNames = Object.keys(files);
  const [activeFile, setActiveFile] = useState<string>(fileNames[0] || 'index.html');
  const [consoleLines, setConsoleLines] = useState<string[]>([
    'Isolated sandbox ready (allow-scripts only, no same-origin privilege).',
  ]);
  const [history, setHistory] = useState<Array<{ id: string; time: string; files: Record<string, string> }>>([]);
  const [previewKey, setPreviewKey] = useState(0);

  const srcDoc = useMemo(() => {
    const html = (files['index.html'] || '<body><p>No index.html found</p></body>')
      .replace(/<link\b[^>]*href=["']styles\.css["'][^>]*>/gi, '')
      .replace(/<script\b[^>]*src=["']app\.js["'][^>]*><\/script>/gi, '');
    const css = files['styles.css'] || '';
    const js = files['app.js'] || '';
    return html
      .replace('</head>', `<style>${css}</style></head>`)
      .replace(
        '</body>',
        `<script>
          window.onerror = function(msg, src, line) {
            parent.postMessage({ type: 'sandbox_err', msg: msg + ' (line ' + line + ')' }, '*');
          };
          const origLog = console.log;
          console.log = function() {
            parent.postMessage({ type: 'sandbox_log', msg: Array.from(arguments).join(' ') }, '*');
            origLog.apply(console, arguments);
          };
          try { ${js} } catch (e) { parent.postMessage({ type: 'sandbox_err', msg: e.message }, '*'); }
        </script></body>`
      );
  }, [files, previewKey]);

  const runPreview = () => {
    setHistory((prev) => [
      { id: `v-${Date.now()}`, time: new Date().toLocaleTimeString(), files: { ...files } },
      ...prev.slice(0, 9),
    ]);
    setPreviewKey((k) => k + 1);
    setConsoleLines((prev) => [`[${new Date().toLocaleTimeString()}] Preview executed.`, ...prev]);
  };

  const runSecurityAndTestCheck = () => {
    const issues: string[] = [];
    for (const [name, code] of Object.entries(files)) {
      if (/eval\(|document\.write\(|innerHTML\s*=/.test(code)) {
        issues.push(`${name}: Potential unsafe DOM sink detected.`);
      }
      if (/sk-[a-zA-Z0-9]{16,}|AIza[a-zA-Z0-9_-]{20,}/.test(code)) {
        issues.push(`${name}: Possible hardcoded API credential pattern.`);
      }
    }
    if (issues.length === 0) {
      setConsoleLines((prev) => [
        `[${new Date().toLocaleTimeString()}] Security & static test checks passed (0 issues).`,
        ...prev,
      ]);
    } else {
      setConsoleLines((prev) => [...issues, ...prev]);
    }
  };

  const exportZip = async () => {
    const zip = new JSZip();
    for (const [name, content] of Object.entries(files)) {
      zip.file(name, content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apiks-coding-project.zip';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadSingleFile = () => {
    const blob = new Blob([files[activeFile] || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-2xl border border-neutral-800 bg-[#141414] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#0C0C0C] border-b border-neutral-800">
        <div className="flex items-center gap-2">
          <FileCode2 className="w-5 h-5 text-[#FFD600]" />
          <h3 className="font-display font-bold text-sm text-white">Coding IDE & Isolated Sandbox</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={runPreview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFD600] text-black text-xs font-semibold hover:bg-[#FFF59D]"
          >
            <Play className="w-3.5 h-3.5" />
            Run Preview
          </button>
          <button
            type="button"
            onClick={runSecurityAndTestCheck}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-700 text-xs text-neutral-200 hover:border-[#35D96B]"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#35D96B]" />
            Security & Test Scan
          </button>
          <button
            type="button"
            onClick={downloadSingleFile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-700 text-xs text-neutral-200 hover:border-[#FFD600]"
          >
            <Download className="w-3.5 h-3.5" />
            File
          </button>
          <button
            type="button"
            onClick={exportZip}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-700 text-xs text-[#FFD600] hover:border-[#FFD600]"
          >
            <Download className="w-3.5 h-3.5" />
            Export ZIP
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr_1fr] min-h-[420px]">
        {/* File Explorer & Version History */}
        <aside className="border-b lg:border-b-0 lg:border-r border-neutral-800 p-3 space-y-4 bg-[#0D0D0D]">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-400 mb-2">
              <FolderOpen className="w-3.5 h-3.5 text-[#FFD600]" />
              Explorer
            </div>
            <div className="space-y-1">
              {fileNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setActiveFile(name)}
                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-mono transition-colors ${
                    activeFile === name
                      ? 'bg-[#FFD600]/15 text-[#FFD600] border border-[#FFD600]/40'
                      : 'text-neutral-300 hover:bg-neutral-800/60'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-400 mb-2">
              <History className="w-3.5 h-3.5 text-neutral-400" />
              Version History ({history.length})
            </div>
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {history.map((snap) => (
                <button
                  key={snap.id}
                  type="button"
                  onClick={() => setFiles(snap.files)}
                  className="w-full text-left px-2 py-1 rounded text-[11px] font-mono text-neutral-400 hover:text-white hover:bg-neutral-800"
                >
                  Restore {snap.time}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Code Editor */}
        <div className="border-b lg:border-b-0 lg:border-r border-neutral-800 flex flex-col">
          <div className="px-3 py-1.5 bg-[#090909] border-b border-neutral-800 text-[11px] font-mono text-neutral-400">
            {activeFile}
          </div>
          <textarea
            aria-label={`Code editor for ${activeFile}`}
            value={files[activeFile] || ''}
            onChange={(e) => setFiles((prev) => ({ ...prev, [activeFile]: e.target.value }))}
            spellCheck={false}
            className="flex-1 w-full bg-[#090909] text-neutral-100 font-mono text-xs p-3 focus:outline-none resize-none min-h-[260px]"
          />
          {/* Error / Test Console */}
          <div className="border-t border-neutral-800 bg-[#0A0A0A] p-2.5 max-h-32 overflow-y-auto">
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-neutral-400 mb-1">
              <Terminal className="w-3.5 h-3.5 text-[#FFD600]" />
              Sandbox Console
            </div>
            {consoleLines.map((line, i) => (
              <div key={i} className="text-[11px] font-mono text-neutral-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3 h-3 text-[#35D96B] shrink-0" />
                <span>{line}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Sandboxed Live Preview */}
        <div className="flex flex-col bg-[#090909]">
          <div className="px-3 py-1.5 bg-[#090909] border-b border-neutral-800 text-[11px] font-mono text-neutral-400">
            Sandboxed Project Preview
          </div>
          <iframe
            key={previewKey}
            title="APIK's Coding Sandbox Preview"
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            className="flex-1 w-full min-h-[360px] bg-black"
          />
        </div>
      </div>
    </div>
  );
};
