import { BadRequestException } from '@nestjs/common';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';

export type PreparedDocument =
  | { kind: 'text'; text: string }
  | { kind: 'image'; base64: string; mimeType: string };

const IMAGE = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

function extOf(filename: string) {
  const i = filename.lastIndexOf('.');
  return i >= 0 ? filename.slice(i + 1).toLowerCase() : '';
}

export async function prepareDocument(
  filename: string,
  mimeType: string,
  bytes: Buffer,
): Promise<PreparedDocument> {
  const ext = extOf(filename);
  const mime = (mimeType || '').toLowerCase();

  if (
    ext === 'txt' ||
    ext === 'md' ||
    ext === 'markdown' ||
    mime.startsWith('text/') ||
    mime === 'text/markdown'
  ) {
    return { kind: 'text', text: bytes.toString('utf8') };
  }

  if (ext === 'docx' || mime.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer: bytes });
    const text = result.value?.trim() ?? '';
    if (!text) {
      throw new BadRequestException(
        'Could not read that Word file. Save it as .docx or PDF and upload again.',
      );
    }
    return { kind: 'text', text };
  }

  if (ext === 'doc' || mime === 'application/msword') {
    try {
      const result = await mammoth.extractRawText({ buffer: bytes });
      const text = result.value?.trim() ?? '';
      if (text.length > 40) return { kind: 'text', text };
    } catch {
      /* old .doc binary */
    }
    throw new BadRequestException(
      'This looks like an old .doc file. Please upload a .docx or PDF instead.',
    );
  }

  if (IMAGE.has(mime) || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    const imageMime =
      mime.startsWith('image/') && mime !== 'image/jpg' ? mime : ext === 'png'
        ? 'image/png'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : 'image/jpeg';
    return { kind: 'image', base64: bytes.toString('base64'), mimeType: imageMime };
  }

  if (ext === 'pdf' || mime === 'application/pdf') {
    const parser = new PDFParse({ data: bytes });
    try {
      const textResult = await parser.getText();
      const text = (textResult.text ?? '').replace(/\s+/g, ' ').trim();
      if (text.length >= 40) return { kind: 'text', text };
      const shot = await parser.getScreenshot({
        partial: [1],
        imageBuffer: true,
        imageDataUrl: false,
        scale: 1.5,
      });
      const page = shot.pages?.[0];
      const data = page?.data;
      if (!data?.length) {
        throw new BadRequestException(
          'This PDF has no readable text. Upload a photo (PNG or JPG) of the page instead.',
        );
      }
      return {
        kind: 'image',
        base64: Buffer.from(data).toString('base64'),
        mimeType: 'image/png',
      };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  throw new BadRequestException(
    'Upload a PDF, Word (.docx), text, Markdown, or image (PNG, JPG, WEBP, GIF).',
  );
}
