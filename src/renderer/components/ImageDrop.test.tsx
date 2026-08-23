/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ImageDrop } from './ImageDrop';

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ImageDrop', () => {
  it('only captures paste events for its focused instance when multiple instances exist', async () => {
    const customerOnBytes = vi.fn();
    const guarantorOnBytes = vi.fn();

    render(
      <>
        <ImageDrop personLabel="Customer" onBytes={customerOnBytes} />
        <ImageDrop personLabel="Guarantor" onBytes={guarantorOnBytes} />
      </>
    );

    // Focus the guarantor's drop box by clicking on it
    const guarantorBox = screen.getByText(/^Guarantor CNIC Front$/).parentElement?.querySelector('.imagedrop');
    expect(guarantorBox).toBeInTheDocument();
    (guarantorBox as HTMLElement)?.focus();

    // Create a fake image file and dispatch a paste event
    const imageFile = new File(['fake-image-data'], 'test.png', { type: 'image/png' });

    const pasteEvent = new Event('paste', { bubbles: true });
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        files: [imageFile],
      },
    });

    window.dispatchEvent(pasteEvent);

    // Wait a bit for async processing
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Only the guarantor's callback should have been called
    expect(guarantorOnBytes).toHaveBeenCalledTimes(1);
    expect(customerOnBytes).not.toHaveBeenCalled();
  });
});
