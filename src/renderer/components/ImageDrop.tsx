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
  onBytes: (bytes: Uint8Array | null) => void;
}): JSX.Element {
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function accept(file: File): Promise<void> {
    const buffer = await file.arrayBuffer();
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(file);
    });
    onBytes(new Uint8Array(buffer));
  }

  /** Undo a wrong picture — the same box goes back to accepting a new one. */
  function clear(): void {
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    // Without this, re-picking the very same file fires no change event.
    if (inputRef.current) inputRef.current.value = '';
    onBytes(null);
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
          <div className="imagedrop-shot">
            <img src={preview} alt={`${personLabel} CNIC front`} className="imagedrop-preview" />
            <button
              type="button"
              className="imagedrop-remove"
              aria-label={`Remove ${personLabel} CNIC Front`}
              title="Remove image"
              onClick={clear}
            >
              ✕
            </button>
          </div>
        ) : (
          <span className="field-hint">Drag an image here, paste with Ctrl+V, or</span>
        )}
        <input
          ref={inputRef}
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
