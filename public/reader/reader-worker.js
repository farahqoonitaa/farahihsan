// Reads a report inside the browser with the same Python reader the server uses. The file never leaves the computer.
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';

const SETUP = `
import sys, json, re
sys.path.insert(0, '/reader')
import parse_document as reader
book = None

def open_pdf(path):
    global book
    import pypdf
    book = pypdf.PdfReader(path, strict=False)
    if getattr(book, 'is_encrypted', False):
        book.decrypt('')
    return len(book.pages)

def read_page(i):
    return json.dumps(reader._read_range((book, i, i + 1, 1))[0])

def finish(path, name, text, rows):
    if rows:
        texts = [tuple(row[1:]) for row in sorted(json.loads(rows))]
        reader._page_texts = lambda *_: texts
    result = reader.parse_document(file_path=path or None, file_name=name, text_content=text or None)
    if (result.get('readWarning') or '').startswith('Berkas ini kemungkinan hasil pindai'):
        result['readWarning'] = 'Berkas ini hasil pindai (gambar), dan versi online belum bisa mengenali teks di dalam gambar. Unggah PDF digital atau Excel, buka lewat aplikasi di komputer Mac, atau isi angkanya secara manual.'
    result['hasEntityConflict'] = bool(result.get('hasConflict'))
    result['entityConflicts'] = result.get('conflicts') or []
    return json.dumps(result)
`;

let py, path;
const jobs = {
  async open({ file, isPdf }) {
    importScripts(`${PYODIDE}pyodide.js`);
    const [runtime, code] = await Promise.all([
      loadPyodide({ indexURL: PYODIDE }),
      fetch('reader.zip').then(r => { if (!r.ok) throw new Error('reader.zip'); return r.arrayBuffer(); })
    ]);
    py = runtime;
    py.unpackArchive(code, 'zip', { extractDir: '/reader' });
    py.runPython(SETUP);
    postMessage({ ready: true });
    if (!file) return 0;
    path = '/berkas' + (file.name.match(/\.[a-z0-9]+$/i) || ['.pdf'])[0].toLowerCase();
    py.FS.writeFile(path, new Uint8Array(await file.arrayBuffer()));
    return isPdf ? py.globals.get('open_pdf')(path) : 0;
  },
  read({ first, step, total }) {
    const readPage = py.globals.get('read_page'), rows = [];
    for (let i = first; i < total; i += step) {
      rows.push(JSON.parse(readPage(i)));
      postMessage({ page: true });
    }
    return rows;
  },
  finish({ name, text, rows }) {
    return JSON.parse(py.globals.get('finish')(path || '', name, text || '', rows ? JSON.stringify(rows) : ''));
  }
};

onmessage = async ({ data }) => {
  try {
    postMessage({ done: await jobs[data.job](data) });
  } catch (err) {
    postMessage({ failed: py ? 'error' : 'engine', detail: String(err && err.message || err).slice(-300) });
  }
};
