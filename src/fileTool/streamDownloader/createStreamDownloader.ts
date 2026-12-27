import type { MIMEType } from '@/types'
import type { NormalizedDownloadOpts, StreamDownloader, StreamDownloadOpts } from './types'
import { blobDownload } from './blobDownload'
import { filePickerDownload, isAbortError } from './filePickerDownload'
import { serviceWorkerDownload } from './serviceWorkerDownload'

/**
 * 创建流式下载器，使用 Service Worker 或 File System Access API 进行流式下载
 * 默认使用包内置 Service Worker；传入 `serviceWorker: false` 时使用 File System Access API
 * 如果不支持或调用 File System Access API 失败（非用户主动取消），则回退到 Blob 下载
 *
 * @example
 * ```ts
 * const downloader = await createStreamDownloader('data.zip')
 * await downloader.append(chunk)
 * await downloader.complete()
 * ```
 */
export async function createStreamDownloader(
  fileName: string,
  opts: StreamDownloadOpts = {},
): Promise<StreamDownloader> {
  const normalizedOpts: NormalizedDownloadOpts = {
    ...opts,
    mimeType: normalizeMimeType(opts.mimeType),
  }

  if (opts.serviceWorker !== false) {
    try {
      return await serviceWorkerDownload(fileName, normalizedOpts)
    }
    catch (error) {
      console.warn(error)
    }
  }

  return otherDownload(fileName, normalizedOpts)
}

async function otherDownload(
  fileName: string,
  opts: NormalizedDownloadOpts,
): Promise<StreamDownloader> {
  if (typeof showSaveFilePicker !== 'undefined') {
    try {
      return await filePickerDownload(fileName, opts)
    }
    catch (error) {
      if (isAbortError(error)) {
        throw error
      }
      console.warn(
        'File System Access API failed, falling back to in-memory accumulation.',
        error,
      )
    }
  }
  else {
    console.warn('File System Access API not supported, falling back to in-memory accumulation and Blob download.')
  }

  return blobDownload(fileName, opts)
}

function normalizeMimeType(mimeType?: MIMEType): MIMEType {
  const trimmed = mimeType?.trim()
  return (trimmed || 'application/octet-stream') as MIMEType
}
