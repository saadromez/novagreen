import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { authenticateApiRequest } from '@/lib/supabase';
import { uploadFileToB2 } from '@/lib/backblaze';
import { canPerform } from '@novagreen/shared';

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|tiff?|heic|heif)$/i;

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const category = String(formData.get('category') || 'kyc'); // 'kyc' | 'expense' | 'expenses' | 'payout'
    const entityId = String(formData.get('entityId') || 'general');
    const docType = String(formData.get('docType') || 'other');

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }

    if (category === 'kyc' && !canPerform(auth.permissions, 'investors', 'upload_kyc')) {
      return NextResponse.json({ error: 'Permission denied: cannot upload KYC documents' }, { status: 403 });
    }

    const rawBuffer: Buffer = Buffer.from(await file.arrayBuffer());
    const isImage =
      file.type.startsWith('image/') || IMAGE_EXT_REGEX.test(file.name || '');

    let finalBuffer: Buffer = rawBuffer;
    let finalMimeType = file.type || 'application/octet-stream';
    let finalOriginalName = file.name || `document-${Date.now()}`;

    if (isImage) {
      try {
        finalBuffer = await sharp(rawBuffer)
          .rotate()
          .resize({
            width: 1600,
            height: 1600,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 80 })
          .toBuffer();
        finalMimeType = 'image/webp';
        const base = finalOriginalName.replace(/\.[^/.]+$/, '') || 'image';
        finalOriginalName = `${base}.webp`;
      } catch {
        // Fallback to raw buffer only if sharp cannot decode an exotic image format
      }
    }

    const cleanFileName = finalOriginalName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const b2Path = `novagreen/${category}/${entityId}/${docType}-${Date.now()}-${cleanFileName}`;

    const [result] = await Promise.all([
      uploadFileToB2({
        fileName: b2Path,
        buffer: finalBuffer,
        contentType: finalMimeType,
      }),
      auth.supabaseAdmin.storage
        .from('novagreen-vault')
        .upload(b2Path, finalBuffer, { contentType: finalMimeType, upsert: true })
        .catch(() => null),
    ]);

    return NextResponse.json({
      ok: true,
      fileId: result.fileId,
      fileName: result.fileName,
      bucketName: result.bucketName,
      contentLength: result.contentLength,
      originalName: finalOriginalName,
      mimeType: finalMimeType,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Upload failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
