import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PhotoUploadSignatureResponse } from '@jogylink/shared';

export const CLOUDINARY_CONFIG = 'CLOUDINARY_CONFIG';
export const PHOTO_BYTE_FETCHER = 'PHOTO_BYTE_FETCHER';

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export type PhotoByteFetcher = (url: string) => Promise<Uint8Array>;

const RETURN_PHOTO_FOLDER = 'jogylink/returns';
const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB upper bound

export function parseCloudinaryUrl(raw: string | undefined): CloudinaryCredentials | null {
  if (!raw || !raw.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error(
      'CLOUDINARY_URL must look like cloudinary://<api_key>:<api_secret>@<cloud_name>',
    );
  }
  if (
    parsed.protocol !== 'cloudinary:' ||
    !parsed.hostname ||
    !parsed.username ||
    !parsed.password
  ) {
    throw new Error('CLOUDINARY_URL must include api_key, api_secret, and cloud_name');
  }
  return {
    cloudName: parsed.hostname,
    apiKey: decodeURIComponent(parsed.username),
    apiSecret: decodeURIComponent(parsed.password),
  };
}

const defaultPhotoByteFetcher: PhotoByteFetcher = async (url: string) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    throw new BadRequestException(
      `Could not download uploaded photo from storage (HTTP ${res.status})`,
    );
  }
  const contentLength = Number(res.headers.get('content-length') ?? '0');
  if (contentLength > MAX_PHOTO_BYTES) {
    throw new BadRequestException('Uploaded photo exceeds the 10 MB limit');
  }
  const buffer = new Uint8Array(await res.arrayBuffer());
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_PHOTO_BYTES) {
    throw new BadRequestException('Uploaded photo size is invalid');
  }
  return buffer;
};

@Injectable()
export class CloudinaryService {
  private readonly credentials: CloudinaryCredentials | null;
  private readonly fetchBytes: PhotoByteFetcher;

  constructor(
    @Optional() @Inject(CLOUDINARY_CONFIG) credentials?: CloudinaryCredentials | null,
    @Optional() @Inject(PHOTO_BYTE_FETCHER) fetchBytes?: PhotoByteFetcher,
  ) {
    this.credentials =
      credentials !== undefined ? credentials : parseCloudinaryUrl(process.env.CLOUDINARY_URL);
    this.fetchBytes = fetchBytes ?? defaultPhotoByteFetcher;
  }

  private requireCredentials(): CloudinaryCredentials {
    if (!this.credentials) {
      throw new ServiceUnavailableException(
        'Photo storage (CLOUDINARY_URL) is not configured on the server',
      );
    }
    return this.credentials;
  }

  /**
   * Issues short-lived signed upload parameters scoped to one specific return UUID, so no
   * unsigned Cloudinary preset is ever shipped inside the mobile app.
   */
  signReturnPhotoUpload(
    returnId: string,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): PhotoUploadSignatureResponse {
    const creds = this.requireCredentials();
    const publicId = `return_${returnId}`;
    // Cloudinary requires parameters sorted alphabetically before appending api_secret (SHA-1).
    // `overwrite=false` prevents replacing a photo once uploaded.
    const toSign = `folder=${RETURN_PHOTO_FOLDER}&overwrite=false&public_id=${publicId}&timestamp=${nowSeconds}${creds.apiSecret}`;
    const signature = createHash('sha1').update(toSign).digest('hex');

    return {
      cloudName: creds.cloudName,
      apiKey: creds.apiKey,
      timestamp: nowSeconds,
      folder: RETURN_PHOTO_FOLDER,
      publicId,
      overwrite: false,
      signature,
    };
  }

  /**
   * Downloads the uploaded image bytes directly from our configured Cloudinary bucket, hashes the
   * raw binary bytes with SHA-256, and verifies they match the digest recorded at capture time.
   */
  async verifyUploadedPhotoSha256(params: {
    returnId: string;
    publicId: string;
    secureUrl: string;
    expectedSha256: string;
  }): Promise<string> {
    const creds = this.requireCredentials();
    const expectedPublicId = `${RETURN_PHOTO_FOLDER}/return_${params.returnId}`;
    if (params.publicId !== expectedPublicId && params.publicId !== `return_${params.returnId}`) {
      throw new BadRequestException('Photo publicId does not match this return record');
    }

    let url: URL;
    try {
      url = new URL(params.secureUrl);
    } catch {
      throw new BadRequestException('Invalid photo URL');
    }

    // Strict host and path allowlist prevents SSRF against internal or third-party hosts.
    const expectedPrefix = `/${creds.cloudName}/image/upload/`;
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'res.cloudinary.com' ||
      !url.pathname.startsWith(expectedPrefix) ||
      !url.pathname.includes(`/${expectedPublicId}`)
    ) {
      throw new BadRequestException(
        'Photo URL must point to the configured JogyLink Cloudinary return folder',
      );
    }

    const bytes = await this.fetchBytes(url.toString());
    const actualSha256 = createHash('sha256').update(bytes).digest('hex');
    if (actualSha256 !== params.expectedSha256) {
      throw new BadRequestException(
        'Uploaded photo bytes do not match the SHA-256 hash recorded when the photo was taken',
      );
    }

    return url.toString();
  }
}
