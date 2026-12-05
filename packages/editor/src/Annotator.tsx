import { useEffect, useRef, useState, type PointerEvent } from 'react';

type Tool = 'arrow' | 'box' | 'highlight' | 'pen' | 'pin' | 'text' | 'crop';
interface Point { x: number; y: number }
interface Mark { tool: Tool; color: string; points: Point[]; label?: string }

const TOOLS: { id: Tool; label: string }[] = [
  { id: 'arrow', label: 'Arrow' }, { id: 'box', label: 'Box' }, { id: 'highlight', label: 'Highlight' }, { id: 'pen', label: 'Draw' },
  { id: 'pin', label: 'Numbered note' }, { id: 'text', label: 'Text' }, { id: 'crop', label: 'Crop' },
];
const COLORS = ['#e5243b', '#ff8a00', '#ffd600', '#00a86b', '#1565c0', '#111111'];
const LIMIT = 4096;

const rect = ([a, b]: Point[]) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

function paint(image: HTMLImageElement, marks: Mark[], firstPin: number): HTMLCanvasElement {
  const scale = Math.min(1, LIMIT / Math.max(image.naturalWidth, image.naturalHeight));
  let canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  let g = canvas.getContext('2d')!;
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  let pin = firstPin;
  for (const mark of marks) {
    const unit = Math.max(2, Math.max(canvas.width, canvas.height) / 400);
    const [a, b = a] = mark.points;
    g.strokeStyle = g.fillStyle = mark.color;
    g.lineWidth = unit * 1.6;
    g.lineCap = g.lineJoin = 'round';
    if (mark.tool === 'box') { const r = rect([a, b]); g.strokeRect(r.x, r.y, r.w, r.h); }
    if (mark.tool === 'highlight') { const r = rect([a, b]); g.save(); g.globalAlpha = 0.35; g.fillRect(r.x, r.y, r.w, r.h); g.restore(); }
    if (mark.tool === 'pen') { g.beginPath(); mark.points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); }
    if (mark.tool === 'arrow') {
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const head = unit * 8;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x - Math.cos(angle) * head * 0.6, b.y - Math.sin(angle) * head * 0.6); g.stroke();
      g.beginPath(); g.moveTo(b.x, b.y);
      for (const side of [-0.45, 0.45]) g.lineTo(b.x - Math.cos(angle + side) * head, b.y - Math.sin(angle + side) * head);
      g.closePath(); g.fill();
    }
    if (mark.tool === 'pin' || mark.tool === 'text') {
      const size = unit * 7;
      g.font = `700 ${size}px system-ui, sans-serif`;
      g.textBaseline = 'middle';
      if (mark.tool === 'pin') {
        pin += 1;
        g.beginPath(); g.arc(a.x, a.y, size * 0.9, 0, Math.PI * 2); g.fill();
        g.fillStyle = mark.color === '#ffd600' ? '#111' : '#fff'; g.textAlign = 'center'; g.fillText(String(pin), a.x, a.y);
        g.textAlign = 'start';
      } else {
        const width = g.measureText(mark.label ?? '').width;
        g.fillStyle = '#fff'; g.fillRect(a.x - size * 0.3, a.y - size * 0.75, width + size * 0.6, size * 1.5);
        g.fillStyle = mark.color; g.fillText(mark.label ?? '', a.x, a.y);
      }
    }
    if (mark.tool === 'crop') {
      const r = rect([a, b]);
      if (r.w > 8 && r.h > 8) {
        const next = document.createElement('canvas');
        next.width = Math.round(r.w); next.height = Math.round(r.h);
        next.getContext('2d')!.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, next.width, next.height);
        canvas = next; g = canvas.getContext('2d')!;
      }
    }
  }
  return canvas;
}

export function Annotator({ src, original, notes: saved, onSave, onClose }: { src: string; original: string | null; notes: string[]; onSave: (result: { src: string; original: string | null; notes: string[] }) => void; onClose: () => void }) {
  const [base, setBase] = useState(src);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<Tool>('arrow');
  const [color, setColor] = useState(COLORS[0]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [notes, setNotes] = useState(saved);
  const [label, setLabel] = useState('');
  const view = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  // Typing must land here, not in the document behind.
  useEffect(() => { frame.current?.focus(); }, []);

  useEffect(() => {
    const next = new window.Image();
    next.onload = () => setImage(next);
    next.src = base;
  }, [base]);

  useEffect(() => {
    if (!image || !view.current) return;
    // A crop being dragged is shown as a frame; other shapes are previewed as they will be drawn.
    const done = paint(image, draft && draft.tool !== 'crop' ? [...marks, draft] : marks, saved.length);
    const target = view.current;
    target.width = done.width; target.height = done.height;
    const g = target.getContext('2d')!;
    g.drawImage(done, 0, 0);
    if (draft?.tool === 'crop' && draft.points[1]) {
      const r = rect(draft.points);
      g.setLineDash([12, 8]); g.lineWidth = Math.max(3, done.width / 300); g.strokeStyle = '#e5243b'; g.strokeRect(r.x, r.y, r.w, r.h);
    }
  }, [image, marks, draft, saved.length]);

  function at(e: PointerEvent): Point {
    const box = view.current!.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * view.current!.width, y: ((e.clientY - box.top) / box.height) * view.current!.height };
  }
  function down(e: PointerEvent) {
    // Keeps the pointer press from pulling focus off a note that has just appeared.
    e.preventDefault();
    const p = at(e);
    if (tool === 'pin') { setMarks([...marks, { tool, color, points: [p] }]); setNotes([...notes, '']); return; }
    if (tool === 'text') { if (label.trim()) setMarks([...marks, { tool, color, points: [p], label: label.trim() }]); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft({ tool, color, points: [p] });
  }
  function move(e: PointerEvent) {
    if (!draft) return;
    const p = at(e);
    setDraft({ ...draft, points: draft.tool === 'pen' ? [...draft.points, p] : [draft.points[0], p] });
  }
  function up() {
    if (draft && draft.points.length > 1) setMarks([...marks, draft]);
    setDraft(null);
  }
  function undo() {
    const last = marks.at(-1);
    setMarks(marks.slice(0, -1));
    if (last?.tool === 'pin') setNotes(notes.slice(0, -1));
  }
  function save() {
    if (!image) return;
    const changed = marks.length > 0 || base !== src;
    const output = marks.length ? paint(image, marks, saved.length).toDataURL('image/png') : base;
    onSave({ src: output, original: changed && base !== original ? original ?? src : base === original ? null : original, notes: notes.map((n) => n.trim()) });
  }

  return (
    <div ref={frame} tabIndex={-1} className="ce-modal" role="dialog" aria-modal="true" aria-label="Mark up screenshot" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="ce-annotator">
        <div className="ce-bar">
          {TOOLS.map((t) => <button key={t.id} type="button" className="ce-btn" aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>{t.label}</button>)}
          <span className="ce-sep" />
          {COLORS.map((c) => <button key={c} type="button" className="ce-swatch" aria-label={`Color ${c}`} aria-pressed={color === c} style={{ background: c }} onClick={() => setColor(c)} />)}
          <button type="button" className="ce-btn" disabled={!marks.length} onClick={undo}>Undo</button>
          {original && base !== original && <button type="button" className="ce-btn" onClick={() => { setBase(original); setMarks([]); setNotes([]); }}>Back to original</button>}
        </div>
        {tool === 'text' && <input className="ce-input" aria-label="Words to place" placeholder="Type the words, then tap the picture" value={label} onChange={(e) => setLabel(e.target.value)} />}
        {tool === 'crop' && <p className="ce-hint">Drag over the part to keep.</p>}
        <div className="ce-stage">
          <canvas ref={view} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)} />
        </div>
        {!!notes.length && (
          <ol className="ce-notelist">
            {notes.map((n, i) => <li key={i}><input className="ce-input" autoFocus={i >= saved.length} aria-label={`Note ${i + 1}`} placeholder={`What should change at ${i + 1}?`} value={n} onChange={(e) => setNotes(notes.map((x, k) => (k === i ? e.target.value : x)))} /></li>)}
          </ol>
        )}
        <div className="ce-bar ce-end">
          <button type="button" className="ce-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="ce-btn ce-primary" disabled={!image} onClick={save}>Save picture</button>
        </div>
      </div>
    </div>
  );
}
