import mammoth from 'mammoth'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export async function extractTextFromDocument(file: File): Promise<{ text: string; sourceType: string }> {
  const name = file.name.toLowerCase()

  if (file.size > 15 * 1024 * 1024) {
    throw new Error('单个文档请控制在 15 MB 以内。')
  }

  if (name.endsWith('.txt') || name.endsWith('.md') || file.type === 'text/plain') {
    const text = (await file.text()).replace(/^\uFEFF/, '').trim()
    if (!text) throw new Error('文本文件内容为空。')
    return { text, sourceType: 'TXT 文本' }
  }

  if (name.endsWith('.docx')) {
    const arrayBuffer = await file.arrayBuffer()
    const result = await mammoth.extractRawText({ arrayBuffer })
    const text = result.value.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    if (!text) throw new Error('未能从该 Word (.docx) 文档提取到文字。')
    return { text, sourceType: 'Word (.docx)' }
  }

  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const arrayBuffer = await file.arrayBuffer()
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) })
    const pdf = await loadingTask.promise
    const maxPages = Math.min(pdf.numPages, 25)
    const pages: string[] = []
    for (let i = 1; i <= maxPages; i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      const line = content.items
        .map(item => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
      if (line) pages.push(line)
    }
    const text = pages.join('\n\n').trim()
    if (!text) {
      throw new Error('该 PDF 似乎是纯图片扫描件，没有可选中文本层。请截图或拍照后点击「拍照 / 图片 OCR」识别！')
    }
    return { text, sourceType: `PDF（共读取 ${maxPages} 页）` }
  }

  throw new Error('支持上传 .txt、.md、.docx、.pdf 文档，或点击「拍照 OCR」识别合同照片。')
}

/**
 * Resize & compress a photographed contract image cleanly on client canvas
 * before uploading to Cloudflare Workers AI Vision OCR (keeps payload crisp & fast).
 */
export async function prepareImageForOcr(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择 JPG、PNG 或 WebP 格式的合同照片。')
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('图片文件超过 20 MB，请压缩后重试。')
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = objectUrl
    await img.decode()

    const maxEdge = 1600
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight))
    const width = Math.max(1, Math.round(img.naturalWidth * scale))
    const height = Math.max(1, Math.round(img.naturalHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器不支持图片处理。')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86)
    return { dataUrl, width, height }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
