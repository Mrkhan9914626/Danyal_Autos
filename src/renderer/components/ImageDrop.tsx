import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';

/**
 * Three ways in, per spec section 6.3: Browse, drag-and-drop, and Ctrl+V
 * paste. Paste matters most — CNIC photos usually arrive over WhatsApp.
 */
export function ImageDrop({
  personLabel,
  onBytes,
}: {
  personLabel: string;
  onBytes: (bytes: Uint8Array) => void;
}): JSX.Element {
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  async function accept(file: File): Promise<void> {
    const buffer = await file.arrayBuffer();
    setPreview(URL.createObjectURL(file));
    onBytes(new Uint8Array(buffer));
  }

  useEffect(() => {
    function onPaste(event: ClipboardEvent): void {
      if (!boxRef.current?.contains(document.activeElement)) return;
      const file = Array.from(event.clipboardData?.files ?? [])[0];
      if (file && file.type.startsWith('image/')) {
        void accept(file);
      }
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  return (
    <div className="field">
      <span className="field-label">{personLabel} CNIC Front</span>
      <div
        ref={boxRef}
        tabIndex={0}
        className={dragging ? 'imagedrop imagedrop-active' : 'imagedrop'}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file && file.type.startsWith('image/')) void accept(file);
        }}
      >
        {preview ? (
          <img src={preview} alt={`${personLabel} CNIC front`} className="imagedrop-preview" />
        ) : (
          <span className="field-hint">Drag an image here, paste with Ctrl+V, or</span>
        )}
        <input
          type="file"
          accept="image/*"
          aria-label={`${personLabel} CNIC Front`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void accept(file);
          }}
        />
      </div>
      <span className="field-hint">Optional — a sale can be recorded without it.</span>
    </div>
  );
}
