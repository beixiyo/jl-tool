/**
 * 浏览器运行时单独加载的脚本资源 URL
 *
 * 此文件必须位于 src 根目录，使源码与扁平化后的 dist/index 产物使用相同相对路径
 */

export function getStreamDownloadServiceWorkerUrl() {
  return new URL('./sw/streamDownload.js?no-inline', import.meta.url)
}

export function getPcmCaptureAudioWorkletUrl() {
  return new URL('./worklet/pcmCapture.js?no-inline', import.meta.url)
}
