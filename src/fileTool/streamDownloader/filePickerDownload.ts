import type { NormalizedDownloadOpts, StreamDownloader } from './types'

/** 使用 File System Access API 将数据块直接写入用户选择的文件 */
export async function filePickerDownload(
  filename: string,
  opts: NormalizedDownloadOpts,
): Promise<StreamDownloader> {
  try {
    const extension = extractPickerExtension(filename)
    const fileHandle = await showSaveFilePicker({
      suggestedName: filename,
      ...(extension
        ? {
            types: [
              {
                description: 'File',
                accept: {
                  [normalizePickerMimeType(opts.mimeType)]: [extension],
                },
              },
            ],
          }
        : {}),
    })
    const writableStream = await fileHandle.createWritable()
    console.warn('Using File System Access API for streaming download.')

    return {
      append: async (chunk) => {
        await writableStream.write(chunk)
      },
      complete: async () => {
        await writableStream.close()
        console.warn('File download completed via File System Access API.')
      },
      abort: async () => {
        await writableStream.abort()
        console.warn('File download aborted via File System Access API.')
      },
    }
  }
  catch (error) {
    if (isAbortError(error)) {
      console.warn('User cancelled the save dialog. No file will be saved.')
    }
    throw error
  }
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && error.name === 'AbortError'
}

/** 仅提取符合 File System Access API 约束的后缀，无后缀或非常规后缀时省略 types */
function extractPickerExtension(filename: string): `.${string}` | undefined {
  const lastDot = filename.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === filename.length - 1) return undefined

  const ext = filename.slice(lastDot + 1)
  if (!/^[a-z0-9]{1,16}$/i.test(ext)) return undefined
  return `.${ext}`
}

/** showSaveFilePicker 的 accept 键只允许无参数的 type/subtype MIME 形式 */
function normalizePickerMimeType(mimeType: string): `${string}/${string}` {
  const essence = mimeType.split(';', 1)[0]?.trim().toLowerCase() || ''
  if (/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(essence)) {
    return essence as `${string}/${string}`
  }
  return 'application/octet-stream'
}
